use std::f32::consts::TAU;
use std::time::{Duration, Instant};

use practice_bench_lib::audio::{
    AudioStretcher, ClickSound, DEFAULT_FINE_TUNE_CENTS, DEFAULT_PITCH_SEMITONES,
    DEFAULT_TEMPO_RATIO, DecodedAudio, MAX_AUDIO_CHANNELS, MAX_FINE_TUNE_CENTS,
    MAX_PITCH_SEMITONES, MAX_TEMPO_RATIO, MIN_FINE_TUNE_CENTS, MIN_PITCH_SEMITONES,
    MIN_TEMPO_RATIO, MixerSettings, PlaybackDspParams, PlaybackRenderer, ScheduledClick,
    synthesize_click,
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

fn max_sample_step(samples: &[f32]) -> f32 {
    samples
        .windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0_f32, f32::max)
}

fn peak_abs_index(samples: &[f32]) -> usize {
    samples
        .iter()
        .enumerate()
        .max_by(|(_, a), (_, b)| a.abs().total_cmp(&b.abs()))
        .map_or(0, |(idx, _)| idx)
}

#[test]
fn dsp_impulse_aligns_with_metronome_click_and_expected_wall_clock_time() {
    let sr = 48_000_u32;
    let track_frames = sr as usize; // 1,000 ms
    let impulse_frame = (sr / 2) as usize; // 500 ms
    let mut impulse_samples = vec![0.0_f32; track_frames];
    impulse_samples[impulse_frame] = 1.0;

    let cases = [
        (
            "0.5x tempo",
            PlaybackDspParams {
                tempo_ratio: 0.5,
                pitch_semitones: 0,
                fine_tune_cents: 0,
            },
            1_000.0_f64,
            (sr * 2) as usize,
        ),
        (
            "1.0x +4 st",
            PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 4,
                fine_tune_cents: 0,
            },
            500.0_f64,
            sr as usize,
        ),
    ];

    for (label, params, expected_wall_ms, render_frames) in cases {
        let track = DecodedAudio {
            sample_rate: sr,
            channels: 1,
            duration_ms: 1_000,
            samples: impulse_samples.clone(),
        };
        let click = [ScheduledClick {
            timestamp_ms: 500,
            accent: true,
        }];

        // Render stretched track alone to locate the heard impulse peak.
        let mut track_only = PlaybackRenderer::new(sr, 1).expect("renderer");
        track_only.load_track(track.clone());
        track_only.set_scheduled_clicks(&click);
        track_only.set_mixer(MixerSettings {
            track_volume: 1.0,
            cue_volume: 0.0,
            track_muted: false,
            cue_muted: true,
        });
        track_only.set_playback_dsp(params).expect("set dsp");
        track_only.set_playing(true);
        let mut track_out = vec![0.0_f32; render_frames];
        track_only.render_interleaved(&mut track_out);

        // Render scheduled click alone on an identical renderer to locate exact click onset.
        let mut click_only = PlaybackRenderer::new(sr, 1).expect("renderer");
        click_only.load_track(track);
        click_only.set_scheduled_clicks(&click);
        click_only.set_mixer(MixerSettings {
            track_volume: 0.0,
            cue_volume: 1.0,
            track_muted: true,
            cue_muted: false,
        });
        click_only.set_playback_dsp(params).expect("set dsp");
        click_only.set_playing(true);
        let mut click_out = vec![0.0_f32; render_frames];
        click_only.render_interleaved(&mut click_out);

        let impulse_peak_idx = peak_abs_index(&track_out);
        let impulse_peak_amp = track_out[impulse_peak_idx].abs();
        assert!(
            impulse_peak_amp > 0.05,
            "{label}: expected audible stretched impulse, got peak {impulse_peak_amp}"
        );

        let click_onset_idx = click_out
            .iter()
            .position(|&s| s.abs() > 1e-4)
            .expect("expected scheduled click onset");

        let impulse_ms = (impulse_peak_idx as f64 * 1_000.0) / f64::from(sr);
        let click_ms = (click_onset_idx as f64 * 1_000.0) / f64::from(sr);
        let wall_offset_ms = impulse_ms - expected_wall_ms;
        let click_offset_ms = impulse_ms - click_ms;

        assert!(
            wall_offset_ms.abs() <= 15.0,
            "{label}: impulse arrived at {impulse_ms:.2} ms vs expected {expected_wall_ms:.2} ms (offset {wall_offset_ms:+.2} ms)"
        );
        assert!(
            click_offset_ms.abs() <= 15.0,
            "{label}: impulse ({impulse_ms:.2} ms) skewed vs metronome click ({click_ms:.2} ms), offset {click_offset_ms:+.2} ms"
        );
    }
}

