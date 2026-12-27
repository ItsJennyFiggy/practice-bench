use practice_bench_lib::midi::{
    BindingSpecRow, MidiRuntime, MidiTrigger, PracticeAction, resolve_binding_specs,
};

fn note_trigger_json(note: u8) -> String {
    serde_json::to_string(&MidiTrigger::Note(note)).expect("serialize trigger")
}

#[test]
fn ingest_raw_bytes_records_monitor_and_triggers_bound_action() {
    let mut runtime = MidiRuntime::new();
    let mut bindings = std::collections::BTreeMap::new();
    bindings.insert(PracticeAction::PlayPause, MidiTrigger::Note(60));
    runtime.set_bindings(bindings);

    let result = runtime.ingest_raw_bytes(&[0x90, 60, 100], 10);

    assert!(result.event.is_some());
    assert_eq!(
        result.monitor_entry.as_deref(),
        Some("Note On · C4 · vel 100")
    );
    assert_eq!(result.triggered_actions, vec![PracticeAction::PlayPause]);
    assert_eq!(
        runtime.status_snapshot().monitor_entries,
        vec!["Note On · C4 · vel 100"]
    );
}

fn row(
    song_id: Option<&str>,
    action: &str,
    trigger_spec: Option<String>,
    disabled: bool,
) -> BindingSpecRow {
    BindingSpecRow {
        song_id: song_id.map(str::to_string),
        action: action.to_string(),
        trigger_spec,
        disabled,
    }
}

#[test]
fn resolve_binding_specs_applies_song_overrides_and_disables_over_globals() {
    let rows = vec![
        row(None, "PlayPause", Some(note_trigger_json(21)), false),
        row(None, "LoopToggle", Some(note_trigger_json(22)), false),
        row(
            Some("song-1"),
            "PlayPause",
            Some(note_trigger_json(60)),
            false,
        ),
        row(Some("song-1"), "LoopToggle", None, true),
    ];

    let for_song = resolve_binding_specs(&rows, Some("song-1"));
    assert_eq!(
        for_song.get(&PracticeAction::PlayPause),
        Some(&MidiTrigger::Note(60))
    );
    assert!(!for_song.contains_key(&PracticeAction::LoopToggle));

    let globals = resolve_binding_specs(&rows, None);
    assert_eq!(
        globals.get(&PracticeAction::PlayPause),
        Some(&MidiTrigger::Note(21))
    );
    assert_eq!(
        globals.get(&PracticeAction::LoopToggle),
        Some(&MidiTrigger::Note(22))
    );
}

#[test]
fn resolve_binding_specs_ignores_unknown_actions_and_malformed_triggers() {
    let invalid_chord_json = serde_json::to_string(&MidiTrigger::Chord(vec![64])).expect("json");
    let out_of_range_note_json = serde_json::to_string(&MidiTrigger::Note(200)).expect("json");
    let rows = vec![
        row(None, "PlayPause", Some(note_trigger_json(21)), false),
        row(None, "unknown_action", Some(note_trigger_json(64)), false),
        row(
            None,
            "NextCheckpoint",
            Some("not-valid-json".to_string()),
            false,
        ),
        row(None, "LoopToggle", Some(invalid_chord_json), false),
        row(None, "MetronomeToggle", Some(out_of_range_note_json), false),
    ];

    let resolved = resolve_binding_specs(&rows, None);
    assert_eq!(resolved.len(), 1);
    assert_eq!(
        resolved.get(&PracticeAction::PlayPause),
        Some(&MidiTrigger::Note(21))
    );
}

#[test]
fn set_chord_window_ms_updates_live_chord_matching_window() {
    let mut runtime = MidiRuntime::new();
    let mut bindings = std::collections::BTreeMap::new();
    bindings.insert(
        PracticeAction::NextCheckpoint,
        MidiTrigger::chord(vec![60, 64]).expect("chord"),
    );
    runtime.set_bindings(bindings);
    runtime.set_chord_window_ms(150);

    let first = runtime.ingest_raw_bytes(&[0x90, 60, 90], 0);
    assert!(first.triggered_actions.is_empty());

    let second = runtime.ingest_raw_bytes(&[0x90, 64, 90], 120);
    assert_eq!(
        second.triggered_actions,
        vec![PracticeAction::NextCheckpoint]
    );
}

