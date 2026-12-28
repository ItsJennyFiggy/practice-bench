use std::fs;
use std::path::PathBuf;

use practice_bench_lib::audio::{
    LoopRepeatMode, LoopSettings, RampCompletionMode, SpeedRampConfig,
};
use practice_bench_lib::library::fingerprint::fingerprint_file;
use practice_bench_lib::library::{LibraryError, LibraryStore};
use tempfile::TempDir;

fn write_fixture(dir: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.path().join(name);
    fs::write(&path, bytes).expect("write audio fixture");
    path
}

#[test]
fn fingerprint_distinguishes_head_byte_changes_on_large_files() {
    let dir = TempDir::new().unwrap();
    let base = vec![0xAA_u8; 200_000];
    let mut head_changed = base.clone();
    head_changed[0] = 0xBB;

    let fp_base = fingerprint_file(&write_fixture(&dir, "base.wav", &base)).unwrap();
    let fp_head = fingerprint_file(&write_fixture(&dir, "head.wav", &head_changed)).unwrap();
    assert_eq!(fp_base.file_size, fp_head.file_size);
    assert_ne!(fp_base.hash, fp_head.hash);
}

#[test]
fn fingerprint_distinguishes_tail_byte_changes_on_large_files() {
    let dir = TempDir::new().unwrap();
    let base = vec![0xAA_u8; 200_000];
    let mut tail_changed = base.clone();
    tail_changed[199_999] = 0xCC;

    let fp_base = fingerprint_file(&write_fixture(&dir, "base.wav", &base)).unwrap();
    let fp_tail = fingerprint_file(&write_fixture(&dir, "tail.wav", &tail_changed)).unwrap();
    assert_eq!(fp_base.file_size, fp_tail.file_size);
    assert_ne!(fp_base.hash, fp_tail.hash);
}

#[test]
fn fingerprint_ignores_middle_bytes_beyond_head_and_tail_windows() {
    let dir = TempDir::new().unwrap();
    let base = vec![0xAA_u8; 200_000];
    let mut middle_changed = base.clone();
    middle_changed[100_000] = 0x11;

    let fp_base = fingerprint_file(&write_fixture(&dir, "base.wav", &base)).unwrap();
    let fp_mid = fingerprint_file(&write_fixture(&dir, "mid.wav", &middle_changed)).unwrap();
    assert_eq!(fp_base, fp_mid);
}

#[test]
fn fingerprint_handles_empty_and_small_files() {
    let dir = TempDir::new().unwrap();
    let fp_empty = fingerprint_file(&write_fixture(&dir, "empty.flac", b"")).unwrap();
    let fp_small_a = fingerprint_file(&write_fixture(&dir, "a.flac", b"alpha")).unwrap();
    let fp_small_b = fingerprint_file(&write_fixture(&dir, "b.flac", b"bravo")).unwrap();

    assert_eq!(fp_empty.file_size, 0);
    assert_eq!(fp_small_a.file_size, 5);
    assert_ne!(fp_empty.hash, fp_small_a.hash);
    assert_ne!(fp_small_a.hash, fp_small_b.hash);
}

#[test]
fn fingerprint_rejects_directories_and_missing_paths() {
    let dir = TempDir::new().unwrap();
    let missing = dir.path().join("does_not_exist.flac");

    assert!(matches!(
        fingerprint_file(dir.path()),
        Err(LibraryError::InvalidInput(_))
    ));
    assert!(matches!(
        fingerprint_file(&missing),
        Err(LibraryError::Io(_))
    ));
}

