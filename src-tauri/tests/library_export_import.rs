use std::fs;
use std::path::{Path, PathBuf};

use practice_bench_lib::audio::{
    LoopRepeatMode, LoopSettings, RampCompletionMode, SpeedRampConfig,
};
use practice_bench_lib::library::{LibraryError, LibraryImportSummary, LibraryStore};
use serde_json::{Value, json};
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

    fn export_file(&self, name: &str, contents: &Value) -> PathBuf {
        let path = self.dir.path().join(name);
        fs::write(&path, contents.to_string()).expect("export fixture should write");
        path
    }
}

fn read_json(path: &Path) -> Value {
    serde_json::from_slice(&fs::read(path).expect("read")).expect("valid json")
}

fn single_song_export(title: &str, file_path: &str, fingerprint: &str) -> Value {
    json!({
        "format_version": 1,
        "songs": [{
            "title": title,
            "active_track_index": 0,
            "tracks": [{
                "label": "Original",
                "file_path": file_path,
                "file_size": 1234,
                "fingerprint": fingerprint,
                "default_bpm": 96.0,
                "checkpoints": [{
                    "name": "Bridge",
                    "timestamp_ms": 42_000,
                    "bpm_override": null,
                    "count_in_beats": 4,
                    "cue_during_playback": true
                }]
            }]
        }]
    })
}

#[test]
fn export_then_import_round_trips_songs_tracks_and_checkpoints_preserving_order() {
    let mut source = TestEnv::new();
    let older = source.audio("older.wav", b"older song");
    let original = source.audio("original.wav", b"original take");
    let cover = source.audio("cover.wav", b"piano cover");
    source
        .store
        .import_track_as_song(&older, Some("Prelude"), None, None)
        .expect("older");
    let (song, _) = source
        .store
        .import_track_as_song(&original, Some("Alicia"), Some("Original"), Some(112.0))
        .expect("import");
    let cover_track = source
        .store
        .add_version(&song.id, &cover, Some("Piano cover"), None)
        .expect("add version");
    source
        .store
        .set_active_track(&song.id, &cover_track.id)
        .expect("switch");
    source
        .store
        .add_checkpoint(&cover_track.id, "Chorus", 61_500, Some(90.0), 2, true)
        .expect("checkpoint");
    let export_path = source.dir.path().join("library.json");
    source
        .store
        .export_library_to_file(&export_path)
        .expect("export");

    let mut target = LibraryStore::open_in_memory().expect("target store");
    let summary = target
        .import_library_from_file(&export_path)
        .expect("import");

    assert_eq!(
        summary,
        LibraryImportSummary {
            songs_imported: 2,
            songs_skipped: 0
        }
    );
    let songs = target.list_songs().expect("songs");
    let titles: Vec<_> = songs.iter().map(|s| s.title.as_str()).collect();
    assert_eq!(titles, ["Alicia", "Prelude"]);
    let tracks = target.list_tracks(&songs[0].id).expect("tracks");
    let labels: Vec<_> = tracks.iter().map(|t| t.label.as_str()).collect();
    assert_eq!(labels, ["Original", "Piano cover"]);
    assert_eq!(tracks[0].default_bpm, Some(112.0));
    assert_eq!(tracks[1].file_path, cover.to_str().expect("utf-8 path"));
    assert_eq!(tracks[1].fingerprint, cover_track.fingerprint);
    assert_eq!(
        songs[0].active_track_id.as_deref(),
        Some(tracks[1].id.as_str())
    );
    let checkpoints = target.list_checkpoints(&tracks[1].id).expect("checkpoints");
    assert_eq!(checkpoints.len(), 1);
    assert_eq!(checkpoints[0].name, "Chorus");
    assert_eq!(checkpoints[0].timestamp_ms, 61_500);
    assert_eq!(checkpoints[0].bpm_override, Some(90.0));
    assert_eq!(checkpoints[0].count_in_beats, 2);
    assert!(checkpoints[0].cue_during_playback);
}

#[test]
fn import_skips_songs_whose_track_fingerprint_already_exists_even_at_a_different_path() {
    let mut env = TestEnv::new();
    let audio = env.audio("take.wav", b"take one");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Etude"), None, None)
        .expect("import");
    let mut export = single_song_export("Etude copy", "/elsewhere/take.wav", &track.fingerprint);
    export["songs"][0]["tracks"][0]["file_size"] = json!(track.file_size);
    let path = env.export_file("library.json", &export);

    let summary = env.store.import_library_from_file(&path).expect("import");

    assert_eq!(
        summary,
        LibraryImportSummary {
            songs_imported: 0,
            songs_skipped: 1
        }
    );
    assert_eq!(env.store.list_songs().expect("songs").len(), 1);
}

