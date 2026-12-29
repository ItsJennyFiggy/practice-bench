use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

use super::decoder::DecodedAudio;
use super::loop_ramp::{
    LoopBounds, LoopSettings, LoopStateSnapshot, SpeedRampConfig, SpeedRampSnapshot,
    auto_snap_loop_bounds, resolve_loop_bpm,
};
use super::metronome::{ClickSound, MixerSettings};
use super::output::{
    DspCommitResult, DspTransitionPlan, PlaybackRenderer, catch_up_primed_stretcher,
    prime_stretcher_for_request,
};
use super::stretcher::{AudioStretcher, PlaybackDspParams};
use super::transport::{
    CheckpointMarker, ScheduledClick, TransportController, compute_playback_cues,
};
use super::waveform::{AudioError, WaveformOverview, compute_waveform_overview};

/// Observable playback and count-in state shared across the IPC boundary.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TransportSnapshot {
    pub track_id: Option<String>,
    pub is_playing: bool,
    pub position_ms: i64,
    pub duration_ms: u64,
    pub active_count_in: Vec<ScheduledClick>,
    pub tempo_ratio: f64,
    pub pitch_semitones: i32,
    pub fine_tune_cents: i32,
    pub loop_state: LoopStateSnapshot,
    pub speed_ramp: SpeedRampSnapshot,
}

/// Decoded waveform overview plus initial paused transport snapshot returned on track load.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LoadedTrackAudio {
    pub track_id: String,
    pub duration_ms: u64,
    pub waveform: WaveformOverview,
    pub snapshot: TransportSnapshot,
}

/// Coordinates deterministic checkpoint/count-in navigation with the shared `PlaybackRenderer`.
pub struct PlaybackSession {
    renderer: Arc<Mutex<PlaybackRenderer>>,
    staging_stretcher: Option<AudioStretcher>,
    transport: Option<TransportController>,
    active_track_id: Option<String>,
    duration_ms: u64,
    playback_cues: Vec<ScheduledClick>,
}

impl PlaybackSession {
    pub fn new(sample_rate: u32, channels: u16) -> Result<Self, AudioError> {
        let renderer = PlaybackRenderer::new(sample_rate, channels)?;
        Ok(Self {
            renderer: Arc::new(Mutex::new(renderer)),
            staging_stretcher: None,
            transport: None,
            active_track_id: None,
            duration_ms: 0,
            playback_cues: Vec::new(),
        })
    }

    pub fn renderer(&self) -> Arc<Mutex<PlaybackRenderer>> {
        Arc::clone(&self.renderer)
    }

    pub fn active_track_id(&self) -> Option<&str> {
        self.active_track_id.as_deref()
    }

    /// Loads decoded track audio, builds its waveform overview, and arms playback cues paused at `0ms`.
    pub fn load_decoded_track(
        &mut self,
        track_id: String,
        decoded: DecodedAudio,
        track_default_bpm: Option<f64>,
        checkpoints: Vec<CheckpointMarker>,
        waveform_buckets: usize,
    ) -> Result<LoadedTrackAudio, AudioError> {
        let waveform = compute_waveform_overview(
            &decoded.samples,
            decoded.channels,
            decoded.sample_rate,
            waveform_buckets,
        )?;
        let duration_ms = decoded.duration_ms;
        let cues = compute_playback_cues(track_default_bpm, &checkpoints);
        let transport = TransportController::new(duration_ms, track_default_bpm, checkpoints);

        {
            let mut guard = self.lock_renderer()?;
            guard.load_track(decoded);
            guard.set_scheduled_clicks(&cues);
        }

        self.active_track_id = Some(track_id.clone());
        self.duration_ms = duration_ms;
        self.playback_cues = cues;
        self.transport = Some(transport);

        let snapshot = self.snapshot()?;
        Ok(LoadedTrackAudio {
            track_id,
            duration_ms,
            waveform,
            snapshot,
        })
    }

