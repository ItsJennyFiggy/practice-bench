use std::collections::BTreeSet;
use std::sync::{Arc, mpsc};

use practice_bench_lib::audio::{AudioError, AudioOutputHost, DecodedAudio};
use practice_bench_lib::commands::audio::{
    load_track_audio_with_decoder, unload_track_audio_state,
};
use practice_bench_lib::commands::{AppError, AppErrorCode, AppState};
use practice_bench_lib::library::LibraryError;
use practice_bench_lib::midi::MidiBridgeError;
use tempfile::TempDir;

#[test]
fn app_state_creates_missing_data_folder_and_persists_across_restarts() {
    let temp = TempDir::new().expect("tempdir");
    let data_dir = temp.path().join("nested").join("app-data");

    {
        let state = AppState::open_in_dir(&data_dir).expect("open app state");
        assert!(data_dir.join("practice-bench.sqlite3").is_file());
        state
            .with_library(|store| store.set_setting("theme", "light"))
            .expect("set setting");
    }

    let reopened = AppState::open_in_dir(&data_dir).expect("reopen app state");
    let stored = reopened
        .with_library(|store| store.get_setting("theme"))
        .expect("get setting");
    assert_eq!(stored.as_deref(), Some("light"));
}

#[test]
fn app_error_maps_guard_and_mismatch_errors_to_stable_ipc_codes() {
    let cases = [
        (
            LibraryError::LastTrackGuard {
                song_id: "s1".to_string(),
                track_id: "t1".to_string(),
            },
            "last_track_guard",
        ),
        (
            LibraryError::FingerprintMismatch {
                track_id: "t1".to_string(),
                expected: "aaa".to_string(),
                actual: "bbb".to_string(),
            },
            "fingerprint_mismatch",
        ),
        (
            LibraryError::NotFound {
                entity: "song",
                id: "s1".to_string(),
            },
            "not_found",
        ),
        (LibraryError::InvalidInput("blank"), "invalid_input"),
        (
            LibraryError::InvalidExport("bad version".to_string()),
            "invalid_export",
        ),
    ];

    for (err, expected_code) in cases {
        let app_err = AppError::from(err);
        let json = serde_json::to_value(&app_err).expect("serialize AppError");
        assert_eq!(json["code"], expected_code);
        assert!(!json["message"].as_str().expect("message").is_empty());
    }
}

#[test]
fn app_state_with_library_surfaces_internal_error_when_mutex_is_poisoned() {
    let state = Arc::new(AppState::in_memory().expect("in-memory state"));
    let poisoned = Arc::clone(&state);

    let join_res = std::thread::spawn(move || {
        let _ = poisoned.with_library(|_| -> Result<(), LibraryError> {
            panic!("simulated panic while holding library lock");
        });
    })
    .join();
    assert!(join_res.is_err());

    let err = state
        .with_library(|_| Ok(()))
        .expect_err("poisoned mutex should return AppError");
    assert_eq!(err.code, AppErrorCode::Internal);
    assert!(!err.message.is_empty());
}

#[test]
fn audio_output_host_is_send_sync_and_shuts_down_cleanly_without_opening_hardware() {
    fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<AudioOutputHost>();
    assert_send_sync::<AppState>();

    let host = AudioOutputHost::new().expect("spawn audio host thread");
    host.close();
}

#[test]
fn app_error_maps_audio_errors_to_stable_ipc_codes() {
    let cases = [
        (
            AudioError::Io(std::io::Error::new(std::io::ErrorKind::NotFound, "missing")),
            "io",
        ),
        (AudioError::Decode("bad header".to_string()), "audio_decode"),
        (
            AudioError::UnsupportedTrack("zero sample rate"),
            "unsupported_track",
        ),
        (AudioError::InvalidInput("no track loaded"), "invalid_input"),
        (
            AudioError::Output("device busy".to_string()),
            "audio_output",
        ),
    ];

    for (err, expected_code) in cases {
        let app_err = AppError::from(err);
        let json = serde_json::to_value(&app_err).expect("serialize AppError");
        assert_eq!(json["code"], expected_code);
        assert!(!json["message"].as_str().expect("message").is_empty());
    }
}

#[test]
fn app_state_with_audio_session_surfaces_internal_error_when_mutex_is_poisoned() {
    let state = Arc::new(AppState::in_memory().expect("in-memory state"));
    let poisoned = Arc::clone(&state);

    let join_res = std::thread::spawn(move || {
        let _ = poisoned.with_audio_session(|_| -> Result<(), AudioError> {
            panic!("simulated panic while holding audio session lock");
        });
    })
    .join();
    assert!(join_res.is_err());

    let err = state
        .with_audio_session(|_| Ok(()))
        .expect_err("poisoned audio session mutex should return AppError");
    assert_eq!(err.code, AppErrorCode::Internal);
    assert!(!err.message.is_empty());
}

