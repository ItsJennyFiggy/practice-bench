use practice_bench_lib::midi::{MidiBridgeState, MidiConnectionState, PortReconcileAction};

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
