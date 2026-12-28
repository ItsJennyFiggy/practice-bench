use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};
use uuid::Uuid;

use super::fingerprint::{default_display_name, fingerprint_file};
use super::migrations;
use super::models::{FileFingerprint, LibraryError, Song, Track};
use crate::audio::{
    AudioError, DEFAULT_FINE_TUNE_CENTS, DEFAULT_PITCH_SEMITONES, DEFAULT_TEMPO_RATIO, LoopBounds,
    LoopRepeatMode, LoopSettings, PlaybackDspParams, RampCompletionMode, SpeedRampConfig,
};

pub(super) const TRACK_SELECT_COLUMNS: &str = "id, song_id, label, file_path, file_size, fingerprint, default_bpm, volume_override, tempo_ratio, pitch_semitones, fine_tune_cents, loop_start_ms, loop_end_ms, loop_repeat_mode, loop_gap_ms, loop_count_in_beats, ramp_start_ratio, ramp_target_ratio, ramp_step_ratio, ramp_repeats_per_step, ramp_bump_mode, ramp_completion_mode, sort_order, created_at, updated_at";

/// SQLite-backed store handle for the local PracticeBench library.
pub struct LibraryStore {
    conn: Connection,
}

impl LibraryStore {
    pub fn open_in_memory() -> Result<Self, LibraryError> {
        let mut conn = Connection::open_in_memory()?;
        migrations::apply(&mut conn)?;
        Ok(Self { conn })
    }

    pub fn open_file(path: &Path) -> Result<Self, LibraryError> {
        let mut conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode = WAL;")?;
        migrations::apply(&mut conn)?;
        Ok(Self { conn })
    }

    pub fn schema_version(&self) -> Result<u32, LibraryError> {
        self.conn
            .query_row("PRAGMA user_version;", [], |row| row.get(0))
            .map_err(Into::into)
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    pub(super) fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }

    /// Imports an audio file read-only as a new song with one initial track.
    pub fn import_track_as_song(
        &mut self,
        path: &Path,
        title: Option<&str>,
        label: Option<&str>,
        default_bpm: Option<f64>,
    ) -> Result<(Song, Track), LibraryError> {
        let resolved_title = resolve_name(title, path, "song title cannot be empty")?;
        let prepared = PreparedTrack::from_disk(path, label, default_bpm)?;

        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let now = next_song_timestamp(&tx, 0)?;
        let song_id = Uuid::new_v4().to_string();

        tx.execute(
            "INSERT INTO songs (id, title, active_track_id, created_at, updated_at) VALUES (?1, ?2, NULL, ?3, ?4)",
            params![song_id, resolved_title, now, now],
        )?;
        let track = insert_track(&tx, &song_id, &prepared, 0, now)?;
        tx.execute(
            "UPDATE songs SET active_track_id = ?1 WHERE id = ?2",
            params![track.id, song_id],
        )?;
        tx.commit()?;

        let song = Song {
            id: song_id,
            title: resolved_title,
            active_track_id: Some(track.id.clone()),
            created_at: now,
            updated_at: now,
        };
        Ok((song, track))
    }

    /// Adds a version track to an existing song and restores `active_track_id` if unset.
    pub fn add_version(
        &mut self,
        song_id: &str,
        path: &Path,
        label: Option<&str>,
        default_bpm: Option<f64>,
    ) -> Result<Track, LibraryError> {
        let prepared = PreparedTrack::from_disk(path, label, default_bpm)?;

        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let song = query_song(&tx, song_id)?;
        let sort_order: i64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM tracks WHERE song_id = ?1",
            params![song_id],
            |row| row.get(0),
        )?;

