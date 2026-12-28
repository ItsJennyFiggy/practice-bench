use serde::{Deserialize, Serialize};

const MAX_SCHEDULE_SPAN_MS: f64 = 1_000_000_000_000.0;
const MAX_COUNT_IN_BEATS: u32 = 64;

/// Track marker metadata consumed by transport navigation and cue schedulers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CheckpointMarker {
    pub id: String,
    pub timestamp_ms: u64,
    pub bpm_override: Option<f64>,
    pub count_in_beats: u32,
    pub cue_during_playback: bool,
}

/// Deterministic metronome click offset (`timestamp_ms` may be negative for pre-`0:00` pre-roll).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScheduledClick {
    pub timestamp_ms: i64,
    pub accent: bool,
}

/// Resolves effective tempo: finite positive `checkpoint.bpm_override`, then valid `track_default_bpm`.
pub fn resolve_checkpoint_bpm(
    track_default_bpm: Option<f64>,
    checkpoint: &CheckpointMarker,
) -> Option<f64> {
    valid_bpm(checkpoint.bpm_override).or_else(|| valid_bpm(track_default_bpm))
}

/// Schedules jump count-in clicks ending right before `checkpoint.timestamp_ms` (allowing `< 0` pre-roll).
pub fn compute_jump_count_in(
    track_default_bpm: Option<f64>,
    checkpoint: &CheckpointMarker,
) -> Vec<ScheduledClick> {
    let Some(bpm) = resolve_checkpoint_bpm(track_default_bpm, checkpoint) else {
        return Vec::new();
    };
    let target_ms = i64::try_from(checkpoint.timestamp_ms).unwrap_or(i64::MAX);
    schedule_pre_clicks(target_ms, checkpoint.count_in_beats, bpm)
        .map_or_else(Vec::new, |(_, clicks)| clicks)
}

/// Schedules opt-in playback cues ahead of checkpoints only when the gap from the prior boundary fits them.
pub fn compute_playback_cues(
    track_default_bpm: Option<f64>,
    checkpoints: &[CheckpointMarker],
) -> Vec<ScheduledClick> {
    let mut sorted = checkpoints.to_vec();
    sorted.sort_by_key(|cp| cp.timestamp_ms);

    let mut cues = Vec::new();
    for (idx, cp) in sorted.iter().enumerate() {
        if !cp.cue_during_playback || cp.count_in_beats == 0 {
            continue;
        }
        let Some(bpm) = resolve_checkpoint_bpm(track_default_bpm, cp) else {
            continue;
        };
        let target_ms = i64::try_from(cp.timestamp_ms).unwrap_or(i64::MAX);
        let prev_boundary_ms = if idx == 0 {
            0
        } else {
            i64::try_from(sorted[idx - 1].timestamp_ms).unwrap_or(i64::MAX)
        };
        if let Some((cue_start_ms, clicks)) = schedule_pre_clicks(target_ms, cp.count_in_beats, bpm)
            && cue_start_ms >= prev_boundary_ms
        {
            cues.extend(clicks);
        }
    }
    cues
}

/// Pure transport state machine for checkpoint jumping, restart/previous/next navigation, and seeking.
#[derive(Debug, Clone)]
pub struct TransportController {
    track_duration_ms: u64,
    track_default_bpm: Option<f64>,
    checkpoints: Vec<CheckpointMarker>,
    position_ms: i64,
    active_count_in: Vec<ScheduledClick>,
    pending_checkpoint_ms: Option<u64>,
}

impl TransportController {
    pub fn new(
        track_duration_ms: u64,
        track_default_bpm: Option<f64>,
        mut checkpoints: Vec<CheckpointMarker>,
    ) -> Self {
        checkpoints.sort_by_key(|cp| cp.timestamp_ms);
        Self {
            track_duration_ms,
            track_default_bpm,
            checkpoints,
            position_ms: 0,
            active_count_in: Vec::new(),
            pending_checkpoint_ms: None,
        }
    }

    pub fn position_ms(&self) -> i64 {
        self.position_ms
    }

    pub fn active_count_in(&self) -> &[ScheduledClick] {
        &self.active_count_in
    }

    pub fn checkpoints(&self) -> &[CheckpointMarker] {
        &self.checkpoints
    }

    pub fn track_default_bpm(&self) -> Option<f64> {
        self.track_default_bpm
    }

    /// Seeks cleanly within track bounds and clears any pending pre-roll count-in state.
    pub fn seek_ms(&mut self, position_ms: u64) {
        let clamped = position_ms.min(self.track_duration_ms);
        self.position_ms = i64::try_from(clamped).unwrap_or(i64::MAX);
        self.active_count_in.clear();
        self.pending_checkpoint_ms = None;
    }

