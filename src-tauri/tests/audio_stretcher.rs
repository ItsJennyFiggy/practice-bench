use std::f32::consts::TAU;

use practice_bench_lib::audio::{
    ClickSound, DEFAULT_FINE_TUNE_CENTS, DEFAULT_PITCH_SEMITONES, DEFAULT_TEMPO_RATIO,
    DecodedAudio, MAX_FINE_TUNE_CENTS, MAX_PITCH_SEMITONES, MAX_TEMPO_RATIO, MIN_FINE_TUNE_CENTS,
    MIN_PITCH_SEMITONES, MIN_TEMPO_RATIO, MixerSettings, PlaybackDspParams, PlaybackRenderer,
    ScheduledClick, synthesize_click,
};
use practice_bench_lib::commands::audio::set_playback_dsp_state;
use practice_bench_lib::commands::{AppErrorCode, AppState};

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedPlaybackDspContract {
    min_tempo_ratio: f64,
    max_tempo_ratio: f64,
    default_tempo_ratio: f64,
    min_pitch_semitones: i32,
    max_pitch_semitones: i32,
    default_pitch_semitones: i32,
    min_fine_tune_cents: i32,
    max_fine_tune_cents: i32,
    default_fine_tune_cents: i32,
}

fn sine_track(
    sample_rate: u32,
    channels: u16,
    frames: usize,
    freq_hz: f32,
    amp: f32,
) -> DecodedAudio {
    let ch = usize::from(channels);
    let mut samples = Vec::with_capacity(frames * ch);
    for frame in 0..frames {
        let t = frame as f32 / sample_rate as f32;
        for c in 0..ch {
            let phase = TAU * freq_hz * t + (c as f32) * 0.7;
            samples.push(amp * phase.sin());
        }
    }
    DecodedAudio {
        sample_rate,
        channels,
        duration_ms: ((frames as u64) * 1_000) / u64::from(sample_rate),
        samples,
    }
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
    (sum_sq / samples.len() as f64).sqrt() as f32
}

fn estimate_frequency_hz(samples: &[f32], sample_rate: u32) -> f32 {
    let crossings = samples
        .windows(2)
        .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
        .count();
    let duration_secs = samples.len() as f32 / sample_rate as f32;
    crossings as f32 / duration_secs
}

#[test]
fn playback_dsp_constants_match_shared_contract() {
    let contract: SharedPlaybackDspContract =
        serde_json::from_str(include_str!("../../shared/playback-dsp-contract.json"))
            .expect("parse shared/playback-dsp-contract.json");

    assert_eq!(contract.min_tempo_ratio, MIN_TEMPO_RATIO);
    assert_eq!(contract.max_tempo_ratio, MAX_TEMPO_RATIO);
    assert_eq!(contract.default_tempo_ratio, DEFAULT_TEMPO_RATIO);
    assert_eq!(contract.min_pitch_semitones, MIN_PITCH_SEMITONES);
    assert_eq!(contract.max_pitch_semitones, MAX_PITCH_SEMITONES);
    assert_eq!(contract.default_pitch_semitones, DEFAULT_PITCH_SEMITONES);
    assert_eq!(contract.min_fine_tune_cents, MIN_FINE_TUNE_CENTS);
    assert_eq!(contract.max_fine_tune_cents, MAX_FINE_TUNE_CENTS);
    assert_eq!(contract.default_fine_tune_cents, DEFAULT_FINE_TUNE_CENTS);
}

