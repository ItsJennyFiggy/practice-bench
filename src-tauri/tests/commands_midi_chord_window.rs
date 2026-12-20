use practice_bench_lib::commands::midi::set_midi_chord_window_state;
use practice_bench_lib::commands::{AppErrorCode, AppState};
use practice_bench_lib::midi::{DEFAULT_CHORD_WINDOW_MS, MAX_CHORD_WINDOW_MS, MIN_CHORD_WINDOW_MS};

/// Boundary table for the chord-window write path through
/// `set_midi_chord_window_state`, the helper the `set_midi_chord_window` IPC
/// entry delegates to.
///
/// The wire type is `u64`, so below-minimum and wrong-type JSON values
/// (negative, fractional, string) are rejected by argument deserialization
/// before the command runs; the representable hazards are the upper bound
/// and extreme values, covered below.
#[test]
fn set_midi_chord_window_state_enforces_the_documented_range() {
    let state = AppState::in_memory().expect("in-memory state");

    for accepted in [
        MIN_CHORD_WINDOW_MS,
        DEFAULT_CHORD_WINDOW_MS,
        MAX_CHORD_WINDOW_MS,
    ] {
        set_midi_chord_window_state(&state, accepted)
            .unwrap_or_else(|err| panic!("expected {accepted} ms to be accepted, got {err}"));
    }

    for rejected in [MAX_CHORD_WINDOW_MS + 1, u64::MAX] {
        let err = set_midi_chord_window_state(&state, rejected)
            .expect_err("out-of-range chord window must be rejected");
        assert_eq!(err.code, AppErrorCode::InvalidInput, "window: {rejected}");
        assert!(!err.message.is_empty());
    }
}

/// Shape of `shared/chord-window-contract.json` for the drift guard below.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedChordWindowContract {
    min_chord_window_ms: u64,
    max_chord_window_ms: u64,
    default_chord_window_ms: u64,
}

/// Drift guard: the matcher constants must match the shared contract file
/// that the frontend sync test (`src/lib/settings-contract.test.ts`) also
/// checks against, so a one-sided edit fails `cargo test` and `npm test`.
#[test]
fn chord_window_constants_match_the_shared_contract() {
    let contract: SharedChordWindowContract =
        serde_json::from_str(include_str!("../../shared/chord-window-contract.json"))
            .expect("parse shared/chord-window-contract.json");
    assert_eq!(
        contract.min_chord_window_ms, MIN_CHORD_WINDOW_MS,
        "MIN_CHORD_WINDOW_MS diverged from shared/chord-window-contract.json; update the shared file and both sides together"
    );
    assert_eq!(
        contract.max_chord_window_ms, MAX_CHORD_WINDOW_MS,
        "MAX_CHORD_WINDOW_MS diverged from shared/chord-window-contract.json; update the shared file and both sides together"
    );
    assert_eq!(
        contract.default_chord_window_ms, DEFAULT_CHORD_WINDOW_MS,
        "DEFAULT_CHORD_WINDOW_MS diverged from shared/chord-window-contract.json; update the shared file and both sides together"
    );
}
