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
fn rename_song_trims_title_and_updates_timestamp() {
    let mut env = TestEnv::new();
    let audio = env.audio("prelude.wav", b"prelude");
    let (song, _) = env
        .store
        .import_track_as_song(&audio, Some("Old Title"), None, None)
        .expect("import");

    let renamed = env
        .store
        .rename_song(&song.id, "  Raindrop Prelude  ")
        .expect("rename song");

    assert_eq!(renamed.title, "Raindrop Prelude");
    assert!(renamed.updated_at > song.updated_at);
    assert_eq!(
        env.store.get_song(&song.id).expect("persisted song").title,
        "Raindrop Prelude"
    );
}

#[test]
fn rename_song_rejects_blank_title_without_mutating_song() {
    let mut env = TestEnv::new();
    let audio = env.audio("waltz.wav", b"waltz");
    let (song, _) = env
        .store
        .import_track_as_song(&audio, Some("Waltz in A Minor"), None, None)
        .expect("import");

    let err = env
        .store
        .rename_song(&song.id, "   \t ")
        .expect_err("blank song rename should fail");

    assert!(matches!(err, LibraryError::InvalidInput(_)));
    assert_eq!(
        env.store.get_song(&song.id).expect("song unchanged").title,
        "Waltz in A Minor"
    );
}

#[test]
fn rename_track_updates_display_label_without_touching_disk_file() {
    let mut env = TestEnv::new();
    let audio = env.audio("original_file_name.wav", b"immutable-audio");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, Some("Sonata"), Some("Raw Stem"), None)
        .expect("import");

    let renamed = env
        .store
        .rename_track(&track.id, "  Backing Track (Slow)  ")
        .expect("rename track");

    assert_eq!(renamed.label, "Backing Track (Slow)");
    assert_eq!(renamed.file_path, track.file_path);
    assert!(renamed.updated_at > track.updated_at);
    assert!(env.store.get_song(&song.id).expect("song").updated_at > song.updated_at);
    assert!(audio.exists());
    assert_eq!(
        fs::read(&audio).expect("disk audio intact"),
        b"immutable-audio"
    );
}

#[test]
fn rename_track_rejects_blank_label_without_mutating_track() {
    let mut env = TestEnv::new();
    let audio = env.audio("waltz.wav", b"waltz");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Waltz"), Some("Main Recording"), None)
        .expect("import");

    let err = env
        .store
        .rename_track(&track.id, "   ")
        .expect_err("blank track rename should fail");

    assert!(matches!(err, LibraryError::InvalidInput(_)));
    assert_eq!(
        env.store
            .get_track(&track.id)
            .expect("track unchanged")
            .label,
        "Main Recording"
    );
}

#[test]
fn delete_last_track_returns_guard_error_until_confirmed() {
    let mut env = TestEnv::new();
    let audio = env.audio("solo.wav", b"solo-audio");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, Some("Solo Piece"), None, None)
        .expect("import");

    let err = env
        .store
        .delete_track(&track.id, false)
        .expect_err("unconfirmed last track delete should trigger guard");
    assert_eq!(
        match err {
            LibraryError::LastTrackGuard { song_id, track_id } => (song_id, track_id),
            other => panic!("unexpected error variant: {other:?}"),
        },
        (song.id.clone(), track.id.clone())
    );
    assert_eq!(
        env.store
            .list_tracks(&song.id)
            .expect("still present")
            .len(),
        1
    );

    let confirmed = env
        .store
        .delete_track(&track.id, true)
        .expect("confirmed delete");
    assert_eq!(confirmed.active_track_id, None);
    assert!(
        env.store
            .list_tracks(&song.id)
            .expect("empty tracks")
            .is_empty()
    );
    assert!(audio.exists());
}

#[test]
fn delete_active_track_promotes_remaining_sibling() {
    let mut env = TestEnv::new();
    let first_audio = env.audio("v1.wav", b"v1");
    let second_audio = env.audio("v2.wav", b"v2");
    let (song, first) = env
        .store
        .import_track_as_song(&first_audio, Some("Ballade"), Some("V1"), None)
        .expect("import");
    let second = env
        .store
        .add_version(&song.id, &second_audio, Some("V2"), None)
        .expect("add v2");

    let updated = env
        .store
        .delete_track(&first.id, false)
        .expect("delete active track");
    assert_eq!(updated.active_track_id, Some(second.id));
    assert_eq!(env.store.list_tracks(&song.id).expect("remaining").len(), 1);
    assert!(first_audio.exists());
}

#[test]
fn delete_non_active_track_preserves_current_active_track() {
    let mut env = TestEnv::new();
    let first_audio = env.audio("active.wav", b"active");
    let second_audio = env.audio("alt.wav", b"alt");
    let (song, first) = env
        .store
        .import_track_as_song(&first_audio, Some("Concerto"), Some("Main"), None)
        .expect("import");
    let second = env
        .store
        .add_version(&song.id, &second_audio, Some("Alt"), None)
        .expect("add alt");

    let updated = env
        .store
        .delete_track(&second.id, false)
        .expect("delete non-active track");
    assert_eq!(updated.active_track_id, Some(first.id));
    assert_eq!(env.store.list_tracks(&song.id).expect("remaining").len(), 1);
}

#[test]
fn add_version_restores_active_track_after_confirmed_last_track_delete() {
    let mut env = TestEnv::new();
    let first_audio = env.audio("take1.wav", b"take1");
    let second_audio = env.audio("take2.wav", b"take2");

    let (song, first) = env
        .store
        .import_track_as_song(&first_audio, Some("Nocturne"), Some("Take 1"), None)
        .expect("import");
    let emptied = env
        .store
        .delete_track(&first.id, true)
        .expect("confirmed last track delete");
    assert_eq!(emptied.active_track_id, None);

    let added = env
        .store
        .add_version(&song.id, &second_audio, Some("Take 2"), None)
        .expect("add version restores active track");
    assert_eq!(
        env.store
            .get_song(&song.id)
            .expect("get_song")
            .active_track_id,
        Some(added.id)
    );
}
