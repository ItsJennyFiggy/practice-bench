use std::collections::BTreeMap;

use practice_bench_lib::midi::{
    BindingResolver, DEFAULT_CHORD_WINDOW_MS, MidiEvent, MidiMatcher, MidiTrigger, PracticeAction,
    SongOverride, format_cc_name, format_live_monitor_event, format_note_name, parse_midi_message,
};

fn matcher_with(pairs: impl IntoIterator<Item = (PracticeAction, MidiTrigger)>) -> MidiMatcher {
    MidiMatcher::new(BTreeMap::from_iter(pairs), DEFAULT_CHORD_WINDOW_MS)
}

#[test]
fn parse_midi_message_normalizes_velocity_zero_and_rejects_invalid_bytes() {
    assert!(matches!(
        parse_midi_message(&[0x90, 60, 0]),
        Some(MidiEvent::NoteOff { note: 60, .. })
    ));
    assert_eq!(parse_midi_message(&[0x90, 60]), None);
    assert_eq!(parse_midi_message(&[0x90, 60, 64, 1]), None);
    assert_eq!(parse_midi_message(&[0x60, 60, 64]), None);
    assert_eq!(parse_midi_message(&[0x90, 128, 64]), None);
    assert_eq!(parse_midi_message(&[0xE0, 0, 64]), None);
}

#[test]
fn format_cc_name_uses_standard_pedal_labels_and_cc_fallback() {
    assert_eq!(format_cc_name(64), "Sustain (CC64)");
    assert_eq!(format_cc_name(66), "Sostenuto (CC66)");
    assert_eq!(format_cc_name(67), "Soft Pedal (CC67)");
    assert_eq!(format_cc_name(1), "CC1");
}

#[test]
fn format_note_name_uses_canonical_concert_pitch_names() {
    assert_eq!(format_note_name(21), "A0");
    assert_eq!(format_note_name(22), "B♭0");
    assert_eq!(format_note_name(37), "C#2");
    assert_eq!(format_note_name(60), "C4");
}

#[test]
fn format_live_monitor_event_renders_raw_events_without_timestamps() {
    let on = parse_midi_message(&[0x90, 21, 92]).expect("note on");
    let off = parse_midi_message(&[0x80, 21, 0]).expect("note off");
    let cc = parse_midi_message(&[0xB0, 64, 127]).expect("cc");

    assert_eq!(format_live_monitor_event(on), "Note On · A0 · vel 92");
    assert_eq!(format_live_monitor_event(off), "Note Off · A0");
    assert_eq!(format_live_monitor_event(cc), "Sustain (CC64) · val 127");
}

#[test]
fn single_note_on_triggers_bound_action_immediately() {
    let mut matcher = matcher_with([(PracticeAction::PlayPause, MidiTrigger::Note(60))]);

    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 100], 10),
        vec![PracticeAction::PlayPause]
    );
    assert!(matcher.handle_raw(&[0x90, 60, 0], 20).is_empty());
}

#[test]
fn two_notes_within_chord_window_trigger_chord_without_stray_single_note() {
    let chord = MidiTrigger::chord(vec![22, 21]).expect("valid chord");
    let mut matcher = matcher_with([
        (PracticeAction::PreviousTrack, MidiTrigger::Note(21)),
        (PracticeAction::LoopToggle, chord),
    ]);

    assert!(matcher.handle_raw(&[0x90, 21, 90], 100).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 22, 95], 180),
        vec![PracticeAction::LoopToggle]
    );
    assert!(matcher.poll_expired(500).is_empty());
}

#[test]
fn notes_farther_apart_than_chord_window_do_not_match_chord() {
    let chord = MidiTrigger::chord(vec![21, 22]).expect("valid chord");
    let mut matcher = matcher_with([
        (PracticeAction::PreviousTrack, MidiTrigger::Note(21)),
        (PracticeAction::LoopToggle, chord),
    ]);

    assert!(matcher.handle_raw(&[0x90, 21, 90], 100).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 22, 95], 181),
        vec![PracticeAction::PreviousTrack]
    );
}

#[test]
fn poll_expired_flushes_chord_prefix_note_once_after_window() {
    let chord = MidiTrigger::chord(vec![21, 22]).expect("valid chord");
    let mut matcher = matcher_with([
        (PracticeAction::PreviousTrack, MidiTrigger::Note(21)),
        (PracticeAction::LoopToggle, chord),
    ]);

    assert!(matcher.handle_raw(&[0x90, 21, 90], 100).is_empty());
    assert!(matcher.poll_expired(180).is_empty());
    assert_eq!(
        matcher.poll_expired(181),
        vec![PracticeAction::PreviousTrack]
    );
    assert!(matcher.poll_expired(250).is_empty());
}

