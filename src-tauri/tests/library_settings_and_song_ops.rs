use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use practice_bench_lib::library::{LibraryError, LibraryStore};
use rusqlite::params;
use tempfile::TempDir;

struct TestEnv {
    dir: TempDir,
    store: LibraryStore,
}

impl TestEnv {
    fn new() -> Self {
        Self {
            dir: TempDir::new().expect("tempdir"),
            store: LibraryStore::open_in_memory().expect("in-memory store"),
        }
    }

    fn audio(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.dir.path().join(name);
        fs::write(&path, bytes).expect("fixture audio should write cleanly");
        path
    }
}

#[test]
fn set_track_default_bpm_updates_and_clears_track_bpm() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");

    let updated = env
        .store
        .set_track_default_bpm(&track.id, Some(118.5))
        .expect("set bpm");
    assert_eq!(updated.default_bpm, Some(118.5));
    assert!(updated.updated_at > song.updated_at);
    assert_eq!(
        env.store.get_song(&song.id).expect("song").updated_at,
        updated.updated_at
    );

    let cleared = env
        .store
        .set_track_default_bpm(&track.id, None)
        .expect("clear bpm");
    assert_eq!(cleared.default_bpm, None);
    assert_eq!(
        env.store.get_track(&track.id).expect("track").default_bpm,
        None
    );
}

#[test]
fn set_track_default_bpm_rejects_invalid_values_leaving_track_unchanged() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, Some(100.0))
        .expect("import");

    for invalid in [0.0, -0.0, -10.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let err = env
            .store
            .set_track_default_bpm(&track.id, Some(invalid))
            .expect_err("invalid BPM must fail");
        assert!(matches!(err, LibraryError::InvalidInput(_)));
    }
    assert_eq!(
        env.store.get_track(&track.id).expect("track").default_bpm,
        Some(100.0)
    );
}

#[test]
fn set_track_default_bpm_returns_not_found_for_unknown_track_leaving_existing_unchanged() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, Some(100.0))
        .expect("import");

    let err = env
        .store
        .set_track_default_bpm("missing-track", Some(120.0))
        .expect_err("unknown track must return NotFound");

    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));
    assert_eq!(
        env.store.get_track(&track.id).expect("track").default_bpm,
        Some(100.0)
    );
}

#[test]
fn delete_song_removes_tracks_checkpoints_and_song_bindings_without_touching_disk_file() {
    let mut env = TestEnv::new();
    let audio = env.audio("alicia.wav", b"keep me on disk");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    env.store
        .add_checkpoint(&track.id, "Bridge", 15_000, None, 4, false)
        .expect("checkpoint");
    env.store
        .connection()
        .execute(
            "INSERT INTO midi_bindings (id, song_id, action, trigger_spec, disabled)
             VALUES (?1, NULL, ?2, ?3, 0)",
            params!["global-1", "play_pause", "cc:64"],
        )
        .expect("seed global binding");
    env.store
        .connection()
        .execute(
            "INSERT INTO midi_bindings (id, song_id, action, trigger_spec, disabled)
             VALUES (?1, ?2, ?3, ?4, 0)",
            params!["song-1", song.id, "next_checkpoint", "note:60"],
        )
        .expect("seed song override");

    env.store.delete_song(&song.id).expect("delete song");

    assert!(matches!(
        env.store.get_song(&song.id),
        Err(LibraryError::NotFound { entity: "song", .. })
    ));
    assert!(matches!(
        env.store.get_track(&track.id),
        Err(LibraryError::NotFound {
            entity: "track",
            ..
        })
    ));
    assert!(env.store.list_songs().expect("songs").is_empty());

    let conn = env.store.connection();
    let checkpoint_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM checkpoints WHERE track_id = ?1",
            params![track.id],
            |row| row.get(0),
        )
        .expect("checkpoint count");
    let song_binding_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM midi_bindings WHERE song_id = ?1",
            params![song.id],
            |row| row.get(0),
        )
        .expect("song binding count");
    let global_binding_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM midi_bindings WHERE song_id IS NULL",
            [],
            |row| row.get(0),
        )
        .expect("global binding count");

    assert_eq!(checkpoint_count, 0);
    assert_eq!(song_binding_count, 0);
    assert_eq!(global_binding_count, 1);
    assert_eq!(
        fs::read(&audio).expect("disk file intact"),
        b"keep me on disk"
    );
}

#[test]
fn delete_song_returns_not_found_for_unknown_id_leaving_existing_songs_untouched() {
    let mut env = TestEnv::new();
    let audio = env.audio("kept.wav", b"kept");
    let (existing, _) = env
        .store
        .import_track_as_song(&audio, Some("Kept"), None, None)
        .expect("import");

    let err = env
        .store
        .delete_song("missing-song-id")
        .expect_err("unknown song must return NotFound");

    assert!(matches!(err, LibraryError::NotFound { entity: "song", .. }));
    assert_eq!(env.store.list_songs().expect("songs"), vec![existing]);
}

#[test]
fn app_settings_persists_lists_and_deletes_keys_preserving_value_whitespace() {
    let mut env = TestEnv::new();
    env.store.set_setting("theme", "dark").expect("set theme");
    env.store
        .set_setting("output_device", "  USB Audio Codec  ")
        .expect("set device");
    env.store
        .set_setting("theme", "light")
        .expect("overwrite theme");

    assert_eq!(
        env.store.get_setting("output_device").expect("get"),
        Some("  USB Audio Codec  ".to_string())
    );
    assert_eq!(
        env.store.list_settings().expect("list"),
        BTreeMap::from([
            (
                "output_device".to_string(),
                "  USB Audio Codec  ".to_string()
            ),
            ("theme".to_string(), "light".to_string()),
        ])
    );

    env.store.delete_setting("theme").expect("delete theme");
    assert_eq!(env.store.get_setting("theme").expect("deleted"), None);
}

#[test]
fn app_settings_rejects_blank_key_without_mutating_existing_settings() {
    let mut env = TestEnv::new();
    env.store.set_setting("theme", "dark").expect("seed theme");

    let set_err = env
        .store
        .set_setting("   ", "light")
        .expect_err("blank key set must fail");
    let get_err = env
        .store
        .get_setting("")
        .expect_err("blank key get must fail");
    let del_err = env
        .store
        .delete_setting("\t")
        .expect_err("blank key delete must fail");

    assert!(matches!(set_err, LibraryError::InvalidInput(_)));
    assert!(matches!(get_err, LibraryError::InvalidInput(_)));
    assert!(matches!(del_err, LibraryError::InvalidInput(_)));
    assert_eq!(
        env.store.list_settings().expect("list"),
        BTreeMap::from([("theme".to_string(), "dark".to_string())])
    );
}
