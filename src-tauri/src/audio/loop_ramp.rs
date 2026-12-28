use serde::{Deserialize, Serialize};

use super::stretcher::{MAX_TEMPO_RATIO, MIN_TEMPO_RATIO};
use super::transport::CheckpointMarker;
use super::waveform::AudioError;

/// Bounds and defaults kept synchronized with `shared/loop-ramp-contract.json`.
pub const MIN_LOOP_SPAN_MS: u64 = 500;
pub const MIN_LOOP_GAP_MS: u64 = 500;
pub const MAX_LOOP_GAP_MS: u64 = 5_000;
pub const DEFAULT_LOOP_GAP_MS: u64 = 1_500;
pub const MIN_LOOP_COUNT_IN_BEATS: u32 = 1;
pub const MAX_LOOP_COUNT_IN_BEATS: u32 = 16;
pub const DEFAULT_LOOP_COUNT_IN_BEATS: u32 = 4;
pub const MIN_RAMP_STEP_RATIO: f64 = 0.01;
pub const MAX_RAMP_STEP_RATIO: f64 = 0.5;
pub const DEFAULT_RAMP_STEP_RATIO: f64 = 0.05;
pub const DEFAULT_RAMP_START_RATIO: f64 = 0.7;
pub const DEFAULT_RAMP_TARGET_RATIO: f64 = 1.0;
pub const MIN_REPEATS_PER_STEP: u32 = 1;
pub const MAX_REPEATS_PER_STEP: u32 = 20;
pub const DEFAULT_REPEATS_PER_STEP: u32 = 2;
pub const DEFAULT_LOOP_COUNT_IN_BPM: f64 = 120.0;

const STEP_EPSILON: f64 = 1e-9;

/// Transition behavior when playback wraps from loop end (`B`) back to loop start (`A`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LoopRepeatMode {
    Seamless,
    Gap,
    CountIn,
}

impl LoopRepeatMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Seamless => "seamless",
            Self::Gap => "gap",
            Self::CountIn => "count_in",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "seamless" => Some(Self::Seamless),
            "gap" => Some(Self::Gap),
            "count_in" => Some(Self::CountIn),
            _ => None,
        }
    }
}

/// Behavior after the final pass at `target_ratio` finishes during Speed Ramp.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RampCompletionMode {
    HoldTempo,
    StopPlayback,
    RestartCycle,
}

impl RampCompletionMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::HoldTempo => "hold_tempo",
            Self::StopPlayback => "stop_playback",
            Self::RestartCycle => "restart_cycle",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "hold_tempo" => Some(Self::HoldTempo),
            "stop_playback" => Some(Self::StopPlayback),
            "restart_cycle" => Some(Self::RestartCycle),
            _ => None,
        }
    }
}

/// Closed source-audio millisecond span `[start_ms, end_ms]` for A–B looping.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct LoopBounds {
    pub start_ms: u64,
    pub end_ms: u64,
}

impl LoopBounds {
    /// Rejects spans shorter than `MIN_LOOP_SPAN_MS` or extending past `duration_ms`.
    pub fn validate(&self, duration_ms: u64) -> Result<(), AudioError> {
        if self.end_ms > duration_ms {
            return Err(AudioError::InvalidInput(
                "loop end must not exceed track duration",
            ));
        }
        if self.end_ms <= self.start_ms || self.end_ms - self.start_ms < MIN_LOOP_SPAN_MS {
            return Err(AudioError::InvalidInput(
                "loop span must be at least 500 ms",
            ));
        }
        Ok(())
    }

    pub fn contains_ms(&self, position_ms: u64) -> bool {
        position_ms >= self.start_ms && position_ms <= self.end_ms
    }
}

/// User-configurable A–B loop repeat settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct LoopSettings {
    pub repeat_mode: LoopRepeatMode,
    pub gap_ms: u64,
    pub count_in_beats: u32,
}

impl Default for LoopSettings {
    fn default() -> Self {
        Self {
            repeat_mode: LoopRepeatMode::Seamless,
            gap_ms: DEFAULT_LOOP_GAP_MS,
            count_in_beats: DEFAULT_LOOP_COUNT_IN_BEATS,
        }
    }
}

