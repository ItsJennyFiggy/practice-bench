use std::cell::Cell;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use practice_bench_lib::midi::{
    MidiBridgeError, MidiBridgeState, MidiConnectionState, PortReconcileAction, retry_midi_init,
    sleep_cancellable,
};

#[test]
fn reconcile_ports_connects_preferred_port_when_present() {
    let mut bridge = MidiBridgeState::default();
    bridge.set_preferred_port(Some("Roland FP-60X".to_string()));

    let action =
        bridge.reconcile_ports(&["IAC Driver Bus 1".to_string(), "Roland FP-60X".to_string()]);
    assert_eq!(
        action,
        PortReconcileAction::Connect("Roland FP-60X".to_string())
    );
}

#[test]
fn reconcile_ports_auto_connects_first_port_when_no_preference_set() {
    let mut bridge = MidiBridgeState::default();
    let action =
        bridge.reconcile_ports(&["Yamaha P-125".to_string(), "IAC Driver Bus 1".to_string()]);
    assert_eq!(
        action,
        PortReconcileAction::Connect("Yamaha P-125".to_string())
    );
}

#[test]
fn reconcile_ports_disconnects_when_active_port_vanishes() {
    let mut bridge = MidiBridgeState::default();
    bridge.mark_connected("Roland FP-60X");

    let action = bridge.reconcile_ports(&["IAC Driver Bus 1".to_string()]);
    assert_eq!(action, PortReconcileAction::Disconnect);
    assert_eq!(bridge.status(), &MidiConnectionState::Disconnected);
}

#[test]
fn reconcile_ports_reconnects_preferred_port_after_hot_plug_return() {
    let mut bridge = MidiBridgeState::default();
    bridge.set_preferred_port(Some("Roland FP-60X".to_string()));
    bridge.mark_connected("Roland FP-60X");

    // USB cable unplugged: do not hijack onto unrelated virtual port while preferred is absent.
    assert_eq!(
        bridge.reconcile_ports(&["IAC Driver Bus 1".to_string()]),
        PortReconcileAction::Disconnect
    );
    assert_eq!(
        bridge.reconcile_ports(&["IAC Driver Bus 1".to_string()]),
        PortReconcileAction::Stay
    );

    // Preferred device plugged back in: automatically proposes reconnect.
    assert_eq!(
        bridge.reconcile_ports(&["IAC Driver Bus 1".to_string(), "Roland FP-60X".to_string()]),
        PortReconcileAction::Connect("Roland FP-60X".to_string())
    );
}

#[test]
fn reconcile_ports_switches_when_preferred_port_changes() {
    let mut bridge = MidiBridgeState::default();
    bridge.mark_connected("IAC Driver Bus 1");
    bridge.set_preferred_port(Some("Roland FP-60X".to_string()));

    let action =
        bridge.reconcile_ports(&["IAC Driver Bus 1".to_string(), "Roland FP-60X".to_string()]);
    assert_eq!(
        action,
        PortReconcileAction::Connect("Roland FP-60X".to_string())
    );
}

#[test]
fn live_monitor_records_formatted_events_and_evicts_oldest_beyond_capacity() {
    let mut bridge = MidiBridgeState::new(2);

    assert_eq!(
        bridge.record_raw_bytes(&[0x90, 21, 90]),
        Some("Note On · A0 · vel 90".to_string())
    );
    assert_eq!(
        bridge.record_raw_bytes(&[0xB0, 64, 127]),
        Some("Sustain (CC64) · val 127".to_string())
    );
    assert_eq!(
        bridge.record_raw_bytes(&[0x80, 21, 0]),
        Some("Note Off · A0".to_string())
    );

    assert_eq!(
        bridge.monitor_entries(),
        vec![
            "Sustain (CC64) · val 127".to_string(),
            "Note Off · A0".to_string(),
        ]
    );
}

#[test]
fn live_monitor_ignores_malformed_or_unsupported_midi_bytes() {
    let mut bridge = MidiBridgeState::default();

    assert_eq!(bridge.record_raw_bytes(&[0x90, 60]), None);
    assert_eq!(bridge.record_raw_bytes(&[0xE0, 0, 64]), None);
    assert!(bridge.monitor_entries().is_empty());
}