#[test]
fn dsp_mode_preserves_final_50ms_track_tail_without_truncation() {
    let sr = 48_000_u32;
    let total_frames = sr as usize; // 1,000 ms
    let tail_start = (sr * 950 / 1_000) as usize; // final 50 ms = [950 ms .. 1,000 ms)
    let mut samples = vec![0.0_f32; total_frames];
    for (idx, slot) in samples[tail_start..].iter_mut().enumerate() {
        let t = idx as f32 / sr as f32;
        *slot = 0.7 * (TAU * 440.0 * t).sin();
    }

    for (label, params, total_out_frames) in [
        (
            "0.5x tempo",
            PlaybackDspParams {
                tempo_ratio: 0.5,
                pitch_semitones: 0,
                fine_tune_cents: 0,
            },
            (sr * 2) as usize,
        ),
        (
            "1.0x +4 st",
            PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 4,
                fine_tune_cents: 0,
            },
            sr as usize,
        ),
        (
            "1.25x tempo",
            PlaybackDspParams {
                tempo_ratio: 1.25,
                pitch_semitones: 0,
                fine_tune_cents: 0,
            },
            38_400_usize,
        ),
    ] {
        let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
        renderer.load_track(DecodedAudio {
            sample_rate: sr,
            channels: 1,
            duration_ms: 1_000,
            samples: samples.clone(),
        });
        renderer.set_playback_dsp(params).expect("set dsp");
        renderer.set_playing(true);

        let mut out = vec![0.0_f32; total_out_frames];
        renderer.render_interleaved(&mut out);
        assert_eq!(renderer.position_ms(), 1_000);
        assert!(!renderer.is_playing());

        let final_50ms_frames = (sr * 50 / 1_000) as usize;
        let tail_rms = rms(&out[total_out_frames - final_50ms_frames..]);
        assert!(
            tail_rms > 0.15,
            "{label}: expected non-zero audio energy in final 50 ms tail, got RMS {tail_rms:.4}"
        );
    }
}

#[test]
fn seek_into_loud_region_in_dsp_mode_reaches_full_amplitude_after_declick() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(sine_track(sr, 1, (sr * 2) as usize, 440.0, 0.7));
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.5,
            pitch_semitones: 4,
            fine_tune_cents: 0,
        })
        .expect("set dsp");
    renderer.seek_ms(1_000);
    renderer.set_playing(true);

    // 20 ms output (960 frames); declick ramp finishes at 5 ms (240 frames).
    let mut out = vec![0.0_f32; 960];
    renderer.render_interleaved(&mut out);
    assert!(out.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    let onset_rms = rms(&out[240..480]); // 5 ms .. 10 ms post-seek
    assert!(
        onset_rms > 0.25,
        "expected near-full amplitude within 10 ms after seek into loud region, got RMS {onset_rms:.4}"
    );
}

