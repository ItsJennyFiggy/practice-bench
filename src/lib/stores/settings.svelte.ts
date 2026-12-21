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

interface RunOptions {
  clearExistingError?: boolean;
  canReportError?: () => boolean;
}

/**
 * Reactive Svelte 5 store owning the persisted app-settings contract:
 * startup hydration with silent fallbacks, and serialized per-key writes so
 * a slow earlier write cannot clobber a newer value.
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
 * - Write-sequence invariant: ANY write method that mutates in-memory state
 *   MUST increment #appliedWriteSeq once its persistence IPC succeeds (see
 *   the field below). Today `setPreferredPort`, `setChordWindowMs`,
 *   `setDefaultTrackVolume`, and `setDefaultCueVolume` are the write paths,
 *   so the invariant is complete — but a future write method that forgets
 *   the increment silently re-opens the stale-clobber hazard `hydrate()`
 *   guards against.
 */
export class SettingsStore {
  #api: SettingsStoreApi;
  #opSeq = 0;
  #errorEpoch = 0;
  // Currency counter for hydrate()'s overwrite guard: every write method
  // that mutates in-memory state must increment this after its persistence
  // IPC succeeds (class doc, write-sequence invariant). Read paths must
  // never increment it.
  #appliedWriteSeq = 0;
  #writeQueues = new Map<string, Promise<void>>();

  chordWindowMs = $state(DEFAULT_CHORD_WINDOW_MS);
  preferredPort = $state<string | null>(null);
  defaultTrackVolume = $state(DEFAULT_TRACK_VOLUME);
  defaultCueVolume = $state(DEFAULT_CUE_VOLUME);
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

  /**
   * Reads every persisted setting once and applies the known keys with their
   * documented fallbacks. Never throws and never sets `error`: startup must
   * stay quiet and functional even when storage is unreadable.
   *
   * Overwrite guard: the read can outlive the caller's startup bound (a hung
   * `list_settings` that only resolves mid-session), so the applied-write
   * sequence is captured before the read and the in-memory overwrite is
   * skipped when a write landed meanwhile. A late read must never clobber an
   * interactive choice with stale persisted data; a write that lands after
   * the overwrite simply applies its own value afterwards.
   */
  async hydrate(): Promise<void> {
    const appliedWriteSeq = this.#appliedWriteSeq;
    let saved: Record<string, string> = {};
    try {
      saved = await this.#api.listSettings();
    } catch {
      // Best-effort startup: defaults apply silently.
    }
    // Accepted tradeoff: the guard is all-or-nothing across keys — a write
    // to any one key during the read (say, a preferred-port save) also skips
    // hydrating the remaining keys on this pass, which keep their defaults
    // until the next hydration. Conservative-safe; per-key tracking was
    // judged not worth the complexity for this pathological case.
    if (this.#appliedWriteSeq !== appliedWriteSeq) {
      return;
    }
    this.chordWindowMs =
      parseChordWindowMs(saved[SETTINGS_KEYS.midiChordWindowMs]) ??
      DEFAULT_CHORD_WINDOW_MS;
    this.preferredPort = parsePreferredPort(
      saved[SETTINGS_KEYS.midiPreferredPort],
    );
    this.defaultTrackVolume =
      parseVolume01(saved[SETTINGS_KEYS.practiceDefaultTrackVolume]) ??
      DEFAULT_TRACK_VOLUME;
    this.defaultCueVolume =
      parseVolume01(saved[SETTINGS_KEYS.practiceDefaultCueVolume]) ??
      DEFAULT_CUE_VOLUME;
  }

  /**
   * Persists the preferred MIDI port (`null` clears the saved preference by
   * deleting the key). Serialized per key and last-known-good, per the store
   * write policy above.
   */
  setPreferredPort(port: string | null): Promise<void> {
    const target = port;
    return this.#enqueueWrite(SETTINGS_KEYS.midiPreferredPort, () =>
      this.#run(async () => {
        if (target === null) {
          await this.#api.deleteSetting(SETTINGS_KEYS.midiPreferredPort);
        } else {
          await this.#api.setSetting(SETTINGS_KEYS.midiPreferredPort, target);
        }
        this.preferredPort = target;
        this.#appliedWriteSeq += 1;
      }),
    );
  }

  /**
   * Persists the chord window (`midi.chordWindowMs`). Serialized per key and
   * last-known-good, per the store write policy above; the value is validated
   * against the shared chord-window contract before anything is written, so
   * an out-of-range number can never reach storage (hydration would silently
   * fall back to the default on the next launch).
   *
   * Dual-write policy: this method only persists. Applying the window to the
   * live runtime is the caller's job and must happen AFTER this write
   * succeeds (mirroring the startup ordering in `applyHydratedChordWindow`):
   * a failed persist leaves the runtime untouched, while a runtime failure
   * after a successful persist leaves the saved value in place to apply on
   * the next launch.
   */
  setChordWindowMs(windowMs: number): Promise<void> {
    const target = windowMs;
    return this.#enqueueWrite(SETTINGS_KEYS.midiChordWindowMs, () =>
      this.#run(async () => {
        const parsed = parseChordWindowMs(String(target));
        if (parsed === null) {
          throw {
            code: 'invalid_input',
            message: `Chord window ${target}ms is outside the ${MIN_CHORD_WINDOW_MS}–${MAX_CHORD_WINDOW_MS}ms contract`,
          };
        }
        await this.#api.setSetting(
          SETTINGS_KEYS.midiChordWindowMs,
          String(parsed),
        );
        this.chordWindowMs = parsed;
        this.#appliedWriteSeq += 1;
      }),
    );
  }

  /**
   * Persists the default track volume (`practice.defaultTrackVolume`).
   * Serialized per key and last-known-good, per the store write policy above;
   * the value is validated against the 0–1 gain contract before anything is
   * written. Dual-write policy mirrors `setChordWindowMs`: this method only
   * persists — applying the volume to the live mixer is the caller's job and
   * must happen AFTER this write succeeds.
   */
  setDefaultTrackVolume(volume: number): Promise<void> {
    const target = volume;
    return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultTrackVolume, () =>
      this.#run(async () => {
        const parsed = parseVolume01(String(target));
        if (parsed === null) {
          throw {
            code: 'invalid_input',
            message: `Default track volume ${target} is outside the 0–1 gain contract`,
          };
        }
        await this.#api.setSetting(
          SETTINGS_KEYS.practiceDefaultTrackVolume,
          String(parsed),
        );
        this.defaultTrackVolume = parsed;
        this.#appliedWriteSeq += 1;
      }),
    );
  }

  /**
   * Persists the default cue volume (`practice.defaultCueVolume`). Same
   * serialization, validation, and dual-write policy as
   * `setDefaultTrackVolume`.
   */
  setDefaultCueVolume(volume: number): Promise<void> {
    const target = volume;
    return this.#enqueueWrite(SETTINGS_KEYS.practiceDefaultCueVolume, () =>
      this.#run(async () => {
        const parsed = parseVolume01(String(target));
        if (parsed === null) {
          throw {
            code: 'invalid_input',
            message: `Default cue volume ${target} is outside the 0–1 gain contract`,
          };
        }
        await this.#api.setSetting(
          SETTINGS_KEYS.practiceDefaultCueVolume,
          String(parsed),
        );
        this.defaultCueVolume = parsed;
        this.#appliedWriteSeq += 1;
      }),
    );
  }
}

export function createSettingsStore(client?: SettingsStoreApi): SettingsStore {
  return new SettingsStore(client);
}
