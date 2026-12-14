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
fn global_midi_binding_overwrites_in_place_and_deletes_by_action() {
    let mut env = TestEnv::new();
    let first = env
        .store
        .upsert_global_midi_binding("play_pause", "cc:64")
        .expect("insert global");
    let updated = env
        .store
        .upsert_global_midi_binding("play_pause", "note:21")
        .expect("update global");

    assert_eq!(updated.id, first.id);
    assert_eq!(updated.song_id, None);
    assert_eq!(updated.trigger_spec.as_deref(), Some("note:21"));
    assert!(!updated.disabled);
    assert_eq!(env.store.list_midi_bindings(None).expect("list").len(), 1);

    env.store
        .delete_global_midi_binding("play_pause")
        .expect("delete global");
    assert!(
        env.store
            .list_midi_bindings(None)
            .expect("empty")
            .is_empty()
    );
}

#[test]
fn song_midi_override_supports_bound_disabled_and_reset_without_altering_global() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (song, _) = env
        .store
        .import_track_as_song(&audio, Some("Nocturne"), None, None)
        .expect("import");
    let global = env
        .store
        .upsert_global_midi_binding("play_pause", "cc:64")
        .expect("global");

    let bound = env
        .store
        .upsert_song_midi_override(&song.id, "play_pause", Some("chord:60+64"), false)
        .expect("song bound");
    assert_eq!(bound.song_id.as_deref(), Some(song.id.as_str()));
    assert_eq!(bound.trigger_spec.as_deref(), Some("chord:60+64"));
    assert!(!bound.disabled);

    let disabled = env
        .store
        .upsert_song_midi_override(&song.id, "play_pause", None, true)
        .expect("song disabled");
    assert_eq!(disabled.id, bound.id);
    assert_eq!(disabled.trigger_spec, None);
    assert!(disabled.disabled);

    env.store
        .reset_song_midi_override(&song.id, "play_pause")
        .expect("reset");
    assert_eq!(
        env.store
            .list_midi_bindings(Some(&song.id))
            .expect("after reset"),
        vec![global]
    );
}

#[test]
fn list_midi_bindings_scopes_globals_and_per_song_overrides() {
    let mut env = TestEnv::new();
    let audio_a = env.audio("a.wav", b"a");
    let audio_b = env.audio("b.wav", b"b");
    let (song_a, _) = env
        .store
        .import_track_as_song(&audio_a, Some("Song A"), None, None)
        .expect("song a");
    let (song_b, _) = env
        .store
        .import_track_as_song(&audio_b, Some("Song B"), None, None)
        .expect("song b");

    let global = env
        .store
        .upsert_global_midi_binding("play_pause", "cc:64")
        .expect("global");
    let override_a = env
        .store
        .upsert_song_midi_override(&song_a.id, "next_checkpoint", Some("note:60"), false)
        .expect("override a");
    env.store
        .upsert_song_midi_override(&song_b.id, "next_checkpoint", Some("note:62"), false)
        .expect("override b");

    assert_eq!(
        env.store.list_midi_bindings(None).expect("globals"),
        vec![global.clone()]
    );
    assert_eq!(
        env.store
            .list_midi_bindings(Some(&song_a.id))
            .expect("song a bindings"),
        vec![global, override_a]
    );
}

#[test]
fn song_midi_override_rejects_conflicting_disabled_and_trigger_state() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (song, _) = env
        .store
        .import_track_as_song(&audio, Some("Etude"), None, None)
        .expect("import");
    let seeded = env
        .store
        .upsert_song_midi_override(&song.id, "play_pause", Some("note:60"), false)
        .expect("seed override");

    let disabled_with_trigger = env
        .store
        .upsert_song_midi_override(&song.id, "next_checkpoint", Some("cc:66"), true)
        .expect_err("disabled with trigger must fail");
    let enabled_without_trigger = env
        .store
        .upsert_song_midi_override(&song.id, "next_checkpoint", None, false)
        .expect_err("enabled without trigger must fail");

    assert!(matches!(
        disabled_with_trigger,
        LibraryError::InvalidInput(_)
    ));
    assert!(matches!(
        enabled_without_trigger,
        LibraryError::InvalidInput(_)
    ));
    assert_eq!(
        env.store.list_midi_bindings(Some(&song.id)).expect("list"),
        vec![seeded]
    );
}

#[test]
fn midi_bindings_reject_blank_action_or_trigger_spec_leaving_existing_unchanged() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (song, _) = env
        .store
        .import_track_as_song(&audio, Some("Prelude"), None, None)
        .expect("import");
    let global = env
        .store
        .upsert_global_midi_binding("play_pause", "cc:64")
        .expect("seed global");
    let override_row = env
        .store
        .upsert_song_midi_override(&song.id, "next_checkpoint", Some("note:60"), false)
        .expect("seed override");

    for result in [
        env.store
            .upsert_global_midi_binding("  ", "cc:66")
            .map(|_| ()),
        env.store
            .upsert_global_midi_binding("loop_toggle", "   ")
            .map(|_| ()),
        env.store.delete_global_midi_binding(""),
        env.store
            .upsert_song_midi_override(&song.id, "   ", Some("cc:66"), false)
            .map(|_| ()),
        env.store
            .upsert_song_midi_override(&song.id, "loop_toggle", Some(" \t "), false)
            .map(|_| ()),
        env.store.reset_song_midi_override(&song.id, ""),
    ] {
        assert!(matches!(result, Err(LibraryError::InvalidInput(_))));
    }
    assert_eq!(
        env.store.list_midi_bindings(Some(&song.id)).expect("list"),
        vec![global, override_row]
    );
}

#[test]
fn song_midi_bindings_reject_unknown_song_without_mutating_globals() {
    let mut env = TestEnv::new();
    let global = env
        .store
        .upsert_global_midi_binding("play_pause", "cc:64")
        .expect("global");

    let upsert_err = env
        .store
        .upsert_song_midi_override("missing-song", "play_pause", Some("note:21"), false)
        .expect_err("unknown song upsert must fail");
    let reset_err = env
        .store
        .reset_song_midi_override("missing-song", "play_pause")
        .expect_err("unknown song reset must fail");
    let list_err = env
        .store
        .list_midi_bindings(Some("missing-song"))
        .expect_err("unknown song list must fail");

    assert!(matches!(
        upsert_err,
        LibraryError::NotFound { entity: "song", .. }
    ));
    assert!(matches!(
        reset_err,
        LibraryError::NotFound { entity: "song", .. }
    ));
    assert!(matches!(
        list_err,
        LibraryError::NotFound { entity: "song", .. }
    ));
    assert_eq!(
        env.store.list_midi_bindings(None).expect("globals"),
        vec![global]
    );
}