#[test]
fn import_skips_duplicate_songs_within_same_export_keeping_first_entry() {
    let mut env = TestEnv::new();
    let mut export = single_song_export("First Copy", "/music/a.flac", "dup-fp");
    let mut second = export["songs"][0].clone();
    second["title"] = json!("Second Copy");
    export["songs"].as_array_mut().expect("songs").push(second);
    let path = env.export_file("library.json", &export);

    let summary = env.store.import_library_from_file(&path).expect("import");

    assert_eq!(
        summary,
        LibraryImportSummary {
            songs_imported: 1,
            songs_skipped: 1
        }
    );
    let songs = env.store.list_songs().expect("songs");
    assert_eq!(songs.len(), 1);
    assert_eq!(songs[0].title, "First Copy");
}

#[test]
fn import_merges_new_songs_without_touching_existing_library_entries() {
    let mut env = TestEnv::new();
    let audio = env.audio("existing.wav", b"existing");
    let (existing, _) = env
        .store
        .import_track_as_song(&audio, Some("Existing"), None, None)
        .expect("import");
    let path = env.export_file(
        "library.json",
        &single_song_export("Nocturne", "/music/nocturne.flac", "abc123"),
    );

    let summary = env.store.import_library_from_file(&path).expect("import");

    assert_eq!(summary.songs_imported, 1);
    let songs = env.store.list_songs().expect("songs");
    let titles: Vec<_> = songs.iter().map(|song| song.title.as_str()).collect();
    assert_eq!(titles, ["Nocturne", "Existing"]);
    assert_eq!(
        env.store.get_song(&existing.id).expect("existing"),
        existing
    );
}

#[test]
fn imported_track_with_missing_file_arrives_offline_and_relinks_with_checkpoints_intact() {
    let mut source = TestEnv::new();
    let original = source.audio("nocturne.flac", b"real audio payload");
    let (_, track) = source
        .store
        .import_track_as_song(&original, Some("Nocturne"), None, None)
        .expect("import");
    source
        .store
        .add_checkpoint(&track.id, "Bridge", 42_000, None, 4, true)
        .expect("checkpoint");
    let export_path = source.dir.path().join("library.json");
    source
        .store
        .export_library_to_file(&export_path)
        .expect("export");
    let moved = source.dir.path().join("moved-nocturne.flac");
    fs::rename(&original, &moved).expect("move audio");

    let mut target = LibraryStore::open_in_memory().expect("target");
    target
        .import_library_from_file(&export_path)
        .expect("import");

    let offline = target.list_offline_tracks().expect("offline");
    assert_eq!(offline.len(), 1);
    target
        .relink_track(&offline[0].id, &moved, false)
        .expect("fingerprint relink should succeed");
    assert!(target.list_offline_tracks().expect("offline").is_empty());
    let checkpoints = target
        .list_checkpoints(&offline[0].id)
        .expect("checkpoints");
    assert_eq!(checkpoints.len(), 1);
    assert_eq!(checkpoints[0].name, "Bridge");
}

#[test]
fn import_defaults_missing_active_track_index_to_first_track() {
    let mut env = TestEnv::new();
    let mut export = single_song_export("Nocturne", "/music/nocturne.flac", "abc123");
    export["songs"][0]["active_track_index"] = Value::Null;
    let path = env.export_file("library.json", &export);

    env.store.import_library_from_file(&path).expect("import");

    let song = &env.store.list_songs().expect("songs")[0];
    let tracks = env.store.list_tracks(&song.id).expect("tracks");
    assert_eq!(song.active_track_id.as_deref(), Some(tracks[0].id.as_str()));
}

#[test]
fn import_rejects_unsupported_format_version_without_changes() {
    let mut env = TestEnv::new();
    let mut export = single_song_export("Nocturne", "/music/nocturne.flac", "abc123");
    export["format_version"] = json!(2);
    let path = env.export_file("library.json", &export);

    let err = env
        .store
        .import_library_from_file(&path)
        .expect_err("future format should be rejected");

    assert!(matches!(err, LibraryError::InvalidExport(_)));
    assert!(env.store.list_songs().expect("songs").is_empty());
}

