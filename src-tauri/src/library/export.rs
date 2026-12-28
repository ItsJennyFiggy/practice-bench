use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use rusqlite::{OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::checkpoints::prepare_checkpoint_input;
use super::models::LibraryError;
use super::store::{
    LibraryStore, next_song_timestamp, normalize_non_empty, normalize_volume_override,
    validate_bpm, validate_loop_bounds, validate_loop_settings, validate_speed_ramp_config,
    validate_track_dsp, validate_volume_override,
};
use crate::audio::{LoopRepeatMode, LoopSettings, RampCompletionMode, SpeedRampConfig};

/// Version of the portable library JSON format; bump on breaking layout changes.
pub const LIBRARY_EXPORT_FORMAT_VERSION: u32 = 1;

const MAX_IMPORT_BYTES: u64 = 64 * 1024 * 1024;

/// Counts reported after merging a library export into the current library.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct LibraryImportSummary {
    pub songs_imported: usize,
    pub songs_skipped: usize,
}

// Database IDs and timestamps are intentionally omitted: imports always create fresh rows,
// and track/checkpoint order is carried by array position.
#[derive(Debug, Serialize, Deserialize)]
struct LibraryExport {
    format_version: u32,
    songs: Vec<ExportedSong>,
}

#[derive(Debug, Serialize, Deserialize)]
struct ExportedSong {
    title: String,
    active_track_index: Option<usize>,
    tracks: Vec<ExportedTrack>,
}

#[derive(Debug, Serialize, Deserialize)]
struct ExportedTrack {
    label: String,
    file_path: String,
    file_size: u64,
    fingerprint: String,
    default_bpm: Option<f64>,
    #[serde(default)]
    volume_override: Option<f64>,
    #[serde(default)]
    tempo_ratio: Option<f64>,
    #[serde(default)]
    pitch_semitones: Option<i32>,
    #[serde(default)]
    fine_tune_cents: Option<i32>,
    #[serde(default)]
    loop_start_ms: Option<u64>,
    #[serde(default)]
    loop_end_ms: Option<u64>,
    #[serde(default)]
    loop_repeat_mode: Option<LoopRepeatMode>,
    #[serde(default)]
    loop_gap_ms: Option<u64>,
    #[serde(default)]
    loop_count_in_beats: Option<u32>,
    #[serde(default)]
    ramp_start_ratio: Option<f64>,
    #[serde(default)]
    ramp_target_ratio: Option<f64>,
    #[serde(default)]
    ramp_step_ratio: Option<f64>,
    #[serde(default)]
    ramp_repeats_per_step: Option<u32>,
    #[serde(default)]
    ramp_bump_mode: Option<LoopRepeatMode>,
    #[serde(default)]
    ramp_completion_mode: Option<RampCompletionMode>,
    checkpoints: Vec<ExportedCheckpoint>,
}

#[derive(Debug, Serialize, Deserialize)]
struct ExportedCheckpoint {
    name: String,
    timestamp_ms: u64,
    bpm_override: Option<f64>,
    count_in_beats: u32,
    cue_during_playback: bool,
}

struct ValidatedSong {
    title: String,
    active_track_index: usize,
    tracks: Vec<ValidatedTrack>,
}

struct ValidatedTrack {
    label: String,
    file_path: String,
    file_size_i64: i64,
    fingerprint: String,
    default_bpm: Option<f64>,
    volume_override: Option<f64>,
    tempo_ratio: Option<f64>,
    pitch_semitones: Option<i32>,
    fine_tune_cents: Option<i32>,
    loop_bounds: Option<(i64, i64)>,
    loop_settings: Option<LoopSettings>,
    speed_ramp: Option<SpeedRampConfig>,
    checkpoints: Vec<ValidatedCheckpoint>,
}

struct ValidatedCheckpoint {
    name: String,
    timestamp_i64: i64,
    bpm_override: Option<f64>,
    count_in_beats: u32,
    cue_during_playback: bool,
}

struct TempFileGuard {
    path: Option<PathBuf>,
}

impl TempFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path: Some(path) }
    }

    fn disarm(&mut self) {
        self.path = None;
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if let Some(path) = &self.path {
            let _ = fs::remove_file(path);
        }
    }
}

impl LibraryStore {
    /// Writes every song with at least one track to a portable JSON file, replacing it atomically.
    pub fn export_library_to_file(&self, path: &Path) -> Result<(), LibraryError> {
        if path.file_name().is_none() || path.is_dir() {
            return Err(LibraryError::InvalidInput("export path must name a file"));
        }
        let json = serde_json::to_vec_pretty(&self.build_export()?)
            .map_err(|err| LibraryError::InvalidExport(err.to_string()))?;
        let tmp_path =
            path.with_file_name(format!(".practice-bench-export-{}.tmp", Uuid::new_v4()));
        let mut guard = TempFileGuard::new(tmp_path.clone());

        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        file.write_all(&json)?;
        file.sync_all()?;
        drop(file);

        fs::rename(&tmp_path, path)?;
        guard.disarm();
        Ok(())
    }

