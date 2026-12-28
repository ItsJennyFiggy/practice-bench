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

#[test]
fn pedal_combo_triggers_on_held_pedal_plus_single_note_without_stray_note() {
    let combo = MidiTrigger::pedal_combo(64, vec![60]).expect("valid pedal combo");
    let mut matcher = matcher_with([
        (PracticeAction::PlayPause, MidiTrigger::Note(60)),
        (PracticeAction::LoopToggle, combo),
    ]);

    // Bare note without pedal fires the Note binding.
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 100], 10),
        vec![PracticeAction::PlayPause]
    );

    // Hold sustain pedal and press note 60 -> fires PedalCombo only.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 20).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 100], 500),
        vec![PracticeAction::LoopToggle]
    );
    assert!(matcher.poll_expired(1000).is_empty());

    // Release pedal -> bare note fires again.
    assert!(matcher.handle_raw(&[0xB0, 64, 0], 1100).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 100], 1150),
        vec![PracticeAction::PlayPause]
    );
}

#[test]
fn pedal_combo_chord_matches_simultaneous_within_window_and_long_held_pedal() {
    let combo = MidiTrigger::pedal_combo(64, vec![64, 60]).expect("valid pedal combo");
    let mut matcher = matcher_with([
        (PracticeAction::PlayPause, MidiTrigger::Note(60)),
        (PracticeAction::RestartCheckpoint, combo),
    ]);

    // Simultaneous within chord window.
    assert!(matcher.handle_raw(&[0xB0, 64, 100], 100).is_empty());
    assert!(matcher.handle_raw(&[0x90, 60, 90], 110).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 64, 90], 150),
        vec![PracticeAction::RestartCheckpoint]
    );

    // Pedal still held long after initial press -> second chord still matches.
    assert!(matcher.handle_raw(&[0x90, 64, 90], 2000).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 90], 2070),
        vec![PracticeAction::RestartCheckpoint]
    );
    assert!(matcher.poll_expired(2500).is_empty());
}

#[test]
fn pedal_combo_precedence_prefers_longest_pedal_combo_over_chord_and_note() {
    let one_note = MidiTrigger::pedal_combo(64, vec![60]).expect("1-note combo");
    let two_note = MidiTrigger::pedal_combo(64, vec![60, 64]).expect("2-note combo");
    let bare_chord = MidiTrigger::chord(vec![60, 64]).expect("bare chord");
    let mut matcher = matcher_with([
        (PracticeAction::PlayPause, MidiTrigger::Note(60)),
        (PracticeAction::PreviousTrack, bare_chord),
        (PracticeAction::NextTrack, one_note),
        (PracticeAction::LoopToggle, two_note),
    ]);

    // Hold pedal, press 60 + 64 within window -> 2-note PedalCombo wins over 1-note combo & bare chord.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());
    assert!(matcher.handle_raw(&[0x90, 60, 90], 100).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 64, 90], 140),
        vec![PracticeAction::LoopToggle]
    );
    assert!(matcher.poll_expired(500).is_empty());

    // Hold pedal, press 60 alone -> after window expires, 1-note PedalCombo fires (suppressing bare Note).
    assert!(matcher.handle_raw(&[0x90, 60, 90], 600).is_empty());
    assert_eq!(matcher.poll_expired(681), vec![PracticeAction::NextTrack]);
}

#[test]
fn pedal_release_drops_pending_pedal_combo_without_stray_single_note() {
    let combo = MidiTrigger::pedal_combo(64, vec![60, 64]).expect("2-note combo");
    let mut matcher = matcher_with([
        (PracticeAction::PlayPause, MidiTrigger::Note(60)),
        (PracticeAction::LoopToggle, combo),
    ]);

    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());
    assert!(matcher.handle_raw(&[0x90, 60, 90], 100).is_empty());
    // Release pedal before window expires or second note arrives.
    assert!(matcher.handle_raw(&[0xB0, 64, 0], 120).is_empty());
    // Re-pressing the pedal within the window must not let the dropped note complete the combo.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 130).is_empty());
    assert!(matcher.handle_raw(&[0x90, 64, 90], 140).is_empty());
    assert!(matcher.poll_expired(250).is_empty());

    // Positive control: a fresh combo press while the pedal is held still fires.
    assert!(matcher.handle_raw(&[0x90, 60, 90], 300).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 64, 90], 340),
        vec![PracticeAction::LoopToggle]
    );
}