#[test]
fn import_rejects_blank_track_fingerprint_without_changes() {
    let mut env = TestEnv::new();
    let path = env.export_file(
        "library.json",
        &single_song_export("Nocturne", "/music/nocturne.flac", "   "),
    );

    let err = env
        .store
        .import_library_from_file(&path)
        .expect_err("blank fingerprint should be rejected");

    assert!(matches!(err, LibraryError::InvalidExport(_)));
    assert!(env.store.list_songs().expect("songs").is_empty());
}

#[test]
fn import_validates_corrupt_entries_even_when_matching_an_existing_track() {
    let mut env = TestEnv::new();
    let audio = env.audio("take.wav", b"take one");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Etude"), None, None)
        .expect("import");
    let mut export = single_song_export("   ", "/elsewhere/take.wav", &track.fingerprint);
    export["songs"][0]["tracks"][0]["file_size"] = json!(track.file_size);
    let path = env.export_file("library.json", &export);

    let err = env
        .store
        .import_library_from_file(&path)
        .expect_err("corrupt song must fail even when fingerprint matches");

    assert!(matches!(err, LibraryError::InvalidExport(_)));
}

#[test]
fn import_leaves_library_unchanged_when_a_later_entry_is_invalid() {
    let mut env = TestEnv::new();
    let audio = env.audio("existing.wav", b"existing");
    let (existing, _) = env
        .store
        .import_track_as_song(&audio, Some("Existing"), None, None)
        .expect("import");
    let mut export = single_song_export("Valid", "/music/valid.flac", "abc123");
    let mut invalid = export["songs"][0].clone();
    invalid["title"] = json!("Broken");
    invalid["tracks"][0]["fingerprint"] = json!("def456");
    invalid["active_track_index"] = json!(5);
    export["songs"].as_array_mut().expect("songs").push(invalid);
    let path = env.export_file("library.json", &export);

    let err = env
        .store
        .import_library_from_file(&path)
        .expect_err("out-of-range active track should be rejected");

    assert!(matches!(err, LibraryError::InvalidExport(_)));
    assert_eq!(env.store.list_songs().expect("songs"), vec![existing]);
}

#[test]
fn import_rejects_malformed_json() {
    let mut env = TestEnv::new();
    let path = env.dir.path().join("library.json");
    fs::write(&path, b"{ not json").expect("write");

    let err = env
        .store
        .import_library_from_file(&path)
        .expect_err("malformed JSON should be rejected");

    assert!(matches!(err, LibraryError::InvalidExport(_)));
}

#[test]
fn export_omits_songs_without_tracks() {
    let mut env = TestEnv::new();
    let audio = env.audio("solo.wav", b"solo");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, Some("Emptied"), None, None)
        .expect("import");
    env.store
        .connection()
        .execute(
            "UPDATE songs SET active_track_id = NULL WHERE id = ?1",
            [&song.id],
        )
        .expect("clear active track");
    env.store
        .connection()
        .execute("DELETE FROM tracks WHERE id = ?1", [&track.id])
        .expect("remove track row directly");
    let export_path = env.dir.path().join("library.json");

    env.store
        .export_library_to_file(&export_path)
        .expect("export");

    assert_eq!(
        read_json(&export_path),
        json!({ "format_version": 1, "songs": [] })
    );
}

#[test]
fn export_replaces_an_existing_file_without_leaving_temp_files() {
    let env = TestEnv::new();
    let export_path = env.export_file("library.json", &json!({ "stale": true }));

    env.store
        .export_library_to_file(&export_path)
        .expect("export");

    assert_eq!(
        read_json(&export_path),
        json!({ "format_version": 1, "songs": [] })
    );
    let entries: Vec<_> = fs::read_dir(env.dir.path())
        .expect("read dir")
        .map(|entry| entry.expect("entry").file_name())
        .collect();
    assert_eq!(entries, ["library.json"]);
}

#[test]
fn export_rejects_directory_path_without_leaving_temp_files() {
    let env = TestEnv::new();

    let err = env
        .store
        .export_library_to_file(env.dir.path())
        .expect_err("directory path should be rejected");

    assert!(matches!(err, LibraryError::InvalidInput(_)));
    let entries: Vec<_> = fs::read_dir(env.dir.path())
        .expect("read dir")
        .map(|entry| entry.expect("entry").file_name())
        .collect();
    assert!(entries.is_empty());
}

