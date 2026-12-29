use std::f32::consts::TAU;

use practice_bench_lib::audio::{
    AudioError, CheckpointMarker, ClickSound, DEFAULT_LOOP_COUNT_IN_BEATS, DEFAULT_LOOP_GAP_MS,
    DEFAULT_RAMP_START_RATIO, DEFAULT_RAMP_STEP_RATIO, DEFAULT_RAMP_TARGET_RATIO,
    DEFAULT_REPEATS_PER_STEP, DecodedAudio, LoopBounds, LoopRepeatMode, LoopSettings,
    MAX_LOOP_COUNT_IN_BEATS, MAX_LOOP_GAP_MS, MAX_RAMP_STEP_RATIO, MAX_REPEATS_PER_STEP,
    MAX_TEMPO_RATIO, MIN_LOOP_COUNT_IN_BEATS, MIN_LOOP_GAP_MS, MIN_LOOP_SPAN_MS,
    MIN_RAMP_STEP_RATIO, MIN_REPEATS_PER_STEP, MIN_TEMPO_RATIO, MixerSettings, PlaybackDspParams,
    PlaybackRenderer, PlaybackSession, RampCompletionMode, SpeedRampConfig, auto_snap_loop_bounds,
    resolve_loop_bpm, synthesize_click,
};

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedLoopRampContract {
    min_loop_span_ms: u64,
    repeat_modes: Vec<LoopRepeatMode>,
    default_loop_repeat_mode: LoopRepeatMode,
    default_ramp_bump_mode: LoopRepeatMode,
    min_gap_ms: u64,
    max_gap_ms: u64,
    default_gap_ms: u64,
    min_count_in_beats: u32,
    max_count_in_beats: u32,
    default_count_in_beats: u32,
    min_ramp_step_ratio: f64,
    max_ramp_step_ratio: f64,
    default_ramp_step_ratio: f64,
    default_ramp_start_ratio: f64,
    default_ramp_target_ratio: f64,
    min_repeats_per_step: u32,
    max_repeats_per_step: u32,
    default_repeats_per_step: u32,
    completion_modes: Vec<RampCompletionMode>,
    default_completion_mode: RampCompletionMode,
}

fn decoded_const(sample_rate: u32, duration_ms: u64, value: f32) -> DecodedAudio {
    let frames = ((u128::from(sample_rate) * u128::from(duration_ms)) / 1_000) as usize;
    DecodedAudio {
        sample_rate,
        channels: 1,
        duration_ms,
        samples: vec![value; frames],
    }
}

fn sine_track(sample_rate: u32, duration_ms: u64, freq_hz: f32, amp: f32) -> DecodedAudio {
    let frames = ((u128::from(sample_rate) * u128::from(duration_ms)) / 1_000) as usize;
    let samples = (0..frames)
        .map(|i| amp * (TAU * freq_hz * (i as f32 / sample_rate as f32)).sin())
        .collect();
    DecodedAudio {
        sample_rate,
        channels: 1,
        duration_ms,
        samples,
    }
}

fn checkpoint(id: &str, timestamp_ms: u64, bpm_override: Option<f64>) -> CheckpointMarker {
    CheckpointMarker {
        id: id.to_string(),
        timestamp_ms,
        bpm_override,
        count_in_beats: 0,
        cue_during_playback: false,
    }
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
    (sum_sq / samples.len() as f64).sqrt() as f32
}

#[test]
fn loop_ramp_constants_and_enums_match_shared_contract() {
    let contract: SharedLoopRampContract =
        serde_json::from_str(include_str!("../../shared/loop-ramp-contract.json"))
            .expect("parse shared/loop-ramp-contract.json");

    assert_eq!(contract.min_loop_span_ms, MIN_LOOP_SPAN_MS);
    assert_eq!(
        contract.repeat_modes,
        vec![
            LoopRepeatMode::Seamless,
            LoopRepeatMode::Gap,
            LoopRepeatMode::CountIn,
        ]
    );
    assert_eq!(
        contract.default_loop_repeat_mode,
        LoopSettings::default().repeat_mode
    );
    assert_eq!(
        contract.default_ramp_bump_mode,
        SpeedRampConfig::default().bump_mode
    );
    assert_eq!(contract.min_gap_ms, MIN_LOOP_GAP_MS);
    assert_eq!(contract.max_gap_ms, MAX_LOOP_GAP_MS);
    assert_eq!(contract.default_gap_ms, DEFAULT_LOOP_GAP_MS);
    assert_eq!(contract.min_count_in_beats, MIN_LOOP_COUNT_IN_BEATS);
    assert_eq!(contract.max_count_in_beats, MAX_LOOP_COUNT_IN_BEATS);
    assert_eq!(contract.default_count_in_beats, DEFAULT_LOOP_COUNT_IN_BEATS);
    assert_eq!(contract.min_ramp_step_ratio, MIN_RAMP_STEP_RATIO);
    assert_eq!(contract.max_ramp_step_ratio, MAX_RAMP_STEP_RATIO);
    assert_eq!(contract.default_ramp_step_ratio, DEFAULT_RAMP_STEP_RATIO);
    assert_eq!(contract.default_ramp_start_ratio, DEFAULT_RAMP_START_RATIO);
    assert_eq!(
        contract.default_ramp_target_ratio,
        DEFAULT_RAMP_TARGET_RATIO
    );
    assert_eq!(contract.min_repeats_per_step, MIN_REPEATS_PER_STEP);
    assert_eq!(contract.max_repeats_per_step, MAX_REPEATS_PER_STEP);
    assert_eq!(contract.default_repeats_per_step, DEFAULT_REPEATS_PER_STEP);
    assert_eq!(
        contract.completion_modes,
        vec![
            RampCompletionMode::HoldTempo,
            RampCompletionMode::StopPlayback,
            RampCompletionMode::RestartCycle,
        ]
    );
    assert_eq!(
        contract.default_completion_mode,
        SpeedRampConfig::default().completion_mode
    );
}