    /// Merges a portable JSON export without deleting anything: songs where any track already
    /// exists (matched by fingerprint and size) are skipped. Validation and writes are atomic.
    pub fn import_library_from_file(
        &mut self,
        path: &Path,
    ) -> Result<LibraryImportSummary, LibraryError> {
        let bytes = read_bounded_export(path)?;
        let export: LibraryExport = serde_json::from_slice(&bytes)
            .map_err(|err| LibraryError::InvalidExport(err.to_string()))?;
        if export.format_version != LIBRARY_EXPORT_FORMAT_VERSION {
            return Err(LibraryError::InvalidExport(format!(
                "unsupported format_version {}",
                export.format_version
            )));
        }
        let validated_songs = export
            .songs
            .iter()
            .map(validate_exported_song)
            .collect::<Result<Vec<_>, _>>()?;

        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let base_timestamp = next_song_timestamp(&tx, 0)?;
        let span = i64::try_from(validated_songs.len().saturating_sub(1))
            .map_err(|_| LibraryError::InvalidExport("too many songs to import".to_string()))?;
        let top_timestamp = base_timestamp
            .checked_add(span)
            .ok_or_else(|| LibraryError::InvalidExport("timestamp overflow".to_string()))?;

        let mut summary = LibraryImportSummary {
            songs_imported: 0,
            songs_skipped: 0,
        };
        for (index, song) in validated_songs.iter().enumerate() {
            if song_already_present(&tx, song)? {
                summary.songs_skipped += 1;
            } else {
                let offset = sort_index(index)?;
                insert_validated_song(&tx, song, top_timestamp - offset)?;
                summary.songs_imported += 1;
            }
        }
        tx.commit()?;
        Ok(summary)
    }

    fn build_export(&self) -> Result<LibraryExport, LibraryError> {
        let mut songs = Vec::new();
        for song in self.list_songs()? {
            let tracks = self.list_tracks(&song.id)?;
            if tracks.is_empty() {
                continue;
            }
            let active_track_index = tracks
                .iter()
                .position(|track| song.active_track_id.as_deref() == Some(track.id.as_str()))
                .or(Some(0));
            let mut exported_tracks = Vec::with_capacity(tracks.len());
            for track in tracks {
                let checkpoints = self
                    .list_checkpoints(&track.id)?
                    .into_iter()
                    .map(|checkpoint| ExportedCheckpoint {
                        name: checkpoint.name,
                        timestamp_ms: checkpoint.timestamp_ms,
                        bpm_override: checkpoint.bpm_override,
                        count_in_beats: checkpoint.count_in_beats,
                        cue_during_playback: checkpoint.cue_during_playback,
                    })
                    .collect();
                exported_tracks.push(ExportedTrack {
                    label: track.label,
                    file_path: track.file_path,
                    file_size: track.file_size,
                    fingerprint: track.fingerprint,
                    default_bpm: track.default_bpm,
                    volume_override: track.volume_override,
                    tempo_ratio: track.tempo_ratio,
                    pitch_semitones: track.pitch_semitones,
                    fine_tune_cents: track.fine_tune_cents,
                    loop_start_ms: track.loop_start_ms,
                    loop_end_ms: track.loop_end_ms,
                    loop_repeat_mode: track.loop_repeat_mode,
                    loop_gap_ms: track.loop_gap_ms,
                    loop_count_in_beats: track.loop_count_in_beats,
                    ramp_start_ratio: track.ramp_start_ratio,
                    ramp_target_ratio: track.ramp_target_ratio,
                    ramp_step_ratio: track.ramp_step_ratio,
                    ramp_repeats_per_step: track.ramp_repeats_per_step,
                    ramp_bump_mode: track.ramp_bump_mode,
                    ramp_completion_mode: track.ramp_completion_mode,
                    checkpoints,
                });
            }
            songs.push(ExportedSong {
                title: song.title,
                active_track_index,
                tracks: exported_tracks,
            });
        }
        Ok(LibraryExport {
            format_version: LIBRARY_EXPORT_FORMAT_VERSION,
            songs,
        })
    }
}

