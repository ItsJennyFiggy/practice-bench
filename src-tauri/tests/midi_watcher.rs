use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use practice_bench_lib::commands::AppState;
use practice_bench_lib::commands::midi::{
    disconnect_midi_port_state, handle_midi_topology_change_with, select_midi_port_state,
};
use practice_bench_lib::midi::{MidiConnectionState, TopologyCoalescer};

#[test]
fn coalescer_collapses_rapid_signal_burst_into_single_callback_and_fires_again_on_later_burst() {
    let calls = Arc::new(AtomicUsize::new(0));
    let (tx, rx) = mpsc::channel();
    let calls_cb = Arc::clone(&calls);

    let coalescer = TopologyCoalescer::new(
        Duration::from_millis(40),
        Arc::new(move || {
            let count = calls_cb.fetch_add(1, Ordering::AcqRel) + 1;
            let _ = tx.send(count);
        }),
    )
    .expect("start coalescer");

    for _ in 0..5 {
        coalescer.signal();
        thread::sleep(Duration::from_millis(5));
    }

    assert_eq!(
        rx.recv_timeout(Duration::from_secs(2))
            .expect("first burst should fire"),
        1
    );
    // Confirm the burst did not trigger extra callbacks after settling.
    assert!(rx.recv_timeout(Duration::from_millis(120)).is_err());
    assert_eq!(calls.load(Ordering::Acquire), 1);

    // A later quiet burst should fire a second time.
    coalescer.signal();
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(2))
            .expect("second burst should fire"),
        2
    );
    assert_eq!(calls.load(Ordering::Acquire), 2);
}

#[test]
fn coalescer_drop_cancels_pending_debounce_without_waiting_or_firing() {
    let calls = Arc::new(AtomicUsize::new(0));
    let calls_cb = Arc::clone(&calls);
    let coalescer = TopologyCoalescer::new(
        Duration::from_millis(300),
        Arc::new(move || {
            calls_cb.fetch_add(1, Ordering::AcqRel);
        }),
    )
    .expect("start coalescer");
    let signal = coalescer.signal_handle();

    signal.trigger();
    let started = Instant::now();
    drop(coalescer);

    assert!(
        started.elapsed() < Duration::from_millis(150),
        "drop should wake and join immediately instead of waiting for debounce"
    );
    // Wait past the original debounce window to verify the worker actually stopped
    // rather than leaking and firing later.
    thread::sleep(Duration::from_millis(380));
    assert_eq!(calls.load(Ordering::Acquire), 0);

    // Late OS notifications arriving after drop must remain harmless no-ops.
    signal.trigger();
    thread::sleep(Duration::from_millis(120));
    assert_eq!(calls.load(Ordering::Acquire), 0);
}

#[test]
fn topology_change_disconnects_unplugged_port_and_reconnects_preferred_port_on_replug() {
    let state = AppState::in_memory().expect("in-memory state");
    select_midi_port_state(&state, Some("Roland FP-60X".to_string())).expect("select preferred");
    state
        .with_midi_runtime(|rt| {
            rt.mark_connected("Roland FP-60X");
            Ok(())
        })
        .expect("seed connected");

    let emitted_on_unplug = AtomicBool::new(false);
    let status_after_unplug = handle_midi_topology_change_with(
        &state,
        |_| Ok(Vec::new()),
        |_, _| panic!("should not spawn session on unplug"),
        |_: ()| Ok(()),
        || emitted_on_unplug.store(true, Ordering::Release),
    )
    .expect("reconcile unplug");

    assert_eq!(status_after_unplug, MidiConnectionState::Disconnected);
    assert!(emitted_on_unplug.load(Ordering::Acquire));

    let emitted_on_replug = AtomicBool::new(false);
    let installed_port = std::sync::Mutex::new(None);
    let status_after_replug = handle_midi_topology_change_with(
        &state,
        |_| {
            Ok(vec![
                "Other Controller".to_string(),
                "Roland FP-60X".to_string(),
            ])
        },
        |port, _| Ok(port.to_string()),
        |port| {
            *installed_port.lock().expect("lock") = Some(port);
            Ok(())
        },
        || emitted_on_replug.store(true, Ordering::Release),
    )
    .expect("reconcile replug");

    assert_eq!(
        status_after_replug,
        MidiConnectionState::Connected {
            port_name: "Roland FP-60X".to_string(),
        }
    );
    assert_eq!(
        installed_port.lock().expect("lock").as_deref(),
        Some("Roland FP-60X")
    );
    assert!(emitted_on_replug.load(Ordering::Acquire));
}

#[test]
fn topology_change_preserves_user_disconnect_latch_while_still_notifying_frontend() {
    let state = AppState::in_memory().expect("in-memory state");
    state
        .with_midi_runtime(|rt| {
            rt.set_preferred_port(Some("Roland FP-60X".to_string()));
            rt.mark_connected("Roland FP-60X");
            Ok(())
        })
        .expect("seed connected");

    disconnect_midi_port_state(&state).expect("explicit disconnect");

    let emitted = AtomicBool::new(false);
    let spawned = AtomicBool::new(false);
    let status = handle_midi_topology_change_with(
        &state,
        |_| Ok(vec!["Roland FP-60X".to_string()]),
        |_, _| {
            spawned.store(true, Ordering::Release);
            Ok(())
        },
        |_| Ok(()),
        || emitted.store(true, Ordering::Release),
    )
    .expect("reconcile while disconnect latched");

    assert_eq!(status, MidiConnectionState::Disconnected);
    assert!(state.is_midi_disconnect_requested());
    assert!(!spawned.load(Ordering::Acquire));
    assert!(emitted.load(Ordering::Acquire));
}
