import * as api from '../api';
import type { AppError } from '../api';
import {
  DEFAULT_CHORD_WINDOW_MS,
  SETTINGS_KEYS,
  parseChordWindowMs,
  parsePreferredPort,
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
 */
export class SettingsStore {
  #api: SettingsStoreApi;
  #opSeq = 0;
  #errorEpoch = 0;
  #writeQueues = new Map<string, Promise<void>>();

  chordWindowMs = $state(DEFAULT_CHORD_WINDOW_MS);
  preferredPort = $state<string | null>(null);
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
   * Mount-time only: the single call site is App startup, before any
   * interactive write can land, so the silent fallback and the unconditional
   * in-memory overwrite cannot clobber a newer value mid-session. Any future
   * second call site must re-examine both policies first.
   */
  async hydrate(): Promise<void> {
    let saved: Record<string, string> = {};
    try {
      saved = await this.#api.listSettings();
    } catch {
      // Best-effort startup: defaults apply silently.
    }
    this.chordWindowMs =
      parseChordWindowMs(saved[SETTINGS_KEYS.midiChordWindowMs]) ??
      DEFAULT_CHORD_WINDOW_MS;
    this.preferredPort = parsePreferredPort(
      saved[SETTINGS_KEYS.midiPreferredPort],
    );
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
      }),
    );
  }
}

export function createSettingsStore(client?: SettingsStoreApi): SettingsStore {
  return new SettingsStore(client);
}