#[test]
fn seek_into_silence_clears_stretcher_tail_and_click_voices() {
    let sr = 48_000_u32;
    let dsp = PlaybackDspParams {
        tempo_ratio: 0.5,
        pitch_semitones: 5,
        fine_tune_cents: 0,
    };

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
    assert!(rms(&loud[loud.len() - 480..]) > 0.2);

    // Seek well inside the silent region (past STFT pre-seek history of the 1,000 ms boundary).
    renderer.seek_ms(1_200);
    let mut after_seek = vec![1.0_f32; 12_000];
    renderer.render_interleaved(&mut after_seek);
    assert!(
        after_seek.iter().all(|&s| s == 0.0),
        "expected zero stale stretcher tail or click voice after seek into silence"
    );
}

#[test]
fn load_track_clears_stretcher_tail_and_click_voices() {
    let sr = 48_000_u32;
    let dsp = PlaybackDspParams {
        tempo_ratio: 0.5,
        pitch_semitones: 5,
        fine_tune_cents: 0,
    };

    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(sine_track(sr, 1, (sr * 2) as usize, 440.0, 0.8));
    renderer.set_scheduled_clicks(&[ScheduledClick {
        timestamp_ms: 495,
        accent: true,
    }]);
    renderer.set_playback_dsp(dsp).expect("set dsp");
    renderer.set_playing(true);

    // Positive control immediately before load_track.
    let mut loud = vec![0.0_f32; sr as usize];
    renderer.render_interleaved(&mut loud);
    assert!(rms(&loud[loud.len() - 480..]) > 0.2);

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
        "expected zero stale stretcher tail or click voice after load_track"
    );
}

#[test]
fn set_output_format_clears_active_click_voices_and_stretcher_state() {
    let sr = 48_000_u32;
    let dsp = PlaybackDspParams {
        tempo_ratio: 0.5,
        pitch_semitones: 5,
        fine_tune_cents: 0,
    };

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
        timestamp_ms: 1_195,
        accent: true,
    }]);
    renderer.set_playback_dsp(dsp).expect("set dsp");
    renderer.set_playing(true);

    // Render to 1,200 ms source (2,400 ms wall-clock at 0.5x): past the loud region's STFT
    // history while the 1,195 ms click voice is actively sounding at the format-change boundary.
    let mut to_boundary = vec![0.0_f32; (sr * 24 / 10) as usize];
    renderer.render_interleaved(&mut to_boundary);
    assert_eq!(renderer.position_ms(), 1_200);
    assert!(renderer.is_playing());
    assert!(rms(&to_boundary[to_boundary.len() - 480..]) > 0.1);

    renderer
        .set_output_format(44_100, 2)
        .expect("reconfigure output format");
    let mut after_reconfig = vec![1.0_f32; 12_000];
    renderer.render_interleaved(&mut after_reconfig);
    assert!(
        after_reconfig.iter().all(|&s| s == 0.0),
        "expected zero stale stretcher tail or click voice after set_output_format"
    );
}

#[test]
fn unload_track_stops_playback_and_clears_active_audio() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(sine_track(sr, 1, (sr * 2) as usize, 440.0, 0.8));
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.5,
            pitch_semitones: 5,
            fine_tune_cents: 0,
        })
        .expect("set dsp");
    renderer.set_playing(true);

    // Positive control immediately before unload_track.
    let mut loud = vec![0.0_f32; sr as usize];
    renderer.render_interleaved(&mut loud);
    assert!(renderer.is_playing());
    assert!(rms(&loud[loud.len() - 480..]) > 0.2);

    renderer.unload_track();
    assert!(!renderer.is_playing());
    let mut after_unload = vec![1.0_f32; 1_024];
    renderer.render_interleaved(&mut after_unload);
    assert!(after_unload.iter().all(|&s| s == 0.0));
}