    /// Pauses playback and clears the loaded track, cues, and transport state.
    pub fn unload_track(&mut self) -> Result<TransportSnapshot, AudioError> {
        {
            let mut guard = self.lock_renderer()?;
            guard.unload_track();
        }
        self.transport = None;
        self.active_track_id = None;
        self.duration_ms = 0;
        self.playback_cues.clear();
        self.snapshot()
    }

    /// Refreshes BPM and checkpoint cue schedules, clamping active pre-roll back to `0ms`.
    pub fn sync_markers(
        &mut self,
        track_default_bpm: Option<f64>,
        checkpoints: Vec<CheckpointMarker>,
    ) -> Result<TransportSnapshot, AudioError> {
        if self.active_track_id.is_none() {
            return self.snapshot();
        }
        let cues = compute_playback_cues(track_default_bpm, &checkpoints);
        let mut transport =
            TransportController::new(self.duration_ms, track_default_bpm, checkpoints);

        {
            let mut guard = self.lock_renderer()?;
            let live_ms = guard.position_ms();
            if live_ms < 0 {
                transport.seek_ms(0);
                guard.seek_ms(0);
            } else {
                transport.seek_ms(u64::try_from(live_ms).unwrap_or(0));
            }
            if let Some(bounds) = guard.loop_bounds() {
                let bpm = resolve_loop_bpm(
                    bounds.start_ms,
                    transport.track_default_bpm(),
                    transport.checkpoints(),
                );
                guard.set_loop_bpm(bpm);
            }
            guard.set_scheduled_clicks(&cues);
        }

        self.playback_cues = cues;
        self.transport = Some(transport);
        self.snapshot()
    }

    pub fn set_playing(&mut self, playing: bool) -> Result<TransportSnapshot, AudioError> {
        if playing && self.active_track_id.is_none() {
            return Err(AudioError::InvalidInput("no track loaded"));
        }
        {
            let mut guard = self.lock_renderer()?;
            guard.set_playing(playing);
        }
        self.snapshot()
    }

    pub fn seek_ms(&mut self, position_ms: u64) -> Result<TransportSnapshot, AudioError> {
        let Some(transport) = self.transport.as_mut() else {
            return Err(AudioError::InvalidInput("no track loaded"));
        };
        transport.seek_ms(position_ms);
        let landed_ms = transport.position_ms();
        {
            let mut guard = self.lock_renderer()?;
            guard.set_scheduled_clicks(&self.playback_cues);
            guard.seek_ms(landed_ms);
        }
        self.snapshot()
    }

    pub fn jump_to_checkpoint(
        &mut self,
        checkpoint_id: &str,
    ) -> Result<TransportSnapshot, AudioError> {
        self.navigate(|transport| transport.jump_to_checkpoint(checkpoint_id))?
            .ok_or(AudioError::InvalidInput("checkpoint not found"))
    }

    pub fn restart_checkpoint(&mut self) -> Result<TransportSnapshot, AudioError> {
        self.navigate(|transport| Some(transport.restart_checkpoint()))?
            .map_or_else(|| self.snapshot(), Ok)
    }

    pub fn previous_checkpoint(&mut self) -> Result<TransportSnapshot, AudioError> {
        self.navigate(|transport| Some(transport.previous_checkpoint()))?
            .map_or_else(|| self.snapshot(), Ok)
    }

    pub fn next_checkpoint(&mut self) -> Result<TransportSnapshot, AudioError> {
        self.navigate(TransportController::next_checkpoint)?
            .map_or_else(|| self.snapshot(), Ok)
    }

    pub fn set_mixer(&self, mixer: MixerSettings) -> Result<(), AudioError> {
        self.lock_renderer()?.set_mixer(mixer);
        Ok(())
    }

    pub fn set_click_sound(&self, sound: ClickSound) -> Result<(), AudioError> {
        self.lock_renderer()?.set_click_sound(sound);
        Ok(())
    }

    pub fn set_playback_dsp(
        &mut self,
        params: PlaybackDspParams,
    ) -> Result<TransportSnapshot, AudioError> {
        self.apply_playback_dsp_off_lock(params)?;
        self.snapshot()
    }

