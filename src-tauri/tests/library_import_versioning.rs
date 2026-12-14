use std::fs;
use std::path::PathBuf;

use practice_bench_lib::library::{LibraryError, LibraryStore};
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
fn import_single_file_creates_implicit_one_track_song() {
    let mut env = TestEnv::new();
    let audio = env.audio("clair_de_lune.wav", b"RIFF-audio-data");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, None, None, Some(72.0))
        .expect("import should succeed");

    assert_eq!(song.title, "clair_de_lune");
    assert_eq!(song.active_track_id.as_deref(), Some(track.id.as_str()));
    assert_eq!(track.song_id, song.id);
    assert_eq!(track.label, "clair_de_lune");
    assert_eq!(track.sort_order, 0);
    assert_eq!(track.default_bpm, Some(72.0));
    assert_eq!(track.file_size, 15);
    assert_eq!(
        env.store.list_tracks(&song.id).expect("list_tracks").len(),
        1
    );
}

#[test]
fn import_missing_file_fails_without_creating_song_row() {
    let mut env = TestEnv::new();
    let missing = env.dir.path().join("missing_track.flac");
    let err = env
        .store
        .import_track_as_song(&missing, Some("Ghost Song"), None, None)
        .expect_err("missing audio file should fail");

    assert!(matches!(err, LibraryError::Io(_)));
    let song_count: i64 = env
        .store
        .connection()
        .query_row("SELECT COUNT(*) FROM songs", [], |row| row.get(0))
        .expect("query song count");
    assert_eq!(song_count, 0);
}

#[test]
fn import_rejects_blank_explicit_title() {
    let mut env = TestEnv::new();
    let audio = env.audio("etude.wav", b"etude");
    let err = env
        .store
        .import_track_as_song(&audio, Some("   "), None, None)
        .expect_err("blank explicit title should fail");

    assert!(matches!(err, LibraryError::InvalidInput(_)));
}

#[test]
fn import_rejects_non_positive_bpm() {
    let mut env = TestEnv::new();
    let audio = env.audio("etude.wav", b"etude");
    let err = env
        .store
        .import_track_as_song(&audio, Some("Etude"), None, Some(0.0))
        .expect_err("non-positive BPM should fail");

    assert!(matches!(err, LibraryError::InvalidInput(_)));
}

#[test]
fn add_version_appends_tracks_in_ascending_sort_order() {
    let mut env = TestEnv::new();
    let master = env.audio("master.wav", b"master-bytes");
    let stem = env.audio("piano_only.wav", b"stem-bytes");
    let live = env.audio("live_take.wav", b"live-bytes");

    let (song, first) = env
        .store
        .import_track_as_song(&master, Some("Etude Op. 10"), Some("Full Mix"), None)
        .expect("initial import");
    let second = env
        .store
        .add_version(&song.id, &stem, Some("Piano Stem"), Some(120.0))
        .expect("second version");
    let third = env
        .store
        .add_version(&song.id, &live, None, None)
        .expect("third version");

    let tracks = env.store.list_tracks(&song.id).expect("list_tracks");
    let labels: Vec<&str> = tracks.iter().map(|t| t.label.as_str()).collect();
    let orders: Vec<i64> = tracks.iter().map(|t| t.sort_order).collect();

    assert_eq!(labels, vec!["Full Mix", "Piano Stem", "live_take"]);
    assert_eq!(orders, vec![0, 1, 2]);
    assert_eq!(second.song_id, song.id);
    assert_eq!(third.song_id, song.id);
    let refreshed_song = env.store.get_song(&song.id).expect("get_song");
    assert_eq!(refreshed_song.title, "Etude Op. 10");
    assert_eq!(refreshed_song.active_track_id, Some(first.id));
}

#[test]
fn get_track_returns_persisted_metadata() {
    let mut env = TestEnv::new();
    let audio = env.audio("ballade.wav", b"ballade-bytes");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Ballade No. 1"), Some("Original"), Some(88.5))
        .expect("import");

    let fetched = env.store.get_track(&track.id).expect("get_track");
    assert_eq!(fetched, track);
    assert_eq!(fetched.file_path, audio.to_string_lossy());
    assert!(!fetched.fingerprint.is_empty());
}

#[test]
fn add_version_restores_unset_active_track() {
    let mut env = TestEnv::new();
    let first_audio = env.audio("take1.wav", b"take1");
    let second_audio = env.audio("take2.wav", b"take2");

    let (song, _) = env
        .store
        .import_track_as_song(&first_audio, Some("Nocturne"), Some("Take 1"), None)
        .expect("initial import");
    env.store
        .connection()
        .execute(
            "UPDATE songs SET active_track_id = NULL WHERE id = ?1",
            [&song.id],
        )
        .expect("clear active track");

    let added = env
        .store
        .add_version(&song.id, &second_audio, Some("Take 2"), None)
        .expect("add version restores active track");
    let refreshed = env.store.get_song(&song.id).expect("get_song");
    assert_eq!(refreshed.active_track_id, Some(added.id));
    assert!(refreshed.updated_at > song.updated_at);
}

#[test]
fn add_version_rejects_unknown_song() {
    let mut env = TestEnv::new();
    let audio = env.audio("take1.wav", b"take1");
    let err = env
        .store
        .add_version("missing-song", &audio, None, None)
        .expect_err("unknown song should fail");

    assert!(matches!(err, LibraryError::NotFound { entity: "song", .. }));
}

#[test]
fn lookup_methods_return_not_found_for_unknown_ids() {
    let env = TestEnv::new();
    assert!(matches!(
        env.store.get_song("nope"),
        Err(LibraryError::NotFound { entity: "song", .. })
    ));
    assert!(matches!(
        env.store.get_track("nope"),
        Err(LibraryError::NotFound {
            entity: "track",
            ..
        })
    ));
    assert!(matches!(
        env.store.list_tracks("nope"),
        Err(LibraryError::NotFound { entity: "song", .. })
    ));
}
