use std::collections::BTreeSet;
use std::sync::Arc;

use practice_bench_lib::audio::{AudioError, AudioOutputHost};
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