#[test]
fn incomplete_multi_note_pedal_combo_drops_silently_on_expiry_while_pedal_held() {
    let combo = MidiTrigger::pedal_combo(64, vec![60, 64]).expect("2-note combo");
    let mut matcher = matcher_with([
        (PracticeAction::PlayPause, MidiTrigger::Note(60)),
        (PracticeAction::LoopToggle, combo),
    ]);

    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());
    assert!(matcher.handle_raw(&[0x90, 60, 90], 100).is_empty());
    // Keep holding the pedal past expiry: no stray bare Note fires.
    assert!(matcher.poll_expired(200).is_empty());

    // Positive control: releasing the pedal restores bare Note matching.
    assert!(matcher.handle_raw(&[0xB0, 64, 0], 250).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 90], 300),
        vec![PracticeAction::PlayPause]
    );
}

#[test]
fn bare_chord_sharing_note_with_active_pedal_combo_still_fires_in_either_order() {
    let combo = MidiTrigger::pedal_combo(64, vec![60, 62]).expect("2-note combo");
    let bare_chord = MidiTrigger::chord(vec![60, 64]).expect("bare chord");
    let mut matcher = matcher_with([
        (PracticeAction::PlayPause, MidiTrigger::Note(60)),
        (PracticeAction::PreviousTrack, bare_chord),
        (PracticeAction::LoopToggle, combo),
    ]);

    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());

    // Shared note first, then bare-chord partner.
    assert!(matcher.handle_raw(&[0x90, 60, 90], 100).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 64, 90], 150),
        vec![PracticeAction::PreviousTrack]
    );
    assert!(matcher.poll_expired(300).is_empty());

    // Bare-chord partner first, then shared note.
    assert!(matcher.handle_raw(&[0x90, 64, 90], 400).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 90], 450),
        vec![PracticeAction::PreviousTrack]
    );
    assert!(matcher.poll_expired(600).is_empty());

    // Completing the pedal combo itself still fires the combo.
    assert!(matcher.handle_raw(&[0x90, 60, 90], 700).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 62, 90], 750),
        vec![PracticeAction::LoopToggle]
    );
}

#[test]
fn two_held_pedals_with_overlapping_combos_preserve_both_matches() {
    let one_note = MidiTrigger::pedal_combo(64, vec![60]).expect("1-note combo");
    let two_note_a = MidiTrigger::pedal_combo(65, vec![60, 64]).expect("2-note combo A");
    let two_note_b = MidiTrigger::pedal_combo(66, vec![60, 67]).expect("2-note combo B");
    let mut matcher = matcher_with([
        (PracticeAction::NextTrack, one_note),
        (PracticeAction::LoopToggle, two_note_a),
        (PracticeAction::RestartCheckpoint, two_note_b),
    ]);

    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());
    assert!(matcher.handle_raw(&[0xB0, 65, 127], 15).is_empty());
    assert!(matcher.handle_raw(&[0xB0, 66, 127], 20).is_empty());

    // Completing the second multi-note combo on pedal 66 succeeds despite pedal 65 also matching 60.
    assert!(matcher.handle_raw(&[0x90, 60, 90], 100).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 67, 90], 140),
        vec![PracticeAction::RestartCheckpoint]
    );
    assert!(matcher.poll_expired(250).is_empty());

    // Pressing 60 alone falls back at expiry to the active 1-note combo on pedal 64.
    assert!(matcher.handle_raw(&[0x90, 60, 90], 300).is_empty());
    assert_eq!(matcher.poll_expired(381), vec![PracticeAction::NextTrack]);
}

#[test]
fn note_off_cancels_pending_pedal_combo_without_altering_plain_chord() {
    let combo = MidiTrigger::pedal_combo(64, vec![60, 64]).expect("2-note combo");
    let bare_chord = MidiTrigger::chord(vec![21, 22]).expect("bare chord");
    let mut matcher = matcher_with([
        (PracticeAction::LoopToggle, combo),
        (PracticeAction::NextCheckpoint, bare_chord),
    ]);

    // Pedal combo: NoteOff(60) drops buffered 60 so pressing 64 does not fire.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());
    assert!(matcher.handle_raw(&[0x90, 60, 90], 100).is_empty());
    assert!(matcher.handle_raw(&[0x80, 60, 0], 120).is_empty());
    assert!(matcher.handle_raw(&[0x90, 64, 90], 140).is_empty());

    // Plain chord: NoteOff(21) does not cancel pending 21 (backwards compatible).
    assert!(matcher.handle_raw(&[0xB0, 64, 0], 200).is_empty());
    assert!(matcher.handle_raw(&[0x90, 21, 90], 300).is_empty());
    assert!(matcher.handle_raw(&[0x80, 21, 0], 320).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 22, 90], 340),
        vec![PracticeAction::NextCheckpoint]
    );
}