impl LoopSettings {
    pub fn validate(&self) -> Result<(), AudioError> {
        if !(MIN_LOOP_GAP_MS..=MAX_LOOP_GAP_MS).contains(&self.gap_ms) {
            return Err(AudioError::InvalidInput(
                "loop gap must be between 500 and 5000 ms",
            ));
        }
        if !(MIN_LOOP_COUNT_IN_BEATS..=MAX_LOOP_COUNT_IN_BEATS).contains(&self.count_in_beats) {
            return Err(AudioError::InvalidInput(
                "loop count-in beats must be between 1 and 16",
            ));
        }
        Ok(())
    }
}

/// Configuration for automatic step-wise tempo progression across loop repeats.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SpeedRampConfig {
    pub start_ratio: f64,
    pub target_ratio: f64,
    pub step_ratio: f64,
    pub repeats_per_step: u32,
    pub bump_mode: LoopRepeatMode,
    pub completion_mode: RampCompletionMode,
}

impl Default for SpeedRampConfig {
    fn default() -> Self {
        Self {
            start_ratio: DEFAULT_RAMP_START_RATIO,
            target_ratio: DEFAULT_RAMP_TARGET_RATIO,
            step_ratio: DEFAULT_RAMP_STEP_RATIO,
            repeats_per_step: DEFAULT_REPEATS_PER_STEP,
            bump_mode: LoopRepeatMode::CountIn,
            completion_mode: RampCompletionMode::HoldTempo,
        }
    }
}

impl SpeedRampConfig {
    pub fn validate(&self) -> Result<(), AudioError> {
        if !self.start_ratio.is_finite()
            || !(MIN_TEMPO_RATIO..=MAX_TEMPO_RATIO).contains(&self.start_ratio)
        {
            return Err(AudioError::InvalidInput(
                "speed ramp start ratio must be finite and between 0.3 and 1.5",
            ));
        }
        if !self.target_ratio.is_finite()
            || !(MIN_TEMPO_RATIO..=MAX_TEMPO_RATIO).contains(&self.target_ratio)
        {
            return Err(AudioError::InvalidInput(
                "speed ramp target ratio must be finite and between 0.3 and 1.5",
            ));
        }
        if self.start_ratio >= self.target_ratio {
            return Err(AudioError::InvalidInput(
                "speed ramp start ratio must be less than target ratio",
            ));
        }
        if !self.step_ratio.is_finite()
            || !(MIN_RAMP_STEP_RATIO..=MAX_RAMP_STEP_RATIO).contains(&self.step_ratio)
        {
            return Err(AudioError::InvalidInput(
                "speed ramp step ratio must be finite and between 0.01 and 0.5",
            ));
        }
        if !(MIN_REPEATS_PER_STEP..=MAX_REPEATS_PER_STEP).contains(&self.repeats_per_step) {
            return Err(AudioError::InvalidInput(
                "speed ramp repeats per step must be between 1 and 20",
            ));
        }
        Ok(())
    }

    /// Total discrete tempo steps from `start_ratio` through `target_ratio` inclusive.
    pub fn total_steps(&self) -> u32 {
        let span = self.target_ratio - self.start_ratio;
        if !span.is_finite()
            || span <= 0.0
            || !self.step_ratio.is_finite()
            || self.step_ratio <= 0.0
        {
            return 1;
        }
        let intervals = ((span - STEP_EPSILON).max(0.0) / self.step_ratio).floor() as u32 + 1;
        intervals.saturating_add(1)
    }

    pub fn total_passes(&self) -> u32 {
        self.total_steps().saturating_mul(self.repeats_per_step)
    }

    pub fn ratio_for_step(&self, step_index: u32) -> f64 {
        let total = self.total_steps();
        if step_index == 0 {
            return self.start_ratio;
        }
        if step_index + 1 >= total {
            return self.target_ratio;
        }
        (self.start_ratio + f64::from(step_index) * self.step_ratio)
            .clamp(MIN_TEMPO_RATIO, self.target_ratio)
    }
}

/// Observable A–B loop state included on `TransportSnapshot`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct LoopStateSnapshot {
    pub bounds: Option<LoopBounds>,
    pub enabled: bool,
    pub settings: LoopSettings,
}

