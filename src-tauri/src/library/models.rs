use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::audio::{LoopRepeatMode, RampCompletionMode};

/// Errors returned by library persistence and file inspection operations.
#[derive(Debug, Error)]
pub enum LibraryError {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("filesystem error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid input: {0}")]
    InvalidInput(&'static str),
    #[error("{entity} not found: {id}")]
    NotFound { entity: &'static str, id: String },
    #[error("invalid library export: {0}")]
    InvalidExport(String),
    #[error("cannot remove final track {track_id} from song {song_id} without confirmation")]
    LastTrackGuard { song_id: String, track_id: String },
    #[error("fingerprint mismatch for track {track_id}: expected {expected}, got {actual}")]
    FingerprintMismatch {
        track_id: String,
        expected: String,
        actual: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Song {
    pub id: String,
    pub title: String,
    pub active_track_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub song_id: String,
    pub label: String,
    pub file_path: String,
    pub file_size: u64,
    pub fingerprint: String,
    pub default_bpm: Option<f64>,
    pub volume_override: Option<f64>,
    pub tempo_ratio: Option<f64>,
    pub pitch_semitones: Option<i32>,
    pub fine_tune_cents: Option<i32>,
    pub loop_start_ms: Option<u64>,
    pub loop_end_ms: Option<u64>,
    pub loop_repeat_mode: Option<LoopRepeatMode>,
    pub loop_gap_ms: Option<u64>,
    pub loop_count_in_beats: Option<u32>,
    pub ramp_start_ratio: Option<f64>,
    pub ramp_target_ratio: Option<f64>,
    pub ramp_step_ratio: Option<f64>,
    pub ramp_repeats_per_step: Option<u32>,
    pub ramp_bump_mode: Option<LoopRepeatMode>,
    pub ramp_completion_mode: Option<RampCompletionMode>,
    pub sort_order: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileFingerprint {
    pub file_size: u64,
    pub hash: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Checkpoint {
    pub id: String,
    pub track_id: String,
    pub name: String,
    pub timestamp_ms: u64,
    pub bpm_override: Option<f64>,
    pub count_in_beats: u32,
    pub cue_during_playback: bool,
    pub sort_order: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SiblingRelinkCandidate {
    pub track_id: String,
    pub song_id: String,
    pub label: String,
    pub old_path: String,
    pub matched_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MidiBindingRecord {
    pub id: String,
    pub song_id: Option<String>,
    pub action: String,
    pub trigger_spec: Option<String>,
    pub disabled: bool,
}
