import * as api from '../api';
import type {
  AppError,
  MidiConnectionState,
  MidiIngestResult,
  MidiStatusSnapshot,
  PracticeAction,
} from '../api';
import { DEFAULT_CHORD_WINDOW_MS } from '../settings-contract';

export { DEFAULT_CHORD_WINDOW_MS };
export const MAX_MONITOR_ENTRIES = 50;

/** Extracts the connected port name from a connection state snapshot. */
export function midiConnectedPortName(
  status: MidiConnectionState,
): string | null {
  return typeof status === 'object' && status !== null && 'Connected' in status
    ? status.Connected.port_name
    : null;
}

export type MidiStoreApi = Pick<
  typeof api,
  | 'listMidiPorts'
  | 'getMidiStatus'
  | 'selectMidiPort'
  | 'reconcileMidiPorts'
  | 'disconnectMidiPort'
  | 'setMidiChordWindow'
  | 'pollExpiredMidiActions'
  | 'clearPendingMidiNotes'
  | 'listenMidiInput'
>;

export interface MidiInputHandlers {
  onInput?: (result: MidiIngestResult) => void;
  onActions?: (actions: readonly PracticeAction[]) => void;
}

type QueueLane = 'connection' | 'settings';

interface RunOptions {
  clearExistingError?: boolean;
  canReportError?: () => boolean;
}

/**
 * Reactive Svelte 5 store coordinating MIDI hardware ports, connection status,
 * bounded live MIDI monitor history, chord timing, and input event listening.
 */