#[test]
fn loop_bounds_settings_and_ramp_config_validate_boundaries_without_mutating_state() {
    let mut session = PlaybackSession::new(48_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_const(48_000, 5_000, 0.2),
            Some(120.0),
            vec![],
            8,
        )
        .expect("load");

    // Accepted loop bounds boundaries.
    for (start_ms, end_ms) in [(0, MIN_LOOP_SPAN_MS), (1_000, 5_000), (4_500, 5_000)] {
        let snap = session
            .set_loop_bounds(start_ms, end_ms)
            .unwrap_or_else(|e| panic!("expected ({start_ms}, {end_ms}) valid: {e}"));
        assert_eq!(
            snap.loop_state.bounds,
            Some(LoopBounds { start_ms, end_ms })
        );
    }

    // Rejected loop bounds must leave last valid bounds untouched.
    for (start_ms, end_ms) in [
        (0, MIN_LOOP_SPAN_MS - 1),
        (2_000, 2_000),
        (3_000, 2_000),
        (1_000, 5_001),
    ] {
        assert!(
            matches!(
                session.set_loop_bounds(start_ms, end_ms),
                Err(AudioError::InvalidInput(_))
            ),
            "expected ({start_ms}, {end_ms}) rejected"
        );
    }
    assert_eq!(
        session.snapshot().expect("snap").loop_state.bounds,
        Some(LoopBounds {
            start_ms: 4_500,
            end_ms: 5_000,
        })
    );

    // Accepted loop settings boundaries.
    let valid_settings = [
        LoopSettings {
            repeat_mode: LoopRepeatMode::Gap,
            gap_ms: MIN_LOOP_GAP_MS,
            count_in_beats: MIN_LOOP_COUNT_IN_BEATS,
        },
        LoopSettings {
            repeat_mode: LoopRepeatMode::CountIn,
            gap_ms: MAX_LOOP_GAP_MS,
            count_in_beats: MAX_LOOP_COUNT_IN_BEATS,
        },
    ];
    for settings in valid_settings {
        let snap = session
            .set_loop_config(false, Some(settings))
            .expect("valid settings");
        assert_eq!(snap.loop_state.settings, settings);
    }
    let last_settings = *valid_settings.last().expect("settings");
    for invalid in [
        LoopSettings {
            gap_ms: MIN_LOOP_GAP_MS - 1,
            ..last_settings
        },
        LoopSettings {
            gap_ms: MAX_LOOP_GAP_MS + 1,
            ..last_settings
        },
        LoopSettings {
            count_in_beats: MIN_LOOP_COUNT_IN_BEATS - 1,
            ..last_settings
        },
        LoopSettings {
            count_in_beats: MAX_LOOP_COUNT_IN_BEATS + 1,
            ..last_settings
        },
    ] {
        assert!(matches!(
            session.set_loop_config(false, Some(invalid)),
            Err(AudioError::InvalidInput(_))
        ));
    }
    assert_eq!(
        session.snapshot().expect("snap").loop_state.settings,
        last_settings
    );

    // Accepted Speed Ramp config boundaries.
    let valid_configs = [
        SpeedRampConfig {
            start_ratio: MIN_TEMPO_RATIO,
            target_ratio: MAX_TEMPO_RATIO,
            step_ratio: MIN_RAMP_STEP_RATIO,
            repeats_per_step: MIN_REPEATS_PER_STEP,
            bump_mode: LoopRepeatMode::Seamless,
            completion_mode: RampCompletionMode::HoldTempo,
        },
        SpeedRampConfig {
            start_ratio: 0.7,
            target_ratio: 1.0,
            step_ratio: MAX_RAMP_STEP_RATIO,
            repeats_per_step: MAX_REPEATS_PER_STEP,
            bump_mode: LoopRepeatMode::CountIn,
            completion_mode: RampCompletionMode::RestartCycle,
        },
    ];
    for cfg in valid_configs {
        let snap = session
            .set_speed_ramp(false, Some(cfg))
            .expect("valid ramp config");
        assert_eq!(snap.speed_ramp.config, cfg);
    }
    let last_cfg = *valid_configs.last().expect("cfg");
    for invalid in [
        SpeedRampConfig {
            start_ratio: MIN_TEMPO_RATIO - 1e-6,
            ..last_cfg
        },
        SpeedRampConfig {
            target_ratio: MAX_TEMPO_RATIO + 1e-6,
            ..last_cfg
        },
        SpeedRampConfig {
            start_ratio: 1.0,
            target_ratio: 1.0,
            ..last_cfg
        },
        SpeedRampConfig {
            start_ratio: 1.1,
            target_ratio: 0.9,
            ..last_cfg
        },
        SpeedRampConfig {
            start_ratio: f64::NAN,
            ..last_cfg
        },
        SpeedRampConfig {
            target_ratio: f64::INFINITY,
            ..last_cfg
        },
        SpeedRampConfig {
            step_ratio: f64::NEG_INFINITY,
            ..last_cfg
        },
        SpeedRampConfig {
            step_ratio: MIN_RAMP_STEP_RATIO - 1e-6,
            ..last_cfg
        },
        SpeedRampConfig {
            step_ratio: MAX_RAMP_STEP_RATIO + 1e-6,
            ..last_cfg
        },
        SpeedRampConfig {
            repeats_per_step: MIN_REPEATS_PER_STEP - 1,
            ..last_cfg
        },
        SpeedRampConfig {
            repeats_per_step: MAX_REPEATS_PER_STEP + 1,
            ..last_cfg
        },
    ] {
        assert!(
            matches!(
                session.set_speed_ramp(false, Some(invalid)),
                Err(AudioError::InvalidInput(_))
            ),
            "expected {invalid:?} rejected"
        );
    }
    assert_eq!(
        session.snapshot().expect("snap").speed_ramp.config,
        last_cfg
    );
}

#[test]
fn auto_snap_selects_enclosing_checkpoint_span_or_falls_back_to_full_track() {
    let cps = vec![
        checkpoint("cp-1", 2_000, None),
        checkpoint("cp-2", 6_000, None),
        checkpoint("cp-3", 6_300, None), // span < 500 ms from cp-2
    ];

    // Between cp-1 and cp-2 -> snaps to [2_000, 6_000].
    assert_eq!(
        auto_snap_loop_bounds(3_500, 10_000, &cps).expect("between"),
        LoopBounds {
            start_ms: 2_000,
            end_ms: 6_000,
        }
    );
    // Exactly on cp-1 -> snaps to [2_000, 6_000].
    assert_eq!(
        auto_snap_loop_bounds(2_000, 10_000, &cps).expect("on cp-1"),
        LoopBounds {
            start_ms: 2_000,
            end_ms: 6_000,
        }
    );
    // On cp-2 where next checkpoint is only 300 ms away (< 500 ms) -> fallback [0, 10_000].
    assert_eq!(
        auto_snap_loop_bounds(6_100, 10_000, &cps).expect("narrow span fallback"),
        LoopBounds {
            start_ms: 0,
            end_ms: 10_000,
        }
    );
    // After last checkpoint -> fallback [0, 10_000].
    assert_eq!(
        auto_snap_loop_bounds(8_000, 10_000, &cps).expect("after last"),
        LoopBounds {
            start_ms: 0,
            end_ms: 10_000,
        }
    );
    // Before first checkpoint -> fallback [0, 10_000].
    assert_eq!(
        auto_snap_loop_bounds(500, 10_000, &cps).expect("before first"),
        LoopBounds {
            start_ms: 0,
            end_ms: 10_000,
        }
    );
    // No checkpoints -> fallback [0, 10_000].
    assert_eq!(
        auto_snap_loop_bounds(1_000, 10_000, &[]).expect("no checkpoints"),
        LoopBounds {
            start_ms: 0,
            end_ms: 10_000,
        }
    );
    // Track shorter than MIN_LOOP_SPAN_MS -> rejected cleanly.
    assert!(matches!(
        auto_snap_loop_bounds(0, MIN_LOOP_SPAN_MS - 1, &[]),
        Err(AudioError::InvalidInput(_))
    ));
}

#[test]
fn toggling_loop_never_auto_starts_playback_and_disabling_preserves_bounds_and_disarms_ramp() {
    let mut session = PlaybackSession::new(48_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_const(48_000, 10_000, 0.25),
            Some(120.0),
            vec![
                checkpoint("cp-1", 1_000, None),
                checkpoint("cp-2", 4_000, None),
            ],
            8,
        )
        .expect("load");

    // Enabling loop without bounds is rejected.
    assert!(matches!(
        session.set_loop_config(true, None),
        Err(AudioError::InvalidInput(_))
    ));

    // Arming Speed Ramp auto-snaps bounds, enables loop, applies start_ratio, stays paused.
    session.seek_ms(2_000).expect("seek");
    let armed = session.set_speed_ramp(true, None).expect("arm ramp");
    assert!(!armed.is_playing);
    assert_eq!(
        armed.loop_state.bounds,
        Some(LoopBounds {
            start_ms: 1_000,
            end_ms: 4_000,
        })
    );
    assert!(armed.loop_state.enabled);
    assert!(armed.speed_ramp.enabled);
    assert_eq!(armed.speed_ramp.current_pass, 1);
    assert_eq!(armed.speed_ramp.total_steps, 7);
    assert_eq!(armed.speed_ramp.total_passes, 14);
    assert_eq!(armed.tempo_ratio, DEFAULT_RAMP_START_RATIO);

    // Turning loop off preserves bounds and disarms Speed Ramp without starting playback.
    let disabled = session.set_loop_config(false, None).expect("disable loop");
    assert!(!disabled.is_playing);
    assert!(!disabled.loop_state.enabled);
    assert!(!disabled.speed_ramp.enabled);
    assert_eq!(
        disabled.loop_state.bounds,
        Some(LoopBounds {
            start_ms: 1_000,
            end_ms: 4_000,
        })
    );

    // Re-enabling loop never auto-starts playback.
    let reenabled = session.set_loop_config(true, None).expect("re-enable");
    assert!(!reenabled.is_playing);
    assert!(reenabled.loop_state.enabled);
    assert!(!reenabled.speed_ramp.enabled);

    // Arming Speed Ramp while playhead sits past loop end repositions to start_ms without playing.
    session.seek_ms(8_000).expect("seek past loop end");
    let rearmed = session.set_speed_ramp(true, None).expect("re-arm ramp");
    assert!(!rearmed.is_playing);
    assert_eq!(rearmed.position_ms, 1_000);
    assert_eq!(rearmed.speed_ramp.current_pass, 1);
}

