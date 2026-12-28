use std::fs;
use std::path::PathBuf;

use practice_bench_lib::audio::{
    LoopRepeatMode, LoopSettings, RampCompletionMode, SpeedRampConfig,
};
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
        fs::write(&path, bytes).expect("fixture audio writes cleanly");
        path
    }
}

#[test]
fn is_track_online_reflects_disk_presence_without_mutating_metadata() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"song-bytes");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Song"), None, None)
        .expect("import");

    assert!(env.store.is_track_online(&track.id).expect("online check"));
    fs::remove_file(&audio).expect("remove audio");
    assert!(!env.store.is_track_online(&track.id).expect("offline check"));
    assert_eq!(
        env.store.get_track(&track.id).expect("still persisted"),
        track
    );
}

#[test]
fn list_offline_tracks_returns_missing_files_while_preserving_checkpoints() {
    let mut env = TestEnv::new();
    let online_path = env.audio("online.wav", b"online");
    let missing_path = env.audio("missing.wav", b"missing");
    let (_, _online) = env
        .store
        .import_track_as_song(&online_path, None, None, None)
        .expect("online");
    let (_, missing) = env
        .store
        .import_track_as_song(&missing_path, None, None, None)
        .expect("missing");
    let cp = env
        .store
        .add_checkpoint(&missing.id, "Bridge", 42_000, Some(110.0), 4, false)
        .expect("checkpoint");

    fs::remove_file(&missing_path).expect("delete missing file");
    let offline = env.store.list_offline_tracks().expect("list offline");
    assert_eq!(offline, vec![missing.clone()]);
    assert_eq!(
        env.store
            .list_checkpoints(&missing.id)
            .expect("checkpoints intact"),
        vec![cp]
    );
}

#[test]
fn relink_track_updates_path_preserves_checkpoints_and_bumps_timestamps() {
    let mut env = TestEnv::new();
    let old_path = env.audio("old_name.wav", b"identical-audio-content");
    let (song, track) = env
        .store
        .import_track_as_song(&old_path, Some("Nocturne"), None, None)
        .expect("import");
    let cp = env
        .store
        .add_checkpoint(&track.id, "Recap", 60_000, None, 4, true)
        .expect("checkpoint");

    let new_dir = TempDir::new().expect("moved dir");
    let new_path = new_dir.path().join("renamed_in_nas.wav");
    fs::rename(&old_path, &new_path).expect("simulate user moving file");

    let relinked = env
        .store
        .relink_track(&track.id, &new_path, false)
        .expect("relink");
    assert_eq!(relinked.file_path, new_path.to_string_lossy());
    assert_eq!(relinked.fingerprint, track.fingerprint);
    assert!(relinked.updated_at > track.updated_at);
    assert!(env.store.get_song(&song.id).expect("song").updated_at > song.updated_at);
    assert_eq!(
        env.store.list_checkpoints(&track.id).expect("checkpoints"),
        vec![cp]
    );
    assert!(env.store.is_track_online(&track.id).expect("online again"));
}

#[test]
fn relink_track_preserves_saved_dsp_overrides() {
    let mut env = TestEnv::new();
    let old_path = env.audio("dsp_old.wav", b"identical-dsp-audio");
    let (_, track) = env
        .store
        .import_track_as_song(&old_path, Some("Etude"), None, None)
        .expect("import");
    env.store
        .update_track_dsp(&track.id, Some(0.75), Some(-3), Some(20))
        .expect("save dsp overrides");

    let new_dir = TempDir::new().expect("moved dir");
    let new_path = new_dir.path().join("dsp_moved.wav");
    fs::rename(&old_path, &new_path).expect("move audio");

    let offline = env.store.list_offline_tracks().expect("list offline");
    assert_eq!(offline.len(), 1);
    assert_eq!(offline[0].tempo_ratio, Some(0.75));
    assert_eq!(offline[0].pitch_semitones, Some(-3));
    assert_eq!(offline[0].fine_tune_cents, Some(20));

    let relinked = env
        .store
        .relink_track(&track.id, &new_path, false)
        .expect("relink");
    assert_eq!(relinked.tempo_ratio, Some(0.75));
    assert_eq!(relinked.pitch_semitones, Some(-3));
    assert_eq!(relinked.fine_tune_cents, Some(20));

    let persisted = env.store.get_track(&track.id).expect("persisted track");
    assert_eq!(persisted.tempo_ratio, Some(0.75));
    assert_eq!(persisted.pitch_semitones, Some(-3));
    assert_eq!(persisted.fine_tune_cents, Some(20));
}