#[test]
fn set_playback_dsp_state_validates_boundaries_before_mutating_session() {
    let state = AppState::in_memory().expect("in-memory state");

    let accepted_cases = [
        PlaybackDspParams::default(),
        PlaybackDspParams {
            tempo_ratio: MIN_TEMPO_RATIO,
            pitch_semitones: MIN_PITCH_SEMITONES,
            fine_tune_cents: MIN_FINE_TUNE_CENTS,
        },
        PlaybackDspParams {
            tempo_ratio: MAX_TEMPO_RATIO,
            pitch_semitones: MAX_PITCH_SEMITONES,
            fine_tune_cents: MAX_FINE_TUNE_CENTS,
        },
        PlaybackDspParams {
            tempo_ratio: 0.75,
            pitch_semitones: 4,
            fine_tune_cents: -25,
        },
    ];

    for params in accepted_cases {
        let snap = set_playback_dsp_state(&state, params)
            .unwrap_or_else(|err| panic!("expected {params:?} to be accepted, got {err}"));
        assert_eq!(snap.tempo_ratio, params.tempo_ratio);
        assert_eq!(snap.pitch_semitones, params.pitch_semitones);
        assert_eq!(snap.fine_tune_cents, params.fine_tune_cents);
    }

    let last_valid = *accepted_cases.last().expect("accepted case");
    let rejected_cases = [
        PlaybackDspParams {
            tempo_ratio: MIN_TEMPO_RATIO - 1e-6,
            ..last_valid
        },
        PlaybackDspParams {
            tempo_ratio: MAX_TEMPO_RATIO + 1e-6,
            ..last_valid
        },
        PlaybackDspParams {
            tempo_ratio: 0.0,
            ..last_valid
        },
        PlaybackDspParams {
            tempo_ratio: -0.5,
            ..last_valid
        },
        PlaybackDspParams {
            tempo_ratio: f64::NAN,
            ..last_valid
        },
        PlaybackDspParams {
            tempo_ratio: f64::INFINITY,
            ..last_valid
        },
        PlaybackDspParams {
            tempo_ratio: f64::NEG_INFINITY,
            ..last_valid
        },
        PlaybackDspParams {
            pitch_semitones: MIN_PITCH_SEMITONES - 1,
            ..last_valid
        },
        PlaybackDspParams {
            pitch_semitones: MAX_PITCH_SEMITONES + 1,
            ..last_valid
        },
        PlaybackDspParams {
            fine_tune_cents: MIN_FINE_TUNE_CENTS - 1,
            ..last_valid
        },
        PlaybackDspParams {
            fine_tune_cents: MAX_FINE_TUNE_CENTS + 1,
            ..last_valid
        },
    ];

    for invalid in rejected_cases {
        let err = set_playback_dsp_state(&state, invalid)
            .expect_err("out-of-range or non-finite DSP params must be rejected");
        assert_eq!(err.code, AppErrorCode::InvalidInput, "params: {invalid:?}");
        assert!(!err.message.is_empty());
    }

    let snap = state
        .with_audio_session(|session| session.snapshot())
        .expect("snapshot");
    assert_eq!(snap.tempo_ratio, last_valid.tempo_ratio);
    assert_eq!(snap.pitch_semitones, last_valid.pitch_semitones);
    assert_eq!(snap.fine_tune_cents, last_valid.fine_tune_cents);
}

#[test]
fn bypass_mode_outputs_samples_identically_to_source() {
    let track = sine_track(48_000, 2, 2_000, 440.0, 0.7);
    let expected = track.samples.clone();

    let mut renderer = PlaybackRenderer::new(48_000, 2).expect("renderer");
    renderer.load_track(track);
    renderer.set_playing(true);

    // Advance past the 5 ms declick ramp (240 stereo frames = 480 samples).
    let mut warmup = vec![0.0_f32; 480];
    renderer.render_interleaved(&mut warmup);

    let mut out = vec![0.0_f32; 1_024];
    renderer.render_interleaved(&mut out);

    for (idx, (&actual, &orig)) in out.iter().zip(&expected[480..480 + 1_024]).enumerate() {
        assert!(
            (actual - orig).abs() < 1e-6,
            "sample {idx} diverged in bypass mode: actual={actual}, expected={orig}"
        );
    }
}

