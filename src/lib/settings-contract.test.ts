import { describe, expect, it } from 'vitest';
import chordWindowContract from '../../shared/chord-window-contract.json';
import {
  DEFAULT_CHORD_WINDOW_MS,
  MAX_CHORD_WINDOW_MS,
  MIN_CHORD_WINDOW_MS,
  parseChordWindowMs,
  parseVolume01,
} from './settings-contract';

describe('chord-window contract', () => {
  it('matches the shared chord-window contract the Rust matcher tests enforce', () => {
    expect(MIN_CHORD_WINDOW_MS).toBe(chordWindowContract.minChordWindowMs);
    expect(MAX_CHORD_WINDOW_MS).toBe(chordWindowContract.maxChordWindowMs);
    expect(DEFAULT_CHORD_WINDOW_MS).toBe(
      chordWindowContract.defaultChordWindowMs,
    );
  });
});

describe('parseChordWindowMs', () => {
  it('rejects a whitespace-padded value instead of trimming it', () => {
    expect(parseChordWindowMs(' 80 ')).toBeNull();

    // Positive control: the same parser accepts the unpadded value, so the
    // rejection above is strict matching rather than a dead parser.
    expect(parseChordWindowMs('80')).toBe(80);
  });
});

describe('parseVolume01', () => {
  it.each([
    { raw: undefined, expected: null },
    { raw: '', expected: null },
    { raw: '   ', expected: null },
    { raw: 'abc', expected: null },
    { raw: '0.5.2', expected: null },
    { raw: '-0.2', expected: null },
    { raw: '1.5', expected: null },
    { raw: '2', expected: null },
    { raw: '0x1', expected: null },
    { raw: '1e-1', expected: null },
    { raw: '0', expected: 0 },
    { raw: '1', expected: 1 },
    { raw: '0.82', expected: 0.82 },
    { raw: '0.65', expected: 0.65 },
    { raw: '0.30000000000000004', expected: 0.30000000000000004 },
    { raw: ' 0.5 ', expected: 0.5 },
  ])('parses $raw as $expected', ({ raw, expected }) => {
    expect(parseVolume01(raw)).toBe(expected);
  });

  it('round-trips every slider-stepped gain through String(value)', () => {
    for (let step = 0; step <= 100; step += 1) {
      const value = step / 100;
      expect(parseVolume01(String(value))).toBe(value);
    }
  });
});