    fn apply_playback_dsp_off_lock(&mut self, params: PlaybackDspParams) -> Result<(), AudioError> {
        const MAX_OFF_LOCK_ATTEMPTS: usize = 4;
        const MAX_CATCH_UP_PASSES: usize = 4;

        params.validate()?;
        for _ in 0..MAX_OFF_LOCK_ATTEMPTS {
            let plan = {
                let mut guard = self.lock_renderer()?;
                guard.prepare_live_dsp_transition(params)?
            };
            let DspTransitionPlan::NeedsOffLockPrime(req) = plan else {
                return Ok(());
            };

            let staging = match self.staging_stretcher.as_mut() {
                Some(existing) => existing,
                None => self.staging_stretcher.insert(AudioStretcher::new(
                    req.output_sample_rate,
                    req.output_channels,
                )?),
            };
            let (mut primed_pos, mut feed_cursor) = prime_stretcher_for_request(staging, &req)?;

            for catch_up_pass in 0..=MAX_CATCH_UP_PASSES {
                let outcome = {
                    let mut guard = lock_renderer_mutex(&self.renderer)?;
                    guard.commit_primed_dsp_transition(&req, staging, primed_pos, feed_cursor)
                };
                match outcome {
                    DspCommitResult::Committed => return Ok(()),
                    DspCommitResult::CatchUp { live_pos }
                        if catch_up_pass < MAX_CATCH_UP_PASSES =>
                    {
                        catch_up_primed_stretcher(
                            staging,
                            &req,
                            &mut primed_pos,
                            &mut feed_cursor,
                            live_pos,
                        );
                    }
                    DspCommitResult::CatchUp { .. } | DspCommitResult::Stale => break,
                }
            }
        }

        // Bounded fallback if rapid concurrent state churn prevented an off-lock commit.
        let mut guard = self.lock_renderer()?;
        guard.set_playback_dsp(params)
    }

    pub fn set_loop_bounds(
        &mut self,
        start_ms: u64,
        end_ms: u64,
    ) -> Result<TransportSnapshot, AudioError> {
        let Some(transport) = self.transport.as_ref() else {
            return Err(AudioError::InvalidInput("no track loaded"));
        };
        let bounds = LoopBounds { start_ms, end_ms };
        let bpm = resolve_loop_bpm(
            bounds.start_ms,
            transport.track_default_bpm(),
            transport.checkpoints(),
        );
        {
            let mut guard = self.lock_renderer()?;
            guard.set_loop_bounds(bounds)?;
            guard.set_loop_bpm(bpm);
        }
        self.snapshot()
    }

    pub fn clear_loop_bounds(&mut self) -> Result<TransportSnapshot, AudioError> {
        {
            let mut guard = self.lock_renderer()?;
            guard.clear_loop_bounds();
        }
        self.snapshot()
    }

    pub fn set_loop_config(
        &mut self,
        enabled: bool,
        settings: Option<LoopSettings>,
    ) -> Result<TransportSnapshot, AudioError> {
        {
            let mut guard = self.lock_renderer()?;
            guard.set_loop_config(enabled, settings)?;
        }
        self.snapshot()
    }