#[test]
fn open_file_applies_schema_idempotently_and_enforces_foreign_key_cascades() {
    let dir = TempDir::new().unwrap();
    let db_path = dir.path().join("library.sqlite");

    {
        let store = LibraryStore::open_file(&db_path).unwrap();
        assert_eq!(store.schema_version().unwrap(), 4);

        let conn = store.connection();
        conn.execute(
            "INSERT INTO songs (id, title, active_track_id, created_at, updated_at)
             VALUES ('s1', 'Alicia', NULL, 1, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tracks
             (id, song_id, label, file_path, file_size, fingerprint, default_bpm, sort_order, created_at, updated_at)
             VALUES ('t1', 's1', 'Master', '/tmp/a.flac', 10, '10:aa', NULL, 0, 1, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE songs SET active_track_id = 't1' WHERE id = 's1'",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO checkpoints
             (id, track_id, name, timestamp_ms, bpm_override, count_in_beats, cue_during_playback, sort_order)
             VALUES ('c1', 't1', 'Intro', 1000, NULL, 4, 0, 0)",
            [],
        )
        .unwrap();
    }

    let reopened = LibraryStore::open_file(&db_path).unwrap();
    assert_eq!(reopened.schema_version().unwrap(), 4);
    let conn = reopened.connection();

    conn.execute("DELETE FROM tracks WHERE id = 't1'", [])
        .unwrap();
    let active_after_track_delete: Option<String> = conn
        .query_row(
            "SELECT active_track_id FROM songs WHERE id = 's1'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    let checkpoints_after_delete: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM checkpoints WHERE track_id = 't1'",
            [],
            |r| r.get(0),
        )
        .unwrap();

    assert_eq!(active_after_track_delete, None);
    assert_eq!(checkpoints_after_delete, 0);
}

#[test]
fn open_file_upgrades_v1_database_preserving_existing_tracks_with_null_volume_override() {
    let dir = TempDir::new().unwrap();
    let db_path = dir.path().join("legacy-v1.sqlite");

    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE songs (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                active_track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE tracks (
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
            CREATE TABLE checkpoints (
                id TEXT PRIMARY KEY,
                track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL,
                bpm_override REAL,
                count_in_beats INTEGER NOT NULL DEFAULT 0,
                cue_during_playback INTEGER NOT NULL DEFAULT 0 CHECK (cue_during_playback IN (0, 1)),
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE midi_bindings (
                id TEXT PRIMARY KEY,
                song_id TEXT REFERENCES songs(id) ON DELETE CASCADE,
                action TEXT NOT NULL,
                trigger_spec TEXT,
                disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1))
            );
            CREATE TABLE app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            INSERT INTO songs (id, title, active_track_id, created_at, updated_at)
            VALUES ('s1', 'Legacy Piece', NULL, 10, 20);
            INSERT INTO tracks (id, song_id, label, file_path, file_size, fingerprint, default_bpm, sort_order, created_at, updated_at)
            VALUES ('t1', 's1', 'Original', '/tmp/legacy.flac', 4096, '4096:beef', 96.0, 0, 10, 20);
            UPDATE songs SET active_track_id = 't1' WHERE id = 's1';
            PRAGMA user_version = 1;
            "#,
        )
        .unwrap();
    }

    let mut store = LibraryStore::open_file(&db_path).unwrap();
    assert_eq!(store.schema_version().unwrap(), 4);

    let track = store.get_track("t1").unwrap();
    assert_eq!(track.label, "Original");
    assert_eq!(track.default_bpm, Some(96.0));
    assert_eq!(track.volume_override, None);
    assert_eq!(track.tempo_ratio, None);
    assert_eq!(track.pitch_semitones, None);
    assert_eq!(track.fine_tune_cents, None);

    let updated = store.set_track_volume_override("t1", Some(0.65)).unwrap();
    assert_eq!(updated.volume_override, Some(0.65));
    assert_eq!(store.get_track("t1").unwrap().volume_override, Some(0.65));
}

#[test]
fn open_file_upgrades_v2_database_preserving_existing_tracks_checkpoints_and_volume_overrides() {
    let dir = TempDir::new().unwrap();
    let db_path = dir.path().join("legacy-v2.sqlite");

    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE songs (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                active_track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE tracks (
                id TEXT PRIMARY KEY,
                song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
                label TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                fingerprint TEXT NOT NULL,
                default_bpm REAL,
                volume_override REAL,
                sort_order INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE checkpoints (
                id TEXT PRIMARY KEY,
                track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL,
                bpm_override REAL,
                count_in_beats INTEGER NOT NULL DEFAULT 0,
                cue_during_playback INTEGER NOT NULL DEFAULT 0 CHECK (cue_during_playback IN (0, 1)),
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE midi_bindings (
                id TEXT PRIMARY KEY,
                song_id TEXT REFERENCES songs(id) ON DELETE CASCADE,
                action TEXT NOT NULL,
                trigger_spec TEXT,
                disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1))
            );
            CREATE TABLE app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            INSERT INTO songs (id, title, active_track_id, created_at, updated_at)
            VALUES ('s1', 'V2 Piece', NULL, 10, 20);
            INSERT INTO tracks (id, song_id, label, file_path, file_size, fingerprint, default_bpm, volume_override, sort_order, created_at, updated_at)
            VALUES ('t1', 's1', 'Studio', '/tmp/v2.flac', 8192, '8192:cafe', 108.0, 0.72, 0, 10, 20);
            UPDATE songs SET active_track_id = 't1' WHERE id = 's1';
            INSERT INTO checkpoints (id, track_id, name, timestamp_ms, bpm_override, count_in_beats, cue_during_playback, sort_order)
            VALUES ('c1', 't1', 'Bridge', 32000, 92.0, 4, 1, 0);
            PRAGMA user_version = 2;
            "#,
        )
        .unwrap();
    }

    let mut store = LibraryStore::open_file(&db_path).unwrap();
    assert_eq!(store.schema_version().unwrap(), 4);

    let song = store.get_song("s1").unwrap();
    assert_eq!(song.title, "V2 Piece");
    assert_eq!(song.active_track_id.as_deref(), Some("t1"));

    let track = store.get_track("t1").unwrap();
    assert_eq!(track.label, "Studio");
    assert_eq!(track.default_bpm, Some(108.0));
    assert_eq!(track.volume_override, Some(0.72));
    assert_eq!(track.tempo_ratio, None);
    assert_eq!(track.pitch_semitones, None);
    assert_eq!(track.fine_tune_cents, None);

    let checkpoints = store.list_checkpoints("t1").unwrap();
    assert_eq!(checkpoints.len(), 1);
    assert_eq!(checkpoints[0].name, "Bridge");

    let updated = store
        .update_track_dsp("t1", Some(0.8), Some(-2), Some(15))
        .unwrap();
    assert_eq!(updated.tempo_ratio, Some(0.8));
    assert_eq!(updated.pitch_semitones, Some(-2));
    assert_eq!(updated.fine_tune_cents, Some(15));

    let persisted = store.get_track("t1").unwrap();
    assert_eq!(persisted.tempo_ratio, Some(0.8));
    assert_eq!(persisted.pitch_semitones, Some(-2));
    assert_eq!(persisted.fine_tune_cents, Some(15));
}