        let updated_at = next_song_timestamp(&tx, song.updated_at)?;
        let track = insert_track(&tx, song_id, &prepared, sort_order, updated_at)?;
        tx.execute(
            "UPDATE songs SET active_track_id = COALESCE(active_track_id, ?1), updated_at = ?2 WHERE id = ?3",
            params![track.id, updated_at, song_id],
        )?;
        tx.commit()?;
        Ok(track)
    }

    /// Renames a song in SQLite after validating non-blank title input.
    pub fn rename_song(&mut self, song_id: &str, new_title: &str) -> Result<Song, LibraryError> {
        let trimmed = normalize_non_empty(new_title, "song title cannot be empty")?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut song = query_song(&tx, song_id)?;
        let updated_at = next_song_timestamp(&tx, song.updated_at)?;

        tx.execute(
            "UPDATE songs SET title = ?1, updated_at = ?2 WHERE id = ?3",
            params![trimmed, updated_at, song_id],
        )?;
        tx.commit()?;

        song.title = trimmed;
        song.updated_at = updated_at;
        Ok(song)
    }

    /// Renames a track display label in SQLite without touching the audio file on disk.
    pub fn rename_track(&mut self, track_id: &str, new_label: &str) -> Result<Track, LibraryError> {
        let trimmed = normalize_non_empty(new_label, "track label cannot be empty")?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let track_updated_at = next_song_timestamp(&tx, track.updated_at)?;

        tx.execute(
            "UPDATE tracks SET label = ?1, updated_at = ?2 WHERE id = ?3",
            params![trimmed, track_updated_at, track_id],
        )?;
        tx.execute(
            "UPDATE songs SET updated_at = ?1 WHERE id = ?2",
            params![track_updated_at, track.song_id],
        )?;
        tx.commit()?;

        track.label = trimmed;
        track.updated_at = track_updated_at;
        Ok(track)
    }

    /// Updates or clears a track's default BPM in SQLite without touching the audio file on disk.
    pub fn set_track_default_bpm(
        &mut self,
        track_id: &str,
        default_bpm: Option<f64>,
    ) -> Result<Track, LibraryError> {
        validate_bpm(default_bpm)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let updated_at = next_song_timestamp(&tx, track.updated_at)?;

        tx.execute(
            "UPDATE tracks SET default_bpm = ?1, updated_at = ?2 WHERE id = ?3",
            params![default_bpm, updated_at, track_id],
        )?;
        tx.execute(
            "UPDATE songs SET updated_at = ?1 WHERE id = ?2",
            params![updated_at, track.song_id],
        )?;
        tx.commit()?;

        track.default_bpm = default_bpm;
        track.updated_at = updated_at;
        Ok(track)
    }

    /// Updates or clears a track's volume override in SQLite without changing song ordering.
    pub fn set_track_volume_override(
        &mut self,
        track_id: &str,
        volume_override: Option<f64>,
    ) -> Result<Track, LibraryError> {
        validate_volume_override(volume_override)?;
        let normalized = normalize_volume_override(volume_override);
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let updated_at = next_song_timestamp(&tx, track.updated_at)?;

        tx.execute(
            "UPDATE tracks SET volume_override = ?1, updated_at = ?2 WHERE id = ?3",
            params![normalized, updated_at, track_id],
        )?;
        tx.commit()?;

        track.volume_override = normalized;
        track.updated_at = updated_at;
        Ok(track)
    }

    /// Updates or clears a track's saved tempo and pitch overrides in SQLite without changing song ordering.
    pub fn update_track_dsp(
        &mut self,
        track_id: &str,
        tempo_ratio: Option<f64>,
        pitch_semitones: Option<i32>,
        fine_tune_cents: Option<i32>,
    ) -> Result<Track, LibraryError> {
        validate_track_dsp(tempo_ratio, pitch_semitones, fine_tune_cents)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let updated_at = next_song_timestamp(&tx, track.updated_at)?;

        tx.execute(
            "UPDATE tracks
             SET tempo_ratio = ?1, pitch_semitones = ?2, fine_tune_cents = ?3, updated_at = ?4
             WHERE id = ?5",
            params![
                tempo_ratio,
                pitch_semitones,
                fine_tune_cents,
                updated_at,
                track_id
            ],
        )?;
        tx.commit()?;

        track.tempo_ratio = tempo_ratio;
        track.pitch_semitones = pitch_semitones;
        track.fine_tune_cents = fine_tune_cents;
        track.updated_at = updated_at;
        Ok(track)
    }

    /// Updates or clears a track's saved A–B loop bounds and settings without changing song ordering.
    pub fn update_track_loop(
        &mut self,
        track_id: &str,
        start_ms: Option<u64>,
        end_ms: Option<u64>,
        settings: Option<LoopSettings>,
    ) -> Result<Track, LibraryError> {
        let bounds = validate_loop_bounds(start_ms, end_ms)?;
        validate_loop_settings(settings)?;
        let gap_ms_i64 = settings
            .map(|s| {
                i64::try_from(s.gap_ms)
                    .map_err(|_| LibraryError::InvalidInput("loop gap exceeds SQLite range"))
            })
            .transpose()?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let updated_at = next_song_timestamp(&tx, track.updated_at)?;

        tx.execute(
            "UPDATE tracks
             SET loop_start_ms = ?1, loop_end_ms = ?2, loop_repeat_mode = ?3,
                 loop_gap_ms = ?4, loop_count_in_beats = ?5, updated_at = ?6
             WHERE id = ?7",
            params![
                bounds.map(|(s, _)| s),
                bounds.map(|(_, e)| e),
                settings.map(|s| s.repeat_mode.as_str()),
                gap_ms_i64,
                settings.map(|s| i64::from(s.count_in_beats)),
                updated_at,
                track_id,
            ],
        )?;
        tx.commit()?;

        track.loop_start_ms = start_ms;
        track.loop_end_ms = end_ms;
        track.loop_repeat_mode = settings.map(|s| s.repeat_mode);
        track.loop_gap_ms = settings.map(|s| s.gap_ms);
        track.loop_count_in_beats = settings.map(|s| s.count_in_beats);
        track.updated_at = updated_at;
        Ok(track)
    }

    /// Updates or clears a track's saved Speed Ramp config without changing song ordering.
    pub fn update_track_speed_ramp(
        &mut self,
        track_id: &str,
        config: Option<SpeedRampConfig>,
    ) -> Result<Track, LibraryError> {
        validate_speed_ramp_config(config)?;
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let updated_at = next_song_timestamp(&tx, track.updated_at)?;

        tx.execute(
            "UPDATE tracks
             SET ramp_start_ratio = ?1, ramp_target_ratio = ?2, ramp_step_ratio = ?3,
                 ramp_repeats_per_step = ?4, ramp_bump_mode = ?5, ramp_completion_mode = ?6,
                 updated_at = ?7
             WHERE id = ?8",
            params![
                config.map(|c| c.start_ratio),
                config.map(|c| c.target_ratio),
                config.map(|c| c.step_ratio),
                config.map(|c| i64::from(c.repeats_per_step)),
                config.map(|c| c.bump_mode.as_str()),
                config.map(|c| c.completion_mode.as_str()),
                updated_at,
                track_id,
            ],
        )?;
        tx.commit()?;

        track.ramp_start_ratio = config.map(|c| c.start_ratio);
        track.ramp_target_ratio = config.map(|c| c.target_ratio);
        track.ramp_step_ratio = config.map(|c| c.step_ratio);
        track.ramp_repeats_per_step = config.map(|c| c.repeats_per_step);
        track.ramp_bump_mode = config.map(|c| c.bump_mode);
        track.ramp_completion_mode = config.map(|c| c.completion_mode);
        track.updated_at = updated_at;
        Ok(track)
    }

    /// Deletes a song and cascades its tracks, checkpoints, and song MIDI overrides without touching disk files.
    pub fn delete_song(&mut self, song_id: &str) -> Result<(), LibraryError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        query_song(&tx, song_id)?;
        tx.execute(
            "UPDATE songs SET active_track_id = NULL WHERE id = ?1",
            params![song_id],
        )?;
        tx.execute("DELETE FROM songs WHERE id = ?1", params![song_id])?;
        tx.commit()?;
        Ok(())
    }

    /// Removes a track reference from SQLite, deleting the song when its final track is confirmed removed.
    pub fn delete_track(
        &mut self,
        track_id: &str,
        confirm_empty_song: bool,
    ) -> Result<Option<Song>, LibraryError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let track = query_track(&tx, track_id)?;
        let mut song = query_song(&tx, &track.song_id)?;

        let (next_active_track_id, empties_song) =
            plan_track_removal(&tx, &song, track_id, confirm_empty_song)?;

        tx.execute(
            "UPDATE songs SET active_track_id = NULL WHERE id = ?1",
            params![song.id],
        )?;
        tx.execute("DELETE FROM tracks WHERE id = ?1", params![track_id])?;

        if empties_song {
            tx.execute("DELETE FROM songs WHERE id = ?1", params![song.id])?;
            tx.commit()?;
            return Ok(None);
        }

        let updated_at = next_song_timestamp(&tx, song.updated_at)?;
        tx.execute(
            "UPDATE songs SET active_track_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![next_active_track_id, updated_at, song.id],
        )?;
        tx.commit()?;

        song.active_track_id = next_active_track_id;
        song.updated_at = updated_at;
        Ok(Some(song))
    }

    /// Switches the active track on a song, rejecting tracks owned by another song.
    pub fn set_active_track(
        &mut self,
        song_id: &str,
        track_id: &str,
    ) -> Result<Song, LibraryError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut song = query_song(&tx, song_id)?;
        let track = query_track(&tx, track_id)?;
        if track.song_id != song_id {
            return Err(LibraryError::InvalidInput("track does not belong to song"));
        }

        let updated_at = next_song_timestamp(&tx, song.updated_at)?;
        tx.execute(
            "UPDATE songs SET active_track_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![track_id, updated_at, song_id],
        )?;
        tx.commit()?;

        song.active_track_id = Some(track.id);
        song.updated_at = updated_at;
        Ok(song)
    }

    /// Moves a track (and its checkpoints) to another song, guarding final-track removal unless confirmed.
    pub fn move_track(
        &mut self,
        track_id: &str,
        target_song_id: &str,
        confirm_empty_source: bool,
    ) -> Result<Track, LibraryError> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let source = query_song(&tx, &track.song_id)?;
        let target = query_song(&tx, target_song_id)?;
        if track.song_id == target_song_id {
            return Err(LibraryError::InvalidInput(
                "track already belongs to target song",
            ));
        }

        let (next_source_active, empties_source) =
            plan_track_removal(&tx, &source, track_id, confirm_empty_source)?;
        let target_sort_order: i64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM tracks WHERE song_id = ?1",
            params![target_song_id],
            |row| row.get(0),
        )?;
        let updated_at = next_song_timestamp(
            &tx,
            source
                .updated_at
                .max(target.updated_at)
                .max(track.updated_at),
        )?;

        tx.execute(
            "UPDATE songs SET active_track_id = NULL WHERE id = ?1",
            params![source.id],
        )?;
        tx.execute(
            "UPDATE tracks SET song_id = ?1, sort_order = ?2, updated_at = ?3 WHERE id = ?4",
            params![target_song_id, target_sort_order, updated_at, track_id],
        )?;
        tx.execute(
            "UPDATE songs SET active_track_id = COALESCE(active_track_id, ?1), updated_at = ?2 WHERE id = ?3",
            params![track_id, updated_at, target_song_id],
        )?;
        if empties_source {
            tx.execute("DELETE FROM songs WHERE id = ?1", params![source.id])?;
        } else {
            tx.execute(
                "UPDATE songs SET active_track_id = ?1, updated_at = ?2 WHERE id = ?3",
                params![next_source_active, updated_at, source.id],
            )?;
        }
        tx.commit()?;

        track.song_id = target_song_id.to_string();
        track.sort_order = target_sort_order;
        track.updated_at = updated_at;
        Ok(track)
    }

    /// Lists all songs ordered by `updated_at DESC, created_at DESC`.
    pub fn list_songs(&self) -> Result<Vec<Song>, LibraryError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, active_track_id, created_at, updated_at
             FROM songs ORDER BY updated_at DESC, created_at DESC",
        )?;
        let rows = stmt.query_map([], row_to_song)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    /// Fetches a song by ID.
    pub fn get_song(&self, song_id: &str) -> Result<Song, LibraryError> {
        query_song(&self.conn, song_id)
    }

    /// Fetches a track by ID.
    pub fn get_track(&self, track_id: &str) -> Result<Track, LibraryError> {
        query_track(&self.conn, track_id)
    }

    /// Lists all tracks belonging to a song in ascending `sort_order`.
    pub fn list_tracks(&self, song_id: &str) -> Result<Vec<Track>, LibraryError> {
        query_song(&self.conn, song_id)?;
        let sql = format!(
            "SELECT {TRACK_SELECT_COLUMNS} FROM tracks WHERE song_id = ?1 ORDER BY sort_order ASC, created_at ASC"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(params![song_id], row_to_track)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }
}