#[test]
fn half_and_fast_tempo_preserve_source_clock_and_bounded_output() {
    let sr = 48_000_u32;

    // 0.5x tempo: 1 s source audio takes 2 s wall-clock (96,000 output frames).
    let mut slow = PlaybackRenderer::new(sr, 1).expect("renderer");
    slow.load_track(sine_track(sr, 1, sr as usize, 440.0, 0.6));
    slow.set_playback_dsp(PlaybackDspParams {
        tempo_ratio: 0.5,
        pitch_semitones: 0,
        fine_tune_cents: 0,
    })
    .expect("set 0.5x");
    slow.set_playing(true);

    let mut first_half = vec![0.0_f32; sr as usize];
    slow.render_interleaved(&mut first_half);
    assert_eq!(slow.position_ms(), 500);
    assert!(slow.is_playing());
    assert!(first_half.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    assert!(
        rms(&first_half[8_000..]) > 0.15,
        "expected audible 0.5x stretched output"
    );

    let mut second_half = vec![0.0_f32; sr as usize];
    slow.render_interleaved(&mut second_half);
    assert_eq!(slow.position_ms(), 1_000);
    assert!(!slow.is_playing());
    assert!(second_half.iter().all(|s| s.is_finite() && s.abs() <= 1.0));

    // 1.25x tempo: 1 s source audio takes 0.8 s wall-clock (38,400 output frames).
    let mut fast = PlaybackRenderer::new(sr, 1).expect("renderer");
    fast.load_track(sine_track(sr, 1, sr as usize, 440.0, 0.6));
    fast.set_playback_dsp(PlaybackDspParams {
        tempo_ratio: 1.25,
        pitch_semitones: 0,
        fine_tune_cents: 0,
    })
    .expect("set 1.25x");
    fast.set_playing(true);

    let mut first_fast = vec![0.0_f32; 19_200];
    fast.render_interleaved(&mut first_fast);
    assert_eq!(fast.position_ms(), 500);
    assert!(fast.is_playing());
    assert!(first_fast.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    assert!(
        rms(&first_fast[8_000..]) > 0.15,
        "expected audible 1.25x stretched output"
    );

    let mut second_fast = vec![0.0_f32; 19_200];
    fast.render_interleaved(&mut second_fast);
    assert_eq!(fast.position_ms(), 1_000);
    assert!(!fast.is_playing());
    assert!(second_fast.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
}

#[test]
fn pitch_shift_and_fine_tune_produce_finite_shifted_output_with_preserved_duration() {
    let sr = 48_000_u32;

    for (params, expected_hz) in [
        (
            PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 4,
                fine_tune_cents: 0,
            },
            440.0 * 2.0_f32.powf(4.0 / 12.0),
        ),
        (
            PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 0,
                fine_tune_cents: -25,
            },
            440.0 * 2.0_f32.powf(-0.25 / 12.0),
        ),
    ] {
        let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
        renderer.load_track(sine_track(sr, 1, sr as usize, 440.0, 0.6));
        renderer.set_playback_dsp(params).expect("set pitch");
        renderer.set_playing(true);

        let mut half_a = vec![0.0_f32; 24_000];
        renderer.render_interleaved(&mut half_a);
        assert_eq!(renderer.position_ms(), 500);
        assert!(renderer.is_playing());
        assert!(half_a.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
        assert!(rms(&half_a[8_000..]) > 0.15);

        let measured_hz = estimate_frequency_hz(&half_a[10_000..22_000], sr);
        assert!(
            (measured_hz - expected_hz).abs() < 15.0,
            "params {params:?}: expected ~{expected_hz:.1} Hz, measured {measured_hz:.1} Hz"
        );

        let mut half_b = vec![0.0_f32; 24_000];
        renderer.render_interleaved(&mut half_b);
        assert_eq!(renderer.position_ms(), 1_000);
        assert!(!renderer.is_playing());
        assert!(half_b.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    }
}

#[test]
fn metronome_clicks_stay_unpitched_and_follow_tempo_scaled_wall_clock_spacing() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(DecodedAudio {
        sample_rate: sr,
        channels: 1,
        duration_ms: 2_000,
        samples: vec![0.0; (sr * 2) as usize],
    });
    renderer.set_mixer(MixerSettings {
        track_volume: 1.0,
        cue_volume: 1.0,
        track_muted: false,
        cue_muted: false,
    });
    renderer.set_scheduled_clicks(&[
        ScheduledClick {
            timestamp_ms: 100,
            accent: true,
        },
        ScheduledClick {
            timestamp_ms: 600,
            accent: false,
        },
    ]);
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.5,
            pitch_semitones: 7,
            fine_tune_cents: 25,
        })
        .expect("set dsp");
    renderer.set_playing(true);

    // At 0.5x tempo:
    // - click 1 (100 ms source) triggers at 200 ms wall-clock = frame 9,600.
    // - click 2 (600 ms source) triggers at 1,200 ms wall-clock = frame 57,600 (1,000 ms spacing).
    let mut out = vec![0.0_f32; 72_000];
    renderer.render_interleaved(&mut out);

    let accent_pcm = synthesize_click(ClickSound::Woodblock, sr, true);
    let regular_pcm = synthesize_click(ClickSound::Woodblock, sr, false);
    let click1_start = 9_600;
    let click2_start = 57_600;

    assert!(out[..click1_start].iter().all(|&s| s == 0.0));
    for (idx, (&actual, &expected)) in out[click1_start..click1_start + accent_pcm.len()]
        .iter()
        .zip(&accent_pcm)
        .enumerate()
    {
        assert!(
            (actual - expected).abs() < 1e-6,
            "accent click sample {idx} altered by DSP: actual={actual}, expected={expected}"
        );
    }

    assert!(
        out[click1_start + accent_pcm.len()..click2_start]
            .iter()
            .all(|&s| s == 0.0)
    );
    for (idx, (&actual, &expected)) in out[click2_start..click2_start + regular_pcm.len()]
        .iter()
        .zip(&regular_pcm)
        .enumerate()
    {
        assert!(
            (actual - expected).abs() < 1e-6,
            "regular click sample {idx} altered by DSP: actual={actual}, expected={expected}"
        );
    }
}