#[test]
fn import_accepts_checkpoint_with_maximum_count_in_beats() {
    let mut env = TestEnv::new();
    let mut export = single_song_export("Nocturne", "/music/nocturne.flac", "abc123");
    export["songs"][0]["tracks"][0]["checkpoints"] = json!([
        {
            "name": "Long Count-In",
            "timestamp_ms": 1000,
            "bpm_override": null,
            "count_in_beats": 64,
            "cue_during_playback": false
        }
    ]);
    let path = env.export_file("max-count-in.json", &export);

    let summary = env
        .store
        .import_library_from_file(&path)
        .expect("64 count-in beats should import cleanly");
    assert_eq!(summary.songs_imported, 1);

    let songs = env.store.list_songs().expect("songs");
    let tracks = env.store.list_tracks(&songs[0].id).expect("tracks");
    let checkpoints = env
        .store
        .list_checkpoints(&tracks[0].id)
        .expect("checkpoints");
    assert_eq!(checkpoints.len(), 1);
    assert_eq!(checkpoints[0].count_in_beats, 64);
}

#[test]
fn import_rejects_checkpoint_with_count_in_beats_above_maximum_without_changes() {
    let mut env = TestEnv::new();
    let existing_audio = env.audio("existing.wav", b"existing audio");
    let (existing_song, _) = env
        .store
        .import_track_as_song(&existing_audio, Some("Existing"), None, None)
        .expect("seed existing song");

    let mut export = single_song_export("Nocturne", "/music/nocturne.flac", "abc123");
    export["songs"][0]["tracks"][0]["checkpoints"] = json!([
        {
            "name": "Too Long",
            "timestamp_ms": 1000,
            "bpm_override": null,
            "count_in_beats": 65,
            "cue_during_playback": false
        }
    ]);
    let path = env.export_file("invalid-count-in.json", &export);

    let err = env
        .store
        .import_library_from_file(&path)
        .expect_err("count_in_beats above 64 should fail import");

    assert!(matches!(err, LibraryError::InvalidExport(_)));
    assert_eq!(env.store.list_songs().expect("songs"), [existing_song]);
}

#[test]
fn export_then_import_round_trips_track_volume_overrides_and_nulls() {
    let mut source = TestEnv::new();
    let silent = source.audio("silent.wav", b"silent mastering");
    let loud = source.audio("loud.wav", b"loud mastering");
    let full = source.audio("full.wav", b"full mastering");
    let quiet = source.audio("quiet.wav", b"quiet mastering");
    let (song, silent_track) = source
        .store
        .import_track_as_song(&silent, Some("Nocturne"), Some("Silent"), None)
        .expect("import silent");
    let loud_track = source
        .store
        .add_version(&song.id, &loud, Some("Loud"), None)
        .expect("add loud");
    let full_track = source
        .store
        .add_version(&song.id, &full, Some("Full"), None)
        .expect("add full");
    let quiet_track = source
        .store
        .add_version(&song.id, &quiet, Some("Quiet"), None)
        .expect("add quiet");
    source
        .store
        .set_track_volume_override(&silent_track.id, Some(0.0))
        .expect("set silent override");
    source
        .store
        .set_track_volume_override(&loud_track.id, Some(0.42))
        .expect("set loud override");
    source
        .store
        .set_track_volume_override(&full_track.id, Some(1.0))
        .expect("set full override");
    assert_eq!(
        source
            .store
            .get_track(&quiet_track.id)
            .expect("quiet")
            .volume_override,
        None
    );

    let export_path = source.dir.path().join("library.json");
    source
        .store
        .export_library_to_file(&export_path)
        .expect("export");

    let mut target = LibraryStore::open_in_memory().expect("target");
    target
        .import_library_from_file(&export_path)
        .expect("import");

    let imported_song = &target.list_songs().expect("songs")[0];
    let imported_tracks = target.list_tracks(&imported_song.id).expect("tracks");
    assert_eq!(imported_tracks.len(), 4);
    assert_eq!(imported_tracks[0].volume_override, Some(0.0));
    assert_eq!(imported_tracks[1].volume_override, Some(0.42));
    assert_eq!(imported_tracks[2].volume_override, Some(1.0));
    assert_eq!(imported_tracks[3].volume_override, None);
}

