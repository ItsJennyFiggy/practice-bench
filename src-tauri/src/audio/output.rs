use std::any::Any;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, DeviceId, FromSample, SampleFormat, SizedSample, Stream, StreamConfig};
use serde::{Deserialize, Serialize};

use super::decoder::DecodedAudio;
use super::loop_ramp::{
    DEFAULT_LOOP_COUNT_IN_BPM, LoopBounds, LoopRepeatMode, LoopSettings, LoopStateSnapshot,
    RampBoundaryAction, SpeedRampConfig, SpeedRampSnapshot, SpeedRampState,
};
use super::metronome::{ClickSound, MixerSettings, mix_sample, synthesize_click};
use super::stretcher::{AudioStretcher, MAX_AUDIO_CHANNELS, PlaybackDspParams};
use super::transport::ScheduledClick;
use super::watcher::{DefaultOutputAction, decide_default_output_action};
use super::waveform::AudioError;

const DECLICK_RAMP_MS: u32 = 5;
const DECLICK_FADE_WAIT_MS: u64 = 12;
const MAX_CLICK_VOICES: usize = 8;
const POSITION_EPSILON: f64 = 1e-9;

#[derive(Debug, Clone, Copy, PartialEq)]
enum LoopTransition {
    None,
    Gap {
        remaining_frames: u64,
    },
    CountIn {
        elapsed_frames: u64,
        total_frames: u64,
        beat_frames: f64,
        total_beats: u32,
        next_beat: u32,
    },
}

/// Metadata describing an OS audio output endpoint available for practice playback.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioOutputDeviceInfo {
    pub name: String,
    pub is_default: bool,
}

/// Real-time-safe, hardware-isolated mixer/resampler rendering decoded track PCM and click cues.
#[derive(Debug)]
pub struct PlaybackRenderer {
    track: Option<DecodedAudio>,
    output_sample_rate: u32,
    output_channels: u16,
    is_playing: bool,
    fading_out: bool,
    playback_epoch: u64,
    gain: f32,
    source_frame_pos: f64,
    stretcher_input_frame: i64,
    stretcher_primed: bool,
    stretcher_prime_count: u64,
    stretcher: AudioStretcher,
    mixer: MixerSettings,
    click_sound: ClickSound,
    accent_pcm: Vec<f32>,
    regular_pcm: Vec<f32>,
    click_events: Vec<(i64, f64, bool)>,
    next_click_idx: usize,
    active_click_voices: [Option<(usize, bool)>; MAX_CLICK_VOICES],
    loop_bounds: Option<LoopBounds>,
    loop_enabled: bool,
    loop_free_past_end: bool,
    loop_settings: LoopSettings,
    loop_bpm: f64,
    speed_ramp: SpeedRampState,
    loop_transition: LoopTransition,
}

impl PlaybackRenderer {
    pub fn new(output_sample_rate: u32, output_channels: u16) -> Result<Self, AudioError> {
        validate_output_format(output_sample_rate, output_channels)?;
        let stretcher = AudioStretcher::new(output_sample_rate, output_channels)?;
        let click_sound = ClickSound::default();
        Ok(Self {
            track: None,
            output_sample_rate,
            output_channels,
            is_playing: false,
            fading_out: false,
            playback_epoch: 0,
            gain: 0.0,
            source_frame_pos: 0.0,
            stretcher_input_frame: 0,
            stretcher_primed: false,
            stretcher_prime_count: 0,
            stretcher,
            mixer: MixerSettings::default(),
            click_sound,
            accent_pcm: synthesize_click(click_sound, output_sample_rate, true),
            regular_pcm: synthesize_click(click_sound, output_sample_rate, false),
            click_events: Vec::new(),
            next_click_idx: 0,
            active_click_voices: [None; MAX_CLICK_VOICES],
            loop_bounds: None,
            loop_enabled: false,
            loop_free_past_end: false,
            loop_settings: LoopSettings::default(),
            loop_bpm: DEFAULT_LOOP_COUNT_IN_BPM,
            speed_ramp: SpeedRampState::default(),
            loop_transition: LoopTransition::None,
        })
    }

    /// Synchronizes renderer sample rate and channel count with the active hardware output stream.
    pub fn set_output_format(
        &mut self,
        output_sample_rate: u32,
        output_channels: u16,
    ) -> Result<(), AudioError> {
        validate_output_format(output_sample_rate, output_channels)?;
        if self.output_sample_rate != output_sample_rate {
            let scale = f64::from(output_sample_rate) / f64::from(self.output_sample_rate);
            self.source_frame_pos *= scale;
            self.output_sample_rate = output_sample_rate;
            self.accent_pcm = synthesize_click(self.click_sound, output_sample_rate, true);
            self.regular_pcm = synthesize_click(self.click_sound, output_sample_rate, false);
            for (ts_ms, start_frame, _) in &mut self.click_events {
                *start_frame = ms_to_frame(*ts_ms, output_sample_rate) as f64;
            }
        }
        self.output_channels = output_channels;
        self.stretcher
            .reconfigure(output_sample_rate, output_channels)?;
        self.loop_transition = LoopTransition::None;
        self.reset_dsp_and_voices();
        self.sync_next_click_idx();
        self.gain = 0.0;
        self.fading_out = false;
        Ok(())
    }

    pub fn load_track(&mut self, track: DecodedAudio) {
        self.reset_track_state(Some(track));
    }

    pub fn unload_track(&mut self) {
        self.reset_track_state(None);
    }

    pub fn playback_dsp(&self) -> PlaybackDspParams {
        self.stretcher.params()
    }

    pub fn loop_state_snapshot(&self) -> LoopStateSnapshot {
        LoopStateSnapshot {
            bounds: self.loop_bounds,
            enabled: self.loop_enabled,
            settings: self.loop_settings,
        }
    }

    pub fn speed_ramp_snapshot(&self) -> SpeedRampSnapshot {
        self.speed_ramp.snapshot()
    }

    pub fn loop_bounds(&self) -> Option<LoopBounds> {
        self.loop_bounds
    }

    pub fn loop_enabled(&self) -> bool {
        self.loop_enabled
    }

    pub fn set_loop_bpm(&mut self, bpm: f64) {
        self.loop_bpm = if bpm.is_finite() && bpm > 0.0 {
            bpm
        } else {
            DEFAULT_LOOP_COUNT_IN_BPM
        };
    }

    /// Sets validated `[start_ms, end_ms]` loop bounds without auto-starting playback.
    pub fn set_loop_bounds(&mut self, bounds: LoopBounds) -> Result<(), AudioError> {
        let duration_ms = self
            .track
            .as_ref()
            .ok_or(AudioError::InvalidInput("no track loaded"))?
            .duration_ms;
        bounds.validate(duration_ms)?;
        let new_end_frame = ms_to_frame(
            i64::try_from(bounds.end_ms).unwrap_or(i64::MAX),
            self.output_sample_rate,
        );
        self.loop_bounds = Some(bounds);
        self.loop_free_past_end = self.loop_free_past_end
            && self.source_frame_pos > (new_end_frame as f64) + POSITION_EPSILON;
        self.loop_transition = LoopTransition::None;
        Ok(())
    }