    pub fn set_speed_ramp(
        &mut self,
        enabled: bool,
        config: Option<SpeedRampConfig>,
    ) -> Result<TransportSnapshot, AudioError> {
        if let Some(next_config) = config {
            next_config.validate()?;
        }
        if !enabled {
            {
                let mut guard = self.lock_renderer()?;
                guard.set_speed_ramp(false, config, None)?;
            }
            return self.snapshot();
        }

        let Some(transport) = self.transport.as_ref() else {
            return Err(AudioError::InvalidInput("no track loaded"));
        };
        let (resolved_bounds, resolved_config, target_dsp, bpm) = {
            let mut guard = self.lock_renderer()?;
            let auto_bounds = if guard.loop_bounds().is_none() {
                Some(auto_snap_loop_bounds(
                    guard.position_ms(),
                    self.duration_ms,
                    transport.checkpoints(),
                )?)
            } else {
                None
            };
            let (bounds, cfg, dsp) = guard.resolve_speed_ramp_arm(config, auto_bounds)?;
            let bpm = resolve_loop_bpm(
                bounds.start_ms,
                transport.track_default_bpm(),
                transport.checkpoints(),
            );
            if guard.is_at_or_past_ms(bounds.end_ms) {
                guard.seek_ms(i64::try_from(bounds.start_ms).unwrap_or(i64::MAX));
            }
            (bounds, cfg, dsp, bpm)
        };

        self.apply_playback_dsp_off_lock(target_dsp)?;

        {
            let mut guard = self.lock_renderer()?;
            guard.arm_speed_ramp_state(resolved_bounds, resolved_config);
            guard.set_loop_bpm(bpm);
        }
        self.snapshot()
    }

    /// Reads the live audio position/playing state and synchronizes any active pre-roll state.
    pub fn snapshot(&mut self) -> Result<TransportSnapshot, AudioError> {
        let (is_playing, position_ms, dsp, loop_state, speed_ramp) = {
            let guard = self.lock_renderer()?;
            (
                guard.is_playing(),
                guard.position_ms(),
                guard.playback_dsp(),
                guard.loop_state_snapshot(),
                guard.speed_ramp_snapshot(),
            )
        };
        let active_count_in = if let Some(transport) = self.transport.as_mut() {
            transport.sync_playhead_ms(position_ms);
            transport.active_count_in().to_vec()
        } else {
            Vec::new()
        };
        Ok(TransportSnapshot {
            track_id: self.active_track_id.clone(),
            is_playing,
            position_ms,
            duration_ms: self.duration_ms,
            active_count_in,
            tempo_ratio: dsp.tempo_ratio,
            pitch_semitones: dsp.pitch_semitones,
            fine_tune_cents: dsp.fine_tune_cents,
            loop_state,
            speed_ramp,
        })
    }

    fn navigate(
        &mut self,
        op: impl FnOnce(&mut TransportController) -> Option<i64>,
    ) -> Result<Option<TransportSnapshot>, AudioError> {
        let mut guard = lock_renderer_mutex(&self.renderer)?;
        let Some(transport) = self.transport.as_mut() else {
            return Err(AudioError::InvalidInput("no track loaded"));
        };
        transport.sync_playhead_ms(guard.position_ms());
        let Some(landing_ms) = op(transport) else {
            return Ok(None);
        };
        let target_ms = u64::try_from(transport.effective_position_ms()).unwrap_or(0);
        let merged = merge_clicks(transport.active_count_in(), &self.playback_cues);
        guard.set_scheduled_clicks(&merged);
        guard.seek_ms(landing_ms);
        // Evaluate sticky loop policy against the destination checkpoint timestamp (not pre-roll
        // landing_ms) so a count-in before a checkpoint past B plays freely past B without wrapping.
        guard.apply_loop_seek_policy(target_ms);
        let dsp = guard.playback_dsp();
        Ok(Some(TransportSnapshot {
            track_id: self.active_track_id.clone(),
            is_playing: guard.is_playing(),
            position_ms: guard.position_ms(),
            duration_ms: self.duration_ms,
            active_count_in: transport.active_count_in().to_vec(),
            tempo_ratio: dsp.tempo_ratio,
            pitch_semitones: dsp.pitch_semitones,
            fine_tune_cents: dsp.fine_tune_cents,
            loop_state: guard.loop_state_snapshot(),
            speed_ramp: guard.speed_ramp_snapshot(),
        }))
    }

    fn lock_renderer(&self) -> Result<std::sync::MutexGuard<'_, PlaybackRenderer>, AudioError> {
        lock_renderer_mutex(&self.renderer)
    }
}

