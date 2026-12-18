use rusqlite::{OptionalExtension, Row, TransactionBehavior, params};
use uuid::Uuid;

use super::models::{Checkpoint, LibraryError};
use super::store::{LibraryStore, normalize_non_empty, query_track, validate_bpm};

pub const MAX_COUNT_IN_BEATS: u32 = 64;

impl LibraryStore {
    /// Adds a practice checkpoint marker to an existing track.
    pub fn add_checkpoint(
        &mut self,
        track_id: &str,
        name: &str,
        timestamp_ms: u64,
        bpm_override: Option<f64>,
        count_in_beats: u32,
        cue_during_playback: bool,
    ) -> Result<Checkpoint, LibraryError> {
        let prepared = prepare_checkpoint_input(name, timestamp_ms, bpm_override, count_in_beats)?;

        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        query_track(&tx, track_id)?;
        let sort_order: i64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM checkpoints WHERE track_id = ?1",
            params![track_id],
            |row| row.get(0),
        )?;

        let id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO checkpoints (id, track_id, name, timestamp_ms, bpm_override, count_in_beats, cue_during_playback, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                track_id,
                prepared.name,
                prepared.timestamp_i64,
                bpm_override,
                i64::from(count_in_beats),
                i64::from(cue_during_playback),
                sort_order,
            ],
        )?;
        tx.commit()?;

        Ok(Checkpoint {
            id,
            track_id: track_id.to_string(),
            name: prepared.name,
            timestamp_ms,
            bpm_override,
            count_in_beats,
            cue_during_playback,
            sort_order,
        })
    }

    /// Updates mutable fields of an existing checkpoint while preserving its `track_id` and `sort_order`.
    pub fn update_checkpoint(
        &mut self,
        checkpoint_id: &str,
        name: &str,
        timestamp_ms: u64,
        bpm_override: Option<f64>,
        count_in_beats: u32,
        cue_during_playback: bool,
    ) -> Result<Checkpoint, LibraryError> {
        let prepared = prepare_checkpoint_input(name, timestamp_ms, bpm_override, count_in_beats)?;

        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut checkpoint = tx
            .query_row(
                "SELECT id, track_id, name, timestamp_ms, bpm_override, count_in_beats, cue_during_playback, sort_order
                 FROM checkpoints WHERE id = ?1",
                params![checkpoint_id],
                row_to_checkpoint,
            )
            .optional()?
            .ok_or_else(|| LibraryError::NotFound {
                entity: "checkpoint",
                id: checkpoint_id.to_string(),
            })?;

        tx.execute(
            "UPDATE checkpoints
             SET name = ?1, timestamp_ms = ?2, bpm_override = ?3, count_in_beats = ?4, cue_during_playback = ?5
             WHERE id = ?6",
            params![
                prepared.name,
                prepared.timestamp_i64,
                bpm_override,
                i64::from(count_in_beats),
                i64::from(cue_during_playback),
                checkpoint_id,
            ],
        )?;
        tx.commit()?;

        checkpoint.name = prepared.name;
        checkpoint.timestamp_ms = timestamp_ms;
        checkpoint.bpm_override = bpm_override;
        checkpoint.count_in_beats = count_in_beats;
        checkpoint.cue_during_playback = cue_during_playback;
        Ok(checkpoint)
    }

    /// Removes a checkpoint by ID, returning `NotFound` when no row exists.
    pub fn delete_checkpoint(&mut self, checkpoint_id: &str) -> Result<(), LibraryError> {
        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let affected = tx.execute(
            "DELETE FROM checkpoints WHERE id = ?1",
            params![checkpoint_id],
        )?;
        if affected == 0 {
            return Err(LibraryError::NotFound {
                entity: "checkpoint",
                id: checkpoint_id.to_string(),
            });
        }
        tx.commit()?;
        Ok(())
    }

    /// Lists all checkpoints for a track ordered by `timestamp_ms ASC, sort_order ASC`.
    pub fn list_checkpoints(&self, track_id: &str) -> Result<Vec<Checkpoint>, LibraryError> {
        query_track(self.connection(), track_id)?;
        let mut stmt = self.connection().prepare(
            "SELECT id, track_id, name, timestamp_ms, bpm_override, count_in_beats, cue_during_playback, sort_order
             FROM checkpoints WHERE track_id = ?1 ORDER BY timestamp_ms ASC, sort_order ASC",
        )?;
        let rows = stmt.query_map(params![track_id], row_to_checkpoint)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }
}

pub(super) struct PreparedCheckpointInput {
    pub(super) name: String,
    pub(super) timestamp_i64: i64,
}

pub(super) fn prepare_checkpoint_input(
    name: &str,
    timestamp_ms: u64,
    bpm_override: Option<f64>,
    count_in_beats: u32,
) -> Result<PreparedCheckpointInput, LibraryError> {
    let name = normalize_non_empty(name, "checkpoint name cannot be empty")?;
    validate_bpm(bpm_override)?;
    if count_in_beats > MAX_COUNT_IN_BEATS {
        return Err(LibraryError::InvalidInput(
            "count-in beats must be between 0 and 64",
        ));
    }
    let timestamp_i64 = i64::try_from(timestamp_ms)
        .map_err(|_| LibraryError::InvalidInput("timestamp exceeds SQLite integer range"))?;
    Ok(PreparedCheckpointInput {
        name,
        timestamp_i64,
    })
}

fn row_to_checkpoint(row: &Row<'_>) -> rusqlite::Result<Checkpoint> {
    let raw_ts: i64 = row.get(3)?;
    let timestamp_ms = u64::try_from(raw_ts).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            3,
            rusqlite::types::Type::Integer,
            "negative checkpoint timestamp_ms".into(),
        )
    })?;
    let raw_beats: i64 = row.get(5)?;
    let count_in_beats = u32::try_from(raw_beats).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            5,
            rusqlite::types::Type::Integer,
            "out-of-range checkpoint count_in_beats".into(),
        )
    })?;
    let raw_cue: i64 = row.get(6)?;
    let cue_during_playback = match raw_cue {
        0 => false,
        1 => true,
        _ => {
            return Err(rusqlite::Error::FromSqlConversionFailure(
                6,
                rusqlite::types::Type::Integer,
                "invalid boolean cue_during_playback".into(),
            ));
        }
    };

    Ok(Checkpoint {
        id: row.get(0)?,
        track_id: row.get(1)?,
        name: row.get(2)?,
        timestamp_ms,
        bpm_override: row.get(4)?,
        count_in_beats,
        cue_during_playback,
        sort_order: row.get(7)?,
    })
}