    /// Clears loop bounds, disarms loop and Speed Ramp, and resets any active wrap transition.
    pub fn clear_loop_bounds(&mut self) {
        self.loop_bounds = None;
        self.disarm_loop_preserve_bounds();
    }

    /// Updates loop enabled state and/or settings without ever auto-starting playback.
    /// Turning loop off preserves bounds and disarms Speed Ramp.
    pub fn set_loop_config(
        &mut self,
        enabled: bool,
        settings: Option<LoopSettings>,
    ) -> Result<(), AudioError> {
        if let Some(next_settings) = settings {
            next_settings.validate()?;
        }
        if enabled {
            if self.track.is_none() {
                return Err(AudioError::InvalidInput("no track loaded"));
            }
            if self.loop_bounds.is_none() {
                return Err(AudioError::InvalidInput(
                    "loop bounds must be set before enabling loop",
                ));
            }
        }
        if let Some(next_settings) = settings {
            self.loop_settings = next_settings;
        }
        if enabled {
            if !self.loop_enabled
                && let Some(bounds) = self.loop_bounds
            {
                let end_frame = ms_to_frame(
                    i64::try_from(bounds.end_ms).unwrap_or(i64::MAX),
                    self.output_sample_rate,
                );
                self.loop_free_past_end =
                    self.source_frame_pos > (end_frame as f64) + POSITION_EPSILON;
            }
            self.loop_enabled = true;
        } else {
            self.disarm_loop_preserve_bounds();
        }
        Ok(())
    }

    /// Disarms looping and Speed Ramp while preserving configured bounds and settings.
    pub fn disarm_loop_preserve_bounds(&mut self) {
        self.loop_enabled = false;
        self.loop_free_past_end = false;
        self.speed_ramp.disarm();
        self.loop_transition = LoopTransition::None;
    }

    /// Applies the sticky Loop A–B policy for an explicit seek or checkpoint jump to `target_ms`.
    /// Seeking strictly past `bounds.end_ms` disarms Speed Ramp and lets playback continue freely
    /// past `B` while keeping Loop A–B enabled and its bounds intact; seeking at or before `B`
    /// keeps looping and Speed Ramp armed.
    pub fn apply_loop_seek_policy(&mut self, target_ms: u64) {
        if self.loop_enabled
            && let Some(bounds) = self.loop_bounds
        {
            if target_ms > bounds.end_ms {
                self.loop_free_past_end = true;
                self.speed_ramp.disarm();
            } else {
                self.loop_free_past_end = false;
            }
        } else {
            self.loop_free_past_end = false;
        }
    }

    /// Arms Speed Ramp (applying `start_ratio` live without auto-starting playback) or disarms it.
    pub fn set_speed_ramp(
        &mut self,
        enabled: bool,
        config: Option<SpeedRampConfig>,
        auto_bounds: Option<LoopBounds>,
    ) -> Result<(), AudioError> {
        if let Some(next_config) = config {
            next_config.validate()?;
        }
        if !enabled {
            if let Some(next_config) = config {
                self.speed_ramp.set_config(next_config);
            }
            self.speed_ramp.disarm();
            return Ok(());
        }

        let duration_ms = self
            .track
            .as_ref()
            .ok_or(AudioError::InvalidInput("no track loaded"))?
            .duration_ms;
        let resolved_bounds = match self.loop_bounds.or(auto_bounds) {
            Some(bounds) => {
                bounds.validate(duration_ms)?;
                bounds
            }
            None => {
                return Err(AudioError::InvalidInput(
                    "loop bounds must be set before enabling speed ramp",
                ));
            }
        };
        let resolved_config = config.unwrap_or_else(|| self.speed_ramp.config());
        resolved_config.validate()?;

        let mut dsp = self.stretcher.params();
        dsp.tempo_ratio = resolved_config.start_ratio;
        self.set_playback_dsp(dsp)?;

        self.loop_bounds = Some(resolved_bounds);
        self.loop_enabled = true;
        self.loop_free_past_end = false;
        self.speed_ramp.arm(resolved_config);
        self.loop_transition = LoopTransition::None;
        let end_frame = ms_to_frame(
            i64::try_from(resolved_bounds.end_ms).unwrap_or(i64::MAX),
            self.output_sample_rate,
        );
        if self.source_frame_pos >= (end_frame as f64) - POSITION_EPSILON {
            self.seek_ms(i64::try_from(resolved_bounds.start_ms).unwrap_or(i64::MAX));
        }
        Ok(())
    }

    /// Updates tempo/pitch DSP parameters live; resets stretcher and triggers declick only on bypass transitions.
    pub fn set_playback_dsp(&mut self, params: PlaybackDspParams) -> Result<(), AudioError> {
        params.validate()?;
        if params == self.stretcher.params() {
            return Ok(());
        }
        let was_bypass = self.stretcher.is_bypass();
        self.stretcher.set_params(params)?;
        if was_bypass != self.stretcher.is_bypass() {
            self.reset_dsp_and_voices();
            self.gain = 0.0;
            self.fading_out = false;
        }
        Ok(())
    }

    pub fn set_playing(&mut self, playing: bool) {
        self.playback_epoch = self.playback_epoch.wrapping_add(1);
        if playing {
            if !self.is_playing {
                self.preprime_stretcher_if_ready();
                self.is_playing = true;
                self.fading_out = false;
            }
        } else if self.is_playing {
            self.is_playing = false;
            self.fading_out = self.gain > 0.0;
            if !self.fading_out {
                self.loop_transition = LoopTransition::None;
            }
        }
    }

    /// Fades active playback down for a device switch without advancing `playback_epoch`.
    /// Returns the epoch token to pass to `finish_device_switch` once the new stream opens.
    pub fn begin_device_switch_fade_out(&mut self) -> Option<u64> {
        if !self.is_playing {
            return None;
        }
        self.is_playing = false;
        self.fading_out = self.gain > 0.0;
        Some(self.playback_epoch)
    }

    /// Resumes playback after a device switch only if no state transition superseded `epoch`.
    pub fn finish_device_switch(&mut self, epoch: u64) {
        if self.playback_epoch == epoch && self.track.is_some() {
            self.preprime_stretcher_if_ready();
            self.is_playing = true;
            self.fading_out = false;
        }
    }

    pub fn is_playing(&self) -> bool {
        self.is_playing
    }

    pub fn stretcher_prime_count(&self) -> u64 {
        self.stretcher_prime_count
    }