#[test]
fn relink_track_preserves_saved_loop_and_speed_ramp_config() {
    let mut env = TestEnv::new();
    let old_path = env.audio("loop_old.wav", b"identical-loop-audio");
    let (_, track) = env
        .store
        .import_track_as_song(&old_path, Some("Etude"), None, None)
        .expect("import");
    env.store
        .update_track_loop(
            &track.id,
            Some(8_000),
            Some(24_000),
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Gap,
                gap_ms: 1_500,
                count_in_beats: 4,
            }),
        )
        .expect("save loop");
    env.store
        .update_track_speed_ramp(
            &track.id,
            Some(SpeedRampConfig {
                start_ratio: 0.65,
                target_ratio: 1.0,
                step_ratio: 0.05,
                repeats_per_step: 3,
                bump_mode: LoopRepeatMode::CountIn,
                completion_mode: RampCompletionMode::RestartCycle,
            }),
        )
        .expect("save speed ramp");

    let new_dir = TempDir::new().expect("moved dir");
    let new_path = new_dir.path().join("loop_moved.wav");
    fs::rename(&old_path, &new_path).expect("move audio");

    let offline = env.store.list_offline_tracks().expect("list offline");
    assert_eq!(offline.len(), 1);
    assert_eq!(offline[0].loop_start_ms, Some(8_000));
    assert_eq!(offline[0].loop_end_ms, Some(24_000));
    assert_eq!(offline[0].loop_repeat_mode, Some(LoopRepeatMode::Gap));
    assert_eq!(offline[0].ramp_start_ratio, Some(0.65));
    assert_eq!(
        offline[0].ramp_completion_mode,
        Some(RampCompletionMode::RestartCycle)
    );

    let relinked = env
        .store
        .relink_track(&track.id, &new_path, false)
        .expect("relink");
    assert_eq!(relinked.loop_start_ms, Some(8_000));
    assert_eq!(relinked.loop_end_ms, Some(24_000));
    assert_eq!(relinked.loop_repeat_mode, Some(LoopRepeatMode::Gap));
    assert_eq!(relinked.loop_gap_ms, Some(1_500));
    assert_eq!(relinked.loop_count_in_beats, Some(4));
    assert_eq!(relinked.ramp_start_ratio, Some(0.65));
    assert_eq!(relinked.ramp_target_ratio, Some(1.0));
    assert_eq!(relinked.ramp_step_ratio, Some(0.05));
    assert_eq!(relinked.ramp_repeats_per_step, Some(3));
    assert_eq!(relinked.ramp_bump_mode, Some(LoopRepeatMode::CountIn));
    assert_eq!(
        relinked.ramp_completion_mode,
        Some(RampCompletionMode::RestartCycle)
    );
}

#[test]
fn relink_track_rejects_mismatched_fingerprint_without_confirmation() {
    let mut env = TestEnv::new();
    let orig = env.audio("orig.wav", b"original-audio");
    let different = env.audio("different.wav", b"completely-different-audio");
    let (_, track) = env
        .store
        .import_track_as_song(&orig, None, None, None)
        .expect("import");

    let err = env
        .store
        .relink_track(&track.id, &different, false)
        .expect_err("fingerprint mismatch should reject without confirmation");
    assert!(matches!(err, LibraryError::FingerprintMismatch { .. }));
    assert_eq!(env.store.get_track(&track.id).expect("unchanged"), track);
}

#[test]
fn relink_track_updates_fingerprint_and_size_when_mismatch_confirmed() {
    let mut env = TestEnv::new();
    let orig = env.audio("orig.wav", b"short");
    let remaster = env.audio("remaster.wav", b"remastered-longer-audio");
    let (_, track) = env
        .store
        .import_track_as_song(&orig, None, None, None)
        .expect("import");

    let relinked = env
        .store
        .relink_track(&track.id, &remaster, true)
        .expect("confirmed mismatch relink");
    assert_eq!(relinked.file_path, remaster.to_string_lossy());
    assert_eq!(relinked.file_size, 23);
    assert_ne!(relinked.fingerprint, track.fingerprint);
}

#[test]
fn discover_sibling_relinks_matches_other_offline_tracks_in_same_folder() {
    let mut env = TestEnv::new();
    let track_a_orig = env.audio("a_old.wav", b"track-a-payload");
    let track_b_orig = env.audio("b_old.wav", b"track-b-payload-extra");
    let (song_a, track_a) = env
        .store
        .import_track_as_song(&track_a_orig, Some("A"), None, None)
        .expect("a");
    let (song_b, track_b) = env
        .store
        .import_track_as_song(&track_b_orig, Some("B"), None, None)
        .expect("b");

    let nas_dir = TempDir::new().expect("nas dir");
    let moved_a = nas_dir.path().join("a_moved.wav");
    let moved_b = nas_dir.path().join("b_moved.wav");
    fs::rename(&track_a_orig, &moved_a).expect("move a");
    fs::rename(&track_b_orig, &moved_b).expect("move b");

    env.store
        .relink_track(&track_a.id, &moved_a, false)
        .expect("relink a manually");
    let candidates = env
        .store
        .discover_sibling_relinks(nas_dir.path(), Some(&track_a.id))
        .expect("discover siblings");

    assert_eq!(candidates.len(), 1);
    assert_eq!(candidates[0].track_id, track_b.id);
    assert_eq!(candidates[0].song_id, song_b.id);
    assert_eq!(candidates[0].label, track_b.label);
    assert_eq!(candidates[0].old_path, track_b.file_path);
    assert_eq!(candidates[0].matched_path, moved_b.to_string_lossy());
    assert_ne!(song_a.id, song_b.id);
}

#[test]
fn discover_sibling_relinks_skips_online_tracks_and_excluded_track() {
    let mut env = TestEnv::new();
    let online_orig = env.audio("online.wav", b"online-content");
    let offline_orig = env.audio("offline.wav", b"offline-content");
    let (_, _online) = env
        .store
        .import_track_as_song(&online_orig, None, None, None)
        .expect("online");
    let (_, offline) = env
        .store
        .import_track_as_song(&offline_orig, None, None, None)
        .expect("offline");

    let search_dir = TempDir::new().expect("search dir");
    fs::copy(&online_orig, search_dir.path().join("online_copy.wav")).expect("copy online");
    fs::rename(&offline_orig, search_dir.path().join("offline_moved.wav")).expect("move offline");

    let candidates = env
        .store
        .discover_sibling_relinks(search_dir.path(), Some(&offline.id))
        .expect("discover");
    assert!(candidates.is_empty());
}

#[test]
fn discover_sibling_relinks_rejects_non_directory_path() {
    let env = TestEnv::new();
    let file_path = env.audio("not_a_dir.wav", b"bytes");

    let err = env
        .store
        .discover_sibling_relinks(&file_path, None)
        .expect_err("file path should be rejected as non-directory");
    assert!(matches!(err, LibraryError::InvalidInput(_)));
}