#[test]
fn app_error_maps_midi_bridge_errors_to_stable_ipc_codes() {
    let cases = [
        (
            MidiBridgeError::Init("no coremidi".to_string()),
            "midi_init",
        ),
        (MidiBridgeError::Connect("busy".to_string()), "midi_connect"),
        (
            MidiBridgeError::PortNotFound("Roland".to_string()),
            "midi_port_not_found",
        ),
    ];

    for (err, expected_code) in cases {
        let app_err = AppError::from(err);
        let json = serde_json::to_value(&app_err).expect("serialize AppError");
        assert_eq!(json["code"], expected_code);
        assert!(!json["message"].as_str().expect("message").is_empty());
    }
}

#[test]
fn app_state_with_midi_runtime_surfaces_internal_error_when_mutex_is_poisoned() {
    let state = Arc::new(AppState::in_memory().expect("in-memory state"));
    let poisoned = Arc::clone(&state);

    let join_res = std::thread::spawn(move || {
        let _ = poisoned.with_midi_runtime(|_| -> Result<(), MidiBridgeError> {
            panic!("simulated panic while holding midi runtime lock");
        });
    })
    .join();
    assert!(join_res.is_err());

    let err = state
        .with_midi_runtime(|_| Ok(()))
        .expect_err("poisoned midi runtime mutex should return AppError");
    assert_eq!(err.code, AppErrorCode::Internal);
    assert!(!err.message.is_empty());
}

#[test]
fn app_error_codes_match_shared_ipc_contract() {
    let manifest: Vec<String> =
        serde_json::from_str(include_str!("../../shared/ipc-error-codes.json"))
            .expect("parse shared/ipc-error-codes.json");
    let manifest_codes: BTreeSet<String> = manifest.iter().cloned().collect();
    assert_eq!(
        manifest_codes.len(),
        manifest.len(),
        "shared/ipc-error-codes.json contains duplicate entries"
    );

    let mut rust_codes = BTreeSet::new();
    for &code in AppErrorCode::ALL {
        let serialized = serde_json::to_value(code).expect("serialize AppErrorCode");
        assert_eq!(
            serialized,
            serde_json::Value::String(code.as_str().to_string())
        );
        assert!(
            rust_codes.insert(code.as_str().to_string()),
            "duplicate AppErrorCode wire string: {}",
            code.as_str()
        );
    }

    assert_eq!(
        rust_codes, manifest_codes,
        "Rust AppErrorCode diverged from shared/ipc-error-codes.json; update shared/ipc-error-codes.json and src/lib/api.ts"
    );
}

fn synthetic_audio(duration_ms: u64, value: f32) -> DecodedAudio {
    let sample_rate = 48_000_u32;
    let channels = 2_u16;
    let frames = usize::try_from((duration_ms * u64::from(sample_rate)) / 1_000).unwrap_or(480);
    DecodedAudio {
        sample_rate,
        channels,
        duration_ms,
        samples: vec![value; frames * usize::from(channels)],
    }
}

#[test]
fn stops_playback_immediately_when_switching_to_another_track() {
    let temp = TempDir::new().expect("tempdir");
    let path1 = temp.path().join("track1.flac");
    let path2 = temp.path().join("track2.flac");
    std::fs::write(&path1, b"first-version-bytes").expect("write track1");
    std::fs::write(&path2, b"second-version-bytes").expect("write track2");

    let state = Arc::new(AppState::in_memory().expect("in-memory state"));
    let (track1_id, track2_id) = state
        .with_library(|store| {
            let (song, t1) = store.import_track_as_song(&path1, Some("Song"), Some("V1"), None)?;
            let t2 = store.add_version(&song.id, &path2, Some("V2"), None)?;
            Ok((t1.id, t2.id))
        })
        .expect("seed tracks");

    load_track_audio_with_decoder(&state, track1_id.clone(), 64, |_| {
        Ok(synthetic_audio(10_000, 0.25))
    })
    .expect("load first track");
    let playing = state
        .with_audio_session(|session| session.set_playing(true))
        .expect("start playback");
    assert!(playing.is_playing);

    let (decoding_started_tx, decoding_started_rx) = mpsc::channel();
    let (release_decode_tx, release_decode_rx) = mpsc::channel();
    let worker_state = Arc::clone(&state);
    let worker_t2 = track2_id.clone();
    let handle = std::thread::spawn(move || {
        load_track_audio_with_decoder(&worker_state, worker_t2, 64, |_| {
            decoding_started_tx.send(()).expect("signal decode start");
            release_decode_rx.recv().expect("wait to finish decode");
            Ok(synthetic_audio(20_000, 0.5))
        })
    });

    decoding_started_rx.recv().expect("decode started");
    let mid_load = state
        .with_audio_session(|session| session.snapshot())
        .expect("mid-load snapshot");
    assert!(!mid_load.is_playing);
    assert_eq!(mid_load.track_id, None);

    release_decode_tx.send(()).expect("release decode");
    let loaded = handle.join().expect("join load").expect("second load ok");
    assert_eq!(loaded.track_id, track2_id);
    assert!(!loaded.snapshot.is_playing);
}