#[test]
fn renderer_and_stretcher_reject_invalid_sample_rate_or_channel_counts() {
    for (sr, ch) in [(0, 2), (48_000, 0), (48_000, MAX_AUDIO_CHANNELS + 1)] {
        assert!(
            AudioStretcher::new(sr, ch).is_err(),
            "AudioStretcher::new({sr}, {ch}) must reject invalid format"
        );
        assert!(
            PlaybackRenderer::new(sr, ch).is_err(),
            "PlaybackRenderer::new({sr}, {ch}) must reject invalid format"
        );
    }

    let mut stretcher = AudioStretcher::new(48_000, MAX_AUDIO_CHANNELS).expect("max channels ok");
    assert!(
        stretcher
            .reconfigure(48_000, MAX_AUDIO_CHANNELS + 1)
            .is_err()
    );

    let mut renderer = PlaybackRenderer::new(48_000, MAX_AUDIO_CHANNELS).expect("max channels ok");
    assert!(
        renderer
            .set_output_format(48_000, MAX_AUDIO_CHANNELS + 1)
            .is_err()
    );
}

#[test]
fn bypass_dsp_transitions_crossfade_smoothly_and_live_dsp_updates_stay_continuous() {
    let sr = 48_000_u32;
    let mut renderer = PlaybackRenderer::new(sr, 1).expect("renderer");
    renderer.load_track(sine_track(sr, 1, (sr * 3) as usize, 440.0, 0.7));
    renderer.set_playing(true);

    // Warm up in bypass mode so gain reaches 1.0.
    let mut warmup = vec![0.0_f32; 480];
    renderer.render_interleaved(&mut warmup);
    let bypass_steady_step = max_sample_step(&warmup[240..]);

    // Bypass -> DSP crossfades smoothly from live bypass output without snapping to silence.
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.75,
            pitch_semitones: 2,
            fine_tune_cents: 0,
        })
        .expect("enter dsp");
    let mut dsp_block = vec![0.0_f32; 12_000];
    renderer.render_interleaved(&mut dsp_block);
    let enter_boundary_jump = (dsp_block[0] - *warmup.last().expect("last warmup")).abs();
    assert!(
        enter_boundary_jump <= (bypass_steady_step * 2.0).max(0.08),
        "discontinuous jump entering DSP: enter_boundary_jump={enter_boundary_jump:.4}, bypass_steady_step={bypass_steady_step:.4}"
    );
    assert!(
        max_sample_step(&dsp_block[..1_024]) <= (bypass_steady_step * 2.5).max(0.1),
        "discontinuous step during Bypass -> DSP crossfade"
    );
    assert!(dsp_block.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    assert!(rms(&dsp_block[..480]) > 0.15);
    assert!(rms(&dsp_block[8_000..]) > 0.15);

    // Live DSP -> DSP change updates parameters without resetting position or introducing a step pop.
    let steady_step = max_sample_step(&dsp_block[8_000..]);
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

    let boundary_jump = (live_block[0] - *dsp_block.last().expect("last sample")).abs();
    let transition_step = max_sample_step(&live_block);
    assert!(
        boundary_jump <= (steady_step * 2.5).max(0.1),
        "discontinuous jump at live DSP boundary: boundary_jump={boundary_jump:.4}, steady_step={steady_step:.4}"
    );
    assert!(
        transition_step <= (steady_step * 2.5).max(0.1),
        "discontinuous step during live DSP transition: transition_step={transition_step:.4}, steady_step={steady_step:.4}"
    );

    // DSP -> Bypass crossfades smoothly back to bypass without snapping to silence.
    renderer
        .set_playback_dsp(PlaybackDspParams::default())
        .expect("return to bypass");
    let mut back_to_bypass = vec![0.0_f32; 960];
    renderer.render_interleaved(&mut back_to_bypass);
    let exit_boundary_jump = (back_to_bypass[0] - *live_block.last().expect("last live")).abs();
    assert!(
        exit_boundary_jump <= (steady_step * 2.5).max(0.1),
        "discontinuous jump returning to bypass: exit_boundary_jump={exit_boundary_jump:.4}, steady_step={steady_step:.4}"
    );
    assert!(
        max_sample_step(&back_to_bypass) <= (steady_step * 2.5).max(0.1),
        "discontinuous step during DSP -> Bypass crossfade"
    );
    assert!(rms(&back_to_bypass[..480]) > 0.15);
    assert!(rms(&back_to_bypass[480..]) > 0.2);
}