#[test]
fn cc_pedal_triggers_all_bound_actions_on_rising_edge_and_tracks_releases_when_disabled() {
    let mut resolver = BindingResolver::default();
    resolver.set_global(PracticeAction::NextCheckpoint, MidiTrigger::pedal(64));
    let mut matcher = MidiMatcher::new(resolver.effective_bindings(None), DEFAULT_CHORD_WINDOW_MS);

    assert!(matcher.handle_raw(&[0xB0, 64, 30], 10).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0xB0, 64, 64], 20),
        vec![PracticeAction::NextCheckpoint]
    );
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 30).is_empty());

    // Switch to a song where CC64 is disabled, release pedal, then switch back.
    resolver.set_song_override(
        "muted",
        PracticeAction::NextCheckpoint,
        SongOverride::Disabled,
    );
    matcher.set_bindings(resolver.effective_bindings(Some("muted")));
    assert!(matcher.handle_raw(&[0xB0, 64, 0], 40).is_empty());

    resolver.set_global(PracticeAction::MetronomeToggle, MidiTrigger::pedal(64));
    matcher.set_bindings(resolver.effective_bindings(None));
    assert_eq!(
        matcher.handle_raw(&[0xB0, 64, 100], 50),
        vec![
            PracticeAction::NextCheckpoint,
            PracticeAction::MetronomeToggle
        ]
    );
}

#[test]
fn per_song_override_takes_precedence_over_global_binding() {
    let mut resolver = BindingResolver::default();
    resolver.set_global(PracticeAction::PlayPause, MidiTrigger::Note(60));
    resolver.set_song_override(
        "song-a",
        PracticeAction::PlayPause,
        SongOverride::Bound(MidiTrigger::pedal(66)),
    );

    assert_eq!(
        resolver
            .effective_bindings(Some("song-a"))
            .get(&PracticeAction::PlayPause),
        Some(&MidiTrigger::pedal(66))
    );
    assert_eq!(
        resolver
            .effective_bindings(None)
            .get(&PracticeAction::PlayPause),
        Some(&MidiTrigger::Note(60))
    );
}

#[test]
fn per_song_disabled_suppresses_global_binding_without_removing_global() {
    let mut resolver = BindingResolver::default();
    resolver.set_global(PracticeAction::MetronomeToggle, MidiTrigger::Note(24));
    resolver.set_song_override(
        "song-a",
        PracticeAction::MetronomeToggle,
        SongOverride::Disabled,
    );

    assert!(
        !resolver
            .effective_bindings(Some("song-a"))
            .contains_key(&PracticeAction::MetronomeToggle)
    );
    assert_eq!(
        resolver
            .effective_bindings(None)
            .get(&PracticeAction::MetronomeToggle),
        Some(&MidiTrigger::Note(24))
    );
}

#[test]
fn resetting_song_override_restores_global_binding() {
    let mut resolver = BindingResolver::default();
    resolver.set_global(PracticeAction::PrevCheckpoint, MidiTrigger::pedal(67));
    resolver.set_song_override(
        "song-a",
        PracticeAction::PrevCheckpoint,
        SongOverride::Disabled,
    );
    assert!(
        !resolver
            .effective_bindings(Some("song-a"))
            .contains_key(&PracticeAction::PrevCheckpoint)
    );

    resolver.reset_song_override("song-a", PracticeAction::PrevCheckpoint);
    assert_eq!(
        resolver
            .effective_bindings(Some("song-a"))
            .get(&PracticeAction::PrevCheckpoint),
        Some(&MidiTrigger::pedal(67))
    );
}

#[test]
fn restart_checkpoint_parses_from_pascal_case_and_rejects_snake_case() {
    use practice_bench_lib::midi::parse_practice_action;

    assert_eq!(
        parse_practice_action("RestartCheckpoint"),
        Some(PracticeAction::RestartCheckpoint)
    );
    assert_eq!(parse_practice_action("restart_checkpoint"), None);
}

#[test]
fn restart_checkpoint_keeps_its_pascal_case_wire_format() {
    // Pins the IPC serialization contract the frontend mocks hardcode; a serde
    // rename or casing change must fail here (review finding F-2/F-7).
    assert_eq!(
        serde_json::to_string(&PracticeAction::RestartCheckpoint).unwrap(),
        "\"RestartCheckpoint\""
    );
    // The write boundary rejects non-canonical casings at deserialization.
    assert!(serde_json::from_str::<PracticeAction>("\"restart_checkpoint\"").is_err());
}

#[test]
fn practice_action_wire_format_round_trips_all_eight_canonical_names() {
    use practice_bench_lib::midi::parse_practice_action;

    let canonical_names = [
        "PlayPause",
        "PreviousTrack",
        "NextTrack",
        "LoopToggle",
        "PrevCheckpoint",
        "RestartCheckpoint",
        "NextCheckpoint",
        "MetronomeToggle",
    ];
    assert_eq!(PracticeAction::ALL.len(), canonical_names.len());
    for (action, name) in PracticeAction::ALL.iter().zip(canonical_names) {
        assert_eq!(action.as_str(), name);
        assert_eq!(parse_practice_action(action.as_str()), Some(*action));
        assert_eq!(
            serde_json::to_string(action).expect("serialize action"),
            format!("\"{name}\"")
        );
    }
}

#[test]
fn practice_action_rejects_non_canonical_casing() {
    use practice_bench_lib::midi::parse_practice_action;

    for raw in [
        "playpause",
        "Playpause",
        "PLAYPAUSE",
        "play_pause",
        "playPause",
        "prevcheckpoint",
        "prev_Checkpoint",
        "metronome_toggle",
        "metronometoggle",
        "loop_toggle",
        "nexttrack",
        "",
    ] {
        assert_eq!(
            parse_practice_action(raw),
            None,
            "expected {raw:?} rejected"
        );
        assert!(
            serde_json::from_str::<PracticeAction>(&format!("\"{raw}\"")).is_err(),
            "expected serde to reject {raw:?}"
        );
    }
}