    /// Advances transport position from the live audio clock, clearing count-in once the target is reached.
    pub fn sync_playhead_ms(&mut self, position_ms: i64) {
        self.position_ms = position_ms;
        if let Some(target_ms) = self.pending_checkpoint_ms
            && position_ms >= i64::try_from(target_ms).unwrap_or(i64::MAX)
        {
            self.pending_checkpoint_ms = None;
            self.active_count_in.clear();
        }
    }

    /// Jumps to a checkpoint by ID, positioning at its first count-in beat if configured.
    pub fn jump_to_checkpoint(&mut self, id: &str) -> Option<i64> {
        let index = self.checkpoints.iter().position(|cp| cp.id == id)?;
        Some(self.activate_checkpoint(index))
    }

    /// Restarts the active checkpoint (`<= effective_position`), or rewinds to `0ms` before the first.
    pub fn restart_checkpoint(&mut self) -> i64 {
        let pos = self.effective_position_ms();
        match self.current_checkpoint_index(pos) {
            Some(index) => self.activate_checkpoint(index),
            None => self.rewind_to_zero(),
        }
    }

    /// Jumps to the checkpoint strictly earlier than the active checkpoint, or rewinds to `0ms`.
    pub fn previous_checkpoint(&mut self) -> i64 {
        let pos = self.effective_position_ms();
        let Some(current_idx) = self.current_checkpoint_index(pos) else {
            return self.rewind_to_zero();
        };
        let current_ts = self.checkpoints[current_idx].timestamp_ms;
        match self.checkpoints[..current_idx]
            .iter()
            .rposition(|cp| cp.timestamp_ms < current_ts)
        {
            Some(prev_idx) => self.activate_checkpoint(prev_idx),
            None => self.rewind_to_zero(),
        }
    }

    /// Jumps to the next checkpoint strictly after `effective_position`, or returns `None` as a no-op.
    pub fn next_checkpoint(&mut self) -> Option<i64> {
        let pos = self.effective_position_ms();
        let next_idx = self
            .checkpoints
            .iter()
            .position(|cp| i64::try_from(cp.timestamp_ms).unwrap_or(i64::MAX) > pos)?;
        Some(self.activate_checkpoint(next_idx))
    }

    fn activate_checkpoint(&mut self, index: usize) -> i64 {
        let cp = &self.checkpoints[index];
        let target_ms = i64::try_from(cp.timestamp_ms).unwrap_or(i64::MAX);
        let clicks = compute_jump_count_in(self.track_default_bpm, cp);
        let landing_ms = clicks.first().map_or(target_ms, |first| first.timestamp_ms);
        self.position_ms = landing_ms;
        self.pending_checkpoint_ms = (!clicks.is_empty()).then_some(cp.timestamp_ms);
        self.active_count_in = clicks;
        landing_ms
    }

    fn rewind_to_zero(&mut self) -> i64 {
        self.position_ms = 0;
        self.active_count_in.clear();
        self.pending_checkpoint_ms = None;
        0
    }

    // Use target checkpoint timestamp during pre-roll so mid-count-in nav resolves against target.
    pub(crate) fn effective_position_ms(&self) -> i64 {
        self.pending_checkpoint_ms
            .map_or(self.position_ms, |ts| i64::try_from(ts).unwrap_or(i64::MAX))
    }

    fn current_checkpoint_index(&self, pos_ms: i64) -> Option<usize> {
        self.checkpoints
            .iter()
            .rposition(|cp| i64::try_from(cp.timestamp_ms).unwrap_or(i64::MAX) <= pos_ms)
    }
}

fn valid_bpm(bpm: Option<f64>) -> Option<f64> {
    bpm.filter(|val| val.is_finite() && *val > 0.0)
}

fn schedule_pre_clicks(
    target_ms: i64,
    count_in_beats: u32,
    bpm: f64,
) -> Option<(i64, Vec<ScheduledClick>)> {
    if count_in_beats == 0 || count_in_beats > MAX_COUNT_IN_BEATS || !bpm.is_finite() || bpm <= 0.0
    {
        return None;
    }
    let beat_ms = 60_000.0 / bpm;
    let total_f64 = f64::from(count_in_beats) * beat_ms;
    if !total_f64.is_finite() || total_f64 > MAX_SCHEDULE_SPAN_MS {
        return None;
    }

    let total_ms = total_f64.round() as i64;
    let start_ms = target_ms.saturating_sub(total_ms);
    let clicks = (0..count_in_beats)
        .map(|beat| ScheduledClick {
            timestamp_ms: start_ms.saturating_add((f64::from(beat) * beat_ms).round() as i64),
            accent: beat == 0,
        })
        .collect();
    Some((start_ms, clicks))
}