fn render_session_frames(session: &PlaybackSession, frames: usize) {
    let mut out = vec![0.0_f32; frames];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut out);
}

fn seamless_loop_session(
    duration_ms: u64,
    checkpoints: Vec<CheckpointMarker>,
    bounds: LoopBounds,
) -> PlaybackSession {
    let sr = 1_000_u32;
    let mut session = PlaybackSession::new(sr, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_const(sr, duration_ms, 0.3),
            Some(120.0),
            checkpoints,
            8,
        )
        .expect("load");
    session
        .set_loop_bounds(bounds.start_ms, bounds.end_ms)
        .expect("bounds");
    session
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Seamless,
                ..LoopSettings::default()
            }),
        )
        .expect("loop config");
    session
}

#[test]
fn seeking_or_jumping_before_loop_start_keeps_loop_and_ramp_armed_and_wraps_at_loop_end() {
    let mut cp_early = checkpoint("cp-early", 500, None);
    cp_early.count_in_beats = 4; // 2_000 ms pre-roll at 120 BPM -> lands at -1_500 ms
    let cp_before = checkpoint("cp-before", 1_000, None);
    let bounds = LoopBounds {
        start_ms: 2_000,
        end_ms: 3_000,
    };
    let mut session =
        seamless_loop_session(6_000, vec![cp_early.clone(), cp_before.clone()], bounds);
    session
        .set_speed_ramp(
            true,
            Some(SpeedRampConfig {
                start_ratio: 0.5,
                target_ratio: 1.0,
                step_ratio: 0.5,
                repeats_per_step: 1,
                bump_mode: LoopRepeatMode::Seamless,
                completion_mode: RampCompletionMode::HoldTempo,
            }),
        )
        .expect("arm ramp");

    // 1. Plain seek before A keeps both Loop A-B and Speed Ramp armed, plays into [A, B], and wraps.
    let seeked = session.seek_ms(1_500).expect("seek before A");
    assert_eq!(seeked.position_ms, 1_500);
    assert!(seeked.loop_state.enabled && seeked.speed_ramp.enabled);
    assert_eq!(seeked.loop_state.bounds, Some(bounds));

    session.set_playing(true).expect("play");
    // 1_500 ms source (1_500 -> 3_000) at 0.5x = 3_000 frames -> wraps to 2_000 at 1.0x, +200 = 2_200.
    render_session_frames(&session, 3_200);
    let wrapped = session.snapshot().expect("snap");
    assert!(wrapped.is_playing && wrapped.loop_state.enabled && wrapped.speed_ramp.enabled);
    assert_eq!(wrapped.speed_ramp.current_pass, 2);
    assert_eq!(wrapped.tempo_ratio, 1.0);
    assert_eq!(wrapped.position_ms, 2_200);

    // 2. Checkpoint jump before A (including negative pre-roll clamped to 0ms by sync_markers)
    // keeps both Loop A-B and Speed Ramp armed and still wraps at B.
    session.set_playing(false).expect("pause");
    session.set_speed_ramp(true, None).expect("re-arm ramp");
    let jumped_early = session.jump_to_checkpoint("cp-early").expect("jump early");
    assert_eq!(jumped_early.position_ms, -1_500);
    assert!(jumped_early.loop_state.enabled && jumped_early.speed_ramp.enabled);

    let synced = session
        .sync_markers(Some(120.0), vec![cp_early, cp_before])
        .expect("sync markers");
    assert_eq!(synced.position_ms, 0);
    assert!(synced.loop_state.enabled && synced.speed_ramp.enabled);

    let jumped_before = session
        .jump_to_checkpoint("cp-before")
        .expect("jump before");
    assert_eq!(jumped_before.position_ms, 1_000);
    assert!(jumped_before.loop_state.enabled && jumped_before.speed_ramp.enabled);
    session.set_playing(true).expect("play from cp-before");
    // 2_000 ms source (1_000 -> 3_000) at 0.5x = 4_000 frames -> wraps to 2_000 at 1.0x, +100 = 2_100.
    render_session_frames(&session, 4_100);
    let wrapped2 = session.snapshot().expect("snap");
    assert_eq!(wrapped2.speed_ramp.current_pass, 2);
    assert_eq!(wrapped2.position_ms, 2_100);
}

#[test]
fn seeking_or_jumping_inside_loop_bounds_keeps_loop_and_ramp_armed_and_wraps_normally() {
    let mut cp_inside = checkpoint("cp-in", 2_000, None);
    cp_inside.count_in_beats = 2; // lands at 1_000 ms pre-roll while target is 2_000 ms inside [2_000, 5_000]
    let bounds = LoopBounds {
        start_ms: 2_000,
        end_ms: 5_000,
    };
    let mut session = seamless_loop_session(10_000, vec![cp_inside], bounds);
    session
        .set_speed_ramp(
            true,
            Some(SpeedRampConfig {
                start_ratio: 1.0,
                target_ratio: 1.25,
                step_ratio: 0.25,
                repeats_per_step: 1,
                bump_mode: LoopRepeatMode::Seamless,
                completion_mode: RampCompletionMode::HoldTempo,
            }),
        )
        .expect("arm ramp");

    for inside_ms in [2_000, 3_500, 5_000] {
        let snap = session.seek_ms(inside_ms).expect("seek inside");
        assert_eq!(snap.position_ms, inside_ms as i64);
        assert!(snap.loop_state.enabled && snap.speed_ramp.enabled);
        assert_eq!(snap.loop_state.bounds, Some(bounds));
    }

    let jumped_in = session.jump_to_checkpoint("cp-in").expect("jump inside");
    assert_eq!(jumped_in.position_ms, 1_000);
    assert!(jumped_in.loop_state.enabled && jumped_in.speed_ramp.enabled);

    session.seek_ms(4_800).expect("seek near B");
    session.set_playing(true).expect("play");
    // 200 frames at 1.0x -> hits 5_000, bumps to 1.25x and wraps to 2_000; 200 more frames -> 2_250 ms.
    render_session_frames(&session, 400);
    let wrapped = session.snapshot().expect("snap");
    assert!(wrapped.loop_state.enabled && wrapped.speed_ramp.enabled);
    assert_eq!(wrapped.speed_ramp.current_pass, 2);
    assert_eq!(wrapped.tempo_ratio, 1.25);
    assert_eq!(wrapped.position_ms, 2_250);
}