    /// Seeks playback cursor in milliseconds (negative values represent pre-`0:00` count-in).
    pub fn seek_ms(&mut self, position_ms: i64) {
        self.source_frame_pos = ms_to_frame(position_ms, self.output_sample_rate) as f64;
        self.gain = 0.0;
        self.fading_out = false;
        self.loop_transition = LoopTransition::None;
        self.apply_loop_seek_policy(u64::try_from(position_ms).unwrap_or(0));
        self.reset_dsp_and_voices();
        self.sync_next_click_idx();
    }

    pub fn position_ms(&self) -> i64 {
        let ms = (self.source_frame_pos * 1_000.0) / f64::from(self.output_sample_rate);
        if !ms.is_finite() {
            return 0;
        }
        let adjusted = if ms == 0.0 {
            0.0
        } else {
            ms + POSITION_EPSILON * ms.signum()
        };
        adjusted.trunc() as i64
    }

    pub fn set_mixer(&mut self, mixer: MixerSettings) {
        self.mixer = mixer;
    }

    pub fn set_click_sound(&mut self, sound: ClickSound) {
        self.click_sound = sound;
        self.accent_pcm = synthesize_click(sound, self.output_sample_rate, true);
        self.regular_pcm = synthesize_click(sound, self.output_sample_rate, false);
    }

    pub fn set_scheduled_clicks(&mut self, clicks: &[ScheduledClick]) {
        self.click_events.clear();
        self.click_events.reserve(clicks.len());
        for click in clicks {
            let start_frame = ms_to_frame(click.timestamp_ms, self.output_sample_rate) as f64;
            self.click_events
                .push((click.timestamp_ms, start_frame, click.accent));
        }
        self.click_events
            .sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
        self.sync_next_click_idx();
    }

    /// Renders mixed track + cue frames into an interleaved `f32` buffer without heap allocation.
    pub fn render_interleaved(&mut self, output: &mut [f32]) {
        if !self.is_playing && !self.fading_out {
            output.fill(0.0);
            return;
        }

        let out_ch = usize::from(self.output_channels);
        let total_frames = output.len() / out_ch;
        let full_len = total_frames * out_ch;
        output[full_len..].fill(0.0);

        let ramp_step = 1.0 / (ramp_frames_for_rate(self.output_sample_rate) as f32);
        let total_out_frames = self.total_track_output_frames();

        let mut frame_idx = 0;
        while frame_idx < total_frames {
            if self.loop_transition != LoopTransition::None {
                let finished = self.render_loop_transition(
                    output,
                    &mut frame_idx,
                    total_frames,
                    out_ch,
                    full_len,
                    ramp_step,
                );
                if finished {
                    return;
                }
                continue;
            }

            let loop_end_frame = self.active_loop_end_frame(total_out_frames);
            if let Some(loop_end) = loop_end_frame
                && self.source_frame_pos >= (loop_end as f64) - POSITION_EPSILON
            {
                if !self.handle_loop_boundary(loop_end) {
                    output[frame_idx * out_ch..full_len].fill(0.0);
                    return;
                }
                continue;
            }

            if let Some(end_frame) = total_out_frames
                && self.source_frame_pos >= (end_frame as f64) - POSITION_EPSILON
            {
                output[frame_idx * out_ch..full_len].fill(0.0);
                self.stop_at_track_end(end_frame);
                return;
            }

            let tempo_ratio = self.stretcher.params().tempo_ratio;
            let bypass = self.stretcher.is_bypass();

            if bypass || self.track.is_none() || self.source_frame_pos < -POSITION_EPSILON {
                let frame_gain = self.step_declick_gain(ramp_step);
                let cue_sample = self.step_click_voices();
                let pos = self.source_frame_pos;
                let out_sr = self.output_sample_rate;
                let base = frame_idx * out_ch;
                for ch_idx in 0..out_ch {
                    let track_sample = if pos >= -POSITION_EPSILON {
                        self.track.as_ref().map_or(0.0, |track| {
                            sample_decoded_track(track, out_sr, out_ch, pos.max(0.0), ch_idx)
                        })
                    } else {
                        0.0
                    };
                    output[base + ch_idx] =
                        mix_sample(track_sample, cue_sample, self.mixer) * frame_gain;
                }
                self.source_frame_pos += tempo_ratio;
                frame_idx += 1;

                if self.fading_out && self.gain <= 0.0 {
                    self.finish_fade_out();
                    output[frame_idx * out_ch..full_len].fill(0.0);
                    return;
                }
                continue;
            }

            if self.source_frame_pos < 0.0 {
                self.source_frame_pos = 0.0;
            }
            if !self.stretcher_primed {
                self.prime_stretcher_at_current_pos();
            }

            let mut chunk_frames =
                (total_frames - frame_idx).min(AudioStretcher::max_out_chunk_frames());
            let stop_boundary = match (loop_end_frame, total_out_frames) {
                (Some(a), Some(b)) => Some(a.min(b)),
                (Some(a), None) => Some(a),
                (None, Some(b)) => Some(b),
                (None, None) => None,
            };
            if let Some(end_frame) = stop_boundary {
                let remaining_src = ((end_frame as f64) - self.source_frame_pos).max(0.0);
                let frames_until_end = (remaining_src / tempo_ratio).ceil() as usize;
                chunk_frames = chunk_frames.min(frames_until_end.max(1));
            }

            let next_pos = self.source_frame_pos + (chunk_frames as f64) * tempo_ratio;
            let in_lat = self.stretcher.input_latency() as i64;
            let out_lat = self.stretcher.output_latency() as f64;
            let target_in_frame = (next_pos + out_lat * tempo_ratio).round() as i64 + in_lat;
            let max_in = ((chunk_frames as f64) * 2.0)
                .ceil()
                .min(AudioStretcher::max_in_chunk_frames() as f64) as i64;
            let in_frames =
                (target_in_frame - self.stretcher_input_frame).clamp(0, max_in) as usize;
            let start_in_frame = self.stretcher_input_frame;
            self.stretcher_input_frame += in_frames as i64;

            let out_sr = self.output_sample_rate;
            if let Some(track) = self.track.as_ref() {
                self.stretcher
                    .process_chunk(in_frames, chunk_frames, |in_offset, ch| {
                        sample_decoded_track(
                            track,
                            out_sr,
                            out_ch,
                            (start_in_frame + in_offset as i64) as f64,
                            ch,
                        )
                    });
            }

            for local_frame in 0..chunk_frames {
                if let Some(loop_end) = loop_end_frame
                    && self.source_frame_pos >= (loop_end as f64) - POSITION_EPSILON
                {
                    break;
                }
                if let Some(end_frame) = total_out_frames
                    && self.source_frame_pos >= (end_frame as f64) - POSITION_EPSILON
                {
                    output[frame_idx * out_ch..full_len].fill(0.0);
                    self.stop_at_track_end(end_frame);
                    return;
                }
                let frame_gain = self.step_declick_gain(ramp_step);
                let cue_sample = self.step_click_voices();
                let base = frame_idx * out_ch;
                for ch_idx in 0..out_ch {
                    let track_sample = self.stretcher.output_sample(local_frame, ch_idx);
                    output[base + ch_idx] =
                        mix_sample(track_sample, cue_sample, self.mixer) * frame_gain;
                }
                self.source_frame_pos += tempo_ratio;
                frame_idx += 1;

                if self.fading_out && self.gain <= 0.0 {
                    self.finish_fade_out();
                    output[frame_idx * out_ch..full_len].fill(0.0);
                    return;
                }
            }
        }

        if self.loop_transition == LoopTransition::None {
            if let Some(loop_end) = self.active_loop_end_frame(total_out_frames)
                && self.source_frame_pos >= (loop_end as f64) - POSITION_EPSILON
            {
                let _ = self.handle_loop_boundary(loop_end);
                return;
            }
            if let Some(end_frame) = total_out_frames
                && self.source_frame_pos >= (end_frame as f64) - POSITION_EPSILON
            {
                self.stop_at_track_end(end_frame);
            }
        }
    }