/// Observable Speed Ramp state and progress included on `TransportSnapshot`.
/// `active_tempo_ratio` and `next_tempo_ratio` describe the configured ramp schedule at
/// `current_step_index` (step 0 when disarmed); `TransportSnapshot::tempo_ratio` reports the
/// live playback tempo and `enabled` indicates whether the ramp is currently armed.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SpeedRampSnapshot {
    pub enabled: bool,
    pub config: SpeedRampConfig,
    pub current_pass: u32,
    pub total_passes: u32,
    pub current_step_index: u32,
    pub total_steps: u32,
    pub repeats_completed_in_step: u32,
    pub active_tempo_ratio: f64,
    pub next_tempo_ratio: Option<f64>,
    pub completed: bool,
}

/// Action returned when an armed Speed Ramp crosses a loop repeat boundary.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum RampBoundaryAction {
    ContinueAt {
        tempo_ratio: f64,
        transition: LoopRepeatMode,
    },
    CompleteHold {
        tempo_ratio: f64,
    },
    CompleteStop,
    RestartCycle {
        tempo_ratio: f64,
        transition: LoopRepeatMode,
    },
}

/// Zero-allocation runtime state machine for Speed Ramp step/repeat advancement.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct SpeedRampState {
    enabled: bool,
    config: SpeedRampConfig,
    current_step_index: u32,
    repeats_completed_in_step: u32,
    completed: bool,
}

impl SpeedRampState {
    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    pub fn config(&self) -> SpeedRampConfig {
        self.config
    }

    pub fn set_config(&mut self, config: SpeedRampConfig) {
        self.config = config;
    }

    /// Arms Speed Ramp from step 0, resetting pass and completion counters.
    pub fn arm(&mut self, config: SpeedRampConfig) {
        self.config = config;
        self.enabled = true;
        self.current_step_index = 0;
        self.repeats_completed_in_step = 0;
        self.completed = false;
    }

    /// Disarms Speed Ramp and resets runtime progress while keeping `config`.
    pub fn disarm(&mut self) {
        self.enabled = false;
        self.current_step_index = 0;
        self.repeats_completed_in_step = 0;
        self.completed = false;
    }

    pub fn snapshot(&self) -> SpeedRampSnapshot {
        let total_steps = self.config.total_steps();
        let total_passes = self.config.total_passes();
        let active_tempo_ratio = self.config.ratio_for_step(self.current_step_index);
        let next_tempo_ratio = (self.current_step_index + 1 < total_steps)
            .then(|| self.config.ratio_for_step(self.current_step_index + 1));
        let current_pass = if !self.enabled {
            0
        } else if self.completed {
            total_passes
        } else {
            self.current_step_index
                .saturating_mul(self.config.repeats_per_step)
                .saturating_add(self.repeats_completed_in_step)
                .saturating_add(1)
                .min(total_passes)
        };
        SpeedRampSnapshot {
            enabled: self.enabled,
            config: self.config,
            current_pass,
            total_passes,
            current_step_index: self.current_step_index,
            total_steps,
            repeats_completed_in_step: self.repeats_completed_in_step,
            active_tempo_ratio,
            next_tempo_ratio,
            completed: self.completed,
        }
    }

