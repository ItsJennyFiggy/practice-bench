import * as api from '../api';
import type { AppError } from '../api';
import {
  DEFAULT_BEAT_GRID_VISIBLE,
  DEFAULT_CHORD_WINDOW_MS,
  DEFAULT_CUE_VOLUME,
  DEFAULT_TRACK_VOLUME,
  DEFAULT_WAVEFORM_WHEEL_MODE,
  MAX_CHORD_WINDOW_MS,
  MIN_CHORD_WINDOW_MS,
  SETTINGS_KEYS,
  parseBooleanFlag,
  parseChordWindowMs,
  parsePreferredPort,
  parseVolume01,
  parseWaveformWheelMode,
  type WaveformWheelMode,
} from '../settings-contract';

export type SettingsStoreApi = Pick<
  typeof api,
  'listSettings' | 'setSetting' | 'deleteSetting'
>;

export type SettingField =
  | 'chordWindowMs'
  | 'preferredPort'
  | 'defaultTrackVolume'
  | 'defaultCueVolume'
  | 'waveformBeatGridVisible'
  | 'waveformWheelMode';

export type SettingFieldMap<T> = Record<SettingField, T>;

export const DEFAULT_SETTINGS_LOADING: Readonly<SettingFieldMap<boolean>> = {
  chordWindowMs: false,
  preferredPort: false,
  defaultTrackVolume: false,
  defaultCueVolume: false,
  waveformBeatGridVisible: false,
  waveformWheelMode: false,
};

const SETTING_FIELDS: readonly SettingField[] = [
  'chordWindowMs',
  'preferredPort',
  'defaultTrackVolume',
  'defaultCueVolume',
  'waveformBeatGridVisible',
  'waveformWheelMode',
];

interface RunOptions {
  clearExistingError?: boolean;
  canReportError?: () => boolean;
}

/**
 * Reactive Svelte 5 store owning the persisted app-settings contract:
 * per-field startup hydration with silent fallbacks, per-field committed
 * epochs and pending-write counters so an early user edit is never
 * overwritten by a slow initial load, and serialized per-key writes so a
 * slow earlier write cannot clobber a newer value.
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
 * - Per-field epoch & pending-write invariant: numeric setters
 *   (`setChordWindowMs`, `setDefaultTrackVolume`, `setDefaultCueVolume`)
 *   validate their input synchronously first (while `setPreferredPort`
 *   accepts `string | null` and `setWaveformBeatGridVisible` accepts
 *   `boolean`), then synchronously increment
 *   `#pendingWrites[field]` and clear `loading[field]` before awaiting IPC.
 *   `#committedEpochs[field]` increments only after persistence succeeds, and
 *   `#pendingWrites[field]` decrements in `finally`, so a rejected or failed
 *   early write still allows startup settings to apply for that field.
 */