fn lock_renderer_mutex(
    renderer: &Mutex<PlaybackRenderer>,
) -> Result<std::sync::MutexGuard<'_, PlaybackRenderer>, AudioError> {
    renderer
        .lock()
        .map_err(|_| AudioError::Output("audio renderer lock poisoned".to_string()))
}

fn merge_clicks(count_in: &[ScheduledClick], cues: &[ScheduledClick]) -> Vec<ScheduledClick> {
    let mut merged = count_in.to_vec();
    for cue in cues {
        if !count_in
            .iter()
            .any(|click| click.timestamp_ms == cue.timestamp_ms)
        {
            merged.push(*cue);
        }
    }
    merged.sort_by_key(|click| click.timestamp_ms);
    merged
}

#[cfg(test)]
mod tests {
    use std::f32::consts::TAU;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::thread;
    use std::time::Duration;

    use super::*;

    fn stereo_sine_track(sr: u32, seconds: usize) -> DecodedAudio {
        let frames = sr as usize * seconds;
        let mut samples = Vec::with_capacity(frames * 2);
        for frame in 0..frames {
            let t = frame as f32 / sr as f32;
            samples.push(0.7 * (TAU * 440.0 * t).sin());
            samples.push(0.7 * (TAU * 440.0 * t + 0.7).sin());
        }
        DecodedAudio {
            sample_rate: sr,
            channels: 2,
            duration_ms: (seconds as u64) * 1_000,
            samples,
        }
    }

    fn max_stereo_step(interleaved: &[f32]) -> f32 {
        let mut max_step = 0.0_f32;
        for frame in 1..(interleaved.len() / 2) {
            for ch in 0..2 {
                let delta = (interleaved[frame * 2 + ch] - interleaved[(frame - 1) * 2 + ch]).abs();
                max_step = max_step.max(delta);
            }
        }
        max_step
    }

    /// Simulates CPAL's real-time output callback: fills silence on `try_lock()` contention
    /// so any mutex-hold dropout shows up directly as a step discontinuity in the output stream.
    fn spawn_live_callback_thread(
        renderer: Arc<Mutex<PlaybackRenderer>>,
    ) -> (
        Arc<AtomicBool>,
        Arc<AtomicUsize>,
        thread::JoinHandle<Vec<f32>>,
    ) {
        let stop = Arc::new(AtomicBool::new(false));
        let rendered_chunks = Arc::new(AtomicUsize::new(0));
        let cb_stop = Arc::clone(&stop);
        let cb_chunks = Arc::clone(&rendered_chunks);
        let handle = thread::spawn(move || {
            let mut buf = vec![0.0_f32; 512 * 2];
            let mut output = Vec::new();
            while !cb_stop.load(Ordering::Acquire) {
                if let Ok(mut guard) = renderer.try_lock() {
                    guard.render_interleaved(&mut buf);
                } else {
                    buf.fill(0.0);
                }
                output.extend_from_slice(&buf);
                cb_chunks.fetch_add(1, Ordering::Release);
                thread::sleep(Duration::from_millis(5));
            }
            output
        });
        (stop, rendered_chunks, handle)
    }

    fn wait_for_chunks(rendered_chunks: &AtomicUsize, min_chunks: usize) {
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while rendered_chunks.load(Ordering::Acquire) < min_chunks
            && std::time::Instant::now() < deadline
        {
            thread::sleep(Duration::from_millis(1));
        }
        assert!(
            rendered_chunks.load(Ordering::Acquire) >= min_chunks,
            "timed out waiting for live callback thread to render {min_chunks} chunks"
        );
    }