struct PreparedTrack {
    file_path: String,
    label: String,
    fingerprint: FileFingerprint,
    file_size_i64: i64,
    default_bpm: Option<f64>,
}

impl PreparedTrack {
    // Prepare UTF-8 path, label, validation, and disk fingerprint before starting a SQLite transaction.
    fn from_disk(
        path: &Path,
        label: Option<&str>,
        default_bpm: Option<f64>,
    ) -> Result<Self, LibraryError> {
        let file_path = path
            .to_str()
            .map(ToOwned::to_owned)
            .ok_or(LibraryError::InvalidInput("audio path must be valid UTF-8"))?;
        let label = resolve_name(label, path, "track label cannot be empty")?;
        validate_bpm(default_bpm)?;
        let fingerprint = fingerprint_file(path)?;
        let file_size_i64 = i64::try_from(fingerprint.file_size)
            .map_err(|_| LibraryError::InvalidInput("file size exceeds SQLite integer range"))?;
        Ok(Self {
            file_path,
            label,
            fingerprint,
            file_size_i64,
            default_bpm,
        })
    }
}

fn insert_track(
    tx: &Transaction<'_>,
    song_id: &str,
    prepared: &PreparedTrack,
    sort_order: i64,
    timestamp: i64,
) -> Result<Track, LibraryError> {
    let id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO tracks (id, song_id, label, file_path, file_size, fingerprint, default_bpm, volume_override, tempo_ratio, pitch_semitones, fine_tune_cents, sort_order, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, NULL, NULL, NULL, ?8, ?9, ?10)",
        params![
            id,
            song_id,
            prepared.label,
            prepared.file_path,
            prepared.file_size_i64,
            prepared.fingerprint.hash,
            prepared.default_bpm,
            sort_order,
            timestamp,
            timestamp,
        ],
    )?;

    Ok(Track {
        id,
        song_id: song_id.to_string(),
        label: prepared.label.clone(),
        file_path: prepared.file_path.clone(),
        file_size: prepared.fingerprint.file_size,
        fingerprint: prepared.fingerprint.hash.clone(),
        default_bpm: prepared.default_bpm,
        volume_override: None,
        tempo_ratio: None,
        pitch_semitones: None,
        fine_tune_cents: None,
        loop_start_ms: None,
        loop_end_ms: None,
        loop_repeat_mode: None,
        loop_gap_ms: None,
        loop_count_in_beats: None,
        ramp_start_ratio: None,
        ramp_target_ratio: None,
        ramp_step_ratio: None,
        ramp_repeats_per_step: None,
        ramp_bump_mode: None,
        ramp_completion_mode: None,
        sort_order,
        created_at: timestamp,
        updated_at: timestamp,
    })
}