#[test]
fn stays_disconnected_on_reconcile_after_user_disconnect_even_when_the_preferred_port_is_present() {
    let mut bridge = MidiBridgeState::default();
    bridge.set_preferred_port(Some("Roland FP-60X".to_string()));
    bridge.mark_connected("Roland FP-60X");

    bridge.mark_user_disconnected();

    assert_eq!(bridge.status(), &MidiConnectionState::Disconnected);
    // A refresh or hot-plug return of the same port must not reconnect.
    assert_eq!(
        bridge.reconcile_ports(&["Roland FP-60X".to_string()]),
        PortReconcileAction::Stay
    );
    assert_eq!(
        bridge.reconcile_ports(&["Roland FP-60X".to_string()]),
        PortReconcileAction::Stay
    );
    assert_eq!(bridge.status(), &MidiConnectionState::Disconnected);
}

#[test]
fn stays_disconnected_on_reconcile_after_user_disconnect_even_when_other_ports_are_available() {
    let mut bridge = MidiBridgeState::default();
    bridge.mark_user_disconnected();

    // Without a preference the standing policy auto-connects the first
    // available port; the user disconnect must suppress that too.
    assert_eq!(
        bridge.reconcile_ports(&["Yamaha P-125".to_string(), "IAC Driver Bus 1".to_string()]),
        PortReconcileAction::Stay
    );
}

#[test]
fn reconnects_on_reconcile_after_an_explicit_port_selection_follows_a_user_disconnect() {
    let mut bridge = MidiBridgeState::default();
    bridge.set_preferred_port(Some("Roland FP-60X".to_string()));
    bridge.mark_connected("Roland FP-60X");
    bridge.mark_user_disconnected();

    // The explicit selection IPC clears the latch and updates the preference
    // before the caller reconciles.
    bridge.clear_reconnect_suppression();
    bridge.set_preferred_port(Some("KeyLab 61".to_string()));

    assert_eq!(
        bridge.reconcile_ports(&["Roland FP-60X".to_string(), "KeyLab 61".to_string()]),
        PortReconcileAction::Connect("KeyLab 61".to_string())
    );
}

#[test]
fn reconnects_the_preferred_port_on_hot_plug_return_after_an_unplug_disconnect() {
    let mut bridge = MidiBridgeState::default();
    bridge.set_preferred_port(Some("Roland FP-60X".to_string()));
    bridge.mark_connected("Roland FP-60X");

    // Cable unplugged: reconcile-driven disconnect must NOT latch, otherwise
    // a genuine hot-plug return could never reconnect.
    assert_eq!(
        bridge.reconcile_ports(&["IAC Driver Bus 1".to_string()]),
        PortReconcileAction::Disconnect
    );
    assert_eq!(
        bridge.reconcile_ports(&["IAC Driver Bus 1".to_string(), "Roland FP-60X".to_string()]),
        PortReconcileAction::Connect("Roland FP-60X".to_string())
    );
}

#[test]
fn connects_on_retry_after_a_transient_initialization_failure() {
    let attempts = Cell::new(0);
    let sleeps = Cell::new(0);

    let result = retry_midi_init(
        3,
        Duration::from_millis(100),
        || false,
        || {
            let n = attempts.get() + 1;
            attempts.set(n);
            if n < 2 {
                Err("temporary backend busy".to_string())
            } else {
                Ok("midi-client")
            }
        },
        |_| sleeps.set(sleeps.get() + 1),
    );

    assert_eq!(result.expect("should succeed on retry"), "midi-client");
    assert_eq!(attempts.get(), 2);
    assert_eq!(sleeps.get(), 1);
}

