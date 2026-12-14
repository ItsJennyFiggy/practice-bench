use std::fs;
use std::path::PathBuf;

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
        assert_eq!(store.schema_version().unwrap(), 1);

        let conn = store.connection();
        conn.execute(
            "INSERT INTO songs (id, title, notes, active_track_id, created_at, updated_at)
             VALUES ('s1', 'Alicia', '', NULL, 1, 1)",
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
    assert_eq!(reopened.schema_version().unwrap(), 1);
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