#[test]
fn open_file_upgrades_v3_database_preserving_existing_data_with_null_loop_and_ramp() {
    let dir = TempDir::new().unwrap();
    let db_path = dir.path().join("legacy-v3.sqlite");

    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE songs (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                active_track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE tracks (
                id TEXT PRIMARY KEY,
                song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
                label TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                fingerprint TEXT NOT NULL,
                default_bpm REAL,
                volume_override REAL,
                tempo_ratio REAL,
                pitch_semitones INTEGER,
                fine_tune_cents INTEGER,
                sort_order INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE checkpoints (
                id TEXT PRIMARY KEY,
                track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL,
                bpm_override REAL,
                count_in_beats INTEGER NOT NULL DEFAULT 0,
                cue_during_playback INTEGER NOT NULL DEFAULT 0 CHECK (cue_during_playback IN (0, 1)),
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE midi_bindings (
                id TEXT PRIMARY KEY,
                song_id TEXT REFERENCES songs(id) ON DELETE CASCADE,
                action TEXT NOT NULL,
                trigger_spec TEXT,
                disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1))
            );
            CREATE TABLE app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            INSERT INTO songs (id, title, active_track_id, created_at, updated_at)
            VALUES ('s1', 'V3 Piece', NULL, 10, 20);
            INSERT INTO tracks (id, song_id, label, file_path, file_size, fingerprint, default_bpm, volume_override, tempo_ratio, pitch_semitones, fine_tune_cents, sort_order, created_at, updated_at)
            VALUES ('t1', 's1', 'Studio', '/tmp/v3.flac', 8192, '8192:cafe', 108.0, 0.72, 0.85, -2, 10, 0, 10, 20);
            UPDATE songs SET active_track_id = 't1' WHERE id = 's1';
            INSERT INTO checkpoints (id, track_id, name, timestamp_ms, bpm_override, count_in_beats, cue_during_playback, sort_order)
            VALUES ('c1', 't1', 'Bridge', 32000, 92.0, 4, 1, 0);
            PRAGMA user_version = 3;
            "#,
        )
        .unwrap();
    }

    let mut store = LibraryStore::open_file(&db_path).unwrap();
    assert_eq!(store.schema_version().unwrap(), 4);

    let song = store.get_song("s1").unwrap();
    assert_eq!(song.title, "V3 Piece");
    assert_eq!(song.active_track_id.as_deref(), Some("t1"));

    let track = store.get_track("t1").unwrap();
    assert_eq!(track.volume_override, Some(0.72));
    assert_eq!(track.tempo_ratio, Some(0.85));
    assert_eq!(track.pitch_semitones, Some(-2));
    assert_eq!(track.fine_tune_cents, Some(10));
    assert_eq!(track.loop_start_ms, None);
    assert_eq!(track.loop_end_ms, None);
    assert_eq!(track.loop_repeat_mode, None);
    assert_eq!(track.loop_gap_ms, None);
    assert_eq!(track.loop_count_in_beats, None);
    assert_eq!(track.ramp_start_ratio, None);
    assert_eq!(track.ramp_target_ratio, None);
    assert_eq!(track.ramp_step_ratio, None);
    assert_eq!(track.ramp_repeats_per_step, None);
    assert_eq!(track.ramp_bump_mode, None);
    assert_eq!(track.ramp_completion_mode, None);
    assert_eq!(store.list_checkpoints("t1").unwrap().len(), 1);

    let loop_settings = LoopSettings {
        repeat_mode: LoopRepeatMode::CountIn,
        gap_ms: 2_000,
        count_in_beats: 4,
    };
    let ramp_config = SpeedRampConfig {
        start_ratio: 0.7,
        target_ratio: 1.0,
        step_ratio: 0.05,
        repeats_per_step: 2,
        bump_mode: LoopRepeatMode::CountIn,
        completion_mode: RampCompletionMode::HoldTempo,
    };
    store
        .update_track_loop("t1", Some(12_000), Some(36_000), Some(loop_settings))
        .unwrap();
    store
        .update_track_speed_ramp("t1", Some(ramp_config))
        .unwrap();

    let persisted = store.get_track("t1").unwrap();
    assert_eq!(persisted.loop_start_ms, Some(12_000));
    assert_eq!(persisted.loop_end_ms, Some(36_000));
    assert_eq!(persisted.loop_repeat_mode, Some(LoopRepeatMode::CountIn));
    assert_eq!(persisted.loop_gap_ms, Some(2_000));
    assert_eq!(persisted.loop_count_in_beats, Some(4));
    assert_eq!(persisted.ramp_start_ratio, Some(0.7));
    assert_eq!(persisted.ramp_target_ratio, Some(1.0));
    assert_eq!(persisted.ramp_step_ratio, Some(0.05));
    assert_eq!(persisted.ramp_repeats_per_step, Some(2));
    assert_eq!(persisted.ramp_bump_mode, Some(LoopRepeatMode::CountIn));
    assert_eq!(
        persisted.ramp_completion_mode,
        Some(RampCompletionMode::HoldTempo)
    );
}