#[test]
fn seeking_or_jumping_past_loop_end_keeps_loop_enabled_disarms_ramp_and_plays_freely_until_returning()
 {
    let mut cp_past_with_preroll = checkpoint("cp-past-ci", 5_500, None);
    cp_past_with_preroll.count_in_beats = 2; // 1_000 ms pre-roll at 120 BPM -> lands at 4_500 ms <= B (5_000)
    let cp_past = checkpoint("cp-past", 7_000, None);
    let bounds = LoopBounds {
        start_ms: 2_000,
        end_ms: 5_000,
    };
    let mut session = seamless_loop_session(8_000, vec![cp_past_with_preroll, cp_past], bounds);
    session.set_speed_ramp(true, None).expect("arm ramp");

    // 1. Plain seek strictly past B keeps loop_enabled = true and bounds, disarms Speed Ramp,
    // and plays freely to track end without snapping back to A.
    let after = session.seek_ms(5_001).expect("seek past B");
    assert_eq!(after.position_ms, 5_001);
    assert!(after.loop_state.enabled && !after.speed_ramp.enabled);
    assert_eq!(after.loop_state.bounds, Some(bounds));

    session
        .set_playback_dsp(PlaybackDspParams::default())
        .expect("reset tempo");
    session.set_playing(true).expect("play");
    render_session_frames(&session, 3_500);
    let at_end = session.snapshot().expect("snap");
    assert!(!at_end.is_playing);
    assert_eq!(at_end.position_ms, 8_000);
    assert!(at_end.loop_state.enabled);
    assert_eq!(at_end.loop_state.bounds, Some(bounds));

    // 2. Checkpoint jump past B whose count-in pre-roll lands <= B evaluates the destination
    // checkpoint timestamp (> B): disarms Speed Ramp, keeps loop_enabled = true, and plays
    // cleanly through B into the checkpoint and past it without wrapping back to A.
    session.set_speed_ramp(true, None).expect("re-arm ramp");
    let jumped_ci = session
        .jump_to_checkpoint("cp-past-ci")
        .expect("jump past B with pre-roll");
    assert_eq!(jumped_ci.position_ms, 4_500);
    assert!(jumped_ci.loop_state.enabled && !jumped_ci.speed_ramp.enabled);
    assert_eq!(jumped_ci.loop_state.bounds, Some(bounds));

    session
        .set_playback_dsp(PlaybackDspParams::default())
        .expect("reset tempo");
    session.set_playing(true).expect("play count-in past B");
    render_session_frames(&session, 1_500);
    let freely_past = session.snapshot().expect("snap");
    assert!(freely_past.is_playing && freely_past.loop_state.enabled);
    assert_eq!(freely_past.position_ms, 6_000);

    // 3. Updating loop settings while playing freely past B does not snap back to A.
    session
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Gap,
                gap_ms: 1_000,
                count_in_beats: 4,
            }),
        )
        .expect("update settings past B");
    render_session_frames(&session, 500);
    assert_eq!(session.snapshot().expect("snap").position_ms, 6_500);

    // 4. Seeking back <= B resumes looping [A, B] cleanly.
    session
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Seamless,
                ..LoopSettings::default()
            }),
        )
        .expect("seamless");
    session.seek_ms(4_800).expect("seek back <= B");
    render_session_frames(&session, 300);
    let resumed_loop = session.snapshot().expect("snap");
    assert!(resumed_loop.is_playing && resumed_loop.loop_state.enabled);
    assert_eq!(resumed_loop.position_ms, 2_100);

    // 5. Arming Speed Ramp while paused past B repositions to A and resumes looping without any seek.
    session.set_playing(false).expect("pause");
    let jumped_past = session.jump_to_checkpoint("cp-past").expect("jump past B");
    assert_eq!(jumped_past.position_ms, 7_000);
    assert!(jumped_past.loop_state.enabled && !jumped_past.speed_ramp.enabled);
    let ramp_cfg = SpeedRampConfig {
        start_ratio: 1.0,
        target_ratio: 1.25,
        step_ratio: 0.25,
        repeats_per_step: 1,
        bump_mode: LoopRepeatMode::Seamless,
        completion_mode: RampCompletionMode::HoldTempo,
    };
    let rearmed = session
        .set_speed_ramp(true, Some(ramp_cfg))
        .expect("re-arm ramp from past B");
    assert_eq!(rearmed.position_ms, 2_000);
    assert!(rearmed.loop_state.enabled && rearmed.speed_ramp.enabled);
    session.set_playing(true).expect("play");
    // 3_000 frames at 1.0x (2_000 -> 5_000) wraps to 2_000 at 1.25x, +100 frames = 2_125 ms.
    render_session_frames(&session, 3_100);
    let ramped = session.snapshot().expect("snap");
    assert_eq!(ramped.speed_ramp.current_pass, 2);
    assert_eq!(ramped.position_ms, 2_125);

    // 6. Arming Speed Ramp while in pre-roll for a checkpoint past B (position_ms < B while
    // loop_free_past_end == true) clears loop_free_past_end directly without any seek.
    session.set_playing(false).expect("pause");
    let jumped_preroll = session
        .jump_to_checkpoint("cp-past-ci")
        .expect("jump past B with pre-roll");
    assert_eq!(jumped_preroll.position_ms, 4_500);
    assert!(!jumped_preroll.speed_ramp.enabled);
    let armed_in_preroll = session
        .set_speed_ramp(true, Some(ramp_cfg))
        .expect("arm ramp during pre-roll");
    assert_eq!(armed_in_preroll.position_ms, 4_500);
    assert!(armed_in_preroll.loop_state.enabled && armed_in_preroll.speed_ramp.enabled);
    session.set_playing(true).expect("play from pre-roll");
    // 500 frames at 1.0x (4_500 -> 5_000) wraps to 2_000 at 1.25x, +100 frames = 2_125 ms.
    render_session_frames(&session, 600);
    let ramped_preroll = session.snapshot().expect("snap");
    assert_eq!(ramped_preroll.speed_ramp.current_pass, 2);
    assert_eq!(ramped_preroll.position_ms, 2_125);
}

#[test]
fn editing_bounds_or_enabling_loop_while_past_loop_end_preserves_free_playback_until_bounds_cover_playhead()
 {
    let bounds = LoopBounds {
        start_ms: 2_000,
        end_ms: 5_000,
    };
    let mut session = seamless_loop_session(10_000, vec![], bounds);
    session.seek_ms(6_000).expect("seek past B");
    session.set_playing(true).expect("play");

    // Adjusting A or shrinking B behind the playhead preserves free playback past B.
    session
        .set_loop_bounds(1_500, 4_500)
        .expect("nudge A and shrink B");
    render_session_frames(&session, 500);
    assert_eq!(session.snapshot().expect("snap").position_ms, 6_500);

    // Redundant set_loop_config(true, None) while already enabled past B keeps free playback.
    session
        .set_loop_config(true, None)
        .expect("redundant enable");
    render_session_frames(&session, 300);
    assert_eq!(session.snapshot().expect("snap").position_ms, 6_800);

    // Toggling Loop OFF -> ON while strictly past B initializes free-past-end playback.
    session.set_loop_config(false, None).expect("disable loop");
    session.set_loop_config(true, None).expect("re-enable loop");
    render_session_frames(&session, 300);
    let still_free = session.snapshot().expect("snap");
    assert!(still_free.loop_state.enabled);
    assert_eq!(still_free.position_ms, 7_100);

    // Expanding B past the playhead re-engages loop wrapping at the new B.
    session
        .set_loop_bounds(2_000, 7_500)
        .expect("expand B past playhead");
    // 400 frames to reach 7_500, wraps to 2_000, +100 frames = 2_100 ms.
    render_session_frames(&session, 500);
    let wrapped = session.snapshot().expect("snap");
    assert!(wrapped.is_playing && wrapped.loop_state.enabled);
    assert_eq!(wrapped.position_ms, 2_100);
}

#[test]
fn fast_tempo_playback_reaching_loop_end_still_wraps_without_escaping_loop() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(sine_track(sr, 4_000, 440.0, 0.6));
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: MAX_TEMPO_RATIO,
            pitch_semitones: 0,
            fine_tune_cents: 0,
        })
        .expect("set 1.5x tempo");
    renderer
        .set_loop_bounds(LoopBounds {
            start_ms: 1_000,
            end_ms: 1_500,
        })
        .expect("bounds");
    renderer
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Seamless,
                ..LoopSettings::default()
            }),
        )
        .expect("enable loop");
    renderer.seek_ms(1_450);
    renderer.set_playing(true);

    // Render 2.0 seconds of wall-clock audio at 1.5x (3.0 seconds of source = 6 full 500 ms passes)
    // in small chunks so fractional frame advances cross end_frame repeatedly.
    let mut chunk = vec![0.0_f32; 512];
    let mut prev_pos = renderer.position_ms();
    let mut wraps = 0_u32;
    for _ in 0..188 {
        renderer.render_interleaved(&mut chunk);
        assert!(renderer.is_playing());
        let pos = renderer.position_ms();
        assert!(
            (1_000..=1_500).contains(&pos),
            "1.5x playback escaped loop bounds [1000, 1500] at {pos} ms"
        );
        if pos < prev_pos {
            wraps += 1;
        }
        prev_pos = pos;
    }
    assert!(
        wraps >= 5,
        "expected at least 5 loop wraps at 1.5x, observed {wraps}"
    );
    assert!(renderer.loop_enabled());
}