fn channel_samples(interleaved: &[f32], channels: usize, ch: usize) -> Vec<f32> {
    interleaved
        .iter()
        .skip(ch)
        .step_by(channels)
        .copied()
        .collect()
}

#[test]
fn stereo_48khz_tempo_70_and_pitch_plus_2st_advance_monotonically_with_expected_pitch() {
    let sr = 48_000_u32;
    let ch = 2_usize;
    let chunk_frames = 512_usize;
    let chunks = 64_usize; // ~682 ms wall-clock

    let cases = [
        (
            "0.70x tempo",
            PlaybackDspParams {
                tempo_ratio: 0.70,
                pitch_semitones: 0,
                fine_tune_cents: 0,
            },
            440.0_f32,
        ),
        (
            "+2 st pitch",
            PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 2,
                fine_tune_cents: 0,
            },
            440.0 * 2.0_f32.powf(2.0 / 12.0),
        ),
    ];

    for (label, params, expected_hz) in cases {
        let mut renderer = PlaybackRenderer::new(sr, ch as u16).expect("renderer");
        renderer.load_track(sine_track(sr, ch as u16, (sr * 4) as usize, 440.0, 0.6));
        renderer.set_playback_dsp(params).expect("set dsp");
        renderer.set_playing(true);

        let mut all_output = Vec::with_capacity(chunks * chunk_frames * ch);
        let mut prev_pos_ms = renderer.position_ms();
        let mut buf = vec![0.0_f32; chunk_frames * ch];

        for chunk_idx in 0..chunks {
            renderer.render_interleaved(&mut buf);
            assert!(
                buf.iter().all(|s| s.is_finite() && s.abs() <= 1.0),
                "{label}: non-finite or clipped sample in chunk {chunk_idx}"
            );
            let next_pos_ms = renderer.position_ms();
            assert!(
                next_pos_ms > prev_pos_ms,
                "{label}: position_ms stalled at chunk {chunk_idx} ({prev_pos_ms} -> {next_pos_ms})"
            );
            prev_pos_ms = next_pos_ms;
            all_output.extend_from_slice(&buf);
        }

        let expected_ms =
            ((chunks * chunk_frames) as f64 * params.tempo_ratio * 1_000.0) / f64::from(sr);
        assert!(
            (prev_pos_ms as f64 - expected_ms).abs() <= 2.0,
            "{label}: expected ~{expected_ms:.1} ms, got {prev_pos_ms} ms"
        );

        for c in 0..ch {
            let chan = channel_samples(&all_output, ch, c);
            // Confirm latency-aligned stretcher priming so the first 512-frame buffer past the
            // 5 ms declick ramp (240 frames) is already audible.
            let onset_rms = rms(&chan[240..512]);
            assert!(
                onset_rms > 0.2,
                "{label} ch {c}: expected audible audio in first 512-frame buffer, got RMS {onset_rms:.4}"
            );
            let steady = &chan[8_000..24_000];
            let steady_rms = rms(steady);
            assert!(
                steady_rms > 0.2,
                "{label} ch {c}: expected steady RMS > 0.2, got {steady_rms:.4}"
            );
            let measured_hz = estimate_frequency_hz(steady, sr);
            assert!(
                (measured_hz - expected_hz).abs() < 15.0,
                "{label} ch {c}: expected ~{expected_hz:.2} Hz, measured {measured_hz:.2} Hz"
            );
        }
    }
}

