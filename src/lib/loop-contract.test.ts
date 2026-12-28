import { describe, expect, it } from 'vitest';
import type { Checkpoint } from './api';
import {
  resolveActiveCheckpointBaseBpm,
  resolveLoopBpm,
  validBpm,
} from './loop-contract';

describe('validBpm', () => {
  it.each([
    [null, null],
    [0, null],
    [-120, null],
    [Number.NaN, null],
    [Number.POSITIVE_INFINITY, null],
    [Number.NEGATIVE_INFINITY, null],
    [96.5, 96.5],
    [120, 120],
  ])('normalizes %s to %s', (input, expected) => {
    expect(validBpm(input)).toBe(expected);
  });
});

describe('resolveActiveCheckpointBaseBpm', () => {
  const checkpoints = [
    { timestamp_ms: 5_000, bpm_override: 100 },
    { timestamp_ms: 15_000, bpm_override: null },
    { timestamp_ms: 25_000, bpm_override: 140 },
    { timestamp_ms: 25_000, bpm_override: 150 },
    { timestamp_ms: 35_000, bpm_override: 0 },
    { timestamp_ms: 45_000, bpm_override: -80 },
    { timestamp_ms: 55_000, bpm_override: Number.NaN },
    { timestamp_ms: 65_000, bpm_override: Number.POSITIVE_INFINITY },
  ];

  it.each([
    ['before first checkpoint falls back to track default', 0, 112, 112],
    ['exact match on checkpoint with override', 5_000, 112, 100],
    ['between checkpoints keeps current checkpoint override', 14_999, 112, 100],
    [
      'checkpoint without override falls back to track default instead of carrying forward',
      15_000,
      112,
      112,
    ],
    [
      'equal timestamps prefer the later checkpoint in list order',
      25_000,
      112,
      150,
    ],
    ['zero override falls back to track default', 35_000, 112, 112],
    ['negative override falls back to track default', 45_000, 112, 112],
    ['NaN override falls back to track default', 55_000, 112, 112],
    ['Infinity override falls back to track default', 65_000, 112, 112],
    [
      'returns null when neither checkpoint nor track has valid BPM',
      15_000,
      null,
      null,
    ],
    ['returns null when track default is invalid', 0, 0, null],
  ])('%s', (_label, positionMs, trackDefaultBpm, expected) => {
    expect(
      resolveActiveCheckpointBaseBpm(positionMs, trackDefaultBpm, checkpoints),
    ).toBe(expected);
  });
});

describe('resolveLoopBpm vs resolveActiveCheckpointBaseBpm', () => {
  const checkpoints: Checkpoint[] = [
    {
      id: 'c1',
      track_id: 't1',
      name: 'Intro',
      timestamp_ms: 5_000,
      bpm_override: 100,
      count_in_beats: 0,
      cue_during_playback: false,
      sort_order: 0,
    },
    {
      id: 'c2',
      track_id: 't1',
      name: 'Verse',
      timestamp_ms: 15_000,
      bpm_override: null,
      count_in_beats: 0,
      cue_during_playback: false,
      sort_order: 1,
    },
  ];

  it('carries forward the last override and falls back to 120 in resolveLoopBpm while resolveActiveCheckpointBaseBpm stays per-checkpoint and falls back to null', () => {
    expect(resolveLoopBpm(15_000, 112, checkpoints)).toBe(100);
    expect(resolveActiveCheckpointBaseBpm(15_000, 112, checkpoints)).toBe(112);

    expect(resolveLoopBpm(0, null, checkpoints)).toBe(120);
    expect(resolveActiveCheckpointBaseBpm(0, null, checkpoints)).toBeNull();
  });
});
