import * as api from '../api';
import type {
  AppError,
  MidiBindingRecord,
  MidiTrigger,
  PracticeAction,
} from '../api';
import {
  formatMidiTrigger,
  parseMidiTriggerSpec,
  serializeMidiTriggerSpec,
} from '../midi-trigger';

export const PRACTICE_ACTIONS: readonly PracticeAction[] = [
  'PlayPause',
  'PreviousTrack',
  'NextTrack',
  'LoopToggle',
  'PrevCheckpoint',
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
 * effective override resolution, and backend MIDI engine sync.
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
  loading = $state(false);
  error = $state<AppError | null>(null);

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

  saveGlobalBinding(
    action: PracticeAction,
    trigger: MidiTrigger,
  ): Promise<MidiBindingRecord> {
    const triggerSpec = serializeMidiTriggerSpec(trigger);
    if (triggerSpec === null) {
      return this.#rejectInvalid('Invalid MIDI trigger');
    }
    return this.#enqueue('mutation', () =>
      this.#run(async () => {
        const saved = await this.#api.upsertGlobalMidiBinding(
          action,
          triggerSpec,
        );
        await this.#reloadAndSyncCurrent();
        return saved;
      }),
    );
  }

  removeGlobalBinding(action: PracticeAction): Promise<void> {
    return this.#enqueue('mutation', () =>
      this.#run(async () => {
        await this.#api.deleteGlobalMidiBinding(action);
        await this.#reloadAndSyncCurrent();
      }),
    );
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
    return this.#enqueue('mutation', () =>
      this.#run(async () => {
        const saved = await this.#api.upsertSongMidiOverride({
          songId: params.songId,
          action: params.action,
          triggerSpec,
          disabled: params.disabled,
        });
        await this.#reloadAndSyncCurrent();
        return saved;
      }),
    );
  }

  resetSongOverride(songId: string, action: PracticeAction): Promise<void> {
    return this.#enqueue('mutation', () =>
      this.#run(async () => {
        await this.#api.resetSongMidiOverride(songId, action);
        await this.#reloadAndSyncCurrent();
      }),
    );
  }
}

export function createMidiBindingsStore(
  client?: MidiBindingsApi,
): MidiBindingsStore {
  return new MidiBindingsStore(client);
}
