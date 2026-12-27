use practice_bench_lib::audio::{
    AudioError, CheckpointMarker, ClickSound, DecodedAudio, MixerSettings, PlaybackSession,
    synthesize_click,
};

fn decoded_pcm(sample_rate: u32, channels: u16, samples: Vec<f32>) -> DecodedAudio {
    let frames = samples.len() / usize::from(channels);
    DecodedAudio {
        sample_rate,
        channels,
        duration_ms: ((frames as u64) * 1_000) / u64::from(sample_rate),
        samples,
    }
}

fn checkpoint(id: &str, ts_ms: u64, count_in_beats: u32, cue: bool) -> CheckpointMarker {
    CheckpointMarker {
        id: id.to_string(),
        timestamp_ms: ts_ms,
        bpm_override: None,
        count_in_beats,
        cue_during_playback: cue,
    }
}

#[test]
fn load_decoded_track_computes_waveform_and_starts_paused_at_zero() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    let loaded = session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.5; 2_000]),
            Some(120.0),
            vec![checkpoint("cp-1", 1_500, 2, true)],
            8,
        )
        .expect("load track");

    assert_eq!(loaded.track_id, "track-1");
    assert_eq!(loaded.duration_ms, 2_000);
    assert_eq!(loaded.waveform.peaks.len(), 8);
    assert!(!loaded.snapshot.is_playing);
    assert_eq!(loaded.snapshot.position_ms, 0);

    session.set_playing(true).expect("play");
    let mut pre_cue = vec![0.0_f32; 500];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut pre_cue);
    assert!(pre_cue[5..].iter().all(|&s| (s - 0.5).abs() < 1e-5));

    let mut cue_window = vec![0.0_f32; 50];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut cue_window);
    assert!(cue_window.iter().any(|&s| (s - 0.5).abs() > 0.05));
}

#[test]
fn jump_to_checkpoint_positions_renderer_at_pre_roll_and_deduplicates_cue_clicks() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.0; 4_000]),
            Some(120.0),
            vec![checkpoint("cp-1", 2_000, 2, true)],
            8,
        )
        .expect("load track");

    let snap = session.jump_to_checkpoint("cp-1").expect("jump");
    assert_eq!(snap.position_ms, 1_000);
    assert_eq!(snap.active_count_in.len(), 2);

    session
        .set_mixer(MixerSettings {
            track_volume: 1.0,
            cue_volume: 1.0,
            track_muted: false,
            cue_muted: false,
        })
        .expect("mixer");
    session.set_playing(true).expect("play");
    let single_accent = synthesize_click(ClickSound::Woodblock, 1_000, true);
    let mut first_click = vec![0.0_f32; single_accent.len()];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut first_click);
    assert_eq!(&first_click[5..], &single_accent[5..]);

    let mut remaining = vec![0.0_f32; 1_050 - single_accent.len()];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut remaining);
    let after = session.snapshot().expect("snapshot");
    assert_eq!(after.position_ms, 2_050);
    assert!(after.active_count_in.is_empty());
}

#[test]
fn seek_clears_active_count_in_while_preserving_playback_cues() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.0; 3_000]),
            Some(120.0),
            vec![checkpoint("cp-1", 2_000, 2, true)],
            8,
        )
        .expect("load track");

    let jumped = session.jump_to_checkpoint("cp-1").expect("jump");
    assert_eq!(jumped.active_count_in.len(), 2);

    let sought = session.seek_ms(0).expect("seek");
    assert_eq!(sought.position_ms, 0);
    assert!(sought.active_count_in.is_empty());

    session.set_playing(true).expect("play");
    let mut to_cue = vec![0.0_f32; 1_050];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut to_cue);
    assert!(to_cue[1_000..].iter().any(|&s| s.abs() > 0.05));
}