#[test]
fn only_explicit_loop_disable_or_clear_bounds_disarms_loop_ab() {
    let bounds = LoopBounds {
        start_ms: 2_000,
        end_ms: 5_000,
    };
    let mut session = seamless_loop_session(
        10_000,
        vec![
            checkpoint("cp-before", 500, None),
            checkpoint("cp-inside", 3_000, None),
            checkpoint("cp-after", 7_000, None),
        ],
        bounds,
    );

    // Seeking or jumping anywhere on the timeline never disarms Loop A-B.
    for pos in [0, 1_999, 2_000, 3_500, 5_000, 5_001, 9_500] {
        let snap = session.seek_ms(pos).expect("seek");
        assert!(snap.loop_state.enabled, "seek({pos}) disarmed loop");
        assert_eq!(snap.loop_state.bounds, Some(bounds));
    }
    for cp_id in ["cp-before", "cp-inside", "cp-after"] {
        let snap = session.jump_to_checkpoint(cp_id).expect("jump");
        assert!(snap.loop_state.enabled, "jump({cp_id}) disarmed loop");
        assert_eq!(snap.loop_state.bounds, Some(bounds));
    }

    // Explicit disable disarms Loop A-B while preserving bounds.
    let disabled = session.set_loop_config(false, None).expect("disable");
    assert!(!disabled.loop_state.enabled);
    assert_eq!(disabled.loop_state.bounds, Some(bounds));

    // Explicit clear_loop_bounds disarms Loop A-B and clears bounds.
    session.set_loop_config(true, None).expect("re-enable");
    let cleared = session.clear_loop_bounds().expect("clear");
    assert!(!cleared.loop_state.enabled);
    assert_eq!(cleared.loop_state.bounds, None);
}

#[test]
fn seamless_loop_wraps_sample_accurately_mid_block_in_bypass_and_stretched_modes() {
    let sr = 48_000_u32;
    for dsp in [
        PlaybackDspParams::default(),
        PlaybackDspParams {
            tempo_ratio: 0.5,
            pitch_semitones: 3,
            fine_tune_cents: 0,
        },
    ] {
        let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
        renderer.load_track(sine_track(sr, 3_000, 440.0, 0.7));
        renderer.set_playback_dsp(dsp).expect("set dsp");
        renderer
            .set_loop_bounds(LoopBounds {
                start_ms: 1_000,
                end_ms: 1_500,
            })
            .expect("bounds");
        renderer
            .set_loop_config(
                true,
                Some(LoopSettings {
                    repeat_mode: LoopRepeatMode::Seamless,
                    ..LoopSettings::default()
                }),
            )
            .expect("enable loop");
        renderer.seek_ms(1_400);
        renderer.set_playing(true);

        // 100 ms left until 1_500 ms, then 500 ms full loop, then 200 ms into next pass = 800 ms source.
        // Render in a single large block to verify mid-block wrap splitting and zero overflow.
        let wall_frames = ((800.0 / dsp.tempo_ratio) * f64::from(sr) / 1_000.0).round() as usize;
        let mut out = vec![0.0_f32; wall_frames];
        renderer.render_interleaved(&mut out);

        assert!(renderer.is_playing());
        assert_eq!(renderer.position_ms(), 1_200);
        assert!(out.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
        // Audible energy after wrap (skipping 5 ms declick ramp).
        let post_wrap_start =
            ((120.0 / dsp.tempo_ratio) * f64::from(sr) / 1_000.0).round() as usize;
        assert!(
            rms(&out[post_wrap_start..post_wrap_start + 4_800]) > 0.15,
            "dsp={dsp:?}: expected audible audio after seamless wrap"
        );
    }
}

#[test]
fn gap_repeat_mode_emits_exact_wall_clock_silence_and_holds_position_at_start_ms() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(decoded_const(sr, 3_000, 0.5));
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.5,
            pitch_semitones: 0,
            fine_tune_cents: 0,
        })
        .expect("dsp");
    renderer
        .set_loop_bounds(LoopBounds {
            start_ms: 500,
            end_ms: 1_000,
        })
        .expect("bounds");
    renderer
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Gap,
                gap_ms: 750,
                count_in_beats: 4,
            }),
        )
        .expect("gap mode");
    renderer.seek_ms(950);
    renderer.set_playing(true);

    // Remaining 50 ms source at 0.5x = 100 ms wall-clock = 4_800 frames.
    let mut to_end = vec![0.0_f32; 4_800];
    renderer.render_interleaved(&mut to_end);
    assert_eq!(renderer.position_ms(), 500);

    // 750 ms wall-clock gap at 48 kHz = 36_000 frames of exact silence (independent of 0.5x tempo).
    let mut mid_gap = vec![1.0_f32; 18_000];
    renderer.render_interleaved(&mut mid_gap);
    assert!(mid_gap.iter().all(|&s| s == 0.0));
    assert_eq!(renderer.position_ms(), 500);

    let mut rest_gap_and_resume = vec![1.0_f32; 18_000 + 2_400];
    renderer.render_interleaved(&mut rest_gap_and_resume);
    assert!(rest_gap_and_resume[..18_000].iter().all(|&s| s == 0.0));
    // Resumes at start_ms (500) + 50 ms wall * 0.5x = 525 ms source.
    assert_eq!(renderer.position_ms(), 525);
    assert!(rms(&rest_gap_and_resume[18_000 + 240..]) > 0.1);
}

#[test]
fn speed_ramp_bump_count_in_plays_unpitched_clicks_at_new_tempo_and_fallback_bpm() {
    let sr = 48_000_u32;
    let mut session = PlaybackSession::new(sr, 1).expect("session");
    // Unset track BPM -> falls back to 120.0 BPM.
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_const(sr, 4_000, 0.0),
            None,
            vec![],
            8,
        )
        .expect("load");
    session
        .set_mixer(MixerSettings {
            track_volume: 1.0,
            cue_volume: 1.0,
            track_muted: false,
            cue_muted: false,
        })
        .expect("mixer");
    // Active pitch shift proves count-in clicks stay un-pitch-shifted outside the stretcher.
    session
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 1.0,
            pitch_semitones: 7,
            fine_tune_cents: 25,
        })
        .expect("pitch");
    session.set_loop_bounds(1_000, 1_500).expect("bounds");
    session
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Seamless,
                gap_ms: 500,
                count_in_beats: 2,
            }),
        )
        .expect("settings");
    session
        .set_speed_ramp(
            true,
            Some(SpeedRampConfig {
                start_ratio: 0.5,
                target_ratio: 0.75,
                step_ratio: 0.25,
                repeats_per_step: 1,
                bump_mode: LoopRepeatMode::CountIn,
                completion_mode: RampCompletionMode::HoldTempo,
            }),
        )
        .expect("arm ramp");
    session.seek_ms(1_450).expect("seek");
    session.set_playing(true).expect("play");

    // 50 ms remaining at 0.5x = 100 ms wall = 4_800 frames -> hits loop end and bumps to 0.75x.
    // New effective BPM = 120.0 * 0.75 = 90.0 BPM -> beat spacing = 60 / 90 * 48_000 = 32_000 frames.
    // 2 count-in beats = 64_000 frames, then enters start_ms (1_000 ms) at 0.75x!
    let mut out = vec![0.0_f32; 4_800 + 64_000 + 4_800];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut out);

    let snap = session.snapshot().expect("snap");
    assert_eq!(snap.tempo_ratio, 0.75);
    assert_eq!(snap.speed_ramp.current_step_index, 1);
    assert_eq!(snap.speed_ramp.current_pass, 2);
    // 4_800 wall frames after count-in at 0.75x = 75 ms source -> 1_075 ms.
    assert_eq!(snap.position_ms, 1_075);

    let accent_pcm = synthesize_click(ClickSound::Woodblock, sr, true);
    let regular_pcm = synthesize_click(ClickSound::Woodblock, sr, false);
    let beat0_start = 4_800;
    let beat1_start = 4_800 + 32_000;

    for (idx, (&actual, &expected)) in out[beat0_start..beat0_start + accent_pcm.len()]
        .iter()
        .zip(&accent_pcm)
        .enumerate()
    {
        assert!(
            (actual - expected).abs() < 1e-6,
            "beat 0 sample {idx} mismatch: actual={actual}, expected={expected}"
        );
    }
    for (idx, (&actual, &expected)) in out[beat1_start..beat1_start + regular_pcm.len()]
        .iter()
        .zip(&regular_pcm)
        .enumerate()
    {
        assert!(
            (actual - expected).abs() < 1e-6,
            "beat 1 sample {idx} mismatch: actual={actual}, expected={expected}"
        );
    }
}