#[test]
fn stereo_48khz_512_frame_render_stays_within_real_time_audio_buffer_budget() {
    let sr = 48_000_u32;
    let ch = 2_usize;
    let chunk_frames = 512_usize;
    // 512 frames @ 48 kHz = 10.67 ms buffer period. Keep a generous 5.0 ms ceiling so busy CI
    // runners never flake while still catching unoptimized debug-mode DSP regressions.
    let budget_ceiling = Duration::from_millis(5);

    let mut renderer = PlaybackRenderer::new(sr, ch as u16).expect("renderer");
    renderer.load_track(sine_track(sr, ch as u16, (sr * 4) as usize, 440.0, 0.6));
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.70,
            pitch_semitones: 0,
            fine_tune_cents: 0,
        })
        .expect("set 0.70x");
    let mut buf = vec![0.0_f32; chunk_frames * ch];
    let mut first_samples = Vec::with_capacity(5);
    for cycle in 0..5_i64 {
        renderer.set_playing(false);
        renderer.seek_ms(cycle * 200);
        renderer.set_playing(true);
        let first_start = Instant::now();
        renderer.render_interleaved(&mut buf);
        first_samples.push(first_start.elapsed());
    }
    first_samples.sort();
    let median_first = first_samples[first_samples.len() / 2];
    assert!(
        median_first < budget_ceiling,
        "median first 512-frame stereo 48 kHz callback after set_playing(true) took {:.2} ms (ceiling {:.2} ms)",
        median_first.as_secs_f64() * 1_000.0,
        budget_ceiling.as_secs_f64() * 1_000.0,
    );

    renderer.set_playing(false);
    renderer.seek_ms(0);
    renderer.set_playing(true);
    let steady_chunks = 64_u32;
    let steady_start = Instant::now();
    for _ in 0..steady_chunks {
        renderer.render_interleaved(&mut buf);
    }
    let avg_steady = steady_start.elapsed() / steady_chunks;
    assert!(
        avg_steady < budget_ceiling,
        "average steady-state 512-frame stereo 48 kHz callback took {:.2} ms (ceiling {:.2} ms)",
        avg_steady.as_secs_f64() * 1_000.0,
        budget_ceiling.as_secs_f64() * 1_000.0,
    );
    assert!(renderer.position_ms() > 400);
    assert!(buf.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    assert!(rms(&buf) > 0.2);
}

#[test]
fn set_playing_and_finish_device_switch_preprime_stretcher_off_rt_thread() {
    let sr = 48_000_u32;
    let ch = 2_u16;
    let mut renderer = PlaybackRenderer::new(sr, ch).expect("renderer");
    renderer.load_track(sine_track(sr, ch, (sr * 2) as usize, 440.0, 0.6));
    renderer
        .set_playback_dsp(PlaybackDspParams {
            tempo_ratio: 0.70,
            pitch_semitones: 0,
            fine_tune_cents: 0,
        })
        .expect("set 0.70x");
    assert_eq!(renderer.stretcher_prime_count(), 0);

    // Paused -> playing pre-primes off the RT thread so the first audio callback does not prime.
    renderer.set_playing(true);
    assert_eq!(renderer.stretcher_prime_count(), 1);

    let mut buf = vec![0.0_f32; 512 * usize::from(ch)];
    renderer.render_interleaved(&mut buf);
    assert_eq!(renderer.stretcher_prime_count(), 1);
    assert!(rms(&buf[240 * usize::from(ch)..]) > 0.2);

    // Device switch resets DSP on format reconfiguration; finish_device_switch pre-primes off RT.
    let epoch = renderer
        .begin_device_switch_fade_out()
        .expect("playing renderer should produce device-switch epoch");
    renderer
        .set_output_format(44_100, ch)
        .expect("reconfigure output format");
    assert_eq!(renderer.stretcher_prime_count(), 1);

    // A stale epoch must neither resume playback nor prime the stretcher.
    renderer.finish_device_switch(epoch.wrapping_add(1));
    assert!(!renderer.is_playing());
    assert_eq!(renderer.stretcher_prime_count(), 1);

    // Matching epoch pre-primes off RT before the next audio callback runs.
    renderer.finish_device_switch(epoch);
    assert!(renderer.is_playing());
    assert_eq!(renderer.stretcher_prime_count(), 2);

    renderer.render_interleaved(&mut buf);
    assert_eq!(renderer.stretcher_prime_count(), 2);
}
