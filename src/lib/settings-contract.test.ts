import { describe, expect, it } from 'vitest';
import chordWindowContract from '../../shared/chord-window-contract.json';
import {
  DEFAULT_CHORD_WINDOW_MS,
  MAX_CHORD_WINDOW_MS,
  MIN_CHORD_WINDOW_MS,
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