    fn active_loop_end_frame(&self, total_out_frames: Option<i64>) -> Option<i64> {
        if !self.loop_enabled || self.loop_free_past_end {
            return None;
        }
        let bounds = self.loop_bounds?;
        let end_frame = ms_to_frame(
            i64::try_from(bounds.end_ms).unwrap_or(i64::MAX),
            self.output_sample_rate,
        );
        Some(total_out_frames.map_or(end_frame, |total| end_frame.min(total)))
    }

    /// Processes a loop wrap at `loop_end_frame` without heap allocation.
    /// Returns `true` to continue playback or `false` when Speed Ramp stops playback.
    fn handle_loop_boundary(&mut self, loop_end_frame: i64) -> bool {
        let Some(bounds) = self.loop_bounds else {
            return true;
        };
        let start_frame = ms_to_frame(
            i64::try_from(bounds.start_ms).unwrap_or(i64::MAX),
            self.output_sample_rate,
        );
        if loop_end_frame <= start_frame {
            self.stop_at_track_end(loop_end_frame);
            return false;
        }

        let (next_tempo, transition_mode, keep_playing) = if self.speed_ramp.is_enabled() {
            match self
                .speed_ramp
                .advance_repeat_boundary(self.loop_settings.repeat_mode)
            {
                RampBoundaryAction::ContinueAt {
                    tempo_ratio,
                    transition,
                } => (Some(tempo_ratio), transition, true),
                RampBoundaryAction::CompleteHold { tempo_ratio } => {
                    (Some(tempo_ratio), self.loop_settings.repeat_mode, true)
                }
                RampBoundaryAction::CompleteStop => (None, LoopRepeatMode::Seamless, false),
                RampBoundaryAction::RestartCycle {
                    tempo_ratio,
                    transition,
                } => (Some(tempo_ratio), transition, true),
            }
        } else {
            (None, self.loop_settings.repeat_mode, true)
        };

        if !keep_playing {
            self.stop_at_track_end(loop_end_frame);
            return false;
        }

        if let Some(tempo_ratio) = next_tempo {
            let mut dsp = self.stretcher.params();
            dsp.tempo_ratio = tempo_ratio;
            let applied = self.stretcher.set_params(dsp);
            debug_assert!(
                applied.is_ok(),
                "validated speed ramp tempo ratio failed: {applied:?}"
            );
            let _ = applied;
        }

        self.source_frame_pos = start_frame as f64;
        self.reset_dsp_and_voices();
        self.sync_next_click_idx();

        match transition_mode {
            LoopRepeatMode::Seamless => {
                self.loop_transition = LoopTransition::None;
                if !self.fading_out {
                    self.gain = 0.0;
                }
            }
            LoopRepeatMode::Gap => {
                let gap_frames = ((u128::from(self.loop_settings.gap_ms)
                    * u128::from(self.output_sample_rate))
                    / 1_000) as u64;
                self.loop_transition = if gap_frames > 0 {
                    LoopTransition::Gap {
                        remaining_frames: gap_frames,
                    }
                } else {
                    LoopTransition::None
                };
                if !self.fading_out {
                    self.gain = 0.0;
                }
            }
            LoopRepeatMode::CountIn => {
                let effective_tempo = self.stretcher.params().tempo_ratio;
                let effective_bpm = self.loop_bpm * effective_tempo;
                let beat_frames = (60.0 * f64::from(self.output_sample_rate)) / effective_bpm;
                let total_beats = self.loop_settings.count_in_beats;
                let total_frames = (f64::from(total_beats) * beat_frames).round().max(1.0) as u64;
                self.loop_transition = LoopTransition::CountIn {
                    elapsed_frames: 0,
                    total_frames,
                    beat_frames,
                    total_beats,
                    next_beat: 0,
                };
                if !self.fading_out {
                    self.gain = 1.0;
                }
            }
        }

        true
    }

    /// Renders active `Gap` or `CountIn` transition frames. Returns `true` when playback
    /// faded out and `render_interleaved` should return immediately.
    fn render_loop_transition(
        &mut self,
        output: &mut [f32],
        frame_idx: &mut usize,
        total_frames: usize,
        out_ch: usize,
        full_len: usize,
        ramp_step: f32,
    ) -> bool {
        match self.loop_transition {
            LoopTransition::None => false,
            LoopTransition::Gap {
                mut remaining_frames,
            } => {
                if self.fading_out {
                    self.finish_fade_out();
                    output[*frame_idx * out_ch..full_len].fill(0.0);
                    return true;
                }
                let to_render = ((total_frames - *frame_idx) as u64).min(remaining_frames) as usize;
                let start = *frame_idx * out_ch;
                let end = (*frame_idx + to_render) * out_ch;
                output[start..end].fill(0.0);
                *frame_idx += to_render;
                remaining_frames -= to_render as u64;
                if remaining_frames == 0 {
                    self.loop_transition = LoopTransition::None;
                    self.gain = 0.0;
                } else {
                    self.loop_transition = LoopTransition::Gap { remaining_frames };
                }
                false
            }
            LoopTransition::CountIn {
                mut elapsed_frames,
                total_frames: count_in_frames,
                beat_frames,
                total_beats,
                mut next_beat,
            } => {
                while *frame_idx < total_frames && elapsed_frames < count_in_frames {
                    if !self.fading_out {
                        while next_beat < total_beats {
                            let beat_start = (f64::from(next_beat) * beat_frames).round() as u64;
                            if elapsed_frames >= beat_start {
                                self.trigger_click_voice(next_beat == 0);
                                next_beat += 1;
                            } else {
                                break;
                            }
                        }
                    }

                    let frame_gain = self.step_declick_gain(ramp_step);
                    let cue_sample = self.step_active_click_voices();
                    let sample = mix_sample(0.0, cue_sample, self.mixer) * frame_gain;
                    let base = *frame_idx * out_ch;
                    for ch_idx in 0..out_ch {
                        output[base + ch_idx] = sample;
                    }
                    *frame_idx += 1;
                    elapsed_frames += 1;

                    if self.fading_out && self.gain <= 0.0 {
                        self.finish_fade_out();
                        output[*frame_idx * out_ch..full_len].fill(0.0);
                        return true;
                    }
                }

                if elapsed_frames >= count_in_frames {
                    self.loop_transition = LoopTransition::None;
                    self.stretcher.reset();
                    self.stretcher_primed = false;
                    self.stretcher_input_frame = 0;
                    self.sync_next_click_idx();
                    if !self.fading_out {
                        self.gain = 0.0;
                    }
                } else {
                    self.loop_transition = LoopTransition::CountIn {
                        elapsed_frames,
                        total_frames: count_in_frames,
                        beat_frames,
                        total_beats,
                        next_beat,
                    };
                }
                false
            }
        }
    }

