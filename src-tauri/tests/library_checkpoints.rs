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
fn add_and_list_checkpoints_orders_by_timestamp_ascending() {
    let mut env = TestEnv::new();
    let audio = env.audio("sonata.wav", b"sonata");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Sonata"), None, Some(120.0))
        .expect("import");

    env.store
        .add_checkpoint(&track.id, "Coda", 90_000, None, 4, true)
        .expect("add coda");
    env.store
        .add_checkpoint(&track.id, "Intro", 0, Some(112.0), 4, false)
        .expect("add intro");
    env.store
        .add_checkpoint(&track.id, "Verse", 32_000, None, 0, false)
        .expect("add verse");

    let names: Vec<String> = env
        .store
        .list_checkpoints(&track.id)
        .expect("list checkpoints")
        .into_iter()
        .map(|cp| cp.name)
        .collect();
    assert_eq!(names, vec!["Intro", "Verse", "Coda"]);
}

#[test]
fn add_checkpoint_rejects_blank_name() {
    let mut env = TestEnv::new();
    let audio = env.audio("a.wav", b"a");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, None, None, None)
        .expect("import");

    let err = env
        .store
        .add_checkpoint(&track.id, "   \t ", 10_000, None, 4, false)
        .expect_err("blank checkpoint name should fail");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
}

#[test]
fn add_checkpoint_rejects_non_positive_bpm() {
    let mut env = TestEnv::new();
    let audio = env.audio("a.wav", b"a");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, None, None, None)
        .expect("import");

    let err = env
        .store
        .add_checkpoint(&track.id, "Chorus", 10_000, Some(-10.0), 4, true)
        .expect_err("negative BPM override should fail");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
}

#[test]
fn update_checkpoint_modifies_fields_without_altering_siblings() {
    let mut env = TestEnv::new();
    let audio = env.audio("prelude.wav", b"prelude");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, None, None, None)
        .expect("import");
    let first = env
        .store
        .add_checkpoint(&track.id, "Bridge", 40_000, None, 4, false)
        .expect("add first");
    let sibling = env
        .store
        .add_checkpoint(&track.id, "Outro", 80_000, Some(96.0), 2, false)
        .expect("add sibling");

    let updated = env
        .store
        .update_checkpoint(&first.id, "  Pre-Chorus  ", 25_000, Some(108.0), 8, true)
        .expect("update checkpoint");

    assert_eq!(updated.name, "Pre-Chorus");
    assert_eq!(updated.timestamp_ms, 25_000);
    assert_eq!(updated.bpm_override, Some(108.0));
    assert_eq!(updated.count_in_beats, 8);
    assert!(updated.cue_during_playback);
    assert_eq!(updated.sort_order, first.sort_order);

    let list = env.store.list_checkpoints(&track.id).expect("list");
    assert_eq!(list[1], sibling);
}

#[test]
fn delete_checkpoint_removes_marker_without_affecting_siblings() {
    let mut env = TestEnv::new();
    let audio = env.audio("etude.wav", b"etude");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, None, None, None)
        .expect("import");
    let drop = env
        .store
        .add_checkpoint(&track.id, "Bar 12", 12_000, None, 4, false)
        .expect("add bar 12");
    let keep = env
        .store
        .add_checkpoint(&track.id, "Bar 24", 24_000, None, 4, false)
        .expect("add bar 24");

    env.store.delete_checkpoint(&drop.id).expect("delete");
    assert_eq!(
        env.store.list_checkpoints(&track.id).expect("list"),
        vec![keep]
    );
}

#[test]
fn delete_checkpoint_rejects_unknown_id() {
    let mut env = TestEnv::new();
    let err = env
        .store
        .delete_checkpoint("missing-cp")
        .expect_err("unknown checkpoint should return NotFound");
    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "checkpoint",
            ..
        }
    ));
}

#[test]
fn add_checkpoint_rejects_unknown_track() {
    let mut env = TestEnv::new();
    let err = env
        .store
        .add_checkpoint("missing-track", "Intro", 0, None, 4, false)
        .expect_err("unknown track should return NotFound");
    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));
}

#[test]
fn update_checkpoint_rejects_unknown_checkpoint() {
    let mut env = TestEnv::new();
    let err = env
        .store
        .update_checkpoint("missing-cp", "Intro", 0, None, 4, false)
        .expect_err("unknown checkpoint should return NotFound");
    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "checkpoint",
            ..
        }
    ));
}

#[test]
fn list_checkpoints_rejects_unknown_track() {
    let env = TestEnv::new();
    let err = env
        .store
        .list_checkpoints("missing-track")
        .expect_err("unknown track should return NotFound");
    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));
}

#[test]
fn add_checkpoint_accepts_maximum_count_in_beats() {
    let mut env = TestEnv::new();
    let audio = env.audio("sonata.wav", b"sonata");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Sonata"), None, Some(120.0))
        .expect("import");

    let max_ok = env
        .store
        .add_checkpoint(&track.id, "Bridge", 12_000, None, 64, false)
        .expect("64 count-in beats should succeed");
    assert_eq!(max_ok.count_in_beats, 64);

    let checkpoints = env.store.list_checkpoints(&track.id).expect("list");
    assert_eq!(checkpoints.len(), 1);
    assert_eq!(checkpoints[0].count_in_beats, 64);
}

#[test]
fn update_checkpoint_accepts_maximum_count_in_beats() {
    let mut env = TestEnv::new();
    let audio = env.audio("sonata.wav", b"sonata");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Sonata"), None, Some(120.0))
        .expect("import");
    let seeded = env
        .store
        .add_checkpoint(&track.id, "Bridge", 12_000, None, 4, false)
        .expect("seed checkpoint");

    let updated = env
        .store
        .update_checkpoint(&seeded.id, "Bridge", 12_000, None, 64, false)
        .expect("64 count-in beats should succeed on update");
    assert_eq!(updated.count_in_beats, 64);

    let checkpoints = env.store.list_checkpoints(&track.id).expect("list");
    assert_eq!(checkpoints[0].count_in_beats, 64);
}

#[test]
fn add_checkpoint_rejects_count_in_beats_above_maximum() {
    let mut env = TestEnv::new();
    let audio = env.audio("sonata.wav", b"sonata");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Sonata"), None, Some(120.0))
        .expect("import");
    env.store
        .add_checkpoint(&track.id, "Intro", 0, None, 4, false)
        .expect("seed existing checkpoint");

    let err = env
        .store
        .add_checkpoint(&track.id, "Too Long", 15_000, None, 65, false)
        .expect_err("65 count-in beats should be rejected on add");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
    let checkpoints = env.store.list_checkpoints(&track.id).expect("list");
    assert_eq!(checkpoints.len(), 1);
    assert_eq!(checkpoints[0].name, "Intro");
}

#[test]
fn update_checkpoint_rejects_count_in_beats_above_maximum() {
    let mut env = TestEnv::new();
    let audio = env.audio("sonata.wav", b"sonata");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Sonata"), None, Some(120.0))
        .expect("import");
    let seeded = env
        .store
        .add_checkpoint(&track.id, "Bridge", 12_000, None, 64, false)
        .expect("seed checkpoint");

    let err = env
        .store
        .update_checkpoint(&seeded.id, "Bridge", 12_000, None, 65, false)
        .expect_err("65 count-in beats should be rejected on update");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
    let checkpoints = env.store.list_checkpoints(&track.id).expect("list");
    assert_eq!(checkpoints[0].count_in_beats, 64);
}
