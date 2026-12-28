use practice_bench_lib::commands::preferences::{
    upsert_global_midi_binding_state, upsert_song_midi_override_state,
};
use practice_bench_lib::commands::{AppErrorCode, AppState};
use practice_bench_lib::midi::PracticeAction;

const VALID_SPECS: [&str; 7] = [
    r#"{"Note":0}"#,
    r#"{"Note":60}"#,
    r#"{"Note":127}"#,
    r#"{"Chord":[60,64]}"#,
    r#"{"Chord":[64,60,64]}"#,
    r#"{"ControlChange":{"controller":64,"threshold":64}}"#,
    r#"{"ControlChange":{"controller":0,"threshold":1}}"#,
];

const INVALID_SPECS: [&str; 17] = [
    "",
    "   ",
    "not-json",
    "null",
    r#""Note""#,
    "123",
    r#"{"note":60}"#,
    r#"{"Note":"60"}"#,
    r#"{"Note":-1}"#,
    r#"{"Note":128}"#,
    r#"{"Note":60,"Chord":[60,64]}"#,
    r#"{"Chord":[60]}"#,
    r#"{"Chord":[60,60]}"#,
    r#"{"Chord":[60,128]}"#,
    r#"{"ControlChange":{"controller":64,"threshold":0}}"#,
    r#"{"ControlChange":{"controller":64,"threshold":128}}"#,
    r#"{"ControlChange":{"controller":128,"threshold":64}}"#,
];

#[test]
fn upsert_global_midi_binding_validates_trigger_spec_before_persisting() {
    let state = AppState::in_memory().expect("in-memory state");

    for (index, spec) in VALID_SPECS.iter().enumerate() {
        let action = PracticeAction::ALL[index % PracticeAction::ALL.len()];
        upsert_global_midi_binding_state(&state, action, spec)
            .unwrap_or_else(|err| panic!("expected {spec} to be accepted, got {err}"));
    }

    for spec in INVALID_SPECS {
        let err = upsert_global_midi_binding_state(&state, PracticeAction::PlayPause, spec)
            .expect_err("malformed trigger spec must be rejected");
        assert_eq!(err.code, AppErrorCode::InvalidInput, "spec: {spec:?}");
        assert!(!err.message.is_empty());
    }

    let persisted = state
        .with_library(|store| store.list_midi_bindings(None))
        .expect("list globals");
    assert_eq!(persisted.len(), VALID_SPECS.len());
    for row in &persisted {
        assert!(
            VALID_SPECS.contains(&row.trigger_spec.as_deref().unwrap_or("")),
            "garbage spec persisted: {:?}",
            row.trigger_spec
        );
    }
}

#[test]
fn upsert_song_midi_override_validates_trigger_spec_before_persisting() {
    let state = AppState::in_memory().expect("in-memory state");
    let temp = tempfile::TempDir::new().expect("tempdir");
    let audio = temp.path().join("song.wav");
    std::fs::write(&audio, b"audio").expect("fixture audio");
    let song_id = state
        .with_library(|store| {
            let (song, _) = store.import_track_as_song(&audio, Some("Nocturne"), None, None)?;
            Ok(song.id)
        })
        .expect("seed song");

    for (index, spec) in VALID_SPECS.iter().enumerate() {
        let action = PracticeAction::ALL[index % PracticeAction::ALL.len()];
        upsert_song_midi_override_state(&state, &song_id, action, Some(spec), false)
            .unwrap_or_else(|err| panic!("expected {spec} to be accepted, got {err}"));
    }

    for spec in INVALID_SPECS {
        let err = upsert_song_midi_override_state(
            &state,
            &song_id,
            PracticeAction::PlayPause,
            Some(spec),
            false,
        )
        .expect_err("malformed trigger spec must be rejected");
        assert_eq!(err.code, AppErrorCode::InvalidInput, "spec: {spec:?}");
        assert!(!err.message.is_empty());
    }

    let disabled = upsert_song_midi_override_state(
        &state,
        &song_id,
        PracticeAction::MetronomeToggle,
        None,
        true,
    )
    .expect("disabled override without spec stays valid");
    assert!(disabled.disabled);

    let persisted = state
        .with_library(|store| store.list_midi_bindings(Some(&song_id)))
        .expect("list song bindings");
    let overrides: Vec<_> = persisted
        .iter()
        .filter(|row| row.song_id.is_some())
        .collect();
    assert_eq!(overrides.len(), VALID_SPECS.len() + 1);
    for row in overrides {
        if row.disabled {
            assert_eq!(row.trigger_spec, None);
        } else {
            assert!(
                VALID_SPECS.contains(&row.trigger_spec.as_deref().unwrap_or("")),
                "garbage spec persisted: {:?}",
                row.trigger_spec
            );
        }
    }
}

#[test]
fn pedal_combo_trigger_specs_validate_boundaries_on_global_and_song_upsert() {
    let valid_specs = [
        r#"{"PedalCombo":{"controller":64,"threshold":64,"notes":[60]}}"#,
        r#"{"PedalCombo":{"controller":0,"threshold":1,"notes":[0]}}"#,
        r#"{"PedalCombo":{"controller":127,"threshold":127,"notes":[127]}}"#,
        r#"{"PedalCombo":{"controller":64,"threshold":64,"notes":[64,60,64]}}"#,
    ];
    let invalid_specs = [
        r#"{"PedalCombo":{"controller":64,"threshold":64,"notes":[]}}"#,
        r#"{"PedalCombo":{"controller":128,"threshold":64,"notes":[60]}}"#,
        r#"{"PedalCombo":{"controller":64,"threshold":0,"notes":[60]}}"#,
        r#"{"PedalCombo":{"controller":64,"threshold":128,"notes":[60]}}"#,
        r#"{"PedalCombo":{"controller":64,"threshold":64,"notes":[60,128]}}"#,
    ];

    let state = AppState::in_memory().expect("in-memory state");
    let temp = tempfile::TempDir::new().expect("tempdir");
    let audio = temp.path().join("song.wav");
    std::fs::write(&audio, b"audio").expect("fixture audio");
    let song_id = state
        .with_library(|store| {
            let (song, _) = store.import_track_as_song(&audio, Some("Etude"), None, None)?;
            Ok(song.id)
        })
        .expect("seed song");

    for (index, spec) in valid_specs.iter().enumerate() {
        let action = PracticeAction::ALL[index];
        upsert_global_midi_binding_state(&state, action, spec)
            .unwrap_or_else(|err| panic!("expected global {spec} accepted, got {err}"));
        upsert_song_midi_override_state(&state, &song_id, action, Some(spec), false)
            .unwrap_or_else(|err| panic!("expected song override {spec} accepted, got {err}"));
    }

    for spec in invalid_specs {
        let global_err = upsert_global_midi_binding_state(&state, PracticeAction::PlayPause, spec)
            .expect_err("invalid global PedalCombo must be rejected");
        assert_eq!(global_err.code, AppErrorCode::InvalidInput, "spec: {spec}");

        let song_err = upsert_song_midi_override_state(
            &state,
            &song_id,
            PracticeAction::PlayPause,
            Some(spec),
            false,
        )
        .expect_err("invalid song PedalCombo must be rejected");
        assert_eq!(song_err.code, AppErrorCode::InvalidInput, "spec: {spec}");
    }
}
