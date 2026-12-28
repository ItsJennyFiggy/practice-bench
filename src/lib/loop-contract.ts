import contract from '../../shared/loop-ramp-contract.json';
import dspContract from '../../shared/playback-dsp-contract.json';
import type {
  Checkpoint,
  LoopBounds,
  LoopRepeatMode,
  LoopSettings,
  RampCompletionMode,
  SpeedRampConfig,
  SpeedRampSnapshot,
  Track,
} from './api';
import { clampNumeric, formatTimecode } from './format';

export const MIN_LOOP_SPAN_MS: number = contract.minLoopSpanMs;
export const MIN_LOOP_GAP_MS: number = contract.minGapMs;
export const MAX_LOOP_GAP_MS: number = contract.maxGapMs;
export const DEFAULT_LOOP_GAP_MS: number = contract.defaultGapMs;
export const MIN_LOOP_COUNT_IN_BEATS: number = contract.minCountInBeats;
export const MAX_LOOP_COUNT_IN_BEATS: number = contract.maxCountInBeats;
export const DEFAULT_LOOP_COUNT_IN_BEATS: number = contract.defaultCountInBeats;
export const DEFAULT_LOOP_REPEAT_MODE: LoopRepeatMode =
  contract.defaultLoopRepeatMode as LoopRepeatMode;

export const MIN_RAMP_START_RATIO: number = dspContract.minTempoRatio;
export const MAX_RAMP_TARGET_RATIO: number = dspContract.maxTempoRatio;
export const MIN_RAMP_STEP_RATIO: number = contract.minRampStepRatio;
export const MAX_RAMP_STEP_RATIO: number = contract.maxRampStepRatio;
export const DEFAULT_RAMP_STEP_RATIO: number = contract.defaultRampStepRatio;
export const DEFAULT_RAMP_START_RATIO: number = contract.defaultRampStartRatio;
export const DEFAULT_RAMP_TARGET_RATIO: number =
  contract.defaultRampTargetRatio;
export const MIN_RAMP_START_PERCENT = Math.round(MIN_RAMP_START_RATIO * 100);
export const MAX_RAMP_TARGET_PERCENT = Math.round(MAX_RAMP_TARGET_RATIO * 100);
export const MAX_RAMP_START_PERCENT = MAX_RAMP_TARGET_PERCENT - 1;
export const MIN_RAMP_TARGET_PERCENT = MIN_RAMP_START_PERCENT + 1;
export const MIN_RAMP_STEP_PERCENT = Math.round(MIN_RAMP_STEP_RATIO * 100);
export const MAX_RAMP_STEP_PERCENT = Math.round(MAX_RAMP_STEP_RATIO * 100);
export const MIN_REPEATS_PER_STEP: number = contract.minRepeatsPerStep;
export const MAX_REPEATS_PER_STEP: number = contract.maxRepeatsPerStep;
export const DEFAULT_REPEATS_PER_STEP: number = contract.defaultRepeatsPerStep;
export const DEFAULT_RAMP_BUMP_MODE: LoopRepeatMode =
  contract.defaultRampBumpMode as LoopRepeatMode;
export const DEFAULT_RAMP_COMPLETION_MODE: RampCompletionMode =
  contract.defaultCompletionMode as RampCompletionMode;

const STEP_EPSILON = 1e-9;

export const DEFAULT_LOOP_SETTINGS: Readonly<LoopSettings> = {
  repeat_mode: DEFAULT_LOOP_REPEAT_MODE,
  gap_ms: DEFAULT_LOOP_GAP_MS,
  count_in_beats: DEFAULT_LOOP_COUNT_IN_BEATS,
};