export class SettingsStore {
  #api: SettingsStoreApi;
  #opSeq = 0;
  #errorEpoch = 0;
  #hydrateToken = 0;
  #committedEpochs: SettingFieldMap<number> = {
    chordWindowMs: 0,
    preferredPort: 0,
    defaultTrackVolume: 0,
    defaultCueVolume: 0,
    waveformBeatGridVisible: 0,
    waveformWheelMode: 0,
  };
  #pendingWrites: SettingFieldMap<number> = {
    chordWindowMs: 0,
    preferredPort: 0,
    defaultTrackVolume: 0,
    defaultCueVolume: 0,
    waveformBeatGridVisible: 0,
    waveformWheelMode: 0,
  };
  #writeQueues = new Map<string, Promise<void>>();

  chordWindowMs = $state(DEFAULT_CHORD_WINDOW_MS);
  preferredPort = $state<string | null>(null);
  defaultTrackVolume = $state(DEFAULT_TRACK_VOLUME);
  defaultCueVolume = $state(DEFAULT_CUE_VOLUME);
  waveformBeatGridVisible = $state(DEFAULT_BEAT_GRID_VISIBLE);
  waveformWheelMode = $state<WaveformWheelMode>(DEFAULT_WAVEFORM_WHEEL_MODE);
  loading = $state<SettingFieldMap<boolean>>({
    chordWindowMs: false,
    preferredPort: false,
    defaultTrackVolume: false,
    defaultCueVolume: false,
    waveformBeatGridVisible: false,
    waveformWheelMode: false,
  });
  error = $state<AppError | null>(null);

  constructor(client: SettingsStoreApi = api) {
    this.#api = client;
  }

  clearError(): void {
    this.error = null;
    this.#errorEpoch = ++this.#opSeq;
  }

  clearLoading(): void {
    for (const field of SETTING_FIELDS) {
      this.loading[field] = false;
    }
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

  #beginFieldWrite(field: SettingField): void {
    this.#pendingWrites[field] += 1;
    this.loading[field] = false;
  }

  /**
   * Reads every persisted setting once and applies each untouched field with
   * its documented fallback. Never throws and never sets `error`: startup must
   * stay quiet and functional even when storage is unreadable.
   *
   * Returns a per-field map indicating which fields were applied by this load
   * (fields already saved or actively saving, or loads superseded by a newer
   * load, return `false` and keep their newer state).
   */
  async hydrate(): Promise<SettingFieldMap<boolean>> {
    const hydrateToken = ++this.#hydrateToken;
    for (const field of SETTING_FIELDS) {
      if (
        this.#committedEpochs[field] === 0 &&
        this.#pendingWrites[field] === 0
      ) {
        this.loading[field] = true;
      }
    }

    const applied: SettingFieldMap<boolean> = {
      chordWindowMs: false,
      preferredPort: false,
      defaultTrackVolume: false,
      defaultCueVolume: false,
      waveformBeatGridVisible: false,
      waveformWheelMode: false,
    };

    let saved: Record<string, string> = {};
    try {
      saved = await this.#api.listSettings();
    } catch {
      // Best-effort startup: defaults apply silently to untouched fields.
    } finally {
      if (this.#hydrateToken === hydrateToken) {
        this.clearLoading();
      }
    }

    const canApply = (field: SettingField): boolean =>
      this.#hydrateToken === hydrateToken &&
      this.#committedEpochs[field] === 0 &&
      this.#pendingWrites[field] === 0;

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
    if (canApply('waveformBeatGridVisible')) {
      this.waveformBeatGridVisible =
        parseBooleanFlag(saved[SETTINGS_KEYS.waveformBeatGridVisible]) ??
        DEFAULT_BEAT_GRID_VISIBLE;
      applied.waveformBeatGridVisible = true;
    }
    if (canApply('waveformWheelMode')) {
      this.waveformWheelMode =
        parseWaveformWheelMode(saved[SETTINGS_KEYS.waveformWheelMode]) ??
        DEFAULT_WAVEFORM_WHEEL_MODE;
      applied.waveformWheelMode = true;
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
    this.#beginFieldWrite('preferredPort');
    return this.#enqueueWrite(SETTINGS_KEYS.midiPreferredPort, () =>
      this.#run(async () => {
        try {
          if (target === null) {
            await this.#api.deleteSetting(SETTINGS_KEYS.midiPreferredPort);
          } else {
            await this.#api.setSetting(SETTINGS_KEYS.midiPreferredPort, target);
          }
          this.preferredPort = target;
          this.#committedEpochs.preferredPort += 1;
        } finally {
          this.#pendingWrites.preferredPort -= 1;
        }
      }),
    );
  }

  /**
   * Persists the chord window (`midi.chordWindowMs`). Validates synchronously
   * before marking a pending write so invalid input never suppresses startup
   * loading for this field.
   *
   * Dual-write policy: this method only persists. Applying the window to the
   * live runtime is the caller's job and must happen AFTER this write
   * succeeds (mirroring the startup ordering in `applyHydratedChordWindow`):
   * a failed persist leaves the runtime untouched, while a runtime failure
   * after a successful persist leaves the saved value in place to apply on
   * the next launch.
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
    this.#beginFieldWrite('chordWindowMs');
    return this.#enqueueWrite(SETTINGS_KEYS.midiChordWindowMs, () =>
      this.#run(async () => {
        try {
          await this.#api.setSetting(
            SETTINGS_KEYS.midiChordWindowMs,
            String(parsed),
          );
          this.chordWindowMs = parsed;
          this.#committedEpochs.chordWindowMs += 1;
        } finally {
          this.#pendingWrites.chordWindowMs -= 1;
        }
      }),
    );
  }

  /**
   * Persists the default track volume (`practice.defaultTrackVolume`) for
   * future launches. Validates synchronously before marking a pending write
   * so invalid input never suppresses startup loading for this field.
   *
   * Persist-only policy: callers must NOT also update the active session's
   * live mixer mid-session; live playback levels are owned exclusively by the
   * Transport Dock Volume & Output popover (with `Reset to defaults` as the
   * explicit opt-in bridge).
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
    this.#beginFieldWrite('defaultTrackVolume');
    return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultTrackVolume, () =>
      this.#run(async () => {
        try {
          await this.#api.setSetting(
            SETTINGS_KEYS.practiceDefaultTrackVolume,
            String(parsed),
          );
          this.defaultTrackVolume = parsed;
          this.#committedEpochs.defaultTrackVolume += 1;
        } finally {
          this.#pendingWrites.defaultTrackVolume -= 1;
        }
      }),
    );
  }

  /**
   * Persists the default cue volume (`practice.defaultCueVolume`) for future
   * launches. Same serialization, synchronous validation, and persist-only
   * policy as `setDefaultTrackVolume`: callers must NOT update the active
   * session's live mixer mid-session.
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
    this.#beginFieldWrite('defaultCueVolume');
    return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultCueVolume, () =>
      this.#run(async () => {
        try {
          await this.#api.setSetting(
            SETTINGS_KEYS.practiceDefaultCueVolume,
            String(parsed),
          );
          this.defaultCueVolume = parsed;
          this.#committedEpochs.defaultCueVolume += 1;
        } finally {
          this.#pendingWrites.defaultCueVolume -= 1;
        }
      }),
    );
  }

  /**
   * Persists the waveform beat-grid overlay visibility
   * (`waveform.beatGridVisible`) as a `'true'`/`'false'` string. Same
   * serialization and last-known-good policy as the other setters; the boolean
   * type makes synchronous validation unnecessary.
   *
   * This is a visual-only preference: it never alters audio cue scheduling.
   */
  setWaveformBeatGridVisible(visible: boolean): Promise<void> {
    this.#beginFieldWrite('waveformBeatGridVisible');
    return this.#enqueueWrite(SETTINGS_KEYS.waveformBeatGridVisible, () =>
      this.#run(async () => {
        try {
          await this.#api.setSetting(
            SETTINGS_KEYS.waveformBeatGridVisible,
            String(visible),
          );
          this.waveformBeatGridVisible = visible;
          this.#committedEpochs.waveformBeatGridVisible += 1;
        } finally {
          this.#pendingWrites.waveformBeatGridVisible -= 1;
        }
      }),
    );
  }

  /**
   * Persists the plain vertical-wheel behavior on the waveform stage
   * (`waveform.wheelMode`) as `'zoom'` or `'pan'`. Same serialization and
   * last-known-good policy as the other setters.
   */
  setWaveformWheelMode(mode: WaveformWheelMode): Promise<void> {
    this.#beginFieldWrite('waveformWheelMode');
    return this.#enqueueWrite(SETTINGS_KEYS.waveformWheelMode, () =>
      this.#run(async () => {
        try {
          await this.#api.setSetting(SETTINGS_KEYS.waveformWheelMode, mode);
          this.waveformWheelMode = mode;
          this.#committedEpochs.waveformWheelMode += 1;
        } finally {
          this.#pendingWrites.waveformWheelMode -= 1;
        }
      }),
    );
  }
}

export function createSettingsStore(client?: SettingsStoreApi): SettingsStore {
  return new SettingsStore(client);
}
