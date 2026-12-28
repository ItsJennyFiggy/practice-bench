use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

use super::decoder::DecodedAudio;
use super::loop_ramp::{
    LoopBounds, LoopSettings, LoopStateSnapshot, SpeedRampConfig, SpeedRampSnapshot,
    auto_snap_loop_bounds, resolve_loop_bpm,
};
use super::metronome::{ClickSound, MixerSettings};
use super::output::PlaybackRenderer;
use super::stretcher::PlaybackDspParams;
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
                disarm_loop_if_outside(&mut guard, 0);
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
            let target_ms = u64::try_from(landed_ms).unwrap_or(0);
            disarm_loop_if_outside(&mut guard, target_ms);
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
        {
            let mut guard = self.lock_renderer()?;
            guard.set_playback_dsp(params)?;
        }
        self.snapshot()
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
        {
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
            guard.set_speed_ramp(true, config, auto_bounds)?;
            if let Some(bounds) = guard.loop_bounds() {
                let bpm = resolve_loop_bpm(
                    bounds.start_ms,
                    transport.track_default_bpm(),
                    transport.checkpoints(),
                );
                guard.set_loop_bpm(bpm);
            }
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
        disarm_loop_if_outside(&mut guard, target_ms);
        let merged = merge_clicks(transport.active_count_in(), &self.playback_cues);
        guard.set_scheduled_clicks(&merged);
        guard.seek_ms(landing_ms);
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

fn disarm_loop_if_outside(guard: &mut PlaybackRenderer, target_ms: u64) {
    if guard.loop_enabled()
        && let Some(bounds) = guard.loop_bounds()
        && !bounds.contains_ms(target_ms)
    {
        guard.disarm_loop_preserve_bounds();
    }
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