export const DEFAULT_SPEED_RAMP_CONFIG: Readonly<SpeedRampConfig> = {
  start_ratio: DEFAULT_RAMP_START_RATIO,
  target_ratio: DEFAULT_RAMP_TARGET_RATIO,
  step_ratio: DEFAULT_RAMP_STEP_RATIO,
  repeats_per_step: DEFAULT_REPEATS_PER_STEP,
  bump_mode: DEFAULT_RAMP_BUMP_MODE,
  completion_mode: DEFAULT_RAMP_COMPLETION_MODE,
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
 * Mirrors Rust `auto_snap_loop_bounds`: prefers `[current_checkpoint_ms, next_checkpoint_ms]`
 * when a checkpoint sits at or before `positionMs` with a following checkpoint at least
 * `MIN_LOOP_SPAN_MS` later, otherwise falls back to `[0, durationMs]`. Returns `null` when
 * the track is shorter than `MIN_LOOP_SPAN_MS`.
 */
export function autoSnapLoopBounds(
  positionMs: number,
  durationMs: number,
  checkpoints: readonly Pick<Checkpoint, 'timestamp_ms'>[],
): LoopBounds | null {
  if (!Number.isFinite(durationMs) || durationMs < MIN_LOOP_SPAN_MS) {
    return null;
  }
  let currentStart: number | null = null;
  for (const cp of checkpoints) {
    if (
      cp.timestamp_ms <= durationMs &&
      cp.timestamp_ms <= positionMs &&
      (currentStart === null || cp.timestamp_ms > currentStart)
    ) {
      currentStart = cp.timestamp_ms;
    }
  }
  if (currentStart !== null) {
    let nextEnd: number | null = null;
    for (const cp of checkpoints) {
      if (
        cp.timestamp_ms > currentStart &&
        cp.timestamp_ms <= durationMs &&
        (nextEnd === null || cp.timestamp_ms < nextEnd)
      ) {
        nextEnd = cp.timestamp_ms;
      }
    }
    if (nextEnd !== null && nextEnd - currentStart >= MIN_LOOP_SPAN_MS) {
      return { start_ms: currentStart, end_ms: nextEnd };
    }
  }
  return { start_ms: 0, end_ms: durationMs };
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
 * Returns `value` when it is a finite positive BPM, otherwise `null`.
 */
export function validBpm(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Resolves the transport bar's base BPM for the current playhead position:
 * finds the latest checkpoint at or before `positionMs` and uses that
 * checkpoint's own `bpm_override` if valid, otherwise falls back to the
 * track's `default_bpm` (never carrying an earlier checkpoint's override
 * across a checkpoint without one).
 */
export function resolveActiveCheckpointBaseBpm(
  positionMs: number,
  trackDefaultBpm: number | null,
  checkpoints: readonly Pick<Checkpoint, 'timestamp_ms' | 'bpm_override'>[],
): number | null {
  let latest: Pick<Checkpoint, 'timestamp_ms' | 'bpm_override'> | null = null;
  for (const cp of checkpoints) {
    if (
      cp.timestamp_ms <= positionMs &&
      (latest === null || cp.timestamp_ms >= latest.timestamp_ms)
    ) {
      latest = cp;
    }
  }
  const checkpointBpm = latest ? validBpm(latest.bpm_override) : null;
  return checkpointBpm ?? validBpm(trackDefaultBpm);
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
    const candidateBpm = validBpm(cp.bpm_override);
    if (
      cp.timestamp_ms <= loopStartMs &&
      cp.timestamp_ms >= checkpointMs &&
      candidateBpm !== null
    ) {
      checkpointMs = cp.timestamp_ms;
      checkpointBpm = candidateBpm;
    }
  }
  if (checkpointBpm !== null) {
    return checkpointBpm;
  }
  return validBpm(trackDefaultBpm) ?? 120;
}

function roundRatioPercent(ratio: number): number {
  return Math.round(ratio * 100) / 100;
}

/**
 * Clamps a Speed Ramp configuration into the valid domain enforced by Rust:
 * start and target stay inside [0.3, 1.5] with start < target, step inside
 * [0.01, 0.5], and repeats per step inside [1, 20].
 */
export function clampSpeedRampConfig(config: SpeedRampConfig): SpeedRampConfig {
  let startPct = Math.round(
    clampNumeric(
      config.start_ratio * 100,
      MIN_RAMP_START_PERCENT,
      MAX_RAMP_START_PERCENT,
    ),
  );
  let targetPct = Math.round(
    clampNumeric(
      config.target_ratio * 100,
      MIN_RAMP_TARGET_PERCENT,
      MAX_RAMP_TARGET_PERCENT,
    ),
  );
  if (startPct >= targetPct) {
    if (targetPct < MAX_RAMP_TARGET_PERCENT) {
      targetPct = startPct + 1;
    } else {
      startPct = targetPct - 1;
    }
  }
  const stepPct = Math.round(
    clampNumeric(
      config.step_ratio * 100,
      MIN_RAMP_STEP_PERCENT,
      MAX_RAMP_STEP_PERCENT,
    ),
  );
  const repeatsPerStep = Math.round(
    clampNumeric(
      config.repeats_per_step,
      MIN_REPEATS_PER_STEP,
      MAX_REPEATS_PER_STEP,
    ),
  );
  return {
    start_ratio: roundRatioPercent(startPct / 100),
    target_ratio: roundRatioPercent(targetPct / 100),
    step_ratio: roundRatioPercent(stepPct / 100),
    repeats_per_step: repeatsPerStep,
    bump_mode: config.bump_mode,
    completion_mode: config.completion_mode,
  };
}

export function isDefaultSpeedRampConfig(config: SpeedRampConfig): boolean {
  return (
    Math.round(config.start_ratio * 100) ===
      Math.round(DEFAULT_SPEED_RAMP_CONFIG.start_ratio * 100) &&
    Math.round(config.target_ratio * 100) ===
      Math.round(DEFAULT_SPEED_RAMP_CONFIG.target_ratio * 100) &&
    Math.round(config.step_ratio * 100) ===
      Math.round(DEFAULT_SPEED_RAMP_CONFIG.step_ratio * 100) &&
    config.repeats_per_step === DEFAULT_SPEED_RAMP_CONFIG.repeats_per_step &&
    config.bump_mode === DEFAULT_SPEED_RAMP_CONFIG.bump_mode &&
    config.completion_mode === DEFAULT_SPEED_RAMP_CONFIG.completion_mode
  );
}

/**
 * Reads a track's persisted Speed Ramp configuration, falling back to
 * contract defaults for any field stored as null.
 */
export function resolveTrackSpeedRampConfig(
  track: Pick<
    Track,
    | 'ramp_start_ratio'
    | 'ramp_target_ratio'
    | 'ramp_step_ratio'
    | 'ramp_repeats_per_step'
    | 'ramp_bump_mode'
    | 'ramp_completion_mode'
  > | null,
): SpeedRampConfig {
  if (!track) {
    return { ...DEFAULT_SPEED_RAMP_CONFIG };
  }
  return clampSpeedRampConfig({
    start_ratio: track.ramp_start_ratio ?? DEFAULT_RAMP_START_RATIO,
    target_ratio: track.ramp_target_ratio ?? DEFAULT_RAMP_TARGET_RATIO,
    step_ratio: track.ramp_step_ratio ?? DEFAULT_RAMP_STEP_RATIO,
    repeats_per_step: track.ramp_repeats_per_step ?? DEFAULT_REPEATS_PER_STEP,
    bump_mode: track.ramp_bump_mode ?? DEFAULT_RAMP_BUMP_MODE,
    completion_mode: track.ramp_completion_mode ?? DEFAULT_RAMP_COMPLETION_MODE,
  });
}

/**
 * Mirrors Rust `SpeedRampConfig::{total_steps, total_passes, ratio_for_step}`
 * for browser-only previews and default snapshots.
 */
export function computeSpeedRampTotals(config: SpeedRampConfig): {
  total_steps: number;
  total_passes: number;
  ratioForStep: (stepIndex: number) => number;
} {
  const span = config.target_ratio - config.start_ratio;
  const total_steps =
    !Number.isFinite(span) ||
    span <= 0 ||
    !Number.isFinite(config.step_ratio) ||
    config.step_ratio <= 0
      ? 1
      : Math.floor(Math.max(0, span - STEP_EPSILON) / config.step_ratio) + 2;
  const total_passes = total_steps * config.repeats_per_step;
  const ratioForStep = (stepIndex: number): number => {
    if (stepIndex <= 0) {
      return config.start_ratio;
    }
    if (stepIndex + 1 >= total_steps) {
      return config.target_ratio;
    }
    return roundRatioPercent(
      Math.min(
        config.target_ratio,
        Math.max(
          MIN_RAMP_START_RATIO,
          config.start_ratio + stepIndex * config.step_ratio,
        ),
      ),
    );
  };
  return { total_steps, total_passes, ratioForStep };
}

export function buildSpeedRampSnapshot(
  config: SpeedRampConfig,
  options: {
    enabled?: boolean;
    currentStepIndex?: number;
    repeatsCompletedInStep?: number;
    completed?: boolean;
  } = {},
): SpeedRampSnapshot {
  const enabled = options.enabled ?? false;
  const completed = options.completed ?? false;
  const { total_steps, total_passes, ratioForStep } =
    computeSpeedRampTotals(config);
  const current_step_index = Math.max(
    0,
    Math.min(total_steps - 1, options.currentStepIndex ?? 0),
  );
  const repeats_completed_in_step = Math.max(
    0,
    Math.min(config.repeats_per_step - 1, options.repeatsCompletedInStep ?? 0),
  );
  const current_pass = !enabled
    ? 0
    : completed
      ? total_passes
      : Math.min(
          total_passes,
          current_step_index * config.repeats_per_step +
            repeats_completed_in_step +
            1,
        );
  return {
    enabled,
    config,
    current_pass,
    total_passes,
    current_step_index,
    total_steps,
    repeats_completed_in_step,
    active_tempo_ratio: ratioForStep(current_step_index),
    next_tempo_ratio:
      current_step_index + 1 < total_steps
        ? ratioForStep(current_step_index + 1)
        : null,
    completed,
  };
}

export const DEFAULT_SPEED_RAMP_SNAPSHOT: Readonly<SpeedRampSnapshot> =
  buildSpeedRampSnapshot(DEFAULT_SPEED_RAMP_CONFIG);

/**
 * Formats the bottom status bar loop readout using the shared `MM:SS.d`
 * timecode format: `Loop 00:18.4 (00:34.2 – 00:52.6)`.
 */
export function formatLoopStatusReadout(bounds: LoopBounds): string {
  const durationMs = Math.max(0, bounds.end_ms - bounds.start_ms);
  return `Loop ${formatTimecode(durationMs)} (${formatTimecode(bounds.start_ms)} – ${formatTimecode(bounds.end_ms)})`;
}