#[test]
fn pre_roll_clock_advances_at_tempo_ratio_before_entering_stretched_track() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(sine_track(sr, 1, sr as usize, 440.0, 0.6));
    renderer.set_mixer(MixerSettings {
        track_volume: 1.0,
        cue_volume: 1.0,
        track_muted: false,
        cue_muted: false,
    });
    renderer.set_scheduled_clicks(&[ScheduledClick {
        timestamp_ms: -100,
        accent: true,
    }]);
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.5,
            pitch_semitones: 3,
            fine_tune_cents: 0,
        })
        .expect("set dsp");
    renderer.seek_ms(-100);
    renderer.set_playing(true);

    // 100 ms source pre-roll at 0.5x takes 200 ms wall-clock = 9,600 frames.
    let mut pre_roll = vec![0.0_f32; 9_600];
    renderer.render_interleaved(&mut pre_roll);
    assert_eq!(renderer.position_ms(), 0);
    let accent_pcm = synthesize_click(ClickSound::Woodblock, sr, true);
    // Past the 5 ms declick ramp (240 frames), the click waveform matches 1x pitch exactly.
    for (&actual, &expected) in pre_roll[240..accent_pcm.len()]
        .iter()
        .zip(&accent_pcm[240..])
    {
        assert!((actual - expected).abs() < 1e-6);
    }
    assert!(pre_roll[accent_pcm.len()..].iter().all(|&s| s == 0.0));

    let mut post_zero = vec![0.0_f32; 14_400];
    renderer.render_interleaved(&mut post_zero);
    assert_eq!(renderer.position_ms(), 150);
    assert!(post_zero.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    assert!(rms(&post_zero[8_000..]) > 0.15);
}

