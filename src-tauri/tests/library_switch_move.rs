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
fn list_songs_orders_by_most_recently_updated() {
    let mut env = TestEnv::new();
    let a = env.audio("a.wav", b"a");
    let b = env.audio("b.wav", b"b");
    let (first, _) = env
        .store
        .import_track_as_song(&a, Some("First"), None, None)
        .expect("first");
    let _second = env
        .store
        .import_track_as_song(&b, Some("Second"), None, None)
        .expect("second");

    env.store
        .rename_song(&first.id, "First (Edited)")
        .expect("rename updates timestamp");
    let titles: Vec<String> = env
        .store
        .list_songs()
        .expect("list")
        .into_iter()
        .map(|s| s.title)
        .collect();
    assert_eq!(titles, vec!["First (Edited)", "Second"]);
}

#[test]
fn set_active_track_switches_version_on_same_song() {
    let mut env = TestEnv::new();
    let a = env.audio("v1.wav", b"v1");
    let b = env.audio("v2.wav", b"v2");
    let (song, _first) = env
        .store
        .import_track_as_song(&a, Some("Fugue"), None, None)
        .expect("import");
    let second = env
        .store
        .add_version(&song.id, &b, None, None)
        .expect("add v2");

    let switched = env
        .store
        .set_active_track(&song.id, &second.id)
        .expect("switch");
    assert_eq!(switched.active_track_id, Some(second.id.clone()));
    assert!(switched.updated_at > song.updated_at);
    assert_eq!(
        env.store.get_song(&song.id).expect("song").active_track_id,
        Some(second.id)
    );
}

#[test]
fn set_active_track_rejects_track_from_another_song() {
    let mut env = TestEnv::new();
    let a = env.audio("s1.wav", b"s1");
    let b = env.audio("s2.wav", b"s2");
    let (song_a, _) = env
        .store
        .import_track_as_song(&a, Some("Song A"), None, None)
        .expect("song a");
    let (_, track_b) = env
        .store
        .import_track_as_song(&b, Some("Song B"), None, None)
        .expect("song b");

    let err = env
        .store
        .set_active_track(&song_a.id, &track_b.id)
        .expect_err("cross-song track");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
}

#[test]
fn set_active_track_rejects_unknown_song() {
    let mut env = TestEnv::new();
    let a = env.audio("s1.wav", b"s1");
    let (_, track) = env
        .store
        .import_track_as_song(&a, Some("Song"), None, None)
        .expect("song");

    let err = env
        .store
        .set_active_track("missing-song", &track.id)
        .expect_err("unknown song");
    assert!(matches!(err, LibraryError::NotFound { entity: "song", .. }));
}

#[test]
fn set_active_track_rejects_unknown_track() {
    let mut env = TestEnv::new();
    let a = env.audio("s1.wav", b"s1");
    let (song, _) = env
        .store
        .import_track_as_song(&a, Some("Song"), None, None)
        .expect("song");

    let err = env
        .store
        .set_active_track(&song.id, "missing-track")
        .expect_err("unknown track");
    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));
}

#[test]
fn move_track_transfers_track_preserves_checkpoints_and_promotes_source_sibling() {
    let mut env = TestEnv::new();
    let a = env.audio("keep.wav", b"keep");
    let b = env.audio("misfiled.wav", b"misfiled");
    let c = env.audio("target.wav", b"target");
    let (source, moved_track) = env
        .store
        .import_track_as_song(&b, Some("Song A"), Some("Misfiled"), None)
        .expect("source");
    let source_sibling = env
        .store
        .add_version(&source.id, &a, Some("Keep"), None)
        .expect("sibling");
    let (target, _) = env
        .store
        .import_track_as_song(&c, Some("Song B"), Some("Main"), None)
        .expect("target");
    let cp = env
        .store
        .add_checkpoint(&moved_track.id, "Chorus", 32_000, Some(120.0), 4, true)
        .expect("checkpoint");

    let moved = env
        .store
        .move_track(&moved_track.id, &target.id, false)
        .expect("move");
    assert_eq!(moved.song_id, target.id);
    assert_eq!(moved.sort_order, 1);
    assert_eq!(moved.file_path, moved_track.file_path);
    assert_eq!(
        env.store
            .get_song(&source.id)
            .expect("source")
            .active_track_id,
        Some(source_sibling.id)
    );
    assert_eq!(
        env.store
            .list_tracks(&source.id)
            .expect("source tracks")
            .len(),
        1
    );
    assert_eq!(
        env.store
            .list_tracks(&target.id)
            .expect("target tracks")
            .len(),
        2
    );
    assert_eq!(
        env.store.list_checkpoints(&moved_track.id).expect("cps"),
        vec![cp]
    );
    assert_eq!(fs::read(&b).expect("disk file intact"), b"misfiled");
}

#[test]
fn move_track_guards_final_track_until_confirmed() {
    let mut env = TestEnv::new();
    let a = env.audio("solo.wav", b"solo");
    let b = env.audio("dest.wav", b"dest");
    let (source, solo) = env
        .store
        .import_track_as_song(&a, Some("Solo"), None, None)
        .expect("source");
    let (target, _) = env
        .store
        .import_track_as_song(&b, Some("Dest"), None, None)
        .expect("target");

    let err = env
        .store
        .move_track(&solo.id, &target.id, false)
        .expect_err("last track guard");
    assert!(matches!(err, LibraryError::LastTrackGuard { .. }));
    assert_eq!(
        env.store
            .list_tracks(&source.id)
            .expect("still present")
            .len(),
        1
    );

    let moved = env
        .store
        .move_track(&solo.id, &target.id, true)
        .expect("confirmed move");
    assert_eq!(moved.song_id, target.id);
    assert!(matches!(
        env.store.get_song(&source.id),
        Err(LibraryError::NotFound { entity: "song", .. })
    ));
    let remaining_ids: Vec<String> = env
        .store
        .list_songs()
        .expect("list songs")
        .into_iter()
        .map(|song| song.id)
        .collect();
    assert_eq!(remaining_ids, vec![target.id.clone()]);
    assert_eq!(
        env.store
            .list_tracks(&target.id)
            .expect("target tracks")
            .len(),
        2
    );
}

#[test]
fn move_track_restores_unset_target_active_track() {
    let mut env = TestEnv::new();
    let a = env.audio("src.wav", b"src");
    let b = env.audio("dst.wav", b"dst");
    let (_source, src_track) = env
        .store
        .import_track_as_song(&a, Some("Source"), None, None)
        .expect("source");
    let (target, _dst_track) = env
        .store
        .import_track_as_song(&b, Some("Target"), None, None)
        .expect("target");

    env.store
        .connection()
        .execute(
            "UPDATE songs SET active_track_id = NULL WHERE id = ?1",
            [&target.id],
        )
        .expect("clear target active track");

    env.store
        .move_track(&src_track.id, &target.id, true)
        .expect("move");
    assert_eq!(
        env.store
            .get_song(&target.id)
            .expect("target")
            .active_track_id,
        Some(src_track.id)
    );
}

#[test]
fn move_track_rejects_moving_onto_same_song() {
    let mut env = TestEnv::new();
    let a = env.audio("same.wav", b"same");
    let (song, track) = env
        .store
        .import_track_as_song(&a, Some("Same"), None, None)
        .expect("import");

    let err = env
        .store
        .move_track(&track.id, &song.id, true)
        .expect_err("same song");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
}