#[test]
fn standalone_cc_and_pedal_combo_on_same_pedal_avoid_double_fire() {
    let combo = MidiTrigger::pedal_combo(64, vec![60]).expect("combo");
    let mut matcher = matcher_with([
        (PracticeAction::NextCheckpoint, MidiTrigger::pedal(64)),
        (PracticeAction::LoopToggle, combo),
    ]);

    // Tap pedal alone -> deferred until release, then fires standalone CC.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0xB0, 64, 0], 50),
        vec![PracticeAction::NextCheckpoint]
    );

    // Hold pedal + press note -> fires PedalCombo only; releasing pedal does NOT fire CC.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 100).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 90], 120),
        vec![PracticeAction::LoopToggle]
    );
    assert!(matcher.handle_raw(&[0xB0, 64, 0], 150).is_empty());

    // Subsequent pedal tap alone works again.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 200).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0xB0, 64, 0], 250),
        vec![PracticeAction::NextCheckpoint]
    );
}

#[test]
fn multi_threshold_cc_and_pedal_combo_on_same_controller_track_thresholds_cleanly() {
    let combo = MidiTrigger::pedal_combo_with_threshold(64, 80, vec![60]).expect("combo");
    let mut matcher = matcher_with([
        (
            PracticeAction::NextCheckpoint,
            MidiTrigger::ControlChange {
                controller: 64,
                threshold: 64,
            },
        ),
        (PracticeAction::LoopToggle, combo),
    ]);

    // Half-press (70) crosses CC threshold 64 but not combo threshold 80; note 60 does not fire combo.
    assert!(matcher.handle_raw(&[0xB0, 64, 70], 10).is_empty());
    assert!(matcher.handle_raw(&[0x90, 60, 90], 20).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0xB0, 64, 0], 30),
        vec![PracticeAction::NextCheckpoint]
    );

    // Full press (90) fires combo, then gradual release (90 -> 70 -> 0) suppresses standalone CC.
    assert!(matcher.handle_raw(&[0xB0, 64, 70], 100).is_empty());
    assert!(matcher.handle_raw(&[0xB0, 64, 90], 110).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 90], 120),
        vec![PracticeAction::LoopToggle]
    );
    assert!(matcher.handle_raw(&[0xB0, 64, 70], 130).is_empty());
    assert!(matcher.handle_raw(&[0xB0, 64, 0], 140).is_empty());
}

#[test]
fn analog_pedal_hover_above_combo_threshold_does_not_suppress_later_cc_press() {
    let combo = MidiTrigger::pedal_combo_with_threshold(64, 64, vec![60]).expect("combo");
    let mut matcher = matcher_with([
        (
            PracticeAction::NextCheckpoint,
            MidiTrigger::ControlChange {
                controller: 64,
                threshold: 100,
            },
        ),
        (PracticeAction::LoopToggle, combo),
    ]);

    // First press fires combo; partial release to 90 suppresses that deferred CC.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 10).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0x90, 60, 90], 20),
        vec![PracticeAction::LoopToggle]
    );
    assert!(matcher.handle_raw(&[0xB0, 64, 90], 30).is_empty());

    // Hovering re-press (90 -> 127 -> 90) with no combo fires the standalone CC.
    assert!(matcher.handle_raw(&[0xB0, 64, 127], 40).is_empty());
    assert_eq!(
        matcher.handle_raw(&[0xB0, 64, 90], 50),
        vec![PracticeAction::NextCheckpoint]
    );
}

#[test]
fn pedal_combo_json_format_is_externally_tagged_and_preserves_legacy_variants() {
    let combo = MidiTrigger::pedal_combo(64, vec![64, 60, 60]).expect("normalized combo");
    assert_eq!(
        serde_json::to_string(&combo).expect("serialize"),
        r#"{"PedalCombo":{"controller":64,"threshold":64,"notes":[60,64]}}"#
    );
    assert_eq!(
        serde_json::from_str::<MidiTrigger>(r#"{"Note":60}"#).expect("note"),
        MidiTrigger::Note(60)
    );
    assert_eq!(
        serde_json::from_str::<MidiTrigger>(r#"{"Chord":[60,64]}"#).expect("chord"),
        MidiTrigger::Chord(vec![60, 64])
    );
    assert_eq!(
        serde_json::from_str::<MidiTrigger>(
            r#"{"ControlChange":{"controller":64,"threshold":64}}"#
        )
        .expect("cc"),
        MidiTrigger::pedal(64)
    );
}