pub(super) fn query_song(conn: &Connection, song_id: &str) -> Result<Song, LibraryError> {
    conn.query_row(
        "SELECT id, title, active_track_id, created_at, updated_at FROM songs WHERE id = ?1",
        params![song_id],
        row_to_song,
    )
    .optional()?
    .ok_or_else(|| LibraryError::NotFound {
        entity: "song",
        id: song_id.to_string(),
    })
}

fn row_to_song(row: &Row<'_>) -> rusqlite::Result<Song> {
    Ok(Song {
        id: row.get(0)?,
        title: row.get(1)?,
        active_track_id: row.get(2)?,
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
    })
}

pub(super) fn query_track(conn: &Connection, track_id: &str) -> Result<Track, LibraryError> {
    let sql = format!("SELECT {TRACK_SELECT_COLUMNS} FROM tracks WHERE id = ?1");
    conn.query_row(&sql, params![track_id], row_to_track)
        .optional()?
        .ok_or_else(|| LibraryError::NotFound {
            entity: "track",
            id: track_id.to_string(),
        })
}

pub(super) fn row_to_track(row: &Row<'_>) -> rusqlite::Result<Track> {
    let raw_size: i64 = row.get(4)?;
    let file_size = u64::try_from(raw_size).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Integer,
            "negative track file_size".into(),
        )
    })?;
    Ok(Track {
        id: row.get(0)?,
        song_id: row.get(1)?,
        label: row.get(2)?,
        file_path: row.get(3)?,
        file_size,
        fingerprint: row.get(5)?,
        default_bpm: row.get(6)?,
        volume_override: row.get(7)?,
        tempo_ratio: row.get(8)?,
        pitch_semitones: row.get(9)?,
        fine_tune_cents: row.get(10)?,
        loop_start_ms: optional_u64_column(row, 11, "loop_start_ms")?,
        loop_end_ms: optional_u64_column(row, 12, "loop_end_ms")?,
        loop_repeat_mode: optional_repeat_mode(row, 13, "loop_repeat_mode")?,
        loop_gap_ms: optional_u64_column(row, 14, "loop_gap_ms")?,
        loop_count_in_beats: optional_u32_column(row, 15, "loop_count_in_beats")?,
        ramp_start_ratio: row.get(16)?,
        ramp_target_ratio: row.get(17)?,
        ramp_step_ratio: row.get(18)?,
        ramp_repeats_per_step: optional_u32_column(row, 19, "ramp_repeats_per_step")?,
        ramp_bump_mode: optional_repeat_mode(row, 20, "ramp_bump_mode")?,
        ramp_completion_mode: optional_completion_mode(row, 21)?,
        sort_order: row.get(22)?,
        created_at: row.get(23)?,
        updated_at: row.get(24)?,
    })
}

