import type { ClickSound } from './api';

/**
 * Persisted-settings contract for the `app_settings` table.
 *
 * Keys are namespaced (`<domain>.<setting>`) and values are stored as plain
 * strings. This module owns the key names, value encodings, and the parsing
 * rules that decide when a persisted value is trusted; the Rust `midi`
 * module owns the chord-window range enforcement at the IPC boundary. The
 * constants below mirror `MIN/MAX/DEFAULT_CHORD_WINDOW_MS` in
 * `src-tauri/src/midi/matcher.rs` and factory defaults in Rust `audio` and
 * `midi`; both sides are checked against `shared/chord-window-contract.json`
 * and `shared/factory-defaults.json` by sync tests (`npm test` and
 * `cargo test`), so drift fails loudly instead of degrading silently.
 */

export const SETTINGS_KEYS = {
  midiChordWindowMs: 'midi.chordWindowMs',
  midiPreferredPort: 'midi.preferredPort',
  practiceDefaultTrackVolume: 'practice.defaultTrackVolume',
  practiceDefaultCueVolume: 'practice.defaultCueVolume',
  waveformBeatGridVisible: 'waveform.beatGridVisible',
  waveformWheelMode: 'waveform.wheelMode',
} as const;

export type WaveformWheelMode = 'zoom' | 'pan';

/**
 * Chord-window bounds in milliseconds — keep synchronized with
 * `shared/chord-window-contract.json`, `shared/factory-defaults.json` (for
 * `DEFAULT_CHORD_WINDOW_MS`), and Rust `midi::matcher` (enforced by the sync
 * tests on both sides).
 */
export const MIN_CHORD_WINDOW_MS = 0;
export const MAX_CHORD_WINDOW_MS = 500;
export const DEFAULT_CHORD_WINDOW_MS = 80;

/**
 * Factory defaults for the persisted practice default volumes (0–1 gain)
 * and the session metronome click sound — keep synchronized with
 * `shared/factory-defaults.json` and Rust `audio::metronome` (enforced by
 * the sync tests on both sides). The session mixer starts from the same
 * volume values (`DEFAULT_MIXER_SETTINGS` in the audio-settings store
 * imports these), and startup applies the persisted defaults over them.
 */
export const DEFAULT_TRACK_VOLUME = 1;
export const DEFAULT_CUE_VOLUME = 0.8;
export const DEFAULT_CLICK_SOUND: ClickSound = 'Woodblock';

/** Factory default for the waveform beat-grid overlay (hidden). */
export const DEFAULT_BEAT_GRID_VISIBLE = false;

/** Factory default for plain vertical scroll on the waveform stage. */
export const DEFAULT_WAVEFORM_WHEEL_MODE: WaveformWheelMode = 'zoom';

/**
 * Parses a persisted chord window. The encoding is a base-10 integer string
 * (`"80"`) matched strictly, with no trimming: any whitespace — leading,
 * trailing, or internal (`" 80 "`, `"8 0"`) — rejects the value. Returns
 * `null` when the value is missing, malformed, non-integer, or outside the
 * documented range so callers fall back to the default silently instead of
 * crashing or spamming errors.
 */
export function parseChordWindowMs(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  if (value < MIN_CHORD_WINDOW_MS || value > MAX_CHORD_WINDOW_MS) {
    return null;
  }
  return value;
}

/**
 * Parses a persisted preferred MIDI port. The encoding is the verbatim port
 * name; an absent key or a blank value means no preference (`null`), and a
 * stored name is trimmed so stray whitespace never breaks exact port matching.
 */
export function parsePreferredPort(raw: string | undefined): string | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Parses a persisted boolean flag. The encoding is the exact lowercase string
 * `"true"` or `"false"`; anything else (missing, differently cased, padded,
 * or hand-edited junk) returns `null` so callers fall back to the default
 * silently.
 */
export function parseBooleanFlag(raw: string | undefined): boolean | null {
  if (raw === 'true') {
    return true;
  }
  if (raw === 'false') {
    return false;
  }
  return null;
}

/**
 * Parses a persisted waveform vertical-wheel mode. The encoding is the exact
 * lowercase string `"zoom"` or `"pan"`; anything else (missing, differently
 * cased, padded, or unknown) returns `null` so callers fall back to the
 * default silently.
 */
export function parseWaveformWheelMode(
  raw: string | undefined,
): WaveformWheelMode | null {
  if (raw === 'zoom' || raw === 'pan') {
    return raw;
  }
  return null;
}

/**
 * Parses a persisted default volume. The encoding is a plain decimal string
 * (`"0.82"`); anything malformed or outside the 0–1 gain range returns `null`
 * so callers fall back to the factory default silently. The strict decimal
 * shape round-trips every value `String(value)` produces for slider-stepped
 * gains while rejecting hand-edited junk (`"abc"`, `""`, `"1.5"`, `"-0.2"`).
 */
export function parseVolume01(raw: string | undefined): number | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return value <= 1 ? value : null;
}