#[test]
fn checkpoint_navigation_tracks_live_renderer_progress_after_playback_advances() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.2; 1_000]),
            Some(120.0),
            vec![
                checkpoint("cp-1", 100, 0, false),
                checkpoint("cp-2", 500, 0, false),
            ],
            8,
        )
        .expect("load track");
    session.set_playing(true).expect("play");

    let mut rendered = vec![0.0_f32; 250];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut rendered);

    let restarted = session.restart_checkpoint().expect("restart");
    assert_eq!(restarted.position_ms, 100);

    let next = session.next_checkpoint().expect("next");
    assert_eq!(next.position_ms, 500);

    let prev = session.previous_checkpoint().expect("previous");
    assert_eq!(prev.position_ms, 100);
}

#[test]
fn sync_markers_updates_cues_without_resetting_playhead_position() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.0; 3_000]),
            None,
            vec![],
            8,
        )
        .expect("load track");
    session.seek_ms(300).expect("seek");

    let synced = session
        .sync_markers(Some(120.0), vec![checkpoint("cp-1", 1_500, 2, true)])
        .expect("sync markers");
    assert_eq!(synced.position_ms, 300);

    session.set_mixer(MixerSettings::default()).expect("mixer");
    session.set_playing(true).expect("play");
    let mut to_cue = vec![0.0_f32; 250];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut to_cue);
    assert!(to_cue[200..].iter().any(|&s| s.abs() > 0.05));
}

#[test]
fn sync_markers_during_negative_pre_roll_clamps_playhead_to_zero_without_stranding_silence() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.4; 2_000]),
            Some(120.0),
            vec![checkpoint("cp-0", 0, 2, false)],
            8,
        )
        .expect("load");
    let jumped = session.jump_to_checkpoint("cp-0").expect("jump");
    assert_eq!(jumped.position_ms, -1_000);

    let synced = session
        .sync_markers(Some(100.0), vec![checkpoint("cp-0", 0, 0, false)])
        .expect("sync markers");
    assert_eq!(synced.position_ms, 0);
    assert!(synced.active_count_in.is_empty());

    session.set_playing(true).expect("play");
    let mut rendered = vec![0.0_f32; 16];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut rendered);
    assert!(rendered[5..].iter().all(|&s| (s - 0.4).abs() < 1e-5));
}

#[test]
fn unload_track_stops_playback_resets_position_and_rejects_subsequent_play() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.5; 1_000]),
            Some(120.0),
            vec![checkpoint("cp-1", 500, 2, true)],
            8,
        )
        .expect("load");
    session.seek_ms(200).expect("seek");
    session.set_playing(true).expect("play");

    let unloaded = session.unload_track().expect("unload");
    assert_eq!(unloaded.track_id, None);
    assert!(!unloaded.is_playing);
    assert_eq!(unloaded.position_ms, 0);
    assert_eq!(unloaded.duration_ms, 0);
    assert!(unloaded.active_count_in.is_empty());

    let mut out = vec![1.0_f32; 16];
    session
        .renderer()
        .lock()
        .expect("renderer")
        .render_interleaved(&mut out);
    assert!(out.iter().all(|&sample| sample == 0.0));
    assert!(matches!(
        session.set_playing(true),
        Err(AudioError::InvalidInput(_))
    ));
}

#[test]
fn transport_operations_reject_when_no_track_is_loaded() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");

    assert!(matches!(
        session.set_playing(true),
        Err(AudioError::InvalidInput(_))
    ));
    assert!(matches!(
        session.seek_ms(100),
        Err(AudioError::InvalidInput(_))
    ));
}

#[test]
fn jump_to_checkpoint_rejects_unknown_id_leaving_position_unchanged() {
    let mut session = PlaybackSession::new(1_000, 1).expect("session");
    session
        .load_decoded_track(
            "track-1".to_string(),
            decoded_pcm(1_000, 1, vec![0.1; 1_000]),
            Some(120.0),
            vec![checkpoint("cp-1", 500, 0, false)],
            8,
        )
        .expect("load");
    session.seek_ms(250).expect("seek");

    let jump_err = session
        .jump_to_checkpoint("missing")
        .expect_err("unknown checkpoint must fail");
    assert!(matches!(jump_err, AudioError::InvalidInput(_)));
    assert_eq!(session.snapshot().expect("snapshot").position_ms, 250);
}