#[test]
fn speed_ramp_completion_modes_hold_stop_and_restart_cycle() {
    let sr = 1_000_u32; // 1 frame = 1 ms for exact deterministic pass stepping

    // 2 steps: 0.50 -> 1.00, 1 repeat per step (2 total passes) on [0, 500] ms.
    let run_mode = |completion_mode: RampCompletionMode| {
        let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
        renderer.load_track(decoded_const(sr, 1_000, 0.2));
        renderer
            .set_loop_bounds(LoopBounds {
                start_ms: 0,
                end_ms: 500,
            })
            .expect("bounds");
        renderer
            .set_loop_config(
                true,
                Some(LoopSettings {
                    repeat_mode: LoopRepeatMode::Seamless,
                    ..LoopSettings::default()
                }),
            )
            .expect("loop");
        renderer
            .set_speed_ramp(
                true,
                Some(SpeedRampConfig {
                    start_ratio: 0.5,
                    target_ratio: 1.0,
                    step_ratio: 0.5,
                    repeats_per_step: 1,
                    bump_mode: LoopRepeatMode::Seamless,
                    completion_mode,
                }),
                None,
            )
            .expect("ramp");
        renderer.set_playing(true);

        // Pass 1: 500 ms source at 0.5x = 1_000 frames -> bumps to 1.0x.
        let mut pass1 = vec![0.0_f32; 1_000];
        renderer.render_interleaved(&mut pass1);
        assert_eq!(renderer.playback_dsp().tempo_ratio, 1.0);
        assert_eq!(renderer.speed_ramp_snapshot().current_pass, 2);
        assert!(!renderer.speed_ramp_snapshot().completed);

        // Pass 2: 500 ms source at 1.0x = 500 frames -> hits completion boundary.
        let mut pass2 = vec![0.0_f32; 500];
        renderer.render_interleaved(&mut pass2);
        renderer
    };

    // HoldTempo: stays playing at 1.0x, wraps to 0 ms, marks completed.
    let mut hold = run_mode(RampCompletionMode::HoldTempo);
    assert!(hold.is_playing());
    assert_eq!(hold.position_ms(), 0);
    assert_eq!(hold.playback_dsp().tempo_ratio, 1.0);
    assert!(hold.speed_ramp_snapshot().completed);
    let mut extra = vec![0.0_f32; 250];
    hold.render_interleaved(&mut extra);
    assert!(hold.is_playing());
    assert_eq!(hold.position_ms(), 250);
    assert_eq!(hold.playback_dsp().tempo_ratio, 1.0);

    // StopPlayback: stops playback at end_ms (500 ms), marks completed.
    let stop = run_mode(RampCompletionMode::StopPlayback);
    assert!(!stop.is_playing());
    assert_eq!(stop.position_ms(), 500);
    assert_eq!(stop.playback_dsp().tempo_ratio, 1.0);
    assert!(stop.speed_ramp_snapshot().completed);

    // RestartCycle: resets back to 0.5x, pass 1, completed = false, keeps playing.
    let mut restart = run_mode(RampCompletionMode::RestartCycle);
    assert!(restart.is_playing());
    assert_eq!(restart.position_ms(), 0);
    assert_eq!(restart.playback_dsp().tempo_ratio, 0.5);
    assert_eq!(restart.speed_ramp_snapshot().current_pass, 1);
    assert!(!restart.speed_ramp_snapshot().completed);
    let mut next_cycle = vec![0.0_f32; 200];
    restart.render_interleaved(&mut next_cycle);
    assert_eq!(restart.position_ms(), 100); // 200 frames at 0.5x = 100 ms
}

