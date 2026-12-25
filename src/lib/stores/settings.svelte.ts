import * as api from '../api';
import type { AppError } from '../api';
import {
  DEFAULT_CHORD_WINDOW_MS,
  DEFAULT_CUE_VOLUME,
  DEFAULT_TRACK_VOLUME,
  MAX_CHORD_WINDOW_MS,
  MIN_CHORD_WINDOW_MS,
  SETTINGS_KEYS,
  parseChordWindowMs,
  parsePreferredPort,
  parseVolume01,
} from '../settings-contract';

export type SettingsStoreApi = Pick<
  typeof api,
  'listSettings' | 'setSetting' | 'deleteSetting'
>;

export type SettingField =
  'chordWindowMs' | 'preferredPort' | 'defaultTrackVolume' | 'defaultCueVolume';

export type SettingFieldMap<T> = Record<SettingField, T>;

export const DEFAULT_SETTINGS_LOADING: Readonly<SettingFieldMap<boolean>> = {
  chordWindowMs: false,
  preferredPort: false,
  defaultTrackVolume: false,
  defaultCueVolume: false,
};

const SETTING_FIELDS: readonly SettingField[] = [
  'chordWindowMs',
  'preferredPort',
  'defaultTrackVolume',
  'defaultCueVolume',
];

interface RunOptions {
  clearExistingError?: boolean;
  canReportError?: () => boolean;
}

/**
 * Reactive Svelte 5 store owning the persisted app-settings contract:
 * per-field startup hydration with silent fallbacks, per-field interaction
 * epochs so an early user edit is never overwritten by a slow initial read,
 * and serialized per-key writes so a slow earlier write cannot clobber a
 * newer value.
 *
 * Write policy:
 * - Writes for the same key are serialized through a per-key queue, so the
 *   persisted value always ends as the most recently requested one even when
 *   an earlier write is slow, and a failed write never blocks the next write
 *   for that key.
 * - Writes are last-known-good: the in-memory value changes only after the
 *   persistence IPC succeeds; a failed write surfaces via `error` and leaves
 *   the previous value in place.
 * - Hydration is best-effort: missing, corrupt, or unreadable values fall
 *   back to defaults without throwing and without setting `error`.
 * - Per-field interaction epoch invariant: every write method validates its
 *   input synchronously first, then synchronously increments
 *   `#fieldEpochs[field]` and clears `loading[field]` before awaiting IPC.
 *   Invalid inputs do not advance the field epoch or clear loading.
 */