#[test]
fn keeps_the_newly_loaded_track_even_if_an_earlier_track_finishes_loading_late() {
    let temp = TempDir::new().expect("tempdir");
    let path1 = temp.path().join("slow.flac");
    let path2 = temp.path().join("fast.flac");
    std::fs::write(&path1, b"slow-version-bytes").expect("write slow");
    std::fs::write(&path2, b"fast-version-bytes").expect("write fast");

    let state = Arc::new(AppState::in_memory().expect("in-memory state"));
    let (slow_id, fast_id) = state
        .with_library(|store| {
            let (song, t1) =
                store.import_track_as_song(&path1, Some("Song"), Some("Slow"), None)?;
            let t2 = store.add_version(&song.id, &path2, Some("Fast"), None)?;
            Ok((t1.id, t2.id))
        })
        .expect("seed tracks");

    let (slow_started_tx, slow_started_rx) = mpsc::channel();
    let (release_slow_tx, release_slow_rx) = mpsc::channel();
    let slow_state = Arc::clone(&state);
    let slow_id_worker = slow_id.clone();
    let slow_handle = std::thread::spawn(move || {
        load_track_audio_with_decoder(&slow_state, slow_id_worker, 64, |_| {
            slow_started_tx.send(()).expect("signal slow decode");
            release_slow_rx.recv().expect("release slow decode");
            Ok(synthetic_audio(10_000, 0.25))
        })
    });

    slow_started_rx.recv().expect("slow decode in flight");
    let fast_loaded = load_track_audio_with_decoder(&state, fast_id.clone(), 64, |_| {
        Ok(synthetic_audio(25_000, 0.75))
    })
    .expect("fast load succeeds");
    assert_eq!(fast_loaded.track_id, fast_id);

    release_slow_tx.send(()).expect("finish slow decode late");
    let _ = slow_handle
        .join()
        .expect("join slow load")
        .expect("slow call ok");

    let current = state
        .with_audio_session(|session| session.snapshot())
        .expect("current snapshot");
    assert_eq!(current.track_id.as_deref(), Some(fast_id.as_str()));
    assert_eq!(current.duration_ms, 25_000);
}

#[test]
fn keeps_playback_unloaded_even_if_an_earlier_track_load_finishes_late() {
    let temp = TempDir::new().expect("tempdir");
    let path1 = temp.path().join("pending.flac");
    std::fs::write(&path1, b"pending-version-bytes").expect("write pending");

    let state = Arc::new(AppState::in_memory().expect("in-memory state"));
    let track_id = state
        .with_library(|store| {
            let (_, t1) =
                store.import_track_as_song(&path1, Some("Song"), Some("Pending"), None)?;
            Ok(t1.id)
        })
        .expect("seed track");

    let (started_tx, started_rx) = mpsc::channel();
    let (release_tx, release_rx) = mpsc::channel();
    let worker_state = Arc::clone(&state);
    let worker_track_id = track_id.clone();
    let handle = std::thread::spawn(move || {
        load_track_audio_with_decoder(&worker_state, worker_track_id, 64, |_| {
            started_tx.send(()).expect("signal decode start");
            release_rx.recv().expect("release decode");
            Ok(synthetic_audio(12_000, 0.4))
        })
    });

    started_rx.recv().expect("decode in flight");
    let unloaded = unload_track_audio_state(&state).expect("unload ok");
    assert_eq!(unloaded.track_id, None);

    release_tx.send(()).expect("finish decode");
    let _ = handle.join().expect("join load").expect("load call ok");

    let current = state
        .with_audio_session(|session| session.snapshot())
        .expect("current snapshot");
    assert_eq!(current.track_id, None);
    assert!(!current.is_playing);
}
