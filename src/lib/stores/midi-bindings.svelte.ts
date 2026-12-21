import * as api from '../api';
import type {
  AppError,
  MidiBindingRecord,
  MidiTrigger,
  PracticeAction,
} from '../api';
import {
  armMidiAction,
  cancelMidiArm,
  captureMidiTrigger,
  createMidiLearnState,
  enterMidiMapMode,
  exitMidiMapMode,
  type MidiLearnState,
} from '../midi-learn';
import {
  formatMidiTrigger,
  normalizeMidiTrigger,
  parseMidiTriggerSpec,
  serializeMidiTriggerSpec,
} from '../midi-trigger';

export const PRACTICE_ACTIONS: readonly PracticeAction[] = [
  'PlayPause',
  'PreviousTrack',
  'NextTrack',
  'LoopToggle',
  'PrevCheckpoint',
  'RestartCheckpoint',
  'NextCheckpoint',
  'MetronomeToggle',
];

export type BindingOrigin = 'global' | 'override' | 'disabled' | 'unbound';

export interface EffectiveMidiBinding {
  readonly action: PracticeAction;
  readonly origin: BindingOrigin;
  readonly trigger: MidiTrigger | null;
  readonly label: string | null;
  readonly globalTrigger: MidiTrigger | null;
  readonly globalLabel: string | null;
  readonly songOverride: MidiBindingRecord | null;
}

export type MidiBindingsApi = Pick<
  typeof api,
  | 'listMidiBindings'
  | 'upsertGlobalMidiBinding'
  | 'deleteGlobalMidiBinding'
  | 'upsertSongMidiOverride'
  | 'resetSongMidiOverride'
  | 'syncMidiBindings'
>;

type QueueLane = 'mutation' | 'sync';

interface RunOptions {
  clearExistingError?: boolean;
  canReportError?: () => boolean;
  opSeq?: number;
}

function resolveBindingForAction(
  records: readonly MidiBindingRecord[],
  songId: string | null,
  action: PracticeAction,
): EffectiveMidiBinding {
  const globalRow =
    records.find((r) => r.song_id === null && r.action === action) ?? null;
  const songOverride =
    songId === null
      ? null
      : (records.find((r) => r.song_id === songId && r.action === action) ??
        null);

  const globalTrigger =
    globalRow && !globalRow.disabled
      ? parseMidiTriggerSpec(globalRow.trigger_spec)
      : null;
  const globalLabel = globalTrigger ? formatMidiTrigger(globalTrigger) : null;
  const overrideTrigger =
    songOverride && !songOverride.disabled
      ? parseMidiTriggerSpec(songOverride.trigger_spec)
      : null;

  const origin: BindingOrigin = songOverride?.disabled
    ? 'disabled'
    : overrideTrigger
      ? 'override'
      : globalTrigger
        ? 'global'
        : 'unbound';
  const trigger = songOverride?.disabled
    ? null
    : (overrideTrigger ?? globalTrigger);

  return {
    action,
    origin,
    trigger,
    label: trigger ? formatMidiTrigger(trigger) : null,
    globalTrigger,
    globalLabel,
    songOverride,
  };
}

/**
 * Reactive Svelte 5 store coordinating global/per-song MIDI bindings,
 * effective override resolution, backend MIDI engine sync, and MIDI Map Mode learn state.
 */
