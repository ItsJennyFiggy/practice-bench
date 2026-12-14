use practice_bench_lib::audio::{
    CheckpointMarker, ClickSound, MixerSettings, ScheduledClick, TransportController,
    compute_jump_count_in, compute_playback_cues, mix_sample, synthesize_click,
};

fn checkpoint(
    id: &str,
    timestamp_ms: u64,
    bpm_override: Option<f64>,
    count_in_beats: u32,
    cue_during_playback: bool,
) -> CheckpointMarker {
    CheckpointMarker {
        id: id.to_string(),
        timestamp_ms,
        bpm_override,
        count_in_beats,
        cue_during_playback,
    }
}

fn click(timestamp_ms: i64, accent: bool) -> ScheduledClick {
    ScheduledClick {
        timestamp_ms,
        accent,
    }
}

#[test]
fn jump_to_checkpoint_schedules_count_in_beats_ending_on_checkpoint() {
    let cp = checkpoint("chorus", 30_000, None, 4, false);
    assert_eq!(
        compute_jump_count_in(Some(120.0), &cp),
        vec![
            click(28_000, true),
            click(28_500, false),
            click(29_000, false),
            click(29_500, false),
        ]
    );
}

#[test]
fn jump_to_zero_checkpoint_uses_negative_pre_roll_offsets() {
    let intro = checkpoint("intro", 0, Some(120.0), 4, false);
    let mut transport = TransportController::new(180_000, None, vec![intro]);

    assert_eq!(transport.jump_to_checkpoint("intro"), Some(-2_000));
    assert_eq!(transport.position_ms(), -2_000);
    assert_eq!(
        transport.active_count_in(),
        &[
            click(-2_000, true),
            click(-1_500, false),
            click(-1_000, false),
            click(-500, false),
        ]
    );
}

#[test]
fn checkpoint_without_resolved_bpm_disables_count_in_and_playback_cues() {
    let cp = checkpoint("rubato", 20_000, None, 4, true);

    assert!(compute_jump_count_in(None, &cp).is_empty());
    assert!(compute_playback_cues(None, &[cp]).is_empty());
}

#[test]
fn cue_during_playback_triggers_when_enabled_with_bpm_and_sufficient_gap() {
    let first = checkpoint("verse", 5_000, None, 4, false);
    let second = checkpoint("bridge", 10_000, Some(120.0), 4, true);

    // `Some(100.0)` track default verifies `bpm_override: Some(120.0)` takes precedence.
    assert_eq!(
        compute_playback_cues(Some(100.0), &[first, second]),
        vec![
            click(8_000, true),
            click(8_500, false),
            click(9_000, false),
            click(9_500, false),
        ]
    );
}

#[test]
fn cue_during_playback_skips_when_gap_from_previous_checkpoint_is_too_short() {
    let first = checkpoint("a", 9_000, Some(120.0), 0, false);
    let second = checkpoint("b", 10_000, Some(120.0), 4, true);

    assert!(compute_playback_cues(Some(120.0), &[first, second]).is_empty());
}

#[test]
fn navigation_distinguishes_restart_previous_and_next_across_checkpoints() {
    let mut transport = TransportController::new(
        120_000,
        Some(120.0),
        vec![
            checkpoint("c1", 10_000, None, 0, false),
            checkpoint("c2", 30_000, None, 4, false),
            checkpoint("c3", 60_000, None, 0, false),
        ],
    );

    transport.seek_ms(35_000);
    assert_eq!(transport.restart_checkpoint(), 28_000);
    assert_eq!(transport.previous_checkpoint(), 10_000);
    assert_eq!(transport.next_checkpoint(), Some(28_000));
    assert_eq!(transport.next_checkpoint(), Some(60_000));
    assert_eq!(transport.next_checkpoint(), None);
}

#[test]
fn navigation_on_zero_checkpoint_track_rewinds_prev_and_noops_next() {
    let mut transport = TransportController::new(90_000, Some(100.0), Vec::new());

    transport.seek_ms(42_000);
    assert_eq!(transport.next_checkpoint(), None);
    assert_eq!(transport.position_ms(), 42_000);
    assert_eq!(transport.previous_checkpoint(), 0);

    transport.seek_ms(42_000);
    assert_eq!(transport.restart_checkpoint(), 0);
}

#[test]
fn procedural_click_synthesis_produces_bounded_nonzero_pcm_at_44100_and_48000() {
    for sample_rate in [44_100_u32, 48_000_u32] {
        for sound in [ClickSound::Woodblock, ClickSound::Soft, ClickSound::Digital] {
            let accent = synthesize_click(sound, sample_rate, true);
            assert!(!accent.is_empty());
            assert!(
                accent
                    .iter()
                    .all(|s| s.is_finite() && (-1.0..=1.0).contains(s))
            );
            assert!(accent.iter().any(|&s| s.abs() > 0.05));
        }
    }
}

#[test]
fn synthesize_click_returns_empty_for_zero_sample_rate() {
    assert!(synthesize_click(ClickSound::Woodblock, 0, true).is_empty());
}

#[test]
fn mixer_applies_independent_mutes_gains_and_output_clamping() {
    let normal = MixerSettings {
        track_volume: 0.5,
        cue_volume: 0.25,
        track_muted: false,
        cue_muted: false,
    };
    assert!((mix_sample(0.8, 0.4, normal) - 0.5).abs() < 1e-6);
    assert!(
        (mix_sample(
            0.8,
            0.4,
            MixerSettings {
                track_muted: true,
                ..normal
            }
        ) - 0.1)
            .abs()
            < 1e-6
    );
    assert!(
        (mix_sample(
            0.8,
            0.4,
            MixerSettings {
                cue_muted: true,
                ..normal
            }
        ) - 0.4)
            .abs()
            < 1e-6
    );

    let clamped = MixerSettings {
        track_volume: 1.5,
        cue_volume: 1.0,
        ..normal
    };
    assert_eq!(mix_sample(0.9, 0.9, clamped), 1.0);
}

#[test]
fn mix_sample_sanitizes_non_finite_samples() {
    let normal = MixerSettings::default();
    assert!((mix_sample(f32::NAN, 0.5, normal) - 0.4).abs() < 1e-6);
    assert_eq!(mix_sample(f32::INFINITY, f32::NEG_INFINITY, normal), 0.0);
}