#[test]
fn poll_expired_flushes_unmatched_chord_prefix_single_note() {
    let mut runtime = MidiRuntime::new();
    let mut bindings = std::collections::BTreeMap::new();
    bindings.insert(PracticeAction::PlayPause, MidiTrigger::Note(60));
    bindings.insert(
        PracticeAction::NextCheckpoint,
        MidiTrigger::chord(vec![60, 64]).expect("chord"),
    );
    runtime.set_bindings(bindings);

    let initial = runtime.ingest_raw_bytes(&[0x90, 60, 80], 0);
    assert!(initial.triggered_actions.is_empty());
    assert!(runtime.poll_expired(50).is_empty());
    assert_eq!(runtime.poll_expired(100), vec![PracticeAction::PlayPause]);
    assert!(runtime.poll_expired(200).is_empty());
}

#[test]
fn clear_pending_notes_drops_buffered_chord_input_so_it_never_dispatches() {
    let mut runtime = MidiRuntime::new();
    let mut bindings = std::collections::BTreeMap::new();
    bindings.insert(PracticeAction::PlayPause, MidiTrigger::Note(60));
    bindings.insert(
        PracticeAction::NextCheckpoint,
        MidiTrigger::chord(vec![60, 64]).expect("chord"),
    );
    runtime.set_bindings(bindings);

    // Chord-member input buffers instead of dispatching (Map Mode input).
    let buffered = runtime.ingest_raw_bytes(&[0x90, 60, 90], 0);
    assert!(buffered.triggered_actions.is_empty());

    // Exiting Map Mode clears the buffer: the elapsed window must not flush it.
    runtime.clear_pending_notes();
    assert!(runtime.poll_expired(1000).is_empty());

    // Positive control: fresh post-exit input still matches and dispatches.
    let first = runtime.ingest_raw_bytes(&[0x90, 60, 90], 2000);
    assert!(first.triggered_actions.is_empty());
    let second = runtime.ingest_raw_bytes(&[0x90, 64, 90], 2050);
    assert_eq!(
        second.triggered_actions,
        vec![PracticeAction::NextCheckpoint]
    );
}

#[test]
fn resolve_binding_specs_normalizes_pedal_combo_and_ignores_invalid_specs() {
    let rows = vec![
        row(
            None,
            "PlayPause",
            Some(r#"{"PedalCombo":{"controller":64,"threshold":64,"notes":[64,60,64]}}"#.into()),
            false,
        ),
        row(
            None,
            "LoopToggle",
            Some(r#"{"PedalCombo":{"controller":64,"threshold":64,"notes":[]}}"#.into()),
            false,
        ),
        row(
            None,
            "NextCheckpoint",
            Some(r#"{"PedalCombo":{"controller":128,"threshold":64,"notes":[60]}}"#.into()),
            false,
        ),
    ];

    let resolved = resolve_binding_specs(&rows, None);
    assert_eq!(resolved.len(), 1);
    assert_eq!(
        resolved.get(&PracticeAction::PlayPause),
        Some(&MidiTrigger::pedal_combo(64, vec![60, 64]).expect("combo"))
    );
}

#[test]
fn clear_pending_notes_preserves_held_pedal_state_for_subsequent_pedal_combo() {
    let mut runtime = MidiRuntime::new();
    let mut bindings = std::collections::BTreeMap::new();
    bindings.insert(
        PracticeAction::LoopToggle,
        MidiTrigger::pedal_combo(64, vec![60, 64]).expect("combo"),
    );
    runtime.set_bindings(bindings);

    assert!(
        runtime
            .ingest_raw_bytes(&[0xB0, 64, 127], 10)
            .triggered_actions
            .is_empty()
    );
    assert!(
        runtime
            .ingest_raw_bytes(&[0x90, 60, 90], 20)
            .triggered_actions
            .is_empty()
    );

    // Clearing pending notes drops buffered 60 while keeping CC64 held.
    runtime.clear_pending_notes();
    assert!(
        runtime
            .ingest_raw_bytes(&[0x90, 64, 90], 40)
            .triggered_actions
            .is_empty()
    );

    // Positive control: fresh chord with still-held pedal matches immediately.
    assert_eq!(
        runtime
            .ingest_raw_bytes(&[0x90, 60, 90], 60)
            .triggered_actions,
        vec![PracticeAction::LoopToggle]
    );
}
