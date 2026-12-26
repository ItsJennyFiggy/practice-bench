use practice_bench_lib::commands::AppState;
use practice_bench_lib::commands::midi::{disconnect_midi_port_state, select_midi_port_state};
use practice_bench_lib::midi::{MidiConnectionState, PortReconcileAction};

/// Command-level wiring for the user-disconnect latch: the IPC bodies
/// themselves (not just the bridge state machine) must set and clear the
/// latch, proven here against the real `AppState` with a synthetic port list
/// so no OS MIDI hardware is involved.

#[test]
fn disconnect_command_keeps_reconcile_from_reconnecting_the_port() {
    let state = AppState::in_memory().expect("in-memory state");
    state
        .with_midi_runtime(|rt| {
            rt.set_preferred_port(Some("Roland FP-60X".to_string()));
            rt.mark_connected("Roland FP-60X");
            Ok(())
        })
        .expect("seed runtime");

    let status = disconnect_midi_port_state(&state).expect("disconnect");
    assert_eq!(status, MidiConnectionState::Disconnected);

    // Any later reconcile trigger (modal refresh, hot-plug return, mount)
    // must stay disconnected while the user disconnect is latched.
    let action = state
        .with_midi_runtime(|rt| Ok(rt.reconcile_ports(&["Roland FP-60X".to_string()])))
        .expect("reconcile");
    assert_eq!(action, PortReconcileAction::Stay);
}

#[test]
fn disconnect_command_clears_the_runtime_preferred_port() {
    let state = AppState::in_memory().expect("in-memory state");
    state
        .with_midi_runtime(|rt| {
            rt.set_preferred_port(Some("Roland FP-60X".to_string()));
            rt.mark_connected("Roland FP-60X");
            Ok(())
        })
        .expect("seed runtime");

    disconnect_midi_port_state(&state).expect("disconnect");

    // The explicit disconnect clears the runtime pin, so a later status
    // refresh reports no preferred port and cannot resurrect the stale pin.
    let snapshot = state
        .with_midi_runtime(|rt| Ok(rt.status_snapshot()))
        .expect("snapshot");
    assert_eq!(snapshot.preferred_port, None);
    assert_eq!(snapshot.status, MidiConnectionState::Disconnected);
}

#[test]
fn explicit_selection_after_disconnect_reconnects_on_reconcile() {
    let state = AppState::in_memory().expect("in-memory state");
    state
        .with_midi_runtime(|rt| {
            rt.set_preferred_port(Some("Roland FP-60X".to_string()));
            rt.mark_connected("Roland FP-60X");
            Ok(())
        })
        .expect("seed runtime");
    disconnect_midi_port_state(&state).expect("disconnect");

    select_midi_port_state(&state, Some("KeyLab 61".to_string())).expect("explicit selection");

    let action = state
        .with_midi_runtime(|rt| {
            Ok(rt.reconcile_ports(&["Roland FP-60X".to_string(), "KeyLab 61".to_string()]))
        })
        .expect("reconcile");
    assert_eq!(
        action,
        PortReconcileAction::Connect("KeyLab 61".to_string())
    );
}

#[test]
fn explicit_port_selection_clears_a_pending_disconnect_cancellation_request() {
    let state = AppState::in_memory().expect("in-memory state");
    state.request_midi_disconnect();
    assert!(state.is_midi_disconnect_requested());

    select_midi_port_state(&state, Some("KeyLab 61".to_string())).expect("explicit selection");

    assert!(!state.is_midi_disconnect_requested());
}