#[test]
fn import_defaults_missing_volume_override_in_legacy_v1_export_to_none() {
    let mut env = TestEnv::new();
    let legacy_export = single_song_export("Legacy V1", "/music/legacy.flac", "legacy-fp");
    assert!(
        legacy_export["songs"][0]["tracks"][0]
            .get("volume_override")
            .is_none()
    );
    let path = env.export_file("legacy-v1.json", &legacy_export);

    let summary = env
        .store
        .import_library_from_file(&path)
        .expect("legacy v1 export without volume_override should import cleanly");
    assert_eq!(summary.songs_imported, 1);

    let song = &env.store.list_songs().expect("songs")[0];
    let tracks = env.store.list_tracks(&song.id).expect("tracks");
    assert_eq!(tracks[0].volume_override, None);
}

#[test]
fn import_rejects_out_of_range_and_non_finite_volume_override_without_changes() {
    let mut env = TestEnv::new();
    let existing_audio = env.audio("existing.wav", b"existing audio");
    let (existing_song, _) = env
        .store
        .import_track_as_song(&existing_audio, Some("Existing"), None, None)
        .expect("seed existing song");

    for (name, invalid_value) in [
        ("negative.json", json!(-0.01)),
        ("above-one.json", json!(1.01)),
    ] {
        let mut export = single_song_export("Invalid Volume", "/music/invalid.flac", "bad-vol");
        export["songs"][0]["tracks"][0]["volume_override"] = invalid_value;
        let path = env.export_file(name, &export);

        let err = env
            .store
            .import_library_from_file(&path)
            .expect_err("out-of-range volume_override must fail import");
        assert!(matches!(err, LibraryError::InvalidExport(_)));
    }

    for (name, raw_literal) in [
        ("nan.json", "NaN"),
        ("inf.json", "Infinity"),
        ("neg-inf.json", "-Infinity"),
    ] {
        let raw = format!(
            r#"{{"format_version":1,"songs":[{{"title":"Bad","active_track_index":0,"tracks":[{{"label":"Orig","file_path":"/music/bad.flac","file_size":10,"fingerprint":"bad-nf","default_bpm":null,"volume_override":{raw_literal},"checkpoints":[]}}]}}]}}"#
        );
        let path = env.dir.path().join(name);
        fs::write(&path, raw).expect("write non-finite fixture");

        let err = env
            .store
            .import_library_from_file(&path)
            .expect_err("non-finite volume_override must fail import");
        assert!(matches!(err, LibraryError::InvalidExport(_)));
    }

    assert_eq!(env.store.list_songs().expect("songs"), [existing_song]);
}

#[test]
fn export_then_import_round_trips_track_dsp_overrides_and_nulls() {
    let mut source = TestEnv::new();
    let min_audio = source.audio("min.wav", b"min dsp");
    let custom_audio = source.audio("custom.wav", b"custom dsp");
    let max_audio = source.audio("max.wav", b"max dsp");
    let default_audio = source.audio("default.wav", b"default dsp");
    let (song, min_track) = source
        .store
        .import_track_as_song(&min_audio, Some("Nocturne"), Some("Min"), None)
        .expect("import min");
    let custom_track = source
        .store
        .add_version(&song.id, &custom_audio, Some("Custom"), None)
        .expect("add custom");
    let max_track = source
        .store
        .add_version(&song.id, &max_audio, Some("Max"), None)
        .expect("add max");
    let default_track = source
        .store
        .add_version(&song.id, &default_audio, Some("Default"), None)
        .expect("add default");

    source
        .store
        .update_track_dsp(&min_track.id, Some(0.3), Some(-12), Some(-50))
        .expect("set min dsp");
    source
        .store
        .update_track_dsp(&custom_track.id, Some(0.75), Some(3), Some(-15))
        .expect("set custom dsp");
    source
        .store
        .update_track_dsp(&max_track.id, Some(1.5), Some(12), Some(50))
        .expect("set max dsp");
    assert_eq!(
        source
            .store
            .get_track(&default_track.id)
            .expect("default")
            .tempo_ratio,
        None
    );

    let export_path = source.dir.path().join("library-dsp.json");
    source
        .store
        .export_library_to_file(&export_path)
        .expect("export");

    let mut target = LibraryStore::open_in_memory().expect("target");
    target
        .import_library_from_file(&export_path)
        .expect("import");

    let imported_song = &target.list_songs().expect("songs")[0];
    let imported_tracks = target.list_tracks(&imported_song.id).expect("tracks");
    assert_eq!(imported_tracks.len(), 4);

    assert_eq!(imported_tracks[0].tempo_ratio, Some(0.3));
    assert_eq!(imported_tracks[0].pitch_semitones, Some(-12));
    assert_eq!(imported_tracks[0].fine_tune_cents, Some(-50));

    assert_eq!(imported_tracks[1].tempo_ratio, Some(0.75));
    assert_eq!(imported_tracks[1].pitch_semitones, Some(3));
    assert_eq!(imported_tracks[1].fine_tune_cents, Some(-15));

    assert_eq!(imported_tracks[2].tempo_ratio, Some(1.5));
    assert_eq!(imported_tracks[2].pitch_semitones, Some(12));
    assert_eq!(imported_tracks[2].fine_tune_cents, Some(50));

    assert_eq!(imported_tracks[3].tempo_ratio, None);
    assert_eq!(imported_tracks[3].pitch_semitones, None);
    assert_eq!(imported_tracks[3].fine_tune_cents, None);
}

