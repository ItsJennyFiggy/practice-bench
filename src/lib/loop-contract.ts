import contract from '../../shared/loop-ramp-contract.json';
import type {
  Checkpoint,
  LoopBounds,
  LoopRepeatMode,
  LoopSettings,
  Track,
} from './api';
import { clampNumeric } from './format';

export const MIN_LOOP_SPAN_MS: number = contract.minLoopSpanMs;
export const MIN_LOOP_GAP_MS: number = contract.minGapMs;
export const MAX_LOOP_GAP_MS: number = contract.maxGapMs;
export const DEFAULT_LOOP_GAP_MS: number = contract.defaultGapMs;
export const MIN_LOOP_COUNT_IN_BEATS: number = contract.minCountInBeats;
export const MAX_LOOP_COUNT_IN_BEATS: number = contract.maxCountInBeats;
export const DEFAULT_LOOP_COUNT_IN_BEATS: number = contract.defaultCountInBeats;
export const DEFAULT_LOOP_REPEAT_MODE: LoopRepeatMode =
  contract.defaultLoopRepeatMode as LoopRepeatMode;

export const DEFAULT_LOOP_SETTINGS: Readonly<LoopSettings> = {
  repeat_mode: DEFAULT_LOOP_REPEAT_MODE,
  gap_ms: DEFAULT_LOOP_GAP_MS,
  count_in_beats: DEFAULT_LOOP_COUNT_IN_BEATS,
};

export function clampLoopSettings(settings: LoopSettings): LoopSettings {
  return {
    repeat_mode: settings.repeat_mode,
    gap_ms: Math.round(
      clampNumeric(settings.gap_ms, MIN_LOOP_GAP_MS, MAX_LOOP_GAP_MS),
    ),
    count_in_beats: Math.round(
      clampNumeric(
        settings.count_in_beats,
        MIN_LOOP_COUNT_IN_BEATS,
        MAX_LOOP_COUNT_IN_BEATS,
      ),
    ),
  };
}

export function isDefaultLoopSettings(settings: LoopSettings): boolean {
  return (
    settings.repeat_mode === DEFAULT_LOOP_SETTINGS.repeat_mode &&
    settings.gap_ms === DEFAULT_LOOP_SETTINGS.gap_ms &&
    settings.count_in_beats === DEFAULT_LOOP_SETTINGS.count_in_beats
  );
}

/**
 * Reads a track's persisted loop settings, falling back to contract defaults
 * for any field stored as null (the per-track "no override" representation).
 */
export function resolveTrackLoopSettings(
  track: Pick<
    Track,
    'loop_repeat_mode' | 'loop_gap_ms' | 'loop_count_in_beats'
  > | null,
): LoopSettings {
  if (!track) {
    return { ...DEFAULT_LOOP_SETTINGS };
  }
  return {
    repeat_mode: track.loop_repeat_mode ?? DEFAULT_LOOP_REPEAT_MODE,
    gap_ms: track.loop_gap_ms ?? DEFAULT_LOOP_GAP_MS,
    count_in_beats: track.loop_count_in_beats ?? DEFAULT_LOOP_COUNT_IN_BEATS,
  };
}

export function resolveTrackLoopBounds(
  track: Pick<Track, 'loop_start_ms' | 'loop_end_ms'> | null,
): LoopBounds | null {
  if (!track || track.loop_start_ms === null || track.loop_end_ms === null) {
    return null;
  }
  return { start_ms: track.loop_start_ms, end_ms: track.loop_end_ms };
}

/**
 * Clamps candidate loop bounds into the valid domain: both ends inside
 * [0, durationMs], ordered, and at least MIN_LOOP_SPAN_MS apart. Returns null
 * when no valid span exists (for example a track shorter than the minimum).
 */
export function clampLoopBounds(
  startMs: number,
  endMs: number,
  durationMs: number,
): LoopBounds | null {
  if (!Number.isFinite(durationMs) || durationMs < MIN_LOOP_SPAN_MS) {
    return null;
  }
  const start = Math.round(clampNumeric(startMs, 0, durationMs));
  const end = Math.round(clampNumeric(endMs, 0, durationMs));
  const [lo, hi] = start <= end ? [start, end] : [end, start];
  if (hi - lo < MIN_LOOP_SPAN_MS) {
    return null;
  }
  return { start_ms: lo, end_ms: hi };
}

/**
 * Mirrors the Rust `resolve_loop_bpm`: the latest checkpoint BPM override at
 * or before the loop start, then the track default BPM, then 120 BPM.
 */
export function resolveLoopBpm(
  loopStartMs: number,
  trackDefaultBpm: number | null,
  checkpoints: readonly Checkpoint[],
): number {
  let checkpointBpm: number | null = null;
  let checkpointMs = -1;
  for (const cp of checkpoints) {
    if (
      cp.timestamp_ms <= loopStartMs &&
      cp.timestamp_ms >= checkpointMs &&
      cp.bpm_override !== null &&
      Number.isFinite(cp.bpm_override) &&
      cp.bpm_override > 0
    ) {
      checkpointMs = cp.timestamp_ms;
      checkpointBpm = cp.bpm_override;
    }
  }
  if (checkpointBpm !== null) {
    return checkpointBpm;
  }
  return trackDefaultBpm !== null &&
    Number.isFinite(trackDefaultBpm) &&
    trackDefaultBpm > 0
    ? trackDefaultBpm
    : 120;
}