#[test]
fn seek_load_unload_and_format_change_clear_stretcher_tail_and_click_voices() {
    let sr = 48_000_u32;
    let dsp = PlaybackDspParams {
        tempo_ratio: 0.5,
        pitch_semitones: 5,
        fine_tune_cents: 0,
    };

    // 1. Seek into a silent region clears stretcher tail and in-flight click voices.
    let mut samples = sine_track(sr, 1, sr as usize, 440.0, 0.8).samples;
    samples.extend(vec![0.0_f32; sr as usize]);
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(DecodedAudio {
        sample_rate: sr,
        channels: 1,
        duration_ms: 2_000,
        samples,
    });
    renderer.set_scheduled_clicks(&[ScheduledClick {
        timestamp_ms: 495,
        accent: true,
    }]);
    renderer.set_playback_dsp(dsp).expect("set dsp");
    renderer.set_playing(true);

    // Render 500 ms of source (1,000 ms wall-clock) so stretcher is full and click at 495 ms is active.
    let mut loud = vec![0.0_f32; sr as usize];
    renderer.render_interleaved(&mut loud);
    assert!(rms(&loud[8_000..]) > 0.2);

    renderer.seek_ms(1_000);
    let mut after_seek = vec![1.0_f32; 12_000];
    renderer.render_interleaved(&mut after_seek);
    assert!(
        after_seek.iter().all(|&s| s == 0.0),
        "expected zero stale stretcher tail or click voice after seek into silence"
    );

    // 2. Loading a silent track after playing loud audio clears stretcher tail and click voices.
    renderer.seek_ms(0);
    renderer.render_interleaved(&mut loud);
    renderer.load_track(DecodedAudio {
        sample_rate: sr,
        channels: 1,
        duration_ms: 1_000,
        samples: vec![0.0_f32; sr as usize],
    });
    renderer.set_playing(true);
    let mut after_load = vec![1.0_f32; 12_000];
    renderer.render_interleaved(&mut after_load);
    assert!(
        after_load.iter().all(|&s| s == 0.0),
        "expected zero stale stretcher tail after load_track"
    );

    // 3. Switching output format directly (without seeking) clears stretcher tail and active click voices.
    let mut loud_with_click = PlaybackRenderer::new(sr, 1).expect("renderer");
    loud_with_click.load_track(DecodedAudio {
        sample_rate: sr,
        channels: 1,
        duration_ms: 2_000,
        samples: {
            let mut s = sine_track(sr, 1, sr as usize, 440.0, 0.8).samples;
            s.extend(vec![0.0_f32; sr as usize]);
            s
        },
    });
    loud_with_click.set_scheduled_clicks(&[ScheduledClick {
        timestamp_ms: 995,
        accent: true,
    }]);
    loud_with_click.set_playback_dsp(dsp).expect("set dsp");
    loud_with_click.set_playing(true);
    let mut to_boundary = vec![0.0_f32; (sr * 2) as usize];
    loud_with_click.render_interleaved(&mut to_boundary);
    assert_eq!(loud_with_click.position_ms(), 1_000);
    assert!(loud_with_click.is_playing());
    // Positive control: audio and the 995 ms click are actively sounding right at the 1,000 ms boundary.
    assert!(rms(&to_boundary[to_boundary.len() - 480..]) > 0.1);
    loud_with_click
        .set_output_format(44_100, 2)
        .expect("reconfigure output format");
    let mut after_reconfig = vec![1.0_f32; 12_000];
    loud_with_click.render_interleaved(&mut after_reconfig);
    assert!(
        after_reconfig.iter().all(|&s| s == 0.0),
        "expected zero stale tail or click voice after set_output_format"
    );

    // 4. Unloading clears playback state and outputs silence.
    loud_with_click.unload_track();
    assert!(!loud_with_click.is_playing());
    let mut after_unload = vec![1.0_f32; 1_024];
    loud_with_click.render_interleaved(&mut after_unload);
    assert!(after_unload.iter().all(|&s| s == 0.0));
}

#[test]
fn bypass_dsp_transitions_apply_declick_ramp_and_live_dsp_updates_stay_continuous() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(sine_track(sr, 1, (sr * 3) as usize, 440.0, 0.7));
    renderer.set_playing(true);

    // Warm up in bypass mode so gain reaches 1.0.
    let mut warmup = vec![0.0_f32; 480];
    renderer.render_interleaved(&mut warmup);

    // Bypass -> DSP triggers 5 ms declick ramp starting from silence.
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.75,
            pitch_semitones: 2,
            fine_tune_cents: 0,
        })
        .expect("enter dsp");
    let mut dsp_block = vec![0.0_f32; 12_000];
    renderer.render_interleaved(&mut dsp_block);
    assert!(dsp_block[0].abs() < 1e-4);
    assert!(dsp_block.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    assert!(rms(&dsp_block[8_000..]) > 0.15);

    // Live DSP -> DSP change updates parameters without resetting position or emitting non-finite output.
    let pos_before_live = renderer.position_ms();
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.5,
            pitch_semitones: 4,
            fine_tune_cents: -10,
        })
        .expect("live dsp update");
    assert_eq!(renderer.position_ms(), pos_before_live);
    let mut live_block = vec![0.0_f32; 12_000];
    renderer.render_interleaved(&mut live_block);
    assert!(live_block.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    assert!(rms(&live_block) > 0.15);

    // DSP -> Bypass triggers 5 ms declick ramp starting from silence.
    renderer
        .set_playback_dsp(PlaybackDspParams::default())
        .expect("return to bypass");
    let mut back_to_bypass = vec![0.0_f32; 480];
    renderer.render_interleaved(&mut back_to_bypass);
    assert!(back_to_bypass[0].abs() < 1e-4);
    assert!(rms(&back_to_bypass[240..]) > 0.2);
}