#[test]
fn import_defaults_missing_dsp_fields_in_legacy_export_to_none() {
    let mut env = TestEnv::new();
    let legacy_export = single_song_export("Legacy V2", "/music/legacy-v2.flac", "legacy-v2-fp");
    let track_json = &legacy_export["songs"][0]["tracks"][0];
    assert!(track_json.get("tempo_ratio").is_none());
    assert!(track_json.get("pitch_semitones").is_none());
    assert!(track_json.get("fine_tune_cents").is_none());
    let path = env.export_file("legacy-v2.json", &legacy_export);

    let summary = env
        .store
        .import_library_from_file(&path)
        .expect("legacy export without DSP fields should import cleanly");
    assert_eq!(summary.songs_imported, 1);

    let song = &env.store.list_songs().expect("songs")[0];
    let tracks = env.store.list_tracks(&song.id).expect("tracks");
    assert_eq!(tracks[0].tempo_ratio, None);
    assert_eq!(tracks[0].pitch_semitones, None);
    assert_eq!(tracks[0].fine_tune_cents, None);
}

#[test]
fn import_rejects_out_of_range_and_non_finite_track_dsp_without_changes() {
    let mut env = TestEnv::new();
    let existing_audio = env.audio("existing.wav", b"existing audio");
    let (existing_song, _) = env
        .store
        .import_track_as_song(&existing_audio, Some("Existing"), None, None)
        .expect("seed existing song");

    for (name, field, invalid_value) in [
        ("tempo-low.json", "tempo_ratio", json!(0.29)),
        ("tempo-high.json", "tempo_ratio", json!(1.51)),
        ("pitch-low.json", "pitch_semitones", json!(-13)),
        ("pitch-high.json", "pitch_semitones", json!(13)),
        ("cents-low.json", "fine_tune_cents", json!(-51)),
        ("cents-high.json", "fine_tune_cents", json!(51)),
    ] {
        let mut export = single_song_export("Invalid DSP", "/music/invalid.flac", "bad-dsp");
        export["songs"][0]["tracks"][0][field] = invalid_value;
        let path = env.export_file(name, &export);

        let err = env
            .store
            .import_library_from_file(&path)
            .expect_err("out-of-range DSP field must fail import");
        assert!(matches!(err, LibraryError::InvalidExport(_)));
    }

    for (name, raw_literal) in [
        ("dsp-nan.json", "NaN"),
        ("dsp-inf.json", "Infinity"),
        ("dsp-neg-inf.json", "-Infinity"),
    ] {
        let raw = format!(
            r#"{{"format_version":1,"songs":[{{"title":"Bad","active_track_index":0,"tracks":[{{"label":"Orig","file_path":"/music/bad.flac","file_size":10,"fingerprint":"bad-dsp-nf","default_bpm":null,"tempo_ratio":{raw_literal},"checkpoints":[]}}]}}]}}"#
        );
        let path = env.dir.path().join(name);
        fs::write(&path, raw).expect("write non-finite DSP fixture");

        let err = env
            .store
            .import_library_from_file(&path)
            .expect_err("non-finite tempo_ratio must fail import");
        assert!(matches!(err, LibraryError::InvalidExport(_)));
    }

    assert_eq!(env.store.list_songs().expect("songs"), [existing_song]);
}