    fn preprime_stretcher_if_ready(&mut self) {
        if !self.stretcher.is_bypass()
            && !self.stretcher_primed
            && self.track.is_some()
            && self.source_frame_pos >= -POSITION_EPSILON
            && self.loop_transition == LoopTransition::None
        {
            self.prime_stretcher_at_current_pos();
        }
    }

    fn prime_stretcher_at_current_pos(&mut self) {
        let target_pos = self.source_frame_pos.max(0.0);
        let tempo_ratio = self.stretcher.params().tempo_ratio;
        let out_sr = self.output_sample_rate;
        let out_ch = usize::from(self.output_channels);
        if let Some(track) = self.track.as_ref() {
            self.stretcher_input_frame =
                self.stretcher
                    .seek_prime_with(target_pos, tempo_ratio, |frame, ch| {
                        sample_decoded_track(track, out_sr, out_ch, frame as f64, ch)
                    });
        } else {
            self.stretcher.reset();
            self.stretcher_input_frame = 0;
        }
        self.stretcher_primed = true;
        self.stretcher_prime_count = self.stretcher_prime_count.wrapping_add(1);
    }

    fn step_declick_gain(&mut self, ramp_step: f32) -> f32 {
        if self.fading_out {
            self.gain = (self.gain - ramp_step).max(0.0);
            self.gain
        } else {
            let current = self.gain;
            self.gain = (self.gain + ramp_step).min(1.0);
            current
        }
    }

    fn reset_track_state(&mut self, track: Option<DecodedAudio>) {
        self.track = track;
        self.source_frame_pos = 0.0;
        self.is_playing = false;
        self.fading_out = false;
        self.playback_epoch = self.playback_epoch.wrapping_add(1);
        self.gain = 0.0;
        self.click_events.clear();
        self.next_click_idx = 0;
        self.loop_bounds = None;
        self.loop_enabled = false;
        self.loop_free_past_end = false;
        self.loop_bpm = DEFAULT_LOOP_COUNT_IN_BPM;
        self.speed_ramp.disarm();
        self.loop_transition = LoopTransition::None;
        self.reset_dsp_and_voices();
    }

    fn reset_dsp_and_voices(&mut self) {
        self.stretcher.reset();
        self.stretcher_primed = false;
        self.stretcher_input_frame = 0;
        self.active_click_voices = [None; MAX_CLICK_VOICES];
    }

    fn finish_fade_out(&mut self) {
        self.fading_out = false;
        self.loop_transition = LoopTransition::None;
        self.reset_dsp_and_voices();
    }

    fn stop_at_track_end(&mut self, end_frame: i64) {
        self.source_frame_pos = self.source_frame_pos.min(end_frame as f64);
        self.is_playing = false;
        self.fading_out = false;
        self.gain = 0.0;
        self.loop_transition = LoopTransition::None;
        self.reset_dsp_and_voices();
    }

    fn sync_next_click_idx(&mut self) {
        let threshold = self.source_frame_pos - POSITION_EPSILON;
        self.next_click_idx = self
            .click_events
            .partition_point(|&(_, start_frame, _)| start_frame < threshold);
    }

    fn trigger_click_voice(&mut self, accent: bool) {
        if let Some(slot) = self
            .active_click_voices
            .iter_mut()
            .find(|slot| slot.is_none())
        {
            *slot = Some((0, accent));
            return;
        }
        if let Some(oldest) = self
            .active_click_voices
            .iter_mut()
            .max_by_key(|slot| slot.map_or(0, |(idx, _)| idx))
        {
            *oldest = Some((0, accent));
        }
    }

    fn step_click_voices(&mut self) -> f32 {
        while let Some(&(_, start_frame, accent)) = self.click_events.get(self.next_click_idx) {
            if start_frame <= self.source_frame_pos + POSITION_EPSILON {
                self.trigger_click_voice(accent);
                self.next_click_idx += 1;
            } else {
                break;
            }
        }
        self.step_active_click_voices()
    }

    fn step_active_click_voices(&mut self) -> f32 {
        let mut sum = 0.0_f32;
        for slot in &mut self.active_click_voices {
            if let Some((idx, accent)) = slot {
                let pcm = if *accent {
                    &self.accent_pcm
                } else {
                    &self.regular_pcm
                };
                if let Some(&sample) = pcm.get(*idx) {
                    sum += sample;
                    *idx += 1;
                    if *idx >= pcm.len() {
                        *slot = None;
                    }
                } else {
                    *slot = None;
                }
            }
        }
        sum
    }

    fn total_track_output_frames(&self) -> Option<i64> {
        let track = self.track.as_ref()?;
        if track.sample_rate == 0 || track.channels == 0 {
            return Some(0);
        }
        let src_frames = track.samples.len() / usize::from(track.channels);
        let out_frames = (src_frames as u128 * u128::from(self.output_sample_rate))
            / u128::from(track.sample_rate);
        Some(i64::try_from(out_frames).unwrap_or(i64::MAX))
    }
}

fn sample_decoded_track(
    track: &DecodedAudio,
    output_sample_rate: u32,
    out_ch_total: usize,
    out_frame_pos: f64,
    out_ch_idx: usize,
) -> f32 {
    if out_frame_pos < 0.0 || track.sample_rate == 0 || track.channels == 0 {
        return 0.0;
    }
    let src_ch = usize::from(track.channels);
    let src_frames = track.samples.len() / src_ch;
    if src_frames == 0 {
        return 0.0;
    }
    let src_pos = out_frame_pos * (f64::from(track.sample_rate) / f64::from(output_sample_rate));
    if src_pos >= (src_frames as f64) {
        return 0.0;
    }
    let f0 = (src_pos.floor() as usize).min(src_frames - 1);
    let f1 = (f0 + 1).min(src_frames - 1);
    let frac = (src_pos - (f0 as f64)).clamp(0.0, 1.0) as f32;
    let s0 = read_channel_sample(&track.samples, src_ch, f0, out_ch_idx, out_ch_total);
    let s1 = read_channel_sample(&track.samples, src_ch, f1, out_ch_idx, out_ch_total);
    s0 + (s1 - s0) * frac
}