fn read_bounded_export(path: &Path) -> Result<Vec<u8>, LibraryError> {
    let file = fs::File::open(path)?;
    if !file.metadata()?.is_file() {
        return Err(LibraryError::InvalidExport(
            "import path must name a regular file".to_string(),
        ));
    }
    let mut bytes = Vec::new();
    file.take(MAX_IMPORT_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_IMPORT_BYTES {
        return Err(LibraryError::InvalidExport(
            "export file exceeds 64 MiB limit".to_string(),
        ));
    }
    Ok(bytes)
}

fn map_export_validation(err: LibraryError) -> LibraryError {
    match err {
        LibraryError::InvalidInput(msg) => LibraryError::InvalidExport(msg.to_string()),
        other => other,
    }
}

fn validate_exported_song(song: &ExportedSong) -> Result<ValidatedSong, LibraryError> {
    let title = normalize_non_empty(&song.title, "song title cannot be empty")
        .map_err(map_export_validation)?;
    if song.tracks.is_empty() {
        return Err(LibraryError::InvalidExport(format!(
            "song \"{title}\" has no tracks"
        )));
    }
    let active_track_index = song.active_track_index.unwrap_or(0);
    if active_track_index >= song.tracks.len() {
        return Err(LibraryError::InvalidExport(format!(
            "song \"{title}\" has an out-of-range active_track_index"
        )));
    }
    let tracks = song
        .tracks
        .iter()
        .map(validate_exported_track)
        .collect::<Result<Vec<_>, _>>()?;
    Ok(ValidatedSong {
        title,
        active_track_index,
        tracks,
    })
}

fn validate_exported_track(track: &ExportedTrack) -> Result<ValidatedTrack, LibraryError> {
    let label = normalize_non_empty(&track.label, "track label cannot be empty")
        .map_err(map_export_validation)?;
    if track.file_path.trim().is_empty() {
        return Err(LibraryError::InvalidExport(
            "track file path cannot be empty".to_string(),
        ));
    }
    let fingerprint = normalize_non_empty(&track.fingerprint, "track fingerprint cannot be empty")
        .map_err(map_export_validation)?;
    validate_bpm(track.default_bpm).map_err(map_export_validation)?;
    validate_volume_override(track.volume_override).map_err(map_export_validation)?;
    validate_track_dsp(
        track.tempo_ratio,
        track.pitch_semitones,
        track.fine_tune_cents,
    )
    .map_err(map_export_validation)?;
    let loop_bounds = validate_loop_bounds(track.loop_start_ms, track.loop_end_ms)
        .map_err(map_export_validation)?;
    let loop_settings = match (
        track.loop_repeat_mode,
        track.loop_gap_ms,
        track.loop_count_in_beats,
    ) {
        (None, None, None) => None,
        (Some(repeat_mode), Some(gap_ms), Some(count_in_beats)) => {
            let settings = LoopSettings {
                repeat_mode,
                gap_ms,
                count_in_beats,
            };
            validate_loop_settings(Some(settings)).map_err(map_export_validation)?;
            Some(settings)
        }
        _ => {
            return Err(LibraryError::InvalidExport(
                "loop settings fields must all be provided or all omitted".to_string(),
            ));
        }
    };
    let speed_ramp = match (
        track.ramp_start_ratio,
        track.ramp_target_ratio,
        track.ramp_step_ratio,
        track.ramp_repeats_per_step,
        track.ramp_bump_mode,
        track.ramp_completion_mode,
    ) {
        (None, None, None, None, None, None) => None,
        (
            Some(start_ratio),
            Some(target_ratio),
            Some(step_ratio),
            Some(repeats_per_step),
            Some(bump_mode),
            Some(completion_mode),
        ) => {
            let config = SpeedRampConfig {
                start_ratio,
                target_ratio,
                step_ratio,
                repeats_per_step,
                bump_mode,
                completion_mode,
            };
            validate_speed_ramp_config(Some(config)).map_err(map_export_validation)?;
            Some(config)
        }
        _ => {
            return Err(LibraryError::InvalidExport(
                "speed ramp fields must all be provided or all omitted".to_string(),
            ));
        }
    };
    let volume_override = normalize_volume_override(track.volume_override);
    let file_size_i64 = i64::try_from(track.file_size).map_err(|_| {
        LibraryError::InvalidExport("file size exceeds SQLite integer range".to_string())
    })?;

    let mut checkpoints = Vec::with_capacity(track.checkpoints.len());
    for checkpoint in &track.checkpoints {
        let prepared = prepare_checkpoint_input(
            &checkpoint.name,
            checkpoint.timestamp_ms,
            checkpoint.bpm_override,
            checkpoint.count_in_beats,
        )
        .map_err(map_export_validation)?;
        checkpoints.push(ValidatedCheckpoint {
            name: prepared.name,
            timestamp_i64: prepared.timestamp_i64,
            bpm_override: checkpoint.bpm_override,
            count_in_beats: checkpoint.count_in_beats,
            cue_during_playback: checkpoint.cue_during_playback,
        });
    }

    Ok(ValidatedTrack {
        label,
        file_path: track.file_path.clone(),
        file_size_i64,
        fingerprint,
        default_bpm: track.default_bpm,
        volume_override,
        tempo_ratio: track.tempo_ratio,
        pitch_semitones: track.pitch_semitones,
        fine_tune_cents: track.fine_tune_cents,
        loop_bounds,
        loop_settings,
        speed_ramp,
        checkpoints,
    })
}

fn song_already_present(tx: &Transaction<'_>, song: &ValidatedSong) -> Result<bool, LibraryError> {
    for track in &song.tracks {
        let found = tx
            .query_row(
                "SELECT 1 FROM tracks WHERE fingerprint = ?1 AND file_size = ?2 LIMIT 1",
                params![track.fingerprint, track.file_size_i64],
                |_| Ok(()),
            )
            .optional()?;
        if found.is_some() {
            return Ok(true);
        }
    }
    Ok(false)
}

fn insert_validated_song(
    tx: &Transaction<'_>,
    song: &ValidatedSong,
    timestamp: i64,
) -> Result<(), LibraryError> {
    let song_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO songs (id, title, active_track_id, created_at, updated_at) VALUES (?1, ?2, NULL, ?3, ?4)",
        params![song_id, song.title, timestamp, timestamp],
    )?;

    for (track_index, track) in song.tracks.iter().enumerate() {
        let track_id = insert_validated_track(tx, &song_id, track, track_index, timestamp)?;
        if song.active_track_index == track_index {
            tx.execute(
                "UPDATE songs SET active_track_id = ?1 WHERE id = ?2",
                params![track_id, song_id],
            )?;
        }
    }
    Ok(())
}

