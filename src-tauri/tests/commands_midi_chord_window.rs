use std::collections::BTreeMap;

use practice_bench_lib::commands::midi::set_midi_chord_window_state;
use practice_bench_lib::commands::{AppErrorCode, AppState};
use practice_bench_lib::midi::{
    DEFAULT_CHORD_WINDOW_MS, MAX_CHORD_WINDOW_MS, MIN_CHORD_WINDOW_MS, MidiTrigger, PracticeAction,
};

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

/// Seeds the runtime with a chord binding plus a single-note binding on one
/// chord member, so the flush timing of a buffered note reveals the live
/// chord window: the note flushes once `now - started_at` exceeds the window.
fn seed_flush_timing_probe(state: &AppState) {
    state
        .with_midi_runtime(|rt| {
            rt.set_bindings(BTreeMap::from_iter([
                (PracticeAction::PreviousTrack, MidiTrigger::Note(21)),
                (
                    PracticeAction::LoopToggle,
                    MidiTrigger::chord(vec![21, 22]).expect("valid chord"),
                ),
            ]));
            Ok(())
        })
        .expect("seed bindings");
}

/// Buffers chord-member note 21 at `started_at`.
fn buffer_note(state: &AppState, started_at: u64) {
    state
        .with_midi_runtime(|rt| {
            rt.ingest_raw_bytes(&[0x90, 21, 90], started_at);
            Ok(())
        })
        .expect("runtime accessible");
}

/// Returns the actions the matcher flushes when polled at `now_ms`.
fn poll_at(state: &AppState, now_ms: u64) -> Vec<PracticeAction> {
    state
        .with_midi_runtime(|rt| Ok(rt.poll_expired(now_ms)))
        .expect("runtime accessible")
}

/// Validate-then-apply: an accepted window reaches the live matcher while a
/// rejected one is turned away before touching it, so the previously accepted
/// window stays fully in effect. The buffered note's flush timing proves the
/// live window exactly on both sides (it flushes once `now - started_at`
/// exceeds the window).
#[test]
fn set_midi_chord_window_state_validates_before_touching_the_live_matcher() {
    let state = AppState::in_memory().expect("in-memory state");
    seed_flush_timing_probe(&state);

    // Accepted side: the live matcher adopts the 200ms window — elapsed 200ms
    // is not yet past it (the 80ms factory default would have flushed here),
    // while 201ms is, flushing the buffered note's single-note action.
    set_midi_chord_window_state(&state, 200).expect("accepted window");
    buffer_note(&state, 100);
    assert!(poll_at(&state, 300).is_empty());
    assert_eq!(poll_at(&state, 301), vec![PracticeAction::PreviousTrack]);

    // Rejected side: the out-of-range window changes nothing — the live
    // window is still the accepted 200ms, neither the rejected value nor the
    // factory default, so the same flush timing must hold.
    let err = set_midi_chord_window_state(&state, MAX_CHORD_WINDOW_MS + 1)
        .expect_err("out-of-range window must be rejected");
    assert_eq!(err.code, AppErrorCode::InvalidInput);
    buffer_note(&state, 1000);
    assert!(poll_at(&state, 1200).is_empty());
    assert_eq!(poll_at(&state, 1201), vec![PracticeAction::PreviousTrack]);
}