    #[test]
    fn set_playback_dsp_primes_off_lock_and_crossfades_smoothly_under_live_callbacks() {
        let sr = 48_000_u32;
        let mut session = PlaybackSession::new(sr, 2).expect("session");
        session
            .load_decoded_track("t1".to_string(), stereo_sine_track(sr, 6), None, vec![], 8)
            .expect("load");
        session.set_playing(true).expect("play");

        let renderer = session.renderer();
        let mut warmup = vec![0.0_f32; 4_096 * 2];
        renderer
            .lock()
            .expect("lock")
            .render_interleaved(&mut warmup);
        assert_eq!(renderer.lock().expect("lock").stretcher_prime_count(), 0);

        let (stop, rendered_chunks, rt_thread) = spawn_live_callback_thread(Arc::clone(&renderer));
        wait_for_chunks(&rendered_chunks, 2);

        let snap1 = session
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 1,
                fine_tune_cents: 0,
            })
            .expect("0 -> +1 st");
        assert_eq!(snap1.pitch_semitones, 1);
        let after_1 = rendered_chunks.load(Ordering::Acquire);
        wait_for_chunks(&rendered_chunks, after_1 + 3);

        let snap2 = session
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("+1 -> 0 st");
        assert_eq!(snap2.pitch_semitones, 0);
        let after_2 = rendered_chunks.load(Ordering::Acquire);
        wait_for_chunks(&rendered_chunks, after_2 + 3);

        // Second Bypass -> DSP reuses the session's staging stretcher cleanly.
        let snap3 = session
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 2,
                fine_tune_cents: 0,
            })
            .expect("0 -> +2 st");
        assert_eq!(snap3.pitch_semitones, 2);
        let after_3 = rendered_chunks.load(Ordering::Acquire);
        wait_for_chunks(&rendered_chunks, after_3 + 3);

        stop.store(true, Ordering::Release);
        let recorded = rt_thread.join().expect("join rt thread");

        assert!(rendered_chunks.load(Ordering::Acquire) >= 4);
        assert!(session.staging_stretcher.is_some());
        assert!(renderer.lock().expect("lock").stretcher_prime_count() >= 2);
        assert!(recorded.iter().all(|s| s.is_finite() && s.abs() <= 1.0));

        let max_step = max_stereo_step(&recorded);
        assert!(
            max_step < 0.09,
            "unexpected discontinuity across off-lock session transitions: max_step={max_step:.5}"
        );
    }

    #[test]
    fn set_speed_ramp_primes_off_lock_and_crossfades_smoothly_under_live_callbacks() {
        let sr = 48_000_u32;
        let mut session = PlaybackSession::new(sr, 2).expect("session");
        session
            .load_decoded_track("t1".to_string(), stereo_sine_track(sr, 6), None, vec![], 8)
            .expect("load");
        session.set_loop_bounds(0, 5_000).expect("bounds");
        session.set_playing(true).expect("play");

        let renderer = session.renderer();
        let mut warmup = vec![0.0_f32; 4_096 * 2];
        renderer
            .lock()
            .expect("lock")
            .render_interleaved(&mut warmup);
        assert_eq!(renderer.lock().expect("lock").stretcher_prime_count(), 0);

        let (stop, rendered_chunks, rt_thread) = spawn_live_callback_thread(Arc::clone(&renderer));
        wait_for_chunks(&rendered_chunks, 2);

        let snap = session
            .set_speed_ramp(
                true,
                Some(SpeedRampConfig {
                    start_ratio: 0.70,
                    target_ratio: 1.0,
                    step_ratio: 0.10,
                    repeats_per_step: 1,
                    ..SpeedRampConfig::default()
                }),
            )
            .expect("arm speed ramp from live bypass");
        assert!(snap.speed_ramp.enabled);
        assert!((snap.tempo_ratio - 0.70).abs() < 1e-6);
        let after_arm = rendered_chunks.load(Ordering::Acquire);
        wait_for_chunks(&rendered_chunks, after_arm + 3);

        stop.store(true, Ordering::Release);
        let recorded = rt_thread.join().expect("join rt thread");

        assert!(session.staging_stretcher.is_some());
        assert_eq!(renderer.lock().expect("lock").stretcher_prime_count(), 1);
        assert!(recorded.iter().all(|s| s.is_finite() && s.abs() <= 1.0));

        let max_step = max_stereo_step(&recorded);
        assert!(
            max_step < 0.09,
            "unexpected discontinuity arming Speed Ramp off-lock: max_step={max_step:.5}"
        );
    }
}
