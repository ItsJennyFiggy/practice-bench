use practice_bench_lib::audio::{
    ClickSound, DecodedAudio, MixerSettings, PlaybackRenderer, ScheduledClick, synthesize_click,
};

fn track_with(sample_rate: u32, channels: u16, samples: Vec<f32>) -> DecodedAudio {
    let frames = samples.len() / usize::from(channels);
    DecodedAudio {
        sample_rate,
        channels,
        duration_ms: ((frames as u64) * 1_000) / u64::from(sample_rate),
        samples,
    }
}

#[test]
fn renderer_outputs_silence_when_paused_without_advancing_position() {
    let mut renderer = PlaybackRenderer::new(4_000, 2).expect("renderer");
    renderer.load_track(track_with(4_000, 1, vec![0.6; 400]));
    renderer.seek_ms(25);

    let mut buf = vec![1.0_f32; 40];
    renderer.render_interleaved(&mut buf);

    assert!(buf.iter().all(|&sample| sample == 0.0));
    assert_eq!(renderer.position_ms(), 25);
    assert!(!renderer.is_playing());
}

#[test]
fn renderer_renders_track_audio_and_auto_stops_at_end_of_track() {
    let mut renderer = PlaybackRenderer::new(1_000, 1).expect("renderer");
    renderer.load_track(track_with(1_000, 1, vec![0.4; 9]));
    renderer.set_playing(true);

    // Advance past the 5 ms de-click fade-in ramp.
    let mut warmup = vec![0.0_f32; 5];
    renderer.render_interleaved(&mut warmup);

    let mut buf = vec![0.0_f32; 6];
    renderer.render_interleaved(&mut buf);

    assert!(buf[..4].iter().all(|&sample| (sample - 0.4).abs() < 1e-5));
    assert_eq!(&buf[4..], &[0.0, 0.0]);
    assert!(!renderer.is_playing());
}

#[test]
fn renderer_plays_pre_roll_clicks_before_zero_then_starts_track_audio() {
    let mut renderer = PlaybackRenderer::new(1_000, 1).expect("renderer");
    renderer.load_track(track_with(1_000, 1, vec![0.25; 200]));
    renderer.set_scheduled_clicks(&[ScheduledClick {
        timestamp_ms: -50,
        accent: true,
    }]);
    renderer.seek_ms(-50);
    renderer.set_playing(true);

    let mut pre_roll = vec![0.0_f32; 50];
    renderer.render_interleaved(&mut pre_roll);
    assert!(pre_roll.iter().any(|&sample| sample.abs() > 0.05));
    assert_eq!(renderer.position_ms(), 0);

    let mut track_start = vec![0.0_f32; 10];
    renderer.render_interleaved(&mut track_start);
    assert_eq!(track_start, vec![0.25; 10]);
}

/// 1 kHz mono renderer (1 sample = 1 ms) playing a constant 0.3 track with one click at 0 ms.
fn renderer_with_click_at_zero(track_muted: bool, cue_muted: bool) -> PlaybackRenderer {
    let mut renderer = PlaybackRenderer::new(1_000, 1).expect("renderer");
    renderer.load_track(track_with(1_000, 1, vec![0.3; 100]));
    renderer.set_scheduled_clicks(&[ScheduledClick {
        timestamp_ms: 0,
        accent: true,
    }]);
    renderer.set_mixer(MixerSettings {
        track_volume: 1.0,
        cue_volume: 1.0,
        track_muted,
        cue_muted,
    });
    renderer.set_playing(true);
    renderer
}

#[test]
fn renderer_track_mute_leaves_only_cue_clicks_audible() {
    let mut renderer = renderer_with_click_at_zero(true, false);
    let click_len = synthesize_click(ClickSound::Woodblock, 1_000, true).len();

    let mut out = vec![0.0_f32; click_len + 12];
    renderer.render_interleaved(&mut out);

    assert!(out[..click_len].iter().any(|&sample| sample.abs() > 0.05));
    // Once the default woodblock click has ended, an unmuted track would read 0.3 here.
    assert_eq!(&out[click_len..], &[0.0; 12]);
}

