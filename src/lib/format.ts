/**
 * Neutral default label assigned to newly created checkpoints; UI lists and
 * waveform flags display the 1-based positional index alongside the name.
 */
export const DEFAULT_CHECKPOINT_NAME = 'Checkpoint';

/**
 * Clamps `value` to `[min, max]`, falling back to `min` when non-finite.
 */
export function clampNumeric(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

/**
 * Formats milliseconds as `[ - ]MM:SS.d` using floored tenths so seconds never round to `60.0`.
 */
export function formatTimecode(ms: number): string {
  if (!Number.isFinite(ms)) {
    return '00:00.0';
  }
  const totalTenths = Math.floor(Math.abs(ms) / 100);
  const sign = ms < 0 && totalTenths > 0 ? '-' : '';
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  return `${sign}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

/**
 * Parses `MM:SS(.d)?` or `SS(.d)?` timecode strings into non-negative milliseconds.
 */
export function parseTimecodeMs(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const mmss = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(trimmed);
  if (mmss) {
    const minutes = Number(mmss[1]);
    const seconds = Number(mmss[2]);
    if (
      !Number.isFinite(minutes) ||
      !Number.isFinite(seconds) ||
      seconds >= 60
    ) {
      return null;
    }
    return Math.round((minutes * 60 + seconds) * 1000);
  }
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const seconds = Number(trimmed);
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/**
 * Guards custom `Enter` key handlers against premature submission during IME composition,
 * including WKWebView/Safari's out-of-order `compositionend` (`keyCode === 229`) quirk.
 */
export function isImeConfirmKey(
  event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>,
): boolean {
  return event.isComposing || event.keyCode === 229;
}

/**
 * Extracts a short uppercase codec label (e.g., `FLAC`, `MP3`) from an audio file path.
 */
export function formatCodecLabel(filePath: string): string {
  const leaf = filePath.split(/[/\\]/).pop() ?? '';
  const dot = leaf.lastIndexOf('.');
  if (dot <= 0 || dot === leaf.length - 1) {
    return 'AUDIO';
  }
  return leaf.slice(dot + 1).toUpperCase();
}
