use rusqlite::{Connection, TransactionBehavior};

use super::models::LibraryError;

const SCHEMA_V1: &str = r#"
CREATE TABLE IF NOT EXISTS songs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    active_track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY,
    song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    fingerprint TEXT NOT NULL,
    default_bpm REAL,
    sort_order INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tracks_song_id ON tracks(song_id, sort_order);

CREATE TABLE IF NOT EXISTS checkpoints (
    id TEXT PRIMARY KEY,
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    timestamp_ms INTEGER NOT NULL,
    bpm_override REAL,
    count_in_beats INTEGER NOT NULL DEFAULT 0,
    cue_during_playback INTEGER NOT NULL DEFAULT 0 CHECK (cue_during_playback IN (0, 1)),
    sort_order INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_track_id
    ON checkpoints(track_id, timestamp_ms, sort_order);

CREATE TABLE IF NOT EXISTS midi_bindings (
    id TEXT PRIMARY KEY,
    song_id TEXT REFERENCES songs(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    trigger_spec TEXT,
    disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_midi_bindings_global
    ON midi_bindings(action) WHERE song_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_midi_bindings_song
    ON midi_bindings(song_id, action) WHERE song_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"#;

/// Enables SQLite foreign keys, busy timeout, and runs pending migrations transactionally.
pub fn apply(conn: &mut Connection) -> Result<(), LibraryError> {
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: u32 = tx.query_row("PRAGMA user_version;", [], |row| row.get(0))?;
    if version < 1 {
        tx.execute_batch(SCHEMA_V1)?;
        tx.execute_batch("PRAGMA user_version = 1;")?;
    }
    if version < 2 {
        tx.execute_batch(
            "ALTER TABLE tracks ADD COLUMN volume_override REAL; PRAGMA user_version = 2;",
        )?;
    }
    if version < 3 {
        tx.execute_batch(
            "ALTER TABLE tracks ADD COLUMN tempo_ratio REAL;
             ALTER TABLE tracks ADD COLUMN pitch_semitones INTEGER;
             ALTER TABLE tracks ADD COLUMN fine_tune_cents INTEGER;
             PRAGMA user_version = 3;",
        )?;
    }
    if version < 4 {
        tx.execute_batch(
            "ALTER TABLE tracks ADD COLUMN loop_start_ms INTEGER;
             ALTER TABLE tracks ADD COLUMN loop_end_ms INTEGER;
             ALTER TABLE tracks ADD COLUMN loop_repeat_mode TEXT;
             ALTER TABLE tracks ADD COLUMN loop_gap_ms INTEGER;
             ALTER TABLE tracks ADD COLUMN loop_count_in_beats INTEGER;
             ALTER TABLE tracks ADD COLUMN ramp_start_ratio REAL;
             ALTER TABLE tracks ADD COLUMN ramp_target_ratio REAL;
             ALTER TABLE tracks ADD COLUMN ramp_step_ratio REAL;
             ALTER TABLE tracks ADD COLUMN ramp_repeats_per_step INTEGER;
             ALTER TABLE tracks ADD COLUMN ramp_bump_mode TEXT;
             ALTER TABLE tracks ADD COLUMN ramp_completion_mode TEXT;
             PRAGMA user_version = 4;",
        )?;
    }
    tx.commit()?;
    Ok(())
}