export class SettingsStore {
  #api: SettingsStoreApi;
  #opSeq = 0;
  #errorEpoch = 0;
  #hydrateToken = 0;
  #fieldEpochs: SettingFieldMap<number> = {
    chordWindowMs: 0,
    preferredPort: 0,
    defaultTrackVolume: 0,
    defaultCueVolume: 0,
  };
  #activeFieldHydrateToken: SettingFieldMap<number> = {
    chordWindowMs: 0,
    preferredPort: 0,
    defaultTrackVolume: 0,
    defaultCueVolume: 0,
  };
  #writeQueues = new Map<string, Promise<void>>();

  chordWindowMs = $state(DEFAULT_CHORD_WINDOW_MS);
  preferredPort = $state<string | null>(null);
  defaultTrackVolume = $state(DEFAULT_TRACK_VOLUME);
  defaultCueVolume = $state(DEFAULT_CUE_VOLUME);
  loading = $state<SettingFieldMap<boolean>>({
    chordWindowMs: false,
    preferredPort: false,
    defaultTrackVolume: false,
    defaultCueVolume: false,
  });
  error = $state<AppError | null>(null);

  constructor(client: SettingsStoreApi = api) {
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

  #enqueueWrite<T>(key: string, action: () => Promise<T>): Promise<T> {
    const previous = this.#writeQueues.get(key) ?? Promise.resolve();
    const next = previous.then(action);
    this.#writeQueues.set(
      key,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  #markFieldInteraction(field: SettingField): void {
    this.#fieldEpochs[field] += 1;
    this.loading[field] = false;
  }

  /**
   * Reads every persisted setting once and applies each untouched field with
   * its documented fallback. Never throws and never sets `error`: startup must
   * stay quiet and functional even when storage is unreadable.
   *
   * Returns a per-field map indicating which fields were applied by this read
   * (fields edited interactively before this read settled, or superseded by a
   * newer read, return `false` and keep their newer state).
   */
  async hydrate(): Promise<SettingFieldMap<boolean>> {
    const startEpochs: SettingFieldMap<number> = { ...this.#fieldEpochs };
    const hydrateToken = ++this.#hydrateToken;
    for (const field of SETTING_FIELDS) {
      this.#activeFieldHydrateToken[field] = hydrateToken;
      this.loading[field] = true;
    }

    const applied: SettingFieldMap<boolean> = {
      chordWindowMs: false,
      preferredPort: false,
      defaultTrackVolume: false,
      defaultCueVolume: false,
    };

    let saved: Record<string, string> = {};
    try {
      saved = await this.#api.listSettings();
    } catch {
      // Best-effort startup: defaults apply silently to untouched fields.
    } finally {
      for (const field of SETTING_FIELDS) {
        if (this.#activeFieldHydrateToken[field] === hydrateToken) {
          this.loading[field] = false;
        }
      }
    }

    const canApply = (field: SettingField): boolean =>
      this.#activeFieldHydrateToken[field] === hydrateToken &&
      this.#fieldEpochs[field] === startEpochs[field];

    if (canApply('chordWindowMs')) {
      this.chordWindowMs =
        parseChordWindowMs(saved[SETTINGS_KEYS.midiChordWindowMs]) ??
        DEFAULT_CHORD_WINDOW_MS;
      applied.chordWindowMs = true;
    }
    if (canApply('preferredPort')) {
      this.preferredPort = parsePreferredPort(
        saved[SETTINGS_KEYS.midiPreferredPort],
      );
      applied.preferredPort = true;
    }
    if (canApply('defaultTrackVolume')) {
      this.defaultTrackVolume =
        parseVolume01(saved[SETTINGS_KEYS.practiceDefaultTrackVolume]) ??
        DEFAULT_TRACK_VOLUME;
      applied.defaultTrackVolume = true;
    }
    if (canApply('defaultCueVolume')) {
      this.defaultCueVolume =
        parseVolume01(saved[SETTINGS_KEYS.practiceDefaultCueVolume]) ??
        DEFAULT_CUE_VOLUME;
      applied.defaultCueVolume = true;
    }

    return applied;
  }

  /**
   * Persists the preferred MIDI port (`null` clears the saved preference by
   * deleting the key). Serialized per key and last-known-good, per the store
   * write policy above.
   */
  setPreferredPort(port: string | null): Promise<void> {
    const target = port;
    this.#markFieldInteraction('preferredPort');
    return this.#enqueueWrite(SETTINGS_KEYS.midiPreferredPort, () =>
      this.#run(async () => {
        if (target === null) {
          await this.#api.deleteSetting(SETTINGS_KEYS.midiPreferredPort);
        } else {
          await this.#api.setSetting(SETTINGS_KEYS.midiPreferredPort, target);
        }
        this.preferredPort = target;
      }),
    );
  }

  /**
   * Persists the chord window (`midi.chordWindowMs`). Validates synchronously
   * before advancing the field epoch so invalid input never suppresses
   * startup loading for this field.
   */
  setChordWindowMs(windowMs: number): Promise<void> {
    const parsed = parseChordWindowMs(String(windowMs));
    if (parsed === null) {
      return this.#enqueueWrite(SETTINGS_KEYS.midiChordWindowMs, () =>
        this.#run(async () => {
          throw {
            code: 'invalid_input',
            message: `Chord window ${windowMs}ms is outside the ${MIN_CHORD_WINDOW_MS}–${MAX_CHORD_WINDOW_MS}ms contract`,
          };
        }),
      );
    }
    this.#markFieldInteraction('chordWindowMs');
    return this.#enqueueWrite(SETTINGS_KEYS.midiChordWindowMs, () =>
      this.#run(async () => {
        await this.#api.setSetting(
          SETTINGS_KEYS.midiChordWindowMs,
          String(parsed),
        );
        this.chordWindowMs = parsed;
      }),
    );
  }

  /**
   * Persists the default track volume (`practice.defaultTrackVolume`).
   * Validates synchronously before advancing the field epoch so invalid input
   * never suppresses startup loading for this field.
   */
  setDefaultTrackVolume(volume: number): Promise<void> {
    const parsed = parseVolume01(String(volume));
    if (parsed === null) {
      return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultTrackVolume, () =>
        this.#run(async () => {
          throw {
            code: 'invalid_input',
            message: `Default track volume ${volume} is outside the 0–1 gain contract`,
          };
        }),
      );
    }
    this.#markFieldInteraction('defaultTrackVolume');
    return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultTrackVolume, () =>
      this.#run(async () => {
        await this.#api.setSetting(
          SETTINGS_KEYS.practiceDefaultTrackVolume,
          String(parsed),
        );
        this.defaultTrackVolume = parsed;
      }),
    );
  }

  /**
   * Persists the default cue volume (`practice.defaultCueVolume`). Same
   * serialization, synchronous validation, and epoch policy as
   * `setDefaultTrackVolume`.
   */
  setDefaultCueVolume(volume: number): Promise<void> {
    const parsed = parseVolume01(String(volume));
    if (parsed === null) {
      return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultCueVolume, () =>
        this.#run(async () => {
          throw {
            code: 'invalid_input',
            message: `Default cue volume ${volume} is outside the 0–1 gain contract`,
          };
        }),
      );
    }
    this.#markFieldInteraction('defaultCueVolume');
    return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultCueVolume, () =>
      this.#run(async () => {
        await this.#api.setSetting(
          SETTINGS_KEYS.practiceDefaultCueVolume,
          String(parsed),
        );
        this.defaultCueVolume = parsed;
      }),
    );
  }
}

export function createSettingsStore(client?: SettingsStoreApi): SettingsStore {
  return new SettingsStore(client);
}
