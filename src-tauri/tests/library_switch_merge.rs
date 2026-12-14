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
fn list_songs_orders_by_most_recently_updated() {
    let mut env = TestEnv::new();
    let a = env.audio("a.wav", b"a");
    let b = env.audio("b.wav", b"b");
    let (first, _) = env
        .store
        .import_track_as_song(&a, Some("First"), None, None)
        .expect("first");
    let (_second, _) = env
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
fn merge_songs_moves_tracks_preserves_checkpoints_and_removes_source() {
    let mut env = TestEnv::new();
    let a = env.audio("target.wav", b"target");
    let b = env.audio("source.wav", b"source");
    let (target, target_track) = env
        .store
        .import_track_as_song(&a, Some("Suite"), None, None)
        .expect("target");
    let (source, source_track) = env
        .store
        .import_track_as_song(&b, Some("Suite Alt"), None, None)
        .expect("source");
    let source_cp = env
        .store
        .add_checkpoint(&source_track.id, "Solo", 45_000, Some(110.0), 4, true)
        .expect("checkpoint");

    let merged = env
        .store
        .merge_songs(&source.id, &target.id)
        .expect("merge");
    assert_eq!(merged.active_track_id, Some(target_track.id));
    let tracks = env.store.list_tracks(&target.id).expect("tracks");
    assert_eq!(tracks.len(), 2);
    assert_eq!(
        (tracks[1].id.as_str(), tracks[1].sort_order),
        (source_track.id.as_str(), 1)
    );
    assert_eq!(
        env.store.list_checkpoints(&source_track.id).expect("cps"),
        vec![source_cp]
    );
    assert!(matches!(
        env.store.get_song(&source.id),
        Err(LibraryError::NotFound { entity: "song", .. })
    ));
}

#[test]
fn merge_songs_keeps_target_midi_overrides_and_moves_non_conflicting_source_overrides() {
    let mut env = TestEnv::new();
    let a = env.audio("target.wav", b"target");
    let b = env.audio("source.wav", b"source");
    let (target, _) = env
        .store
        .import_track_as_song(&a, Some("Target"), None, None)
        .expect("target");
    let (source, _) = env
        .store
        .import_track_as_song(&b, Some("Source"), None, None)
        .expect("source");

    env.store
        .connection()
        .execute(
            "INSERT INTO midi_bindings (id, song_id, action, trigger_spec, disabled)
             VALUES ('t1', ?1, 'play_pause', '{\"Note\":60}', 0),
                    ('s1', ?2, 'play_pause', '{\"Note\":62}', 0),
                    ('s2', ?2, 'loop_toggle', '{\"Note\":64}', 1)",
            params![target.id, source.id],
        )
        .expect("seed midi bindings");

    env.store
        .merge_songs(&source.id, &target.id)
        .expect("merge");
    let rows: Vec<(String, String, i64)> = {
        let mut stmt = env
            .store
            .connection()
            .prepare(
                "SELECT action, trigger_spec, disabled
                 FROM midi_bindings WHERE song_id = ?1 ORDER BY action ASC",
            )
            .expect("prepare");
        stmt.query_map(params![target.id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })
        .expect("query")
        .collect::<Result<_, _>>()
        .expect("collect")
    };

    assert_eq!(
        rows,
        vec![
            ("loop_toggle".to_string(), "{\"Note\":64}".to_string(), 1),
            ("play_pause".to_string(), "{\"Note\":60}".to_string(), 0),
        ]
    );
    let source_leftovers: i64 = env
        .store
        .connection()
        .query_row(
            "SELECT COUNT(*) FROM midi_bindings WHERE song_id = ?1",
            params![source.id],
            |row| row.get(0),
        )
        .expect("source count");
    assert_eq!(source_leftovers, 0);
}

#[test]
fn merge_songs_restores_target_active_track_when_target_is_empty() {
    let mut env = TestEnv::new();
    let a = env.audio("target.wav", b"target");
    let b = env.audio("source.wav", b"source");
    let (target, target_track) = env
        .store
        .import_track_as_song(&a, Some("Target"), None, None)
        .expect("target");
    let (source, source_track) = env
        .store
        .import_track_as_song(&b, Some("Source"), None, None)
        .expect("source");

    let emptied = env
        .store
        .delete_track(&target_track.id, true)
        .expect("delete last track");
    assert_eq!(emptied.active_track_id, None);

    let merged = env
        .store
        .merge_songs(&source.id, &target.id)
        .expect("merge");
    assert_eq!(merged.active_track_id, Some(source_track.id));
}

#[test]
fn merge_songs_rejects_merging_song_into_itself() {
    let mut env = TestEnv::new();
    let a = env.audio("self.wav", b"self");
    let (song, _) = env
        .store
        .import_track_as_song(&a, Some("Self"), None, None)
        .expect("import");

    let err = env
        .store
        .merge_songs(&song.id, &song.id)
        .expect_err("self-merge");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
}