fn validate_output_format(sample_rate: u32, channels: u16) -> Result<(), AudioError> {
    if sample_rate == 0 {
        return Err(AudioError::InvalidInput(
            "output sample rate must be greater than zero",
        ));
    }
    if channels == 0 || channels > MAX_AUDIO_CHANNELS {
        return Err(AudioError::InvalidInput(
            "output channel count must be between 1 and 16",
        ));
    }
    Ok(())
}

fn ramp_frames_for_rate(sample_rate: u32) -> u32 {
    ((u64::from(sample_rate) * u64::from(DECLICK_RAMP_MS)) / 1_000).max(1) as u32
}

fn ms_to_frame(position_ms: i64, sample_rate: u32) -> i64 {
    let frames = (i128::from(position_ms) * i128::from(sample_rate)) / 1_000;
    i64::try_from(frames).unwrap_or(if frames < 0 { i64::MIN } else { i64::MAX })
}

fn read_channel_sample(
    samples: &[f32],
    src_ch: usize,
    frame_idx: usize,
    out_ch_idx: usize,
    out_ch_total: usize,
) -> f32 {
    let base = frame_idx * src_ch;
    if src_ch == 1 {
        return samples.get(base).copied().unwrap_or(0.0);
    }
    if out_ch_total == 1 {
        let sum: f32 = samples[base..base + src_ch].iter().copied().sum();
        return sum / (src_ch as f32);
    }
    if out_ch_idx >= src_ch {
        return 0.0;
    }
    samples.get(base + out_ch_idx).copied().unwrap_or(0.0)
}

/// Active OS audio output stream kept alive while `LiveAudioStream` stays in scope.
pub struct LiveAudioStream {
    _stream: Stream,
    device_name: String,
    sample_rate: u32,
    channels: u16,
}

impl LiveAudioStream {
    pub fn device_name(&self) -> &str {
        &self.device_name
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn channels(&self) -> u16 {
        self.channels
    }
}

/// Device format metadata returned after opening an output stream on the audio host thread.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioStreamInfo {
    pub device_name: String,
    pub sample_rate: u32,
    pub channels: u16,
}

/// Owned stream handle stored on the dedicated audio host thread.
pub struct OpenedAudioStream {
    pub info: AudioStreamInfo,
    _keep_alive: Box<dyn Any>,
}

impl OpenedAudioStream {
    pub fn new<T: 'static>(info: AudioStreamInfo, keep_alive: T) -> Self {
        Self {
            info,
            _keep_alive: Box::new(keep_alive),
        }
    }
}

type OutputChangedCallback = Arc<dyn Fn(Option<AudioStreamInfo>) + Send + Sync>;

type StreamOpener = Box<
    dyn FnMut(
            Option<&str>,
            Arc<Mutex<PlaybackRenderer>>,
            Arc<dyn Fn() + Send + Sync>,
        ) -> Result<OpenedAudioStream, AudioError>
        + Send,
>;

struct HostWorkerState {
    active_stream: Option<OpenedAudioStream>,
    active_stream_gen: u64,
    preferred_device: Option<String>,
    stream_invalidated: bool,
    on_output_changed: Option<OutputChangedCallback>,
}

enum StreamCommand {
    Open {
        device_name: Option<String>,
        renderer: Arc<Mutex<PlaybackRenderer>>,
        reply: mpsc::Sender<Result<AudioStreamInfo, AudioError>>,
    },
    EnsureOpen {
        renderer: Arc<Mutex<PlaybackRenderer>>,
        reply: mpsc::Sender<Result<AudioStreamInfo, AudioError>>,
    },
    HandleDefaultOutputChanged {
        renderer: Arc<Mutex<PlaybackRenderer>>,
        reply: mpsc::Sender<Result<Option<AudioStreamInfo>, AudioError>>,
    },
    ActiveStreamInfo {
        reply: mpsc::Sender<Option<AudioStreamInfo>>,
    },
    SetOutputChangedCallback {
        callback: OutputChangedCallback,
        reply: mpsc::Sender<()>,
    },
    StreamFailed {
        stream_gen: u64,
    },
    Close {
        reply: mpsc::Sender<()>,
    },
    Shutdown,
}

/// `Send + Sync` controller owning the OS audio stream on a dedicated thread so `!Send`
/// platform streams (`CoreAudio`, `WASAPI`) remain safely accessible from async IPC handlers.
pub struct AudioOutputHost {
    tx: Mutex<Option<mpsc::Sender<StreamCommand>>>,
    worker: Mutex<Option<thread::JoinHandle<()>>>,
}

impl AudioOutputHost {
    pub fn new() -> Result<Self, AudioError> {
        Self::with_stream_opener(|device_name, renderer, on_error| {
            let stream = open_output_stream_with_error_callback(device_name, renderer, on_error)?;
            let info = stream_info(&stream);
            Ok(OpenedAudioStream::new(info, stream))
        })
    }