fn optional_u64_column(row: &Row<'_>, index: usize, name: &str) -> rusqlite::Result<Option<u64>> {
    let raw: Option<i64> = row.get(index)?;
    raw.map(|value| {
        u64::try_from(value).map_err(|_| {
            rusqlite::Error::FromSqlConversionFailure(
                index,
                rusqlite::types::Type::Integer,
                format!("negative track {name}").into(),
            )
        })
    })
    .transpose()
}

fn optional_u32_column(row: &Row<'_>, index: usize, name: &str) -> rusqlite::Result<Option<u32>> {
    let raw: Option<i64> = row.get(index)?;
    raw.map(|value| {
        u32::try_from(value).map_err(|_| {
            rusqlite::Error::FromSqlConversionFailure(
                index,
                rusqlite::types::Type::Integer,
                format!("out-of-range track {name}").into(),
            )
        })
    })
    .transpose()
}

fn optional_repeat_mode(
    row: &Row<'_>,
    index: usize,
    name: &str,
) -> rusqlite::Result<Option<LoopRepeatMode>> {
    let raw: Option<String> = row.get(index)?;
    raw.map(|value| {
        LoopRepeatMode::parse(&value).ok_or_else(|| {
            rusqlite::Error::FromSqlConversionFailure(
                index,
                rusqlite::types::Type::Text,
                format!("invalid track {name}: {value}").into(),
            )
        })
    })
    .transpose()
}