#[test]
fn reports_an_initialization_error_after_all_retries_fail() {
    let attempts = Cell::new(0);
    let sleeps = Cell::new(0);

    let err = retry_midi_init::<(), _, _>(
        3,
        Duration::from_millis(100),
        || false,
        || {
            let n = attempts.get() + 1;
            attempts.set(n);
            Err(format!("failure {n}"))
        },
        |_| sleeps.set(sleeps.get() + 1),
    )
    .expect_err("should fail after exhausting attempts");

    assert_eq!(attempts.get(), 3);
    assert_eq!(sleeps.get(), 2);
    match err {
        MidiBridgeError::Init(msg) => assert_eq!(msg, "failure 3"),
        other => panic!("expected MidiBridgeError::Init, got {other:?}"),
    }
}

#[test]
fn stops_retrying_immediately_when_disconnect_is_requested_after_a_failed_attempt() {
    let cancelled = AtomicBool::new(false);
    let attempts = Cell::new(0);
    let sleeps = Cell::new(0);

    let err = retry_midi_init::<(), _, _>(
        3,
        Duration::from_millis(100),
        || cancelled.load(Ordering::Acquire),
        || {
            attempts.set(attempts.get() + 1);
            cancelled.store(true, Ordering::Release);
            Err("transient error".to_string())
        },
        |_| sleeps.set(sleeps.get() + 1),
    )
    .expect_err("should abort when cancelled");

    assert_eq!(attempts.get(), 1);
    assert_eq!(sleeps.get(), 0);
    assert!(matches!(err, MidiBridgeError::Init(_)));
}

#[test]
fn skips_all_initialization_attempts_when_disconnect_is_already_requested() {
    let attempts = Cell::new(0);
    let sleeps = Cell::new(0);

    let err = retry_midi_init::<(), _, _>(
        3,
        Duration::from_millis(100),
        || true,
        || {
            attempts.set(attempts.get() + 1);
            Ok(())
        },
        |_| sleeps.set(sleeps.get() + 1),
    )
    .expect_err("should abort immediately when pre-cancelled");

    assert_eq!(attempts.get(), 0);
    assert_eq!(sleeps.get(), 0);
    assert!(matches!(err, MidiBridgeError::Init(_)));
}

#[test]
fn stops_before_the_next_attempt_when_disconnect_is_requested_during_the_backoff_delay() {
    let cancelled = AtomicBool::new(false);
    let attempts = Cell::new(0);
    let sleeps = Cell::new(0);

    let err = retry_midi_init::<(), _, _>(
        3,
        Duration::from_millis(100),
        || cancelled.load(Ordering::Acquire),
        || {
            attempts.set(attempts.get() + 1);
            Err("transient error".to_string())
        },
        |_| {
            sleeps.set(sleeps.get() + 1);
            cancelled.store(true, Ordering::Release);
        },
    )
    .expect_err("should abort before the next retry attempt");

    assert_eq!(attempts.get(), 1);
    assert_eq!(sleeps.get(), 1);
    assert!(matches!(err, MidiBridgeError::Init(_)));
}

#[test]
fn waits_for_the_requested_backoff_duration_when_not_cancelled() {
    let start = Instant::now();
    sleep_cancellable(Duration::from_millis(45), &|| false);
    let elapsed = start.elapsed();

    assert!(
        elapsed >= Duration::from_millis(35),
        "expected uncancelled sleep to wait near 45ms, took {elapsed:?}"
    );
}

#[test]
fn wakes_from_backoff_delay_promptly_when_disconnect_is_requested_from_another_thread() {
    let cancelled = Arc::new(AtomicBool::new(false));
    let signal = Arc::clone(&cancelled);
    let start = Instant::now();

    let handle = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(25));
        signal.store(true, Ordering::Release);
    });

    sleep_cancellable(Duration::from_secs(5), &|| {
        cancelled.load(Ordering::Acquire)
    });
    let elapsed = start.elapsed();
    handle.join().expect("join canceller thread");

    assert!(
        elapsed >= Duration::from_millis(15),
        "expected cancellable sleep to wait until disconnect was requested, took {elapsed:?}"
    );
    assert!(
        elapsed < Duration::from_secs(1),
        "expected cancellable sleep to exit well under 1s, took {elapsed:?}"
    );
}