    /// Advances pass/step state on hitting loop end (`B`) and returns the exact transition action.
    pub fn advance_repeat_boundary(
        &mut self,
        normal_repeat_mode: LoopRepeatMode,
    ) -> RampBoundaryAction {
        let total_steps = self.config.total_steps();
        if self.completed {
            return match self.config.completion_mode {
                RampCompletionMode::HoldTempo => RampBoundaryAction::CompleteHold {
                    tempo_ratio: self.config.target_ratio,
                },
                RampCompletionMode::StopPlayback => RampBoundaryAction::CompleteStop,
                RampCompletionMode::RestartCycle => {
                    self.current_step_index = 0;
                    self.repeats_completed_in_step = 0;
                    self.completed = false;
                    RampBoundaryAction::RestartCycle {
                        tempo_ratio: self.config.start_ratio,
                        transition: self.config.bump_mode,
                    }
                }
            };
        }

        let next_repeats = self.repeats_completed_in_step.saturating_add(1);
        if next_repeats < self.config.repeats_per_step {
            self.repeats_completed_in_step = next_repeats;
            return RampBoundaryAction::ContinueAt {
                tempo_ratio: self.config.ratio_for_step(self.current_step_index),
                transition: normal_repeat_mode,
            };
        }

        if self.current_step_index + 1 < total_steps {
            self.current_step_index += 1;
            self.repeats_completed_in_step = 0;
            return RampBoundaryAction::ContinueAt {
                tempo_ratio: self.config.ratio_for_step(self.current_step_index),
                transition: self.config.bump_mode,
            };
        }

        match self.config.completion_mode {
            RampCompletionMode::HoldTempo => {
                self.repeats_completed_in_step = self.config.repeats_per_step;
                self.completed = true;
                RampBoundaryAction::CompleteHold {
                    tempo_ratio: self.config.target_ratio,
                }
            }
            RampCompletionMode::StopPlayback => {
                self.repeats_completed_in_step = self.config.repeats_per_step;
                self.completed = true;
                RampBoundaryAction::CompleteStop
            }
            RampCompletionMode::RestartCycle => {
                self.current_step_index = 0;
                self.repeats_completed_in_step = 0;
                self.completed = false;
                RampBoundaryAction::RestartCycle {
                    tempo_ratio: self.config.start_ratio,
                    transition: self.config.bump_mode,
                }
            }
        }
    }
}

/// Auto-snaps loop bounds when arming Speed Ramp with no existing loop region:
/// uses `[current_checkpoint_ms, next_checkpoint_ms]` when a checkpoint sits at or before
/// `position_ms` with a following checkpoint at least `MIN_LOOP_SPAN_MS` later, otherwise
/// falls back to `[0, duration_ms]`.
pub fn auto_snap_loop_bounds(
    position_ms: i64,
    duration_ms: u64,
    checkpoints: &[CheckpointMarker],
) -> Result<LoopBounds, AudioError> {
    if duration_ms < MIN_LOOP_SPAN_MS {
        return Err(AudioError::InvalidInput(
            "track is too short for a loop region",
        ));
    }

    let current_start = checkpoints
        .iter()
        .filter(|cp| {
            cp.timestamp_ms <= duration_ms
                && i64::try_from(cp.timestamp_ms).unwrap_or(i64::MAX) <= position_ms
        })
        .map(|cp| cp.timestamp_ms)
        .max();

    if let Some(start_ms) = current_start {
        let next_end = checkpoints
            .iter()
            .filter(|cp| cp.timestamp_ms > start_ms && cp.timestamp_ms <= duration_ms)
            .map(|cp| cp.timestamp_ms)
            .min();
        if let Some(end_ms) = next_end
            && end_ms - start_ms >= MIN_LOOP_SPAN_MS
        {
            return Ok(LoopBounds { start_ms, end_ms });
        }
    }

    Ok(LoopBounds {
        start_ms: 0,
        end_ms: duration_ms,
    })
}

/// Resolves the loop's base BPM (before applying `tempo_ratio`): latest checkpoint override at or
/// before `loop_start_ms`, then `track_default_bpm`, then `DEFAULT_LOOP_COUNT_IN_BPM` (120 BPM).
pub fn resolve_loop_bpm(
    loop_start_ms: u64,
    track_default_bpm: Option<f64>,
    checkpoints: &[CheckpointMarker],
) -> f64 {
    let checkpoint_bpm = checkpoints
        .iter()
        .filter_map(|cp| {
            (cp.timestamp_ms <= loop_start_ms)
                .then(|| valid_bpm(cp.bpm_override).map(|bpm| (cp.timestamp_ms, bpm)))
                .flatten()
        })
        .max_by_key(|&(ts, _)| ts)
        .map(|(_, bpm)| bpm);
    checkpoint_bpm
        .or_else(|| valid_bpm(track_default_bpm))
        .unwrap_or(DEFAULT_LOOP_COUNT_IN_BPM)
}

fn valid_bpm(bpm: Option<f64>) -> Option<f64> {
    bpm.filter(|val| val.is_finite() && *val > 0.0)
}