    /// Creates an `AudioOutputHost` backed by a custom stream opener so stream lifecycle,
    /// preferred-device retention, default-output switches, and error invalidation can be
    /// tested deterministically without OS audio hardware.
    pub fn with_stream_opener<F>(opener: F) -> Result<Self, AudioError>
    where
        F: FnMut(
                Option<&str>,
                Arc<Mutex<PlaybackRenderer>>,
                Arc<dyn Fn() + Send + Sync>,
            ) -> Result<OpenedAudioStream, AudioError>
            + Send
            + 'static,
    {
        let (tx, rx) = mpsc::channel::<StreamCommand>();
        let worker_tx = tx.clone();
        let mut opener: StreamOpener = Box::new(opener);
        let worker = thread::Builder::new()
            .name("practice-bench-audio-host".to_string())
            .spawn(move || {
                let mut state = HostWorkerState {
                    active_stream: None,
                    active_stream_gen: 0,
                    preferred_device: None,
                    stream_invalidated: false,
                    on_output_changed: None,
                };
                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        StreamCommand::Open {
                            device_name,
                            renderer,
                            reply,
                        } => {
                            let res = open_and_store(
                                &mut state,
                                &mut opener,
                                &worker_tx,
                                device_name.as_deref(),
                                renderer,
                            );
                            if res.is_ok() {
                                state.preferred_device = device_name;
                            }
                            let _ = reply.send(res);
                        }
                        StreamCommand::EnsureOpen { renderer, reply } => {
                            let was_invalidated = state.stream_invalidated;
                            let res = match &state.active_stream {
                                Some(stream) => Ok(stream.info.clone()),
                                None => {
                                    let target = state.preferred_device.clone();
                                    open_and_store(
                                        &mut state,
                                        &mut opener,
                                        &worker_tx,
                                        target.as_deref(),
                                        renderer,
                                    )
                                }
                            };
                            if was_invalidated
                                && let Ok(info) = &res
                                && let Some(callback) = &state.on_output_changed
                            {
                                callback(Some(info.clone()));
                            }
                            let _ = reply.send(res);
                        }
                        StreamCommand::HandleDefaultOutputChanged { renderer, reply } => {
                            let action = decide_default_output_action(
                                state.preferred_device.as_deref(),
                                state.active_stream.is_some(),
                                state.stream_invalidated,
                            );
                            let res = match action {
                                DefaultOutputAction::ReopenDefault => match open_and_store(
                                    &mut state,
                                    &mut opener,
                                    &worker_tx,
                                    None,
                                    renderer,
                                ) {
                                    Ok(info) => Ok(Some(info)),
                                    Err(err) => {
                                        state.stream_invalidated = true;
                                        Err(err)
                                    }
                                },
                                DefaultOutputAction::KeepCurrent => {
                                    Ok(state.active_stream.as_ref().map(|s| s.info.clone()))
                                }
                            };
                            let _ = reply.send(res);
                        }
                        StreamCommand::ActiveStreamInfo { reply } => {
                            let _ =
                                reply.send(state.active_stream.as_ref().map(|s| s.info.clone()));
                        }
                        StreamCommand::SetOutputChangedCallback { callback, reply } => {
                            state.on_output_changed = Some(callback);
                            let _ = reply.send(());
                        }
                        StreamCommand::StreamFailed { stream_gen } => {
                            if state.active_stream_gen == stream_gen
                                && state.active_stream.is_some()
                            {
                                drop(state.active_stream.take());
                                state.stream_invalidated = true;
                                if let Some(callback) = &state.on_output_changed {
                                    callback(None);
                                }
                            }
                        }
                        StreamCommand::Close { reply } => {
                            drop(state.active_stream.take());
                            state.active_stream_gen = state.active_stream_gen.wrapping_add(1);
                            state.stream_invalidated = false;
                            let _ = reply.send(());
                        }
                        StreamCommand::Shutdown => {
                            drop(state.active_stream.take());
                            break;
                        }
                    }
                }
            })
            .map_err(|err| AudioError::Output(err.to_string()))?;

        Ok(Self {
            tx: Mutex::new(Some(tx)),
            worker: Mutex::new(Some(worker)),
        })
    }

    /// Registers a callback invoked when the active OS output stream fails asynchronously.
    pub fn set_on_output_changed(&self, callback: OutputChangedCallback) {
        if let Some(tx) = self.tx.lock().ok().and_then(|guard| guard.clone()) {
            let (reply_tx, reply_rx) = mpsc::channel();
            if tx
                .send(StreamCommand::SetOutputChangedCallback {
                    callback,
                    reply: reply_tx,
                })
                .is_ok()
            {
                let _ = reply_rx.recv();
            }
        }
    }

    pub fn open(
        &self,
        device_name: Option<String>,
        renderer: Arc<Mutex<PlaybackRenderer>>,
    ) -> Result<AudioStreamInfo, AudioError> {
        self.request(|reply| StreamCommand::Open {
            device_name,
            renderer,
            reply,
        })?
    }

    pub fn ensure_open(
        &self,
        renderer: Arc<Mutex<PlaybackRenderer>>,
    ) -> Result<AudioStreamInfo, AudioError> {
        self.request(|reply| StreamCommand::EnsureOpen { renderer, reply })?
    }

    /// Re-opens the stream on the new OS default output when following System Default,
    /// leaving explicitly pinned devices and idle closed hosts untouched.
    pub fn handle_default_output_changed(
        &self,
        renderer: Arc<Mutex<PlaybackRenderer>>,
    ) -> Result<Option<AudioStreamInfo>, AudioError> {
        self.request(|reply| StreamCommand::HandleDefaultOutputChanged { renderer, reply })?
    }

    pub fn active_stream_info(&self) -> Option<AudioStreamInfo> {
        self.request(|reply| StreamCommand::ActiveStreamInfo { reply })
            .ok()
            .flatten()
    }

    pub fn close(&self) {
        let tx = self.tx.lock().ok().and_then(|guard| guard.clone());
        if let Some(tx) = tx {
            let (reply_tx, reply_rx) = mpsc::channel();
            if tx.send(StreamCommand::Close { reply: reply_tx }).is_ok() {
                let _ = reply_rx.recv();
            }
        }
    }

    fn request<T>(
        &self,
        build: impl FnOnce(mpsc::Sender<T>) -> StreamCommand,
    ) -> Result<T, AudioError> {
        let tx =
            {
                let guard = self.tx.lock().map_err(|_| {
                    AudioError::Output("audio output host lock poisoned".to_string())
                })?;
                guard.as_ref().cloned().ok_or_else(|| {
                    AudioError::Output("audio output host is shut down".to_string())
                })?
            };
        let (reply_tx, reply_rx) = mpsc::channel();
        tx.send(build(reply_tx))
            .map_err(|_| AudioError::Output("audio output host thread stopped".to_string()))?;
        reply_rx
            .recv()
            .map_err(|_| AudioError::Output("audio output host stopped replying".to_string()))
    }
}

impl Drop for AudioOutputHost {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.tx.lock()
            && let Some(tx) = guard.take()
        {
            let _ = tx.send(StreamCommand::Shutdown);
        }
        if let Ok(mut guard) = self.worker.lock()
            && let Some(handle) = guard.take()
        {
            let _ = handle.join();
        }
    }
}

fn stream_info(stream: &LiveAudioStream) -> AudioStreamInfo {
    AudioStreamInfo {
        device_name: stream.device_name().to_string(),
        sample_rate: stream.sample_rate(),
        channels: stream.channels(),
    }
}

