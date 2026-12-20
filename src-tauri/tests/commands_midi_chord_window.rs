use practice_bench_lib::commands::midi::set_midi_chord_window_state;
use practice_bench_lib::commands::{AppErrorCode, AppState};
use practice_bench_lib::midi::{DEFAULT_CHORD_WINDOW_MS, MAX_CHORD_WINDOW_MS, MIN_CHORD_WINDOW_MS};

/// Boundary table for the chord-window IPC entry point.
///
/// The wire type is `u64`, so below-minimum and wrong-type JSON values
/// (negative, fractional, string) are rejected by argument deserialization
/// before the command runs; the representable hazards are the upper bound
/// and extreme values, covered below.
#[test]
fn set_midi_chord_window_enforces_the_documented_range_at_the_ipc_entry() {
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