fn optional_completion_mode(
    row: &Row<'_>,
    index: usize,
) -> rusqlite::Result<Option<RampCompletionMode>> {
    let raw: Option<String> = row.get(index)?;
    raw.map(|value| {
        RampCompletionMode::parse(&value).ok_or_else(|| {
            rusqlite::Error::FromSqlConversionFailure(
                index,
                rusqlite::types::Type::Text,
                format!("invalid track ramp_completion_mode: {value}").into(),
            )
        })
    })
    .transpose()
}

fn resolve_name(
    explicit: Option<&str>,
    path: &Path,
    blank_msg: &'static str,
) -> Result<String, LibraryError> {
    match explicit {
        Some(value) => normalize_non_empty(value, blank_msg),
        None => Ok(default_display_name(path)),
    }
}

pub(super) fn normalize_non_empty(
    value: &str,
    blank_msg: &'static str,
) -> Result<String, LibraryError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(LibraryError::InvalidInput(blank_msg));
    }
    Ok(trimmed.to_string())
}

pub(super) fn validate_bpm(default_bpm: Option<f64>) -> Result<(), LibraryError> {
    if let Some(bpm) = default_bpm
        && (!bpm.is_finite() || bpm <= 0.0)
    {
        return Err(LibraryError::InvalidInput(
            "BPM must be positive and finite",
        ));
    }
    Ok(())
}

pub(super) fn validate_volume_override(volume: Option<f64>) -> Result<(), LibraryError> {
    if let Some(level) = volume
        && (!level.is_finite() || !(0.0..=1.0).contains(&level))
    {
        return Err(LibraryError::InvalidInput(
            "volume override must be between 0.0 and 1.0",
        ));
    }
    Ok(())
}