export class MidiStore {
  #api: MidiStoreApi;
  #opSeq = 0;
  #errorEpoch = 0;
  #portsToken = 0;
  #statusToken = 0;
  #monitorToken = 0;
  #pendingPortLoads = 0;
  #listenToken = 0;
  #chordWindowEpoch = 0;
  #portInteractionEpoch = 0;
  #unlisten: (() => void) | null = null;
  #lastPollErrorKey: string | null = null;
  #lastHotplugErrorKey: string | null = null;
  #queues: Record<QueueLane, Promise<void>> = {
    connection: Promise.resolve(),
    settings: Promise.resolve(),
  };

  ports = $state.raw<readonly string[]>([]);
  status = $state.raw<MidiConnectionState>('Disconnected');
  preferredPort = $state<string | null>(null);
  monitorEntries = $state.raw<readonly string[]>([]);
  chordWindowMs = $state(DEFAULT_CHORD_WINDOW_MS);
  loadingPorts = $state(false);
  listening = $state(false);
  error = $state<AppError | null>(null);

  connectedPort = $derived(midiConnectedPortName(this.status));

  constructor(client: MidiStoreApi = api) {
    this.#api = client;
  }

  clearError(): void {
    this.error = null;
    this.#errorEpoch = ++this.#opSeq;
  }

  async #run<T>(
    action: () => Promise<T>,
    options: RunOptions = {},
  ): Promise<T> {
    const { clearExistingError = true, canReportError = () => true } = options;
    const opSeq = ++this.#opSeq;
    if (clearExistingError) {
      this.error = null;
    }
    try {
      return await action();
    } catch (err) {
      const appError = api.toAppError(err);
      if (opSeq > this.#errorEpoch && canReportError()) {
        this.error = appError;
        this.#errorEpoch = opSeq;
      }
      throw appError;
    }
  }

  async #withLoadingPorts<T>(action: () => Promise<T>): Promise<T> {
    this.#pendingPortLoads += 1;
    this.loadingPorts = true;
    try {
      return await action();
    } finally {
      this.#pendingPortLoads -= 1;
      if (this.#pendingPortLoads === 0) {
        this.loadingPorts = false;
      }
    }
  }

  #enqueue<T>(lane: QueueLane, action: () => Promise<T>): Promise<T> {
    const next = this.#queues[lane].then(action);
    this.#queues[lane] = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  #appendMonitorEntry(entry: string): void {
    this.#monitorToken += 1;
    this.monitorEntries = [...this.monitorEntries, entry].slice(
      -MAX_MONITOR_ENTRIES,
    );
  }

  refreshPorts(): Promise<readonly string[]> {
    const token = ++this.#portsToken;
    return this.#withLoadingPorts(() =>
      this.#run(
        async () => {
          const nextPorts = await this.#api.listMidiPorts();
          if (token === this.#portsToken) {
            this.ports = nextPorts;
          }
          return nextPorts;
        },
        {
          clearExistingError: false,
          canReportError: () => token === this.#portsToken,
        },
      ),
    );
  }

  refreshStatus(): Promise<MidiStatusSnapshot> {
    const statusToken = ++this.#statusToken;
    const monitorToken = ++this.#monitorToken;
    return this.#run(
      async () => {
        const snapshot = await this.#api.getMidiStatus();
        if (statusToken === this.#statusToken) {
          this.status = snapshot.status;
          this.preferredPort = snapshot.preferred_port;
          if (monitorToken === this.#monitorToken) {
            this.monitorEntries =
              snapshot.monitor_entries.slice(-MAX_MONITOR_ENTRIES);
          }
        }
        return snapshot;
      },
      {
        clearExistingError: false,
        canReportError: () => statusToken === this.#statusToken,
      },
    );
  }

  selectPort(portName?: string | null): Promise<MidiConnectionState> {
    const target = portName ?? null;
    this.#portInteractionEpoch += 1;
    return this.#enqueue('connection', () =>
      this.#run(async () => {
        const nextStatus = await this.#api.selectMidiPort(target);
        this.#statusToken += 1;
        this.status = nextStatus;
        this.preferredPort = target;
        return nextStatus;
      }),
    );
  }

  reconcilePorts(): Promise<MidiConnectionState> {
    return this.#enqueue('connection', () =>
      this.#run(
        async () => {
          const nextStatus = await this.#api.reconcileMidiPorts();
          this.#statusToken += 1;
          this.status = nextStatus;
          return nextStatus;
        },
        { clearExistingError: false },
      ),
    );
  }

  /**
   * Reconciles MIDI ports from the background hot-plug poll. Runs on the
   * connection lane so it stays strictly ordered with explicit port selection
   * and disconnection, reports whether the connected port changed, and
   * deduplicates repeated failures so a persistent error cannot reopen a
   * dismissed banner on every retry.
   */
  reconcilePortsBackground(): Promise<{
    status: MidiConnectionState;
    changed: boolean;
  }> {
    return this.#enqueue('connection', async () => {
      const opSeq = ++this.#opSeq;
      const previousPort = midiConnectedPortName(this.status);
      try {
        const nextStatus = await this.#api.reconcileMidiPorts();
        this.#statusToken += 1;
        this.status = nextStatus;
        this.#lastHotplugErrorKey = null;
        return {
          status: nextStatus,
          changed: midiConnectedPortName(nextStatus) !== previousPort,
        };
      } catch (err) {
        const appError = api.toAppError(err);
        const errorKey = `${appError.code}:${appError.message}`;
        const isRepeat = errorKey === this.#lastHotplugErrorKey;
        if (!isRepeat && opSeq > this.#errorEpoch) {
          this.#lastHotplugErrorKey = errorKey;
          this.error = appError;
          this.#errorEpoch = opSeq;
        }
        throw appError;
      }
    });
  }

  disconnectPort(): Promise<MidiConnectionState> {
    this.#portInteractionEpoch += 1;
    return this.#enqueue('connection', () =>
      this.#run(async () => {
        const nextStatus = await this.#api.disconnectMidiPort();
        this.#statusToken += 1;
        this.status = nextStatus;
        // An explicit disconnect clears the pin here and in the runtime, so
        // the port select resets to Auto, a same-port reselection fires a
        // change event, and a later status refresh cannot resurrect the pin.
        this.preferredPort = null;
        return nextStatus;
      }),
    );
  }

  /**
   * Applies a preferred MIDI port read from persisted settings at startup.
   * Best-effort and last-known-good: skips connection when the user has
   * already interacted with MIDI port selection or disconnection, and
   * resolves `false` quietly on failure so app start stays quiet.
   */
  applyHydratedPreferredPort(portName: string): Promise<boolean> {
    if (this.#portInteractionEpoch > 0) {
      return Promise.resolve(false);
    }
    return this.#enqueue('connection', () =>
      this.#run(
        async () => {
          if (this.#portInteractionEpoch > 0) {
            return false;
          }
          const nextStatus = await this.#api.selectMidiPort(portName);
          this.#statusToken += 1;
          this.status = nextStatus;
          this.preferredPort = portName;
          return true;
        },
        { clearExistingError: false, canReportError: () => false },
      ),
    ).catch(() => false);
  }

  setChordWindow(windowMs: number): Promise<void> {
    this.#chordWindowEpoch += 1;
    return this.#enqueue('settings', () =>
      this.#run(async () => {
        await this.#api.setMidiChordWindow(windowMs);
        this.chordWindowMs = windowMs;
      }),
    );
  }

  /**
   * Applies a chord window read from persisted settings at startup. Best-effort
   * and last-known-good: skips the update if the user already changed the
   * chord window interactively, and resolves `false` quietly on failure so app
   * start stays quiet.
   */
  applyHydratedChordWindow(windowMs: number): Promise<boolean> {
    if (this.#chordWindowEpoch > 0) {
      return Promise.resolve(false);
    }
    return this.#enqueue('settings', () =>
      this.#run(
        async () => {
          if (this.#chordWindowEpoch > 0) {
            return false;
          }
          await this.#api.setMidiChordWindow(windowMs);
          this.chordWindowMs = windowMs;
          return true;
        },
        { clearExistingError: false, canReportError: () => false },
      ),
    ).catch(() => false);
  }

  /**
   * Polls the runtime for chord-expired actions. A failure surfaces through
   * the error state once per distinct error: an identical repeat — including
   * after the banner was dismissed — is deduplicated so a persistent failure
   * cannot re-fire the banner on every poll tick, while a successful poll
   * re-arms reporting so a fresh failure after recovery surfaces again. A
   * rejection that arrives after a newer operation has taken over (for
   * example a poll still in flight when the banner was dismissed) is fenced
   * out by the epoch and neither surfaces nor consumes the dedupe budget, so
   * the same failure on the next poll still reports.
   */
  async pollExpiredActions(
    onActions?: (actions: readonly PracticeAction[]) => void,
  ): Promise<readonly PracticeAction[]> {
    const opSeq = ++this.#opSeq;
    try {
      const actions = await this.#api.pollExpiredMidiActions();
      this.#lastPollErrorKey = null;
      if (actions.length > 0) {
        onActions?.(actions);
      }
      return actions;
    } catch (err) {
      const appError = api.toAppError(err);
      const errorKey = `${appError.code}:${appError.message}`;
      const isRepeat = errorKey === this.#lastPollErrorKey;
      if (!isRepeat && opSeq > this.#errorEpoch) {
        this.#lastPollErrorKey = errorKey;
        this.error = appError;
        this.#errorEpoch = opSeq;
      }
      throw appError;
    }
  }

  /**
   * Asks the runtime to drop chord-member input buffered while Map Mode was
   * open, so that input can never dispatch after the user exits Map Mode.
   */
  clearPendingNotes(): Promise<void> {
    return this.#run(
      async () => {
        await this.#api.clearPendingMidiNotes();
      },
      { clearExistingError: false },
    );
  }

  startListening(handlers: MidiInputHandlers = {}): Promise<void> {
    const token = ++this.#listenToken;
    const previous = this.#unlisten;
    this.#unlisten = null;
    this.listening = false;
    previous?.();

    return this.#run(
      async () => {
        const unlisten = await this.#api.listenMidiInput((payload) => {
          if (token !== this.#listenToken) {
            return;
          }
          if (payload.monitor_entry !== null) {
            this.#appendMonitorEntry(payload.monitor_entry);
          }
          handlers.onInput?.(payload);
          if (
            token === this.#listenToken &&
            payload.triggered_actions.length > 0
          ) {
            handlers.onActions?.(payload.triggered_actions);
          }
        });
        if (token !== this.#listenToken) {
          unlisten();
          return;
        }
        this.#unlisten = unlisten;
        this.listening = true;
      },
      { canReportError: () => token === this.#listenToken },
    );
  }

  stopListening(): void {
    this.#listenToken += 1;
    this.listening = false;
    const unlisten = this.#unlisten;
    this.#unlisten = null;
    unlisten?.();
  }
}

export function createMidiStore(client?: MidiStoreApi): MidiStore {
  return new MidiStore(client);
}