#[test]
fn export_then_import_round_trips_track_loop_and_speed_ramp_config_and_nulls() {
    let mut source = TestEnv::new();
    let configured_audio = source.audio("configured.wav", b"configured loop ramp");
    let empty_audio = source.audio("empty.wav", b"empty loop ramp");
    let (song, configured_track) = source
        .store
        .import_track_as_song(&configured_audio, Some("Prelude"), Some("Configured"), None)
        .expect("import configured");
    let _empty_track = source
        .store
        .add_version(&song.id, &empty_audio, Some("Empty"), None)
        .expect("add empty");

    source
        .store
        .update_track_loop(
            &configured_track.id,
            Some(4_000),
            Some(28_000),
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::CountIn,
                gap_ms: 2_500,
                count_in_beats: 8,
            }),
        )
        .expect("save loop");
    source
        .store
        .update_track_speed_ramp(
            &configured_track.id,
            Some(SpeedRampConfig {
                start_ratio: 0.6,
                target_ratio: 1.0,
                step_ratio: 0.1,
                repeats_per_step: 4,
                bump_mode: LoopRepeatMode::Gap,
                completion_mode: RampCompletionMode::StopPlayback,
            }),
        )
        .expect("save ramp");

    let export_path = source.dir.path().join("library-loop-ramp.json");
    source
        .store
        .export_library_to_file(&export_path)
        .expect("export");

    let mut target = LibraryStore::open_in_memory().expect("target");
    target
        .import_library_from_file(&export_path)
        .expect("import");

    let imported_song = &target.list_songs().expect("songs")[0];
    let imported_tracks = target.list_tracks(&imported_song.id).expect("tracks");
    assert_eq!(imported_tracks.len(), 2);

    let first = &imported_tracks[0];
    assert_eq!(first.loop_start_ms, Some(4_000));
    assert_eq!(first.loop_end_ms, Some(28_000));
    assert_eq!(first.loop_repeat_mode, Some(LoopRepeatMode::CountIn));
    assert_eq!(first.loop_gap_ms, Some(2_500));
    assert_eq!(first.loop_count_in_beats, Some(8));
    assert_eq!(first.ramp_start_ratio, Some(0.6));
    assert_eq!(first.ramp_target_ratio, Some(1.0));
    assert_eq!(first.ramp_step_ratio, Some(0.1));
    assert_eq!(first.ramp_repeats_per_step, Some(4));
    assert_eq!(first.ramp_bump_mode, Some(LoopRepeatMode::Gap));
    assert_eq!(
        first.ramp_completion_mode,
        Some(RampCompletionMode::StopPlayback)
    );

    let second = &imported_tracks[1];
    assert_eq!(second.loop_start_ms, None);
    assert_eq!(second.loop_end_ms, None);
    assert_eq!(second.loop_repeat_mode, None);
    assert_eq!(second.loop_gap_ms, None);
    assert_eq!(second.loop_count_in_beats, None);
    assert_eq!(second.ramp_start_ratio, None);
    assert_eq!(second.ramp_target_ratio, None);
    assert_eq!(second.ramp_step_ratio, None);
    assert_eq!(second.ramp_repeats_per_step, None);
    assert_eq!(second.ramp_bump_mode, None);
    assert_eq!(second.ramp_completion_mode, None);
}

#[test]
fn import_defaults_missing_loop_and_ramp_fields_in_legacy_export_to_none() {
    let mut env = TestEnv::new();
    let legacy_export = single_song_export("Legacy V3", "/music/legacy-v3.flac", "legacy-v3-fp");
    let path = env.export_file("legacy-v3.json", &legacy_export);

    let summary = env
        .store
        .import_library_from_file(&path)
        .expect("legacy export without loop/ramp fields should import cleanly");
    assert_eq!(summary.songs_imported, 1);

    let song = &env.store.list_songs().expect("songs")[0];
    let track = &env.store.list_tracks(&song.id).expect("tracks")[0];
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
}