#[test]
fn active_gap_transitions_reset_cleanly_on_seek_format_change_disable_and_track_lifecycle() {
    let sr = 1_000_u32;
    let arm_into_gap = || {
        let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
        renderer.load_track(decoded_const(sr, 2_000, 0.5));
        renderer
            .set_loop_bounds(LoopBounds {
                start_ms: 0,
                end_ms: 500,
            })
            .expect("bounds");
        renderer
            .set_loop_config(
                true,
                Some(LoopSettings {
                    repeat_mode: LoopRepeatMode::Gap,
                    gap_ms: 1_000,
                    count_in_beats: 4,
                }),
            )
            .expect("gap");
        renderer.set_playing(true);
        let mut pass = vec![0.0_f32; 500];
        renderer.render_interleaved(&mut pass);
        // Confirm we are inside the silent gap (positive control).
        let mut gap_check = vec![1.0_f32; 50];
        renderer.render_interleaved(&mut gap_check);
        assert!(gap_check.iter().all(|&s| s == 0.0));
        renderer
    };

    // 1. seek_ms clears active gap and immediately plays audio.
    let mut on_seek = arm_into_gap();
    on_seek.seek_ms(100);
    let mut after_seek = vec![0.0_f32; 50];
    on_seek.render_interleaved(&mut after_seek);
    assert_eq!(on_seek.position_ms(), 150);
    assert!(after_seek[10..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    // 2. set_output_format clears active gap and resumes audio at start_ms.
    let mut on_format = arm_into_gap();
    on_format.set_output_format(1_000, 2).expect("reconfig");
    let mut after_format = vec![0.0_f32; 100]; // 50 stereo frames
    on_format.render_interleaved(&mut after_format);
    assert_eq!(on_format.position_ms(), 50);
    assert!(after_format[20..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    // 3. Disabling loop clears active gap and plays forward past end_ms.
    let mut on_disable = arm_into_gap();
    on_disable.set_loop_config(false, None).expect("disable");
    let mut after_disable = vec![0.0_f32; 600];
    on_disable.render_interleaved(&mut after_disable);
    assert_eq!(on_disable.position_ms(), 600);
    assert!(after_disable[10..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    // 4. load_track and unload_track clear active gap and reset loop state.
    let mut on_load = arm_into_gap();
    on_load.load_track(decoded_const(sr, 2_000, 0.25));
    assert_eq!(on_load.loop_state_snapshot().bounds, None);
    assert!(!on_load.loop_state_snapshot().enabled);
    on_load.set_playing(true);
    let mut after_load = vec![0.0_f32; 50];
    on_load.render_interleaved(&mut after_load);
    assert!(after_load[10..].iter().all(|&s| (s - 0.25).abs() < 1e-5));

    let mut on_unload = arm_into_gap();
    on_unload.unload_track();
    assert_eq!(on_unload.loop_state_snapshot().bounds, None);
    assert!(!on_unload.is_playing());
}

#[test]
fn active_count_in_transitions_reset_cleanly_on_seek_format_change_disable_and_track_lifecycle() {
    let sr = 48_000_u32;
    let arm_into_count_in = || {
        let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
        renderer.load_track(decoded_const(sr, 2_000, 0.5));
        renderer.set_mixer(MixerSettings {
            track_volume: 1.0,
            cue_volume: 1.0,
            track_muted: false,
            cue_muted: false,
        });
        renderer
            .set_loop_bounds(LoopBounds {
                start_ms: 0,
                end_ms: 500,
            })
            .expect("bounds");
        renderer
            .set_loop_config(
                true,
                Some(LoopSettings {
                    repeat_mode: LoopRepeatMode::CountIn,
                    gap_ms: 500,
                    count_in_beats: 4,
                }),
            )
            .expect("count_in");
        renderer.set_playing(true);
        // 500 ms pass hits loop end and arms 4-beat count-in (2_000 ms total at 120 BPM).
        let mut pass = vec![0.0_f32; 24_000];
        renderer.render_interleaved(&mut pass);
        // Positive control: inside beat 0, click plays then silence holds at start_ms (0 ms).
        let mut count_in_slice = vec![0.0_f32; 4_800]; // 100 ms
        renderer.render_interleaved(&mut count_in_slice);
        assert!(rms(&count_in_slice[..2_000]) > 0.05);
        assert!(count_in_slice[3_000..].iter().all(|&s| s == 0.0));
        assert_eq!(renderer.position_ms(), 0);
        renderer
    };

    // 1. seek_ms clears active count-in and immediately plays track audio.
    let mut on_seek = arm_into_count_in();
    on_seek.seek_ms(100);
    let mut after_seek = vec![0.0_f32; 2_400]; // 50 ms
    on_seek.render_interleaved(&mut after_seek);
    assert_eq!(on_seek.position_ms(), 150);
    assert!(after_seek[480..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    // 2. set_output_format clears active count-in and immediately resumes track audio at start_ms.
    let mut on_format = arm_into_count_in();
    on_format.set_output_format(44_100, 2).expect("reconfig");
    let mut after_format = vec![0.0_f32; 4_410]; // 50 ms stereo at 44.1 kHz
    on_format.render_interleaved(&mut after_format);
    assert_eq!(on_format.position_ms(), 50);
    assert!(after_format[882..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    // 3. Disabling loop clears active count-in and plays forward past end_ms.
    let mut on_disable = arm_into_count_in();
    on_disable.set_loop_config(false, None).expect("disable");
    let mut after_disable = vec![0.0_f32; 28_800]; // 600 ms
    on_disable.render_interleaved(&mut after_disable);
    assert_eq!(on_disable.position_ms(), 600);
    assert!(after_disable[480..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    // 4. load_track and unload_track clear active count-in and reset loop state.
    let mut on_load = arm_into_count_in();
    on_load.load_track(decoded_const(sr, 2_000, 0.25));
    assert_eq!(on_load.loop_state_snapshot().bounds, None);
    assert!(!on_load.loop_state_snapshot().enabled);
    on_load.set_playing(true);
    let mut after_load = vec![0.0_f32; 2_400];
    on_load.render_interleaved(&mut after_load);
    assert!(after_load[480..].iter().all(|&s| (s - 0.25).abs() < 1e-5));

    let mut on_unload = arm_into_count_in();
    on_unload.unload_track();
    assert_eq!(on_unload.loop_state_snapshot().bounds, None);
    assert!(!on_unload.is_playing());
}

#[test]
fn pausing_mid_gap_or_count_in_clears_transition_so_resume_starts_at_loop_start() {
    let sr = 48_000_u32;

    // Pause mid-gap -> resume immediately plays track audio from start_ms (500 ms).
    let mut gap_renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    gap_renderer.load_track(decoded_const(sr, 3_000, 0.5));
    gap_renderer
        .set_loop_bounds(LoopBounds {
            start_ms: 500,
            end_ms: 1_000,
        })
        .expect("bounds");
    gap_renderer
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Gap,
                gap_ms: 1_500,
                count_in_beats: 4,
            }),
        )
        .expect("gap");
    gap_renderer.seek_ms(950);
    gap_renderer.set_playing(true);
    let mut enter_gap = vec![0.0_f32; 4_800]; // 50 ms to end + 50 ms inside gap
    gap_renderer.render_interleaved(&mut enter_gap);
    assert!(enter_gap[2_400..].iter().all(|&s| s == 0.0));
    assert_eq!(gap_renderer.position_ms(), 500);

    gap_renderer.set_playing(false);
    gap_renderer.set_playing(true);
    let mut resumed_gap = vec![0.0_f32; 2_400]; // 50 ms
    gap_renderer.render_interleaved(&mut resumed_gap);
    assert_eq!(gap_renderer.position_ms(), 550);
    assert!(resumed_gap[480..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    // Pause mid-count-in -> fades out cleanly, then resume immediately plays track audio from start_ms.
    let mut ci_renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    ci_renderer.load_track(decoded_const(sr, 3_000, 0.5));
    ci_renderer.set_mixer(MixerSettings {
        track_volume: 1.0,
        cue_volume: 1.0,
        track_muted: false,
        cue_muted: false,
    });
    ci_renderer
        .set_loop_bounds(LoopBounds {
            start_ms: 500,
            end_ms: 1_000,
        })
        .expect("bounds");
    ci_renderer
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::CountIn,
                gap_ms: 500,
                count_in_beats: 4,
            }),
        )
        .expect("count_in");
    ci_renderer.seek_ms(950);
    ci_renderer.set_playing(true);
    let mut enter_ci = vec![0.0_f32; 7_200]; // 50 ms to end + 100 ms into beat 0
    ci_renderer.render_interleaved(&mut enter_ci);
    assert_eq!(ci_renderer.position_ms(), 500);
    assert!(rms(&enter_ci[2_400..4_400]) > 0.05);

    ci_renderer.set_playing(false);
    let mut fade = vec![0.0_f32; 1_024];
    ci_renderer.render_interleaved(&mut fade);
    assert_eq!(ci_renderer.position_ms(), 500);
    // Fade-out must finish cleanly without leaking track audio during count-in pause.
    assert!(fade[512..].iter().all(|&s| s == 0.0));

    ci_renderer.set_playing(true);
    let mut resumed_ci = vec![0.0_f32; 2_400]; // 50 ms
    ci_renderer.render_interleaved(&mut resumed_ci);
    assert_eq!(ci_renderer.position_ms(), 550);
    assert!(resumed_ci[480..].iter().all(|&s| (s - 0.5).abs() < 1e-5));
}

#[test]
fn resolve_loop_bpm_uses_latest_override_at_or_before_loop_start_then_default_then_fallback() {
    let cps = vec![
        checkpoint("cp-1", 1_000, Some(90.0)),
        checkpoint("cp-2", 2_000, None),
        checkpoint("cp-3", 4_000, Some(140.0)),
    ];

    // Interleaved checkpoint without override does not mask earlier override.
    assert_eq!(resolve_loop_bpm(2_000, Some(110.0), &cps), 90.0);
    assert_eq!(resolve_loop_bpm(3_500, Some(110.0), &cps), 90.0);
    // At or after cp-3 uses cp-3's override.
    assert_eq!(resolve_loop_bpm(4_000, Some(110.0), &cps), 140.0);
    // Before any override falls back to track_default_bpm, then 120 BPM.
    assert_eq!(resolve_loop_bpm(500, Some(110.0), &cps), 110.0);
    assert_eq!(resolve_loop_bpm(500, None, &cps), 120.0);
}

#[test]
fn full_track_loop_wraps_before_track_end_and_count_in_uses_checkpoint_bpm_override() {
    let sr = 48_000_u32;
    let mut session = PlaybackSession::new(sr, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_const(sr, 1_000, 0.0),
            Some(100.0),
            vec![checkpoint("cp-0", 0, Some(150.0))],
            8,
        )
        .expect("load");
    session
        .set_mixer(MixerSettings {
            track_volume: 1.0,
            cue_volume: 1.0,
            track_muted: false,
            cue_muted: false,
        })
        .expect("mixer");
    // Auto-snap with 1 checkpoint at 0 ms falls back to full track [0, 1_000] ms.
    session
        .set_loop_config(
            false,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::CountIn,
                gap_ms: 500,
                count_in_beats: 2,
            }),
        )
        .expect("settings");
    let armed = session
        .set_speed_ramp(
            true,
            Some(SpeedRampConfig {
                start_ratio: 0.8,
                target_ratio: 1.0,
                step_ratio: 0.2,
                repeats_per_step: 1,
                bump_mode: LoopRepeatMode::CountIn,
                completion_mode: RampCompletionMode::HoldTempo,
            }),
        )
        .expect("arm");
    assert_eq!(
        armed.loop_state.bounds,
        Some(LoopBounds {
            start_ms: 0,
            end_ms: 1_000,
        })
    );
    session.seek_ms(960).expect("seek near track end");
    session.set_playing(true).expect("play");

    // 40 ms remaining at 0.8x = 50 ms wall = 2_400 frames -> wraps at full-track end (1_000 ms),
    // bumps to 1.0x, and uses checkpoint BPM override 150.0 * 1.0 = 150 BPM -> 400 ms = 19_200 frames/beat.
    let mut out = vec![0.0_f32; 2_400 + 38_400 + 4_800];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut out);

    let snap = session.snapshot().expect("snap");
    assert!(snap.is_playing);
    assert_eq!(snap.tempo_ratio, 1.0);
    assert_eq!(snap.position_ms, 100); // 4_800 frames at 1.0x = 100 ms

    let regular_pcm = synthesize_click(ClickSound::Woodblock, sr, false);
    let beat1_start = 2_400 + 19_200;
    for (&actual, &expected) in out[beat1_start..beat1_start + regular_pcm.len()]
        .iter()
        .zip(&regular_pcm)
    {
        assert!((actual - expected).abs() < 1e-6);
    }
}

fn stereo_sine_track(sample_rate: u32, duration_ms: u64, freq_hz: f32, amp: f32) -> DecodedAudio {
    let frames = ((u128::from(sample_rate) * u128::from(duration_ms)) / 1_000) as usize;
    let mut samples = Vec::with_capacity(frames * 2);
    for frame in 0..frames {
        let t = frame as f32 / sample_rate as f32;
        samples.push(amp * (TAU * freq_hz * t).sin());
        samples.push(amp * (TAU * freq_hz * t + 0.7).sin());
    }
    DecodedAudio {
        sample_rate,
        channels: 2,
        duration_ms,
        samples,
    }
}

fn assert_stereo_tone(interleaved: &[f32], sample_rate: u32, expected_hz: f32, label: &str) {
    for ch in 0..2 {
        let chan: Vec<f32> = interleaved.iter().skip(ch).step_by(2).copied().collect();
        let steady = &chan[4_000..chan.len().min(20_000)];
        assert!(rms(steady) > 0.2, "{label} ch {ch} silent");
        let crossings = steady
            .windows(2)
            .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
            .count();
        let measured_hz = crossings as f32 / (steady.len() as f32 / sample_rate as f32);
        assert!(
            (measured_hz - expected_hz).abs() < 15.0,
            "{label} ch {ch}: expected ~{expected_hz:.1} Hz, got {measured_hz:.1} Hz"
        );
    }
}

#[test]
fn stereo_48khz_speed_ramp_on_and_disarmed_advance_monotonically_with_preserved_pitch() {
    let sr = 48_000_u32;
    let mut buf = vec![0.0_f32; 512 * 2];

    // Sequence 1: Speed Ramp ON -> Play across a seamless loop wrap and tempo bump (0.70x -> 0.80x).
    let mut armed = PlaybackSession::new(sr, 2).expect("session");
    armed
        .load_decoded_track(
            "track-ramp-on".to_string(),
            stereo_sine_track(sr, 4_000, 440.0, 0.6),
            Some(120.0),
            vec![],
            32,
        )
        .expect("load");
    armed.set_loop_bounds(500, 1_500).expect("bounds");
    armed
        .set_loop_config(
            true,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Seamless,
                ..LoopSettings::default()
            }),
        )
        .expect("loop config");
    armed
        .set_speed_ramp(
            true,
            Some(SpeedRampConfig {
                start_ratio: 0.70,
                target_ratio: 1.0,
                step_ratio: 0.10,
                repeats_per_step: 1,
                bump_mode: LoopRepeatMode::Seamless,
                completion_mode: RampCompletionMode::HoldTempo,
            }),
        )
        .expect("arm speed ramp");
    armed.seek_ms(1_100).expect("seek near wrap");
    armed.set_playing(true).expect("play");

    let (mut pre_wrap, mut post_wrap, mut wrapped) = (Vec::new(), Vec::new(), false);
    let mut prev_pos_ms = armed.snapshot().expect("snap").position_ms;
    for chunk_idx in 0..100 {
        armed
            .renderer()
            .lock()
            .expect("lock")
            .render_interleaved(&mut buf);
        assert!(buf.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
        let snap = armed.snapshot().expect("snap");
        assert!(snap.is_playing);
        if !wrapped && snap.speed_ramp.current_pass == 2 {
            wrapped = true;
            assert!((snap.tempo_ratio - 0.80).abs() < 1e-6);
            assert!((500..700).contains(&snap.position_ms));
        } else {
            assert!(
                snap.position_ms > prev_pos_ms,
                "Speed Ramp ON stalled at chunk {chunk_idx} ({prev_pos_ms} -> {})",
                snap.position_ms
            );
        }
        prev_pos_ms = snap.position_ms;
        if wrapped {
            post_wrap.extend_from_slice(&buf);
        } else {
            pre_wrap.extend_from_slice(&buf);
        }
    }
    assert!(wrapped, "expected Speed Ramp ON to wrap into pass 2");
    assert_stereo_tone(&pre_wrap, sr, 440.0, "Speed Ramp ON pre-wrap 0.70x");
    assert_stereo_tone(&post_wrap, sr, 440.0, "Speed Ramp ON post-wrap 0.80x");

    // Sequence 2: Speed Ramp ON -> OFF -> Play (leaves 0.70x tempo active in non-bypass mode).
    let mut disarmed = PlaybackSession::new(sr, 2).expect("session");
    disarmed
        .load_decoded_track(
            "track-ramp-off".to_string(),
            stereo_sine_track(sr, 4_000, 440.0, 0.6),
            Some(120.0),
            vec![],
            32,
        )
        .expect("load");
    disarmed.set_speed_ramp(true, None).expect("arm");
    let snap_off = disarmed.set_speed_ramp(false, None).expect("disarm");
    assert!(!snap_off.speed_ramp.enabled && snap_off.loop_state.enabled);
    assert!((snap_off.tempo_ratio - DEFAULT_RAMP_START_RATIO).abs() < 1e-6);

    disarmed.set_playing(true).expect("play");
    let mut disarmed_audio = Vec::with_capacity(64 * buf.len());
    let mut prev_ms = disarmed.snapshot().expect("snap").position_ms;
    for chunk_idx in 0..64 {
        disarmed
            .renderer()
            .lock()
            .expect("lock")
            .render_interleaved(&mut buf);
        assert!(buf.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
        let snap = disarmed.snapshot().expect("snap");
        assert!(snap.is_playing);
        assert!(
            snap.position_ms > prev_ms,
            "Speed Ramp ON->OFF stalled at chunk {chunk_idx} ({prev_ms} -> {})",
            snap.position_ms
        );
        prev_ms = snap.position_ms;
        disarmed_audio.extend_from_slice(&buf);
    }
    assert!(prev_ms > 450, "expected >450 ms progression, got {prev_ms}");
    assert_stereo_tone(&disarmed_audio, sr, 440.0, "Speed Ramp ON->OFF 0.70x");
}
