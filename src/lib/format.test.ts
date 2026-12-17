import { describe, expect, it } from 'vitest';
import {
  formatCodecLabel,
  formatTimecode,
  isImeConfirmKey,
  parseTimecodeMs,
} from './format';

describe('timecode formatting and IME input helpers', () => {
  it('formats positive playback and negative pre-roll durations as tenths-of-a-second timecodes', () => {
    expect(formatTimecode(0)).toBe('00:00.0');
    expect(formatTimecode(-50)).toBe('00:00.0');
    expect(formatTimecode(84_350)).toBe('01:24.3');
    expect(formatTimecode(59_999)).toBe('00:59.9');
    expect(formatTimecode(-2_000)).toBe('-00:02.0');
    expect(formatTimecode(Number.NaN)).toBe('00:00.0');
  });

  it('parses valid minute-second and second strings into milliseconds', () => {
    expect(parseTimecodeMs('1:24.3')).toBe(84_300);
    expect(parseTimecodeMs('42.5')).toBe(42_500);
    expect(parseTimecodeMs('0')).toBe(0);
  });

  it('returns null when parsing negative, out-of-range, or malformed timecode strings', () => {
    expect(parseTimecodeMs('1:60')).toBeNull();
    expect(parseTimecodeMs('-5')).toBeNull();
    expect(parseTimecodeMs('abc')).toBeNull();
    expect(parseTimecodeMs('   ')).toBeNull();
  });

  it('treats IME composition Enter keystrokes as not ready to submit', () => {
    expect(isImeConfirmKey({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(isImeConfirmKey({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(isImeConfirmKey({ isComposing: false, keyCode: 13 })).toBe(false);
  });

  it('extracts uppercase codec tags from trailing file extensions and falls back to AUDIO otherwise', () => {
    expect(formatCodecLabel('/Users/music/Alicia.flac')).toBe('FLAC');
    expect(formatCodecLabel('C:\\Audio\\take1.mp3')).toBe('MP3');
    expect(formatCodecLabel('archive.tar.gz')).toBe('GZ');
    expect(formatCodecLabel('')).toBe('AUDIO');
    expect(formatCodecLabel('untitled')).toBe('AUDIO');
    expect(formatCodecLabel('.flac')).toBe('AUDIO');
    expect(formatCodecLabel('track.')).toBe('AUDIO');
    expect(formatCodecLabel('/dir.v1/track')).toBe('AUDIO');
  });
});