export class MidiBindingsStore {
  #api: MidiBindingsApi;
  #opSeq = 0;
  #errorEpoch = 0;
  #loadToken = 0;
  #mutationEpoch = 0;
  #pendingLoads = 0;
  #pendingSongId: string | null | undefined = undefined;
  #queues: Record<QueueLane, Promise<void>> = {
    mutation: Promise.resolve(),
    sync: Promise.resolve(),
  };

  activeSongId = $state<string | null>(null);
  records = $state.raw<readonly MidiBindingRecord[]>([]);
  learn = $state.raw<MidiLearnState>(createMidiLearnState());
  loading = $state(false);
  error = $state<AppError | null>(null);

  mapModeActive = $derived(this.learn.active);
  armedTarget = $derived(this.learn.armed);
  effectiveBindings = $derived.by<readonly EffectiveMidiBinding[]>(() =>
    PRACTICE_ACTIONS.map((action) =>
      resolveBindingForAction(this.records, this.activeSongId, action),
    ),
  );

  constructor(client: MidiBindingsApi = api) {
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
    const {
      clearExistingError = true,
      canReportError = () => true,
      opSeq = ++this.#opSeq,
    } = options;
    if (clearExistingError && opSeq > this.#errorEpoch) {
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

  async #withLoading<T>(action: () => Promise<T>): Promise<T> {
    this.#pendingLoads += 1;
    this.loading = true;
    try {
      return await action();
    } finally {
      this.#pendingLoads -= 1;
      if (this.#pendingLoads === 0) {
        this.loading = false;
        this.#pendingSongId = undefined;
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

  #runMutation<T>(action: () => Promise<T>): Promise<T> {
    const opSeq = ++this.#opSeq;
    return this.#enqueue('mutation', () => this.#run(action, { opSeq }));
  }

  #rejectInvalid<T>(message: string): Promise<T> {
    return this.#run(() =>
      Promise.reject<T>({ code: 'invalid_input', message }),
    );
  }

  async #reloadAndSyncCurrent(): Promise<void> {
    this.#mutationEpoch += 1;
    const songId = this.activeSongId;
    if (this.#pendingLoads > 0 && this.#pendingSongId !== songId) {
      return;
    }
    const token =
      this.#pendingLoads > 0 && this.#pendingSongId === songId
        ? ++this.#loadToken
        : this.#loadToken;
    const nextRecords = await this.#api.listMidiBindings(songId);
    if (token !== this.#loadToken || this.activeSongId !== songId) {
      return;
    }
    await this.#enqueue('sync', async () => {
      if (token !== this.#loadToken || this.activeSongId !== songId) {
        return;
      }
      await this.#api.syncMidiBindings(songId);
    });
    if (token === this.#loadToken && this.activeSongId === songId) {
      this.records = nextRecords;
    }
  }

  loadForSong(songId: string | null): Promise<readonly MidiBindingRecord[]> {
    const token = ++this.#loadToken;
    // A song selection change cancels any armed target (global or song-scoped)
    // immediately, before the new song's bindings finish loading, so stale
    // MIDI input cannot commit into the new song.
    if (songId !== this.activeSongId) {
      this.learn = cancelMidiArm(this.learn);
    }
    const errorEpochAtStart = this.#errorEpoch;
    let mutEpoch = this.#mutationEpoch;
    this.#pendingSongId = songId;
    return this.#withLoading(() =>
      this.#run(
        async () => {
          let nextRecords = await this.#api.listMidiBindings(songId);
          if (token !== this.#loadToken) {
            return nextRecords;
          }
          if (mutEpoch !== this.#mutationEpoch) {
            mutEpoch = this.#mutationEpoch;
            nextRecords = await this.#api.listMidiBindings(songId);
            if (token !== this.#loadToken) {
              return nextRecords;
            }
          }
          await this.#enqueue('sync', async () => {
            if (token !== this.#loadToken) {
              return;
            }
            await this.#api.syncMidiBindings(songId);
          });
          if (token === this.#loadToken) {
            this.activeSongId = songId;
            this.records = nextRecords;
            this.#pendingSongId = undefined;
            if (
              this.learn.armed?.scope === 'song' &&
              this.learn.armed.songId !== songId
            ) {
              this.learn = cancelMidiArm(this.learn);
            }
            if (this.#errorEpoch === errorEpochAtStart) {
              this.error = null;
            }
          }
          return nextRecords;
        },
        {
          clearExistingError: false,
          canReportError: () => token === this.#loadToken,
        },
      ),
    );
  }

  enterMapMode(): void {
    this.learn = enterMidiMapMode(this.learn);
  }

  exitMapMode(): void {
    this.learn = exitMidiMapMode(this.learn);
  }

  cancelArm(): void {
    this.learn = cancelMidiArm(this.learn);
  }

  armGlobalAction(action: PracticeAction): boolean {
    if (!this.learn.active) {
      return false;
    }
    this.learn = armMidiAction(this.learn, {
      scope: 'global',
      songId: null,
      action,
    });
    return true;
  }

  armSongAction(action: PracticeAction): boolean {
    if (!this.learn.active) {
      return false;
    }
    if (this.activeSongId === null) {
      this.error = {
        code: 'invalid_input',
        message: 'Select a song before arming a song override',
      };
      this.#errorEpoch = ++this.#opSeq;
      return false;
    }
    this.learn = armMidiAction(this.learn, {
      scope: 'song',
      songId: this.activeSongId,
      action,
    });
    return true;
  }

  saveGlobalBinding(
    action: PracticeAction,
    trigger: MidiTrigger,
  ): Promise<MidiBindingRecord> {
    const triggerSpec = serializeMidiTriggerSpec(trigger);
    if (triggerSpec === null) {
      return this.#rejectInvalid('Invalid MIDI trigger');
    }
    return this.#runMutation(async () => {
      const saved = await this.#api.upsertGlobalMidiBinding(
        action,
        triggerSpec,
      );
      await this.#reloadAndSyncCurrent();
      return saved;
    });
  }

  removeGlobalBinding(action: PracticeAction): Promise<void> {
    return this.#runMutation(async () => {
      await this.#api.deleteGlobalMidiBinding(action);
      await this.#reloadAndSyncCurrent();
    });
  }

  saveSongOverride(params: {
    songId: string;
    action: PracticeAction;
    trigger?: MidiTrigger | null;
    disabled: boolean;
  }): Promise<MidiBindingRecord> {
    const triggerSpec = params.disabled
      ? null
      : params.trigger
        ? serializeMidiTriggerSpec(params.trigger)
        : null;
    if (!params.disabled && triggerSpec === null) {
      return this.#rejectInvalid(
        'Enabled song override requires a MIDI trigger',
      );
    }
    return this.#runMutation(async () => {
      const saved = await this.#api.upsertSongMidiOverride({
        songId: params.songId,
        action: params.action,
        triggerSpec,
        disabled: params.disabled,
      });
      await this.#reloadAndSyncCurrent();
      return saved;
    });
  }

  resetSongOverride(songId: string, action: PracticeAction): Promise<void> {
    return this.#runMutation(async () => {
      await this.#api.resetSongMidiOverride(songId, action);
      await this.#reloadAndSyncCurrent();
    });
  }

  captureTrigger(trigger: MidiTrigger): Promise<MidiBindingRecord | null> {
    if (!this.learn.active || this.learn.armed === null) {
      return Promise.resolve(null);
    }
    const normalized = normalizeMidiTrigger(trigger);
    if (normalized === null) {
      return this.#rejectInvalid('Invalid MIDI trigger');
    }
    const { nextState, committed } = captureMidiTrigger(this.learn, normalized);
    this.learn = nextState;
    if (committed === null) {
      return Promise.resolve(null);
    }
    if (committed.scope === 'global') {
      return this.saveGlobalBinding(
        committed.action as PracticeAction,
        committed.trigger,
      );
    }
    return this.saveSongOverride({
      songId: committed.songId,
      action: committed.action as PracticeAction,
      trigger: committed.trigger,
      disabled: false,
    });
  }
}

export function createMidiBindingsStore(
  client?: MidiBindingsApi,
): MidiBindingsStore {
  return new MidiBindingsStore(client);
}