#[test]
fn import_rejects_invalid_loop_and_ramp_fields_without_changes() {
    let mut env = TestEnv::new();
    let existing_audio = env.audio("existing.wav", b"existing audio");
    let (existing_song, _) = env
        .store
        .import_track_as_song(&existing_audio, Some("Existing"), None, None)
        .expect("seed existing song");

    let invalid_patches: Vec<(&str, Value)> = vec![
        ("partial-loop-start.json", json!({ "loop_start_ms": 1000 })),
        ("partial-loop-end.json", json!({ "loop_end_ms": 2000 })),
        (
            "short-loop-span.json",
            json!({ "loop_start_ms": 1000, "loop_end_ms": 1499 }),
        ),
        (
            "inverted-loop-bounds.json",
            json!({ "loop_start_ms": 2000, "loop_end_ms": 1000 }),
        ),
        (
            "partial-loop-settings.json",
            json!({ "loop_repeat_mode": "gap", "loop_gap_ms": 1500 }),
        ),
        (
            "bad-loop-mode.json",
            json!({ "loop_repeat_mode": "invalid", "loop_gap_ms": 1500, "loop_count_in_beats": 4 }),
        ),
        (
            "low-loop-gap.json",
            json!({ "loop_repeat_mode": "gap", "loop_gap_ms": 499, "loop_count_in_beats": 4 }),
        ),
        (
            "high-loop-beats.json",
            json!({ "loop_repeat_mode": "count_in", "loop_gap_ms": 1500, "loop_count_in_beats": 17 }),
        ),
        ("partial-ramp.json", json!({ "ramp_start_ratio": 0.7 })),
        (
            "ramp-start-ge-target.json",
            json!({
                "ramp_start_ratio": 1.0,
                "ramp_target_ratio": 1.0,
                "ramp_step_ratio": 0.05,
                "ramp_repeats_per_step": 2,
                "ramp_bump_mode": "count_in",
                "ramp_completion_mode": "hold_tempo"
            }),
        ),
        (
            "ramp-low-step.json",
            json!({
                "ramp_start_ratio": 0.7,
                "ramp_target_ratio": 1.0,
                "ramp_step_ratio": 0.005,
                "ramp_repeats_per_step": 2,
                "ramp_bump_mode": "count_in",
                "ramp_completion_mode": "hold_tempo"
            }),
        ),
        (
            "ramp-high-repeats.json",
            json!({
                "ramp_start_ratio": 0.7,
                "ramp_target_ratio": 1.0,
                "ramp_step_ratio": 0.05,
                "ramp_repeats_per_step": 21,
                "ramp_bump_mode": "count_in",
                "ramp_completion_mode": "hold_tempo"
            }),
        ),
        (
            "ramp-bad-bump-mode.json",
            json!({
                "ramp_start_ratio": 0.7,
                "ramp_target_ratio": 1.0,
                "ramp_step_ratio": 0.05,
                "ramp_repeats_per_step": 2,
                "ramp_bump_mode": "bogus",
                "ramp_completion_mode": "hold_tempo"
            }),
        ),
        (
            "ramp-bad-completion-mode.json",
            json!({
                "ramp_start_ratio": 0.7,
                "ramp_target_ratio": 1.0,
                "ramp_step_ratio": 0.05,
                "ramp_repeats_per_step": 2,
                "ramp_bump_mode": "count_in",
                "ramp_completion_mode": "bogus"
            }),
        ),
    ];

    for (name, patch) in invalid_patches {
        let mut export = single_song_export("Invalid Loop/Ramp", "/music/bad.flac", "bad-lr");
        let obj = export["songs"][0]["tracks"][0]
            .as_object_mut()
            .expect("track object");
        for (k, v) in patch.as_object().expect("patch object") {
            obj.insert(k.clone(), v.clone());
        }
        let path = env.export_file(name, &export);
        let err = env
            .store
            .import_library_from_file(&path)
            .expect_err(&format!("{name} must fail import"));
        assert!(matches!(err, LibraryError::InvalidExport(_)), "{name}");
    }

    for (name, raw_literal) in [("ramp-nan.json", "NaN"), ("ramp-inf.json", "Infinity")] {
        let raw = format!(
            r#"{{"format_version":1,"songs":[{{"title":"Bad","active_track_index":0,"tracks":[{{"label":"Orig","file_path":"/music/bad.flac","file_size":10,"fingerprint":"bad-lr-nf","default_bpm":null,"ramp_start_ratio":{raw_literal},"ramp_target_ratio":1.0,"ramp_step_ratio":0.05,"ramp_repeats_per_step":2,"ramp_bump_mode":"count_in","ramp_completion_mode":"hold_tempo","checkpoints":[]}}]}}]}}"#
        );
        let path = env.dir.path().join(name);
        fs::write(&path, raw).expect("write non-finite ramp fixture");
        let err = env
            .store
            .import_library_from_file(&path)
            .expect_err("non-finite ramp_start_ratio must fail import");
        assert!(matches!(err, LibraryError::InvalidExport(_)));
    }

    assert_eq!(env.store.list_songs().expect("songs"), [existing_song]);
}