pub(super) fn normalize_volume_override(volume: Option<f64>) -> Option<f64> {
    volume.map(|level| if level == 0.0 { 0.0 } else { level })
}

pub(super) fn validate_track_dsp(
    tempo_ratio: Option<f64>,
    pitch_semitones: Option<i32>,
    fine_tune_cents: Option<i32>,
) -> Result<(), LibraryError> {
    let params = PlaybackDspParams {
        tempo_ratio: tempo_ratio.unwrap_or(DEFAULT_TEMPO_RATIO),
        pitch_semitones: pitch_semitones.unwrap_or(DEFAULT_PITCH_SEMITONES),
        fine_tune_cents: fine_tune_cents.unwrap_or(DEFAULT_FINE_TUNE_CENTS),
    };
    params.validate().map_err(map_audio_validation)
}

pub(super) fn validate_loop_bounds(
    start_ms: Option<u64>,
    end_ms: Option<u64>,
) -> Result<Option<(i64, i64)>, LibraryError> {
    match (start_ms, end_ms) {
        (None, None) => Ok(None),
        (Some(_), None) | (None, Some(_)) => Err(LibraryError::InvalidInput(
            "loop start and end must both be provided or both omitted",
        )),
        (Some(start), Some(end)) => {
            let start_i64 = i64::try_from(start).map_err(|_| {
                LibraryError::InvalidInput("loop start exceeds SQLite integer range")
            })?;
            let end_i64 = i64::try_from(end)
                .map_err(|_| LibraryError::InvalidInput("loop end exceeds SQLite integer range"))?;
            LoopBounds {
                start_ms: start,
                end_ms: end,
            }
            .validate(u64::MAX)
            .map_err(map_audio_validation)?;
            Ok(Some((start_i64, end_i64)))
        }
    }
}

pub(super) fn validate_loop_settings(settings: Option<LoopSettings>) -> Result<(), LibraryError> {
    if let Some(s) = settings {
        s.validate().map_err(map_audio_validation)?;
    }
    Ok(())
}

pub(super) fn validate_speed_ramp_config(
    config: Option<SpeedRampConfig>,
) -> Result<(), LibraryError> {
    if let Some(cfg) = config {
        cfg.validate().map_err(map_audio_validation)?;
    }
    Ok(())
}

fn map_audio_validation(err: AudioError) -> LibraryError {
    match err {
        AudioError::InvalidInput(msg) => LibraryError::InvalidInput(msg),
        _ => LibraryError::InvalidInput("invalid audio parameter"),
    }
}

fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| i64::try_from(duration.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

fn plan_track_removal(
    tx: &Transaction<'_>,
    song: &Song,
    track_id: &str,
    confirm_empty_song: bool,
) -> Result<(Option<String>, bool), LibraryError> {
    let track_count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM tracks WHERE song_id = ?1",
        params![song.id],
        |row| row.get(0),
    )?;
    if track_count <= 1 && !confirm_empty_song {
        return Err(LibraryError::LastTrackGuard {
            song_id: song.id.clone(),
            track_id: track_id.to_string(),
        });
    }
    if track_count <= 1 {
        return Ok((None, true));
    }
    let next_active = if song.active_track_id.as_deref() == Some(track_id) {
        tx.query_row(
            "SELECT id FROM tracks WHERE song_id = ?1 AND id != ?2 ORDER BY sort_order ASC, created_at ASC LIMIT 1",
            params![song.id, track_id],
            |row| row.get(0),
        )
        .optional()?
    } else {
        song.active_track_id.clone()
    };
    Ok((next_active, false))
}

// Guarantee store-wide monotonic timestamps so fast edits strictly outrank prior inserts/updates.
pub(super) fn next_song_timestamp(
    tx: &Transaction<'_>,
    previous: i64,
) -> Result<i64, LibraryError> {
    let latest: i64 = tx.query_row(
        "SELECT COALESCE(MAX(updated_at), 0) FROM songs",
        [],
        |row| row.get(0),
    )?;
    Ok(now_unix_ms().max(latest.max(previous).saturating_add(1)))
}
