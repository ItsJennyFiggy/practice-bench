use std::sync::Arc;

use practice_bench_lib::commands::{AppError, AppState};
use practice_bench_lib::library::LibraryError;
use tempfile::TempDir;

#[test]
fn app_state_open_in_dir_creates_nested_directory_and_persists_library_across_reopen() {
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
    assert_eq!(err.code, "internal");
    assert!(!err.message.is_empty());
}