fn open_and_store(
    state: &mut HostWorkerState,
    opener: &mut StreamOpener,
    cmd_tx: &mpsc::Sender<StreamCommand>,
    device_name: Option<&str>,
    renderer: Arc<Mutex<PlaybackRenderer>>,
) -> Result<AudioStreamInfo, AudioError> {
    let switch_epoch = if state.active_stream.is_some() {
        let epoch = renderer
            .lock()
            .ok()
            .and_then(|mut guard| guard.begin_device_switch_fade_out());
        if epoch.is_some() {
            thread::sleep(Duration::from_millis(DECLICK_FADE_WAIT_MS));
        }
        epoch
    } else {
        None
    };

    drop(state.active_stream.take());
    let next_gen = state.active_stream_gen.wrapping_add(1);
    let tx_clone = cmd_tx.clone();
    let fired = Arc::new(AtomicBool::new(false));
    let on_error: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
        if !fired.swap(true, Ordering::AcqRel) {
            let _ = tx_clone.send(StreamCommand::StreamFailed {
                stream_gen: next_gen,
            });
        }
    });

    match opener(device_name, Arc::clone(&renderer), on_error) {
        Ok(stream) => {
            let info = stream.info.clone();
            state.active_stream_gen = next_gen;
            state.active_stream = Some(stream);
            state.stream_invalidated = false;
            if let Some(epoch) = switch_epoch
                && let Ok(mut guard) = renderer.lock()
            {
                guard.finish_device_switch(epoch);
            }
            Ok(info)
        }
        Err(err) => {
            state.active_stream_gen = next_gen;
            Err(err)
        }
    }
}

fn device_name(device: &Device) -> Option<String> {
    device
        .description()
        .ok()
        .map(|desc| desc.name().to_string())
}

fn device_id(device: &Device) -> Option<DeviceId> {
    device.id().ok()
}

/// Enumerates system audio output devices and marks the OS default endpoint.
pub fn list_output_devices() -> Result<Vec<AudioOutputDeviceInfo>, AudioError> {
    let host = cpal::default_host();
    let default_dev = host.default_output_device();
    let default_id = default_dev.as_ref().and_then(device_id);
    let default_name = default_dev.as_ref().and_then(device_name);
    let devices = host
        .output_devices()
        .map_err(|err| AudioError::Output(err.to_string()))?;

    let mut result = Vec::new();
    for device in devices {
        if let Some(name) = device_name(&device) {
            let is_default = match (&default_id, device_id(&device)) {
                (Some(expected), Some(actual)) => expected == &actual,
                _ => default_name.as_deref() == Some(name.as_str()),
            };
            result.push(AudioOutputDeviceInfo { name, is_default });
        }
    }
    Ok(result)
}

/// Opens and starts a live CPAL output stream synced to `renderer` via non-blocking `try_lock`.
pub fn open_output_stream(
    preferred_device: Option<&str>,
    renderer: Arc<Mutex<PlaybackRenderer>>,
) -> Result<LiveAudioStream, AudioError> {
    open_output_stream_with_error_callback(preferred_device, renderer, Arc::new(|| {}))
}

fn open_output_stream_with_error_callback(
    preferred_device: Option<&str>,
    renderer: Arc<Mutex<PlaybackRenderer>>,
    on_error: Arc<dyn Fn() + Send + Sync>,
) -> Result<LiveAudioStream, AudioError> {
    let host = cpal::default_host();
    let device = match preferred_device {
        Some(target_name) => host
            .output_devices()
            .map_err(|err| AudioError::Output(err.to_string()))?
            .find(|candidate| device_name(candidate).as_deref() == Some(target_name))
            .ok_or_else(|| {
                AudioError::Output(format!("audio output device not found: {target_name}"))
            })?,
        None => host.default_output_device().ok_or_else(|| {
            AudioError::Output("no default audio output device available".to_string())
        })?,
    };

    let selected_name = device_name(&device).unwrap_or_else(|| "Default Output".to_string());
    let config = device
        .default_output_config()
        .map_err(|err| AudioError::Output(err.to_string()))?;
    let sample_format = config.sample_format();
    if !matches!(
        sample_format,
        SampleFormat::F32
            | SampleFormat::I16
            | SampleFormat::I32
            | SampleFormat::U16
            | SampleFormat::F64
    ) {
        return Err(AudioError::Output(format!(
            "unsupported audio output sample format: {sample_format:?}"
        )));
    }
    let stream_config: StreamConfig = config.into();
    let sample_rate = stream_config.sample_rate;
    let channels = stream_config.channels;

    {
        let mut guard = renderer
            .lock()
            .map_err(|_| AudioError::Output("audio renderer lock poisoned".to_string()))?;
        guard.set_output_format(sample_rate, channels)?;
    }

    let stream = match sample_format {
        SampleFormat::F32 => {
            build_typed_stream::<f32>(&device, &stream_config, renderer, on_error)?
        }
        SampleFormat::I16 => {
            build_typed_stream::<i16>(&device, &stream_config, renderer, on_error)?
        }
        SampleFormat::I32 => {
            build_typed_stream::<i32>(&device, &stream_config, renderer, on_error)?
        }
        SampleFormat::U16 => {
            build_typed_stream::<u16>(&device, &stream_config, renderer, on_error)?
        }
        SampleFormat::F64 => {
            build_typed_stream::<f64>(&device, &stream_config, renderer, on_error)?
        }
        other => {
            return Err(AudioError::Output(format!(
                "unsupported audio output sample format: {other:?}"
            )));
        }
    };

    stream
        .play()
        .map_err(|err| AudioError::Output(err.to_string()))?;

    Ok(LiveAudioStream {
        _stream: stream,
        device_name: selected_name,
        sample_rate,
        channels,
    })
}

/// Returns `true` when a CPAL stream error means the active stream can no longer deliver
/// audio and must be invalidated. Transient or advisory notifications (`Xrun`,
/// `DeviceChanged`, `RealtimeDenied`) leave the stream running and must not tear it down.
pub fn is_fatal_stream_error(kind: cpal::ErrorKind) -> bool {
    !matches!(
        kind,
        cpal::ErrorKind::Xrun | cpal::ErrorKind::DeviceChanged | cpal::ErrorKind::RealtimeDenied
    )
}

fn build_typed_stream<T>(
    device: &Device,
    config: &StreamConfig,
    renderer: Arc<Mutex<PlaybackRenderer>>,
    on_error: Arc<dyn Fn() + Send + Sync>,
) -> Result<Stream, AudioError>
where
    T: SizedSample + FromSample<f32>,
{
    let ch = usize::from(config.channels.max(1));
    let chunk_samples = (4_096 / ch).max(1) * ch;
    let mut staging = vec![0.0_f32; chunk_samples];

    device
        .build_output_stream(
            *config,
            move |data: &mut [T], _| {
                if let Ok(mut guard) = renderer.try_lock() {
                    // Process frame-aligned chunks so the real-time callback never heap-allocates.
                    for out_chunk in data.chunks_mut(chunk_samples) {
                        let slice = &mut staging[..out_chunk.len()];
                        guard.render_interleaved(slice);
                        for (dst, &src) in out_chunk.iter_mut().zip(slice.iter()) {
                            *dst = T::from_sample(src);
                        }
                    }
                } else {
                    data.fill(T::EQUILIBRIUM);
                }
            },
            move |err| {
                if is_fatal_stream_error(err.kind()) {
                    on_error();
                }
            },
            None,
        )
        .map_err(|err| AudioError::Output(err.to_string()))
}