#[test]
fn renderer_cue_mute_leaves_only_track_audio_audible() {
    let mut renderer = renderer_with_click_at_zero(false, true);

    let mut out = vec![0.0_f32; 40];
    renderer.render_interleaved(&mut out);

    assert!(out[5..].iter().all(|&sample| (sample - 0.3).abs() < 1e-5));
}

#[test]
fn renderer_resamples_source_audio_when_output_rate_differs() {
    let mut renderer = PlaybackRenderer::new(2_000, 1).expect("renderer");
    let mut samples = vec![0.0; 10];
    samples.extend([0.0, 1.0, 0.0]);
    renderer.load_track(track_with(1_000, 1, samples));
    renderer.set_playing(true);

    // Advance past the 5 ms de-click fade-in ramp (10 frames at 2 kHz).
    let mut warmup = vec![0.0_f32; 20];
    renderer.render_interleaved(&mut warmup);

    let mut out = vec![0.0_f32; 4];
    renderer.render_interleaved(&mut out);

    assert!((out[0] - 0.0).abs() < 1e-5);
    assert!((out[1] - 0.5).abs() < 1e-5);
    assert!((out[2] - 1.0).abs() < 1e-5);
    assert!((out[3] - 0.5).abs() < 1e-5);
}

#[test]
fn renderer_maps_mono_source_to_stereo_output_channels() {
    let mut renderer = PlaybackRenderer::new(1_000, 2).expect("renderer");
    let mut samples = vec![0.0; 5];
    samples.extend([0.6, -0.2]);
    renderer.load_track(track_with(1_000, 1, samples));
    renderer.set_playing(true);

    // Advance past the 5 ms de-click fade-in ramp (5 stereo frames at 1 kHz).
    let mut warmup = vec![0.0_f32; 10];
    renderer.render_interleaved(&mut warmup);

    let mut stereo = vec![0.0_f32; 4];
    renderer.render_interleaved(&mut stereo);
    for (actual, expected) in stereo.iter().zip([0.6, 0.6, -0.2, -0.2]) {
        assert!((actual - expected).abs() < 1e-5);
    }
}

#[test]
fn renderer_rebuilds_click_buffers_when_click_sound_changes() {
    let mut renderer = PlaybackRenderer::new(8_000, 1).expect("renderer");
    renderer.set_scheduled_clicks(&[ScheduledClick {
        timestamp_ms: 0,
        accent: true,
    }]);
    renderer.set_playing(true);

    let mut woodblock = vec![0.0_f32; 120];
    renderer.render_interleaved(&mut woodblock);

    renderer.set_click_sound(ClickSound::Soft);
    renderer.seek_ms(0);
    let mut soft = vec![0.0_f32; 120];
    renderer.render_interleaved(&mut soft);

    assert_ne!(woodblock, soft);
}

#[test]
fn when_playback_starts_output_ramps_from_silence_to_full_level_over_5ms() {
    let mut renderer = PlaybackRenderer::new(48_000, 1).expect("renderer");
    renderer.load_track(track_with(48_000, 1, vec![0.8; 1_000]));
    renderer.set_playing(true);

    let mut out = vec![0.0_f32; 300];
    renderer.render_interleaved(&mut out);

    assert!(
        out[0].abs() < 1e-4,
        "expected frame 0 near silence, got {}",
        out[0]
    );
    assert!(
        (out[120] - 0.4).abs() < 0.02,
        "expected midpoint near 0.4, got {}",
        out[120]
    );
    assert!(
        (out[240] - 0.8).abs() < 1e-4,
        "expected full amplitude after 5 ms, got {}",
        out[240]
    );
}

#[test]
fn when_pausing_during_playback_output_fades_out_over_5ms_before_silence() {
    let mut renderer = PlaybackRenderer::new(48_000, 1).expect("renderer");
    renderer.load_track(track_with(48_000, 1, vec![0.8; 2_000]));
    renderer.set_playing(true);

    let mut warmup = vec![0.0_f32; 300];
    renderer.render_interleaved(&mut warmup);
    assert!((warmup[299] - 0.8).abs() < 1e-4);

    renderer.set_playing(false);
    assert!(!renderer.is_playing());

    let mut fade = vec![0.0_f32; 300];
    renderer.render_interleaved(&mut fade);

    assert!(
        fade[0] > 0.78,
        "expected fade start near full level, got {}",
        fade[0]
    );
    assert!(fade[0] > fade[120] && fade[120] > fade[240]);
    assert!(fade[240..].iter().all(|&sample| sample == 0.0));
}

