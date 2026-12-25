//! Contract pin keeping Rust factory defaults synchronized with
//! `shared/factory-defaults.json` and `shared/chord-window-contract.json`.
//! The frontend sync test (`src/lib/settings-contract.test.ts`) checks the
//! same JSON file, so a one-sided default edit fails the suite on the edited
//! side (`cargo test` for Rust edits, `npm test` for TypeScript edits), while
//! editing `shared/chord-window-contract.json` fails both via the cross-JSON
//! check.

use practice_bench_lib::audio::{ClickSound, MixerSettings};
use practice_bench_lib::midi::{DEFAULT_CC_THRESHOLD, DEFAULT_CHORD_WINDOW_MS};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SharedFactoryDefaults {
    track_volume: f32,
    cue_volume: f32,
    track_muted: bool,
    cue_muted: bool,
    click_sound: ClickSound,
    chord_window_ms: u64,
    cc_threshold: u8,
    theme: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedChordWindowContract {
    default_chord_window_ms: u64,
}

#[test]
fn rust_factory_defaults_match_the_shared_contract() {
    let contract: SharedFactoryDefaults =
        serde_json::from_str(include_str!("../../shared/factory-defaults.json"))
            .expect("parse shared/factory-defaults.json");
    let chord_window_contract: SharedChordWindowContract =
        serde_json::from_str(include_str!("../../shared/chord-window-contract.json"))
            .expect("parse shared/chord-window-contract.json");

    let mixer = MixerSettings::default();
    assert_eq!(
        mixer.track_volume, contract.track_volume,
        "MixerSettings::default().track_volume diverged from shared/factory-defaults.json"
    );
    assert_eq!(
        mixer.cue_volume, contract.cue_volume,
        "MixerSettings::default().cue_volume diverged from shared/factory-defaults.json"
    );
    assert_eq!(
        mixer.track_muted, contract.track_muted,
        "MixerSettings::default().track_muted diverged from shared/factory-defaults.json"
    );
    assert_eq!(
        mixer.cue_muted, contract.cue_muted,
        "MixerSettings::default().cue_muted diverged from shared/factory-defaults.json"
    );
    assert_eq!(
        ClickSound::default(),
        contract.click_sound,
        "ClickSound::default() diverged from shared/factory-defaults.json"
    );
    assert_eq!(
        DEFAULT_CHORD_WINDOW_MS, contract.chord_window_ms,
        "DEFAULT_CHORD_WINDOW_MS diverged from shared/factory-defaults.json"
    );
    assert_eq!(
        chord_window_contract.default_chord_window_ms, contract.chord_window_ms,
        "shared/chord-window-contract.json defaultChordWindowMs diverged from shared/factory-defaults.json"
    );
    assert_eq!(
        DEFAULT_CC_THRESHOLD, contract.cc_threshold,
        "DEFAULT_CC_THRESHOLD diverged from shared/factory-defaults.json"
    );
    // Theme is frontend-owned (no Rust constant); only verify the allowed value domain.
    assert!(
        matches!(contract.theme.as_str(), "dark" | "light"),
        "shared/factory-defaults.json theme must be \"dark\" or \"light\", got {:?}",
        contract.theme
    );
}