fn insert_validated_track(
    tx: &Transaction<'_>,
    song_id: &str,
    track: &ValidatedTrack,
    sort_order: usize,
    timestamp: i64,
) -> Result<String, LibraryError> {
    let track_id = Uuid::new_v4().to_string();
    let loop_gap_ms_i64 = track
        .loop_settings
        .map(|s| {
            i64::try_from(s.gap_ms).map_err(|_| {
                LibraryError::InvalidExport("loop gap exceeds SQLite range".to_string())
            })
        })
        .transpose()?;
    tx.execute(
        "INSERT INTO tracks (id, song_id, label, file_path, file_size, fingerprint, default_bpm, volume_override, tempo_ratio, pitch_semitones, fine_tune_cents, loop_start_ms, loop_end_ms, loop_repeat_mode, loop_gap_ms, loop_count_in_beats, ramp_start_ratio, ramp_target_ratio, ramp_step_ratio, ramp_repeats_per_step, ramp_bump_mode, ramp_completion_mode, sort_order, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25)",
        params![
            track_id,
            song_id,
            track.label,
            track.file_path,
            track.file_size_i64,
            track.fingerprint,
            track.default_bpm,
            track.volume_override,
            track.tempo_ratio,
            track.pitch_semitones,
            track.fine_tune_cents,
            track.loop_bounds.map(|(s, _)| s),
            track.loop_bounds.map(|(_, e)| e),
            track.loop_settings.map(|s| s.repeat_mode.as_str()),
            loop_gap_ms_i64,
            track.loop_settings.map(|s| i64::from(s.count_in_beats)),
            track.speed_ramp.map(|c| c.start_ratio),
            track.speed_ramp.map(|c| c.target_ratio),
            track.speed_ramp.map(|c| c.step_ratio),
            track.speed_ramp.map(|c| i64::from(c.repeats_per_step)),
            track.speed_ramp.map(|c| c.bump_mode.as_str()),
            track.speed_ramp.map(|c| c.completion_mode.as_str()),
            sort_index(sort_order)?,
            timestamp,
            timestamp,
        ],
    )?;

    for (checkpoint_index, checkpoint) in track.checkpoints.iter().enumerate() {
        tx.execute(
            "INSERT INTO checkpoints (id, track_id, name, timestamp_ms, bpm_override, count_in_beats, cue_during_playback, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                Uuid::new_v4().to_string(),
                track_id,
                checkpoint.name,
                checkpoint.timestamp_i64,
                checkpoint.bpm_override,
                i64::from(checkpoint.count_in_beats),
                i64::from(checkpoint.cue_during_playback),
                sort_index(checkpoint_index)?,
            ],
        )?;
    }
    Ok(track_id)
}

fn sort_index(index: usize) -> Result<i64, LibraryError> {
    i64::try_from(index)
        .map_err(|_| LibraryError::InvalidExport("too many entries to import".to_string()))
}