#[test]
fn when_pausing_and_seeking_immediately_output_is_silent_without_advancing_position() {
    let mut renderer = PlaybackRenderer::new(48_000, 1).expect("renderer");
    renderer.load_track(track_with(48_000, 1, vec![0.8; 4_000]));
    renderer.set_playing(true);

    let mut warmup = vec![0.0_f32; 300];
    renderer.render_interleaved(&mut warmup);
    assert!((warmup[299] - 0.8).abs() < 1e-4);

    renderer.set_playing(false);
    renderer.seek_ms(10);

    let mut after_seek = vec![1.0_f32; 300];
    renderer.render_interleaved(&mut after_seek);

    assert!(after_seek.iter().all(|&sample| sample == 0.0));
    assert_eq!(renderer.position_ms(), 10);
    assert!(!renderer.is_playing());
}

#[test]
fn when_output_format_changes_during_playback_output_ramps_from_silence_over_5ms() {
    for next_rate in [48_000, 44_100] {
        let mut renderer = PlaybackRenderer::new(48_000, 1).expect("renderer");
        renderer.load_track(track_with(48_000, 1, vec![0.8; 4_000]));
        renderer.set_playing(true);

        let mut warmup = vec![0.0_f32; 300];
        renderer.render_interleaved(&mut warmup);
        assert!((warmup[299] - 0.8).abs() < 1e-4);

        renderer
            .set_output_format(next_rate, 1)
            .expect("switch output format");

        let ramp_frames = ((next_rate as usize) * 5) / 1_000;
        let mut after_switch = vec![0.0_f32; ramp_frames + 10];
        renderer.render_interleaved(&mut after_switch);

        assert!(
            after_switch[0].abs() < 1e-4,
            "rate {next_rate}: expected frame 0 near silence, got {}",
            after_switch[0]
        );
        assert!(
            (after_switch[ramp_frames / 2] - 0.4).abs() < 0.02,
            "rate {next_rate}: expected ramp midpoint near 0.4, got {}",
            after_switch[ramp_frames / 2]
        );
        assert!(
            (after_switch[ramp_frames] - 0.8).abs() < 1e-3,
            "rate {next_rate}: expected full level after 5 ms, got {}",
            after_switch[ramp_frames]
        );
    }
}

#[test]
fn when_device_switch_completes_undisturbed_playback_resumes() {
    let mut renderer = PlaybackRenderer::new(48_000, 1).expect("renderer");
    renderer.load_track(track_with(48_000, 1, vec![0.5; 2_000]));
    renderer.set_playing(true);

    let epoch = renderer
        .begin_device_switch_fade_out()
        .expect("playing renderer should return switch epoch");
    assert!(!renderer.is_playing());

    renderer.finish_device_switch(epoch);
    assert!(renderer.is_playing());
}

#[test]
fn when_paused_during_device_switch_playback_stays_paused() {
    let mut renderer = PlaybackRenderer::new(48_000, 1).expect("renderer");
    renderer.load_track(track_with(48_000, 1, vec![0.5; 2_000]));
    renderer.set_playing(true);

    let epoch = renderer
        .begin_device_switch_fade_out()
        .expect("playing renderer should return switch epoch");
    renderer.set_playing(false);

    renderer.finish_device_switch(epoch);
    assert!(!renderer.is_playing());
}

#[test]
fn when_track_changes_during_device_switch_playback_stays_paused() {
    let mut renderer = PlaybackRenderer::new(48_000, 1).expect("renderer");
    renderer.load_track(track_with(48_000, 1, vec![0.5; 2_000]));
    renderer.set_playing(true);

    let epoch = renderer
        .begin_device_switch_fade_out()
        .expect("playing renderer should return switch epoch");
    renderer.load_track(track_with(48_000, 1, vec![0.3; 2_000]));

    renderer.finish_device_switch(epoch);
    assert!(!renderer.is_playing());
}
