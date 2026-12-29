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
const DSP_CROSSFADE_MS: u32 = 10;
const MAX_OFF_LOCK_CATCH_UP_FRAMES: f64 = 4_096.0;
const DECLICK_FADE_WAIT_MS: u64 = 12;
const MAX_CLICK_VOICES: usize = 8;
const POSITION_EPSILON: f64 = 1e-9;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DspCrossfadeDirection {
    ToDsp,
    ToBypass,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct DspCrossfade {
    direction: DspCrossfadeDirection,
    /// Step index in `0..=total_steps`: `0` = 100% bypass, `total_steps` = 100% DSP stretcher.
    mix_step: u32,
    total_steps: u32,
    /// Source-frame cursor for whichever branch is currently fading out:
    /// - `ToDsp`: tracks the fading-out bypass cursor (advancing at `1.0` per output frame).
    /// - `ToBypass`: tracks the fading-out stretcher cursor (advancing at the stretcher's
    ///   previous `tempo_ratio` per output frame).
    fading_branch_frame_pos: f64,
}

/// Snapshot captured under a brief renderer lock so stretcher priming can run off-lock.
#[derive(Debug, Clone)]
pub(crate) struct DspPrimeRequest {
    track: Arc<DecodedAudio>,
    pub(crate) output_sample_rate: u32,
    pub(crate) output_channels: u16,
    target_frame_pos: f64,
    dsp_state_epoch: u64,
    params: PlaybackDspParams,
}

/// Result of preparing a live DSP transition under a brief renderer lock.
#[derive(Debug)]
pub(crate) enum DspTransitionPlan {
    Applied,
    NeedsOffLockPrime(DspPrimeRequest),
}

/// Result of committing an off-lock primed stretcher back into `PlaybackRenderer`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum DspCommitResult {
    Committed,
    CatchUp { live_pos: f64 },
    Stale,
}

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
    track: Option<Arc<DecodedAudio>>,
    output_sample_rate: u32,
    output_channels: u16,
    is_playing: bool,
    fading_out: bool,
    playback_epoch: u64,
    dsp_state_epoch: u64,
    gain: f32,
    source_frame_pos: f64,
    stretcher_input_frame: i64,
    stretcher_primed: bool,
    stretcher_prime_count: u64,
    dsp_params: PlaybackDspParams,
    dsp_crossfade: Option<DspCrossfade>,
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
            dsp_state_epoch: 0,
            gain: 0.0,
            source_frame_pos: 0.0,
            stretcher_input_frame: 0,
            stretcher_primed: false,
            stretcher_prime_count: 0,
            dsp_params: PlaybackDspParams::default(),
            dsp_crossfade: None,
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
        self.reset_track_state(Some(Arc::new(track)));
    }

    pub fn unload_track(&mut self) {
        self.reset_track_state(None);
    }

    pub fn playback_dsp(&self) -> PlaybackDspParams {
        self.dsp_params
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

        let (resolved_bounds, resolved_config, dsp) =
            self.resolve_speed_ramp_arm(config, auto_bounds)?;
        self.set_playback_dsp(dsp)?;
        self.arm_speed_ramp_state(resolved_bounds, resolved_config);
        Ok(())
    }

    pub(crate) fn resolve_speed_ramp_arm(
        &self,
        config: Option<SpeedRampConfig>,
        auto_bounds: Option<LoopBounds>,
    ) -> Result<(LoopBounds, SpeedRampConfig, PlaybackDspParams), AudioError> {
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
        let mut dsp = self.dsp_params;
        dsp.tempo_ratio = resolved_config.start_ratio;
        Ok((resolved_bounds, resolved_config, dsp))
    }

    pub(crate) fn is_at_or_past_ms(&self, target_ms: u64) -> bool {
        let target_frame = ms_to_frame(
            i64::try_from(target_ms).unwrap_or(i64::MAX),
            self.output_sample_rate,
        );
        self.source_frame_pos >= (target_frame as f64) - POSITION_EPSILON
    }

    pub(crate) fn arm_speed_ramp_state(&mut self, bounds: LoopBounds, config: SpeedRampConfig) {
        self.loop_bounds = Some(bounds);
        self.loop_enabled = true;
        self.loop_free_past_end = false;
        self.speed_ramp.arm(config);
        self.loop_transition = LoopTransition::None;
        if self.is_at_or_past_ms(bounds.end_ms) {
            self.seek_ms(i64::try_from(bounds.start_ms).unwrap_or(i64::MAX));
        }
    }

    /// Updates tempo/pitch DSP parameters live with click-free raised-cosine crossfades across
    /// bypass boundaries and continuous STFT updates for live DSP-to-DSP changes.
    pub fn set_playback_dsp(&mut self, params: PlaybackDspParams) -> Result<(), AudioError> {
        params.validate()?;
        if params == self.dsp_params {
            return Ok(());
        }
        let was_bypass = self.dsp_params.is_bypass();
        let now_bypass = params.is_bypass();
        self.dsp_params = params;
        self.dsp_state_epoch = self.dsp_state_epoch.wrapping_add(1);

        if !self.is_track_actively_rendering() {
            self.dsp_crossfade = None;
            self.stretcher.set_params(params)?;
            if was_bypass != now_bypass {
                self.stretcher.reset();
                self.stretcher_primed = false;
                self.stretcher_input_frame = 0;
                if self.is_playing && !now_bypass {
                    self.preprime_stretcher_if_ready();
                }
            }
            return Ok(());
        }

        match (was_bypass, now_bypass) {
            (true, false) => {
                // Entering DSP from bypass while track audio is actively playing.
                self.stretcher.set_params(params)?;
                if let Some(cf) = self.dsp_crossfade {
                    // Reverse an in-flight DSP -> Bypass crossfade back to DSP seamlessly.
                    let bypass_pos = self.source_frame_pos;
                    self.source_frame_pos = self.clamp_frame_pos(cf.fading_branch_frame_pos);
                    if cf.mix_step >= cf.total_steps {
                        self.dsp_crossfade = None;
                    } else {
                        self.dsp_crossfade = Some(DspCrossfade {
                            direction: DspCrossfadeDirection::ToDsp,
                            mix_step: cf.mix_step,
                            total_steps: cf.total_steps,
                            fading_branch_frame_pos: bypass_pos,
                        });
                    }
                } else {
                    // Direct caller path (unit tests, paused transitions, or bounded fallback);
                    // live PlaybackSession callers prime off-lock via prepare/commit instead.
                    self.source_frame_pos = self.source_frame_pos.max(0.0);
                    self.stretcher.reset();
                    self.stretcher_primed = false;
                    self.stretcher_input_frame = 0;
                    self.prime_stretcher_at_current_pos();
                    let total_steps = crossfade_frames_for_rate(self.output_sample_rate);
                    self.dsp_crossfade = Some(DspCrossfade {
                        direction: DspCrossfadeDirection::ToDsp,
                        mix_step: 0,
                        total_steps,
                        fading_branch_frame_pos: self.source_frame_pos,
                    });
                }
            }
            (false, true) => {
                // Returning from DSP to bypass while track audio is actively playing.
                // Keep the stretcher running at its previous parameters until the crossfade tail ends.
                if let Some(cf) = self.dsp_crossfade {
                    // Reverse an in-flight Bypass -> DSP crossfade back to bypass seamlessly.
                    let stretcher_pos = self.source_frame_pos;
                    self.source_frame_pos = self.clamp_frame_pos(cf.fading_branch_frame_pos);
                    if cf.mix_step == 0 {
                        self.finish_dsp_to_bypass_crossfade();
                    } else {
                        self.dsp_crossfade = Some(DspCrossfade {
                            direction: DspCrossfadeDirection::ToBypass,
                            mix_step: cf.mix_step,
                            total_steps: cf.total_steps,
                            fading_branch_frame_pos: stretcher_pos,
                        });
                    }
                } else if self.stretcher_primed {
                    let total_steps = crossfade_frames_for_rate(self.output_sample_rate);
                    self.dsp_crossfade = Some(DspCrossfade {
                        direction: DspCrossfadeDirection::ToBypass,
                        mix_step: total_steps,
                        total_steps,
                        fading_branch_frame_pos: self.source_frame_pos,
                    });
                } else {
                    self.finish_dsp_to_bypass_crossfade();
                }
            }
            (false, false) => {
                // Live DSP -> DSP parameter change: update STFT transpose/tempo in place without reset.
                self.stretcher.set_params(params)?;
            }
            (true, true) => {
                unreachable!("bypass has a single parameter state and params != self.dsp_params")
            }
        }
        Ok(())
    }

    /// Applies any non-priming DSP transition immediately under a brief lock, or returns a
    /// `DspPrimeRequest` so `PlaybackSession` can prime a staging stretcher without holding the
    /// renderer mutex across live audio callbacks.
    pub(crate) fn prepare_live_dsp_transition(
        &mut self,
        params: PlaybackDspParams,
    ) -> Result<DspTransitionPlan, AudioError> {
        params.validate()?;
        if params == self.dsp_params {
            return Ok(DspTransitionPlan::Applied);
        }
        let needs_off_lock_prime = self.dsp_params.is_bypass()
            && !params.is_bypass()
            && self.dsp_crossfade.is_none()
            && self.source_frame_pos >= -POSITION_EPSILON
            && self.loop_transition == LoopTransition::None
            && (self.is_playing || (self.fading_out && self.gain > 0.0));
        if needs_off_lock_prime && let Some(track) = self.track.as_ref() {
            return Ok(DspTransitionPlan::NeedsOffLockPrime(DspPrimeRequest {
                track: Arc::clone(track),
                output_sample_rate: self.output_sample_rate,
                output_channels: self.output_channels,
                target_frame_pos: self.source_frame_pos.max(0.0),
                dsp_state_epoch: self.dsp_state_epoch,
                params,
            }));
        }
        self.set_playback_dsp(params)?;
        Ok(DspTransitionPlan::Applied)
    }

    /// Swaps an off-lock primed staging stretcher into the renderer and arms the Bypass -> DSP
    /// raised-cosine crossfade when the captured state epoch and playhead still match.
    pub(crate) fn commit_primed_dsp_transition(
        &mut self,
        req: &DspPrimeRequest,
        staging: &mut AudioStretcher,
        primed_pos: f64,
        feed_cursor: i64,
    ) -> DspCommitResult {
        if self.dsp_state_epoch != req.dsp_state_epoch
            || !self.dsp_params.is_bypass()
            || self.dsp_crossfade.is_some()
            || self.track.is_none()
            || self.source_frame_pos < -POSITION_EPSILON
            || self.loop_transition != LoopTransition::None
            || !(self.is_playing || (self.fading_out && self.gain > 0.0))
            || self.output_sample_rate != req.output_sample_rate
            || self.output_channels != req.output_channels
        {
            return DspCommitResult::Stale;
        }

        let live_pos = self.source_frame_pos.max(0.0);
        let delta = live_pos - primed_pos;
        if !(-1.0..=MAX_OFF_LOCK_CATCH_UP_FRAMES).contains(&delta) {
            return DspCommitResult::Stale;
        }
        if delta > 1.0 {
            return DspCommitResult::CatchUp { live_pos };
        }

        std::mem::swap(&mut self.stretcher, staging);
        self.dsp_params = req.params;
        self.dsp_state_epoch = self.dsp_state_epoch.wrapping_add(1);
        self.source_frame_pos = live_pos;
        self.stretcher_input_frame = feed_cursor;
        self.stretcher_primed = true;
        self.stretcher_prime_count = self.stretcher_prime_count.wrapping_add(1);
        if self.gain > 0.0 {
            let total_steps = crossfade_frames_for_rate(self.output_sample_rate);
            self.dsp_crossfade = Some(DspCrossfade {
                direction: DspCrossfadeDirection::ToDsp,
                mix_step: 0,
                total_steps,
                fading_branch_frame_pos: live_pos,
            });
        } else {
            self.dsp_crossfade = None;
        }
        DspCommitResult::Committed
    }

    pub fn set_playing(&mut self, playing: bool) {
        self.playback_epoch = self.playback_epoch.wrapping_add(1);
        self.dsp_state_epoch = self.dsp_state_epoch.wrapping_add(1);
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
        self.dsp_state_epoch = self.dsp_state_epoch.wrapping_add(1);
        self.is_playing = false;
        self.fading_out = self.gain > 0.0;
        Some(self.playback_epoch)
    }

    /// Resumes playback after a device switch only if no state transition superseded `epoch`.
    pub fn finish_device_switch(&mut self, epoch: u64) {
        if self.playback_epoch == epoch && self.track.is_some() {
            self.dsp_state_epoch = self.dsp_state_epoch.wrapping_add(1);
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

            if self.dsp_crossfade.is_some() {
                let finished = self.render_dsp_crossfade_chunk(
                    output,
                    &mut frame_idx,
                    total_frames,
                    out_ch,
                    full_len,
                    ramp_step,
                    loop_end_frame,
                    total_out_frames,
                );
                if finished {
                    return;
                }
                continue;
            }

            let tempo_ratio = self.dsp_params.tempo_ratio;
            let bypass = self.dsp_params.is_bypass();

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

            let chunk_frames = self.bounded_dsp_chunk_frames(
                total_frames - frame_idx,
                tempo_ratio,
                loop_end_frame,
                total_out_frames,
            );
            self.process_stretcher_chunk(self.source_frame_pos, tempo_ratio, chunk_frames, out_ch);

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
            let mut dsp = self.dsp_params;
            dsp.tempo_ratio = tempo_ratio;
            self.dsp_params = dsp;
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
                let effective_tempo = self.dsp_params.tempo_ratio;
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

    /// Renders one bounded chunk of an active bypass <-> DSP raised-cosine crossfade without
    /// heap allocation. Returns `true` when playback stopped or finished fading out.
    #[allow(clippy::too_many_arguments)]
    fn render_dsp_crossfade_chunk(
        &mut self,
        output: &mut [f32],
        frame_idx: &mut usize,
        total_frames: usize,
        out_ch: usize,
        full_len: usize,
        ramp_step: f32,
        loop_end_frame: Option<i64>,
        total_out_frames: Option<i64>,
    ) -> bool {
        let Some(mut cf) = self.dsp_crossfade else {
            return false;
        };
        if self.track.is_none() || self.source_frame_pos < -POSITION_EPSILON {
            if cf.direction == DspCrossfadeDirection::ToBypass {
                self.finish_dsp_to_bypass_crossfade();
            } else {
                self.dsp_crossfade = None;
            }
            return false;
        }
        if self.source_frame_pos < 0.0 {
            self.source_frame_pos = 0.0;
        }
        if !self.stretcher_primed {
            if cf.direction == DspCrossfadeDirection::ToBypass {
                self.finish_dsp_to_bypass_crossfade();
                return false;
            }
            self.prime_stretcher_at_current_pos();
        }

        let remaining_cf_frames = match cf.direction {
            DspCrossfadeDirection::ToDsp => (cf.total_steps.saturating_sub(cf.mix_step)) as usize,
            DspCrossfadeDirection::ToBypass => cf.mix_step as usize,
        };
        if remaining_cf_frames == 0 {
            if cf.direction == DspCrossfadeDirection::ToBypass {
                self.finish_dsp_to_bypass_crossfade();
            } else {
                self.dsp_crossfade = None;
            }
            return false;
        }

        let tempo_ratio = self.dsp_params.tempo_ratio;
        let stretcher_tempo_ratio = self.stretcher.params().tempo_ratio;
        let chunk_frames = self
            .bounded_dsp_chunk_frames(
                total_frames - *frame_idx,
                tempo_ratio,
                loop_end_frame,
                total_out_frames,
            )
            .min(remaining_cf_frames);

        let stretcher_start_pos = match cf.direction {
            DspCrossfadeDirection::ToDsp => self.source_frame_pos,
            DspCrossfadeDirection::ToBypass => cf.fading_branch_frame_pos,
        };
        self.process_stretcher_chunk(
            stretcher_start_pos,
            stretcher_tempo_ratio,
            chunk_frames,
            out_ch,
        );
        let out_sr = self.output_sample_rate;

        let inv_total_steps = 1.0 / (cf.total_steps.max(1) as f32);
        for local_frame in 0..chunk_frames {
            if let Some(loop_end) = loop_end_frame
                && self.source_frame_pos >= (loop_end as f64) - POSITION_EPSILON
            {
                break;
            }
            if let Some(end_frame) = total_out_frames
                && self.source_frame_pos >= (end_frame as f64) - POSITION_EPSILON
            {
                output[*frame_idx * out_ch..full_len].fill(0.0);
                self.stop_at_track_end(end_frame);
                return true;
            }

            let dsp_weight = raised_cosine((cf.mix_step as f32) * inv_total_steps);
            let bypass_weight = 1.0 - dsp_weight;
            let frame_gain = self.step_declick_gain(ramp_step);
            let cue_sample = self.step_click_voices();
            let bypass_pos = match cf.direction {
                DspCrossfadeDirection::ToDsp => cf.fading_branch_frame_pos,
                DspCrossfadeDirection::ToBypass => self.source_frame_pos,
            };
            let base = *frame_idx * out_ch;
            for ch_idx in 0..out_ch {
                let bypass_sample = self.track.as_ref().map_or(0.0, |track| {
                    sample_decoded_track(track, out_sr, out_ch, bypass_pos.max(0.0), ch_idx)
                });
                let dsp_sample = self.stretcher.output_sample(local_frame, ch_idx);
                let track_sample = bypass_sample * bypass_weight + dsp_sample * dsp_weight;
                output[base + ch_idx] =
                    mix_sample(track_sample, cue_sample, self.mixer) * frame_gain;
            }

            self.source_frame_pos += tempo_ratio;
            match cf.direction {
                DspCrossfadeDirection::ToDsp => {
                    cf.fading_branch_frame_pos += 1.0;
                    cf.mix_step = (cf.mix_step + 1).min(cf.total_steps);
                }
                DspCrossfadeDirection::ToBypass => {
                    cf.fading_branch_frame_pos += stretcher_tempo_ratio;
                    cf.mix_step = cf.mix_step.saturating_sub(1);
                }
            }
            *frame_idx += 1;

            if self.fading_out && self.gain <= 0.0 {
                self.finish_fade_out();
                output[*frame_idx * out_ch..full_len].fill(0.0);
                return true;
            }
        }

        match cf.direction {
            DspCrossfadeDirection::ToDsp if cf.mix_step >= cf.total_steps => {
                self.dsp_crossfade = None;
            }
            DspCrossfadeDirection::ToBypass if cf.mix_step == 0 => {
                self.finish_dsp_to_bypass_crossfade();
            }
            _ => {
                self.dsp_crossfade = Some(cf);
            }
        }
        false
    }

    fn is_track_actively_rendering(&self) -> bool {
        (self.is_playing || self.fading_out)
            && self.gain > 0.0
            && self.track.is_some()
            && self.source_frame_pos >= -POSITION_EPSILON
            && self.loop_transition == LoopTransition::None
    }

    fn clamp_frame_pos(&self, pos: f64) -> f64 {
        let clamped = pos.max(0.0);
        match self.total_track_output_frames() {
            Some(end_frame) => clamped.min(end_frame as f64),
            None => clamped,
        }
    }

    fn finish_dsp_to_bypass_crossfade(&mut self) {
        self.dsp_crossfade = None;
        let _ = self.stretcher.set_params(self.dsp_params);
        self.stretcher.reset();
        self.stretcher_primed = false;
        self.stretcher_input_frame = 0;
    }

    fn bounded_dsp_chunk_frames(
        &self,
        remaining_out: usize,
        tempo_ratio: f64,
        loop_end_frame: Option<i64>,
        total_out_frames: Option<i64>,
    ) -> usize {
        let mut chunk_frames = remaining_out.min(AudioStretcher::max_out_chunk_frames());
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
        chunk_frames
    }

    fn process_stretcher_chunk(
        &mut self,
        start_pos: f64,
        tempo_ratio: f64,
        chunk_frames: usize,
        out_ch: usize,
    ) {
        let next_pos = start_pos + (chunk_frames as f64) * tempo_ratio;
        let in_lat = self.stretcher.input_latency() as i64;
        let out_lat = self.stretcher.output_latency() as f64;
        let target_in_frame = (next_pos + out_lat * tempo_ratio).round() as i64 + in_lat;
        let max_in = ((chunk_frames as f64) * 2.0)
            .ceil()
            .min(AudioStretcher::max_in_chunk_frames() as f64) as i64;
        let in_frames = (target_in_frame - self.stretcher_input_frame).clamp(0, max_in) as usize;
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
    }

    fn preprime_stretcher_if_ready(&mut self) {
        if !self.dsp_params.is_bypass()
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

    fn reset_track_state(&mut self, track: Option<Arc<DecodedAudio>>) {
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
        self.dsp_state_epoch = self.dsp_state_epoch.wrapping_add(1);
        self.dsp_crossfade = None;
        let _ = self.stretcher.set_params(self.dsp_params);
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

fn crossfade_frames_for_rate(sample_rate: u32) -> u32 {
    ((u64::from(sample_rate) * u64::from(DSP_CROSSFADE_MS)) / 1_000).max(1) as u32
}

#[inline]
fn raised_cosine(t: f32) -> f32 {
    0.5 - 0.5 * (std::f32::consts::PI * t.clamp(0.0, 1.0)).cos()
}

/// Primes a staging `AudioStretcher` completely off-lock using a `DspPrimeRequest` snapshot.
pub(crate) fn prime_stretcher_for_request(
    stretcher: &mut AudioStretcher,
    req: &DspPrimeRequest,
) -> Result<(f64, i64), AudioError> {
    stretcher.reconfigure(req.output_sample_rate, req.output_channels)?;
    stretcher.set_params(req.params)?;
    let target_pos = req.target_frame_pos.max(0.0);
    let out_sr = req.output_sample_rate;
    let out_ch = usize::from(req.output_channels);
    let feed_cursor = stretcher.seek_prime_with(target_pos, req.params.tempo_ratio, |frame, ch| {
        sample_decoded_track(&req.track, out_sr, out_ch, frame as f64, ch)
    });
    Ok((target_pos, feed_cursor))
}

/// Advances an off-lock primed staging `AudioStretcher` forward to `live_pos` when live playback
/// progressed by one or more callbacks during priming.
pub(crate) fn catch_up_primed_stretcher(
    stretcher: &mut AudioStretcher,
    req: &DspPrimeRequest,
    primed_pos: &mut f64,
    feed_cursor: &mut i64,
    live_pos: f64,
) {
    let tempo_ratio = req.params.tempo_ratio;
    let delta_src = (live_pos - *primed_pos).max(0.0);
    let mut remaining_out = (delta_src / tempo_ratio).round() as usize;
    let in_lat = stretcher.input_latency() as i64;
    let out_lat = stretcher.output_latency() as f64;
    let out_sr = req.output_sample_rate;
    let out_ch = usize::from(req.output_channels);

    while remaining_out > 0 {
        let chunk = remaining_out.min(AudioStretcher::max_out_chunk_frames());
        let next_pos = *primed_pos + (chunk as f64) * tempo_ratio;
        let target_in = (next_pos + out_lat * tempo_ratio).round() as i64 + in_lat;
        let max_in = ((chunk as f64) * 2.0)
            .ceil()
            .min(AudioStretcher::max_in_chunk_frames() as f64) as i64;
        let in_frames = (target_in - *feed_cursor).clamp(0, max_in) as usize;
        let start_in = *feed_cursor;
        *feed_cursor += in_frames as i64;

        stretcher.process_chunk(in_frames, chunk, |in_offset, ch| {
            sample_decoded_track(
                &req.track,
                out_sr,
                out_ch,
                (start_in + in_offset as i64) as f64,
                ch,
            )
        });
        *primed_pos = next_pos;
        remaining_out -= chunk;
    }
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

#[cfg(test)]
mod tests {
    use std::f32::consts::TAU;

    use super::*;

    fn stereo_sine_track(sr: u32, seconds: usize, freq_hz: f32, amp: f32) -> DecodedAudio {
        let frames = sr as usize * seconds;
        let mut samples = Vec::with_capacity(frames * 2);
        for frame in 0..frames {
            let t = frame as f32 / sr as f32;
            samples.push(amp * (TAU * freq_hz * t).sin());
            samples.push(amp * (TAU * freq_hz * t + 0.7).sin());
        }
        DecodedAudio {
            sample_rate: sr,
            channels: 2,
            duration_ms: (seconds as u64) * 1_000,
            samples,
        }
    }

    fn stereo_multi_harmonic_track(sr: u32, seconds: usize) -> DecodedAudio {
        let frames = sr as usize * seconds;
        let mut samples = Vec::with_capacity(frames * 2);
        for frame in 0..frames {
            let t = frame as f32 / sr as f32;
            let l = 0.45 * (TAU * 440.0 * t).sin()
                + 0.20 * (TAU * 880.0 * t + 0.4).sin()
                + 0.10 * (TAU * 1320.0 * t + 1.1).sin();
            let r = 0.45 * (TAU * 440.0 * t + 0.7).sin()
                + 0.20 * (TAU * 880.0 * t + 1.2).sin()
                + 0.10 * (TAU * 1320.0 * t + 2.0).sin();
            samples.push(l);
            samples.push(r);
        }
        DecodedAudio {
            sample_rate: sr,
            channels: 2,
            duration_ms: (seconds as u64) * 1_000,
            samples,
        }
    }

    fn max_stereo_sample_step(interleaved: &[f32]) -> f32 {
        let frames = interleaved.len() / 2;
        let mut max_delta = 0.0_f32;
        for frame in 1..frames {
            for ch in 0..2 {
                let delta = (interleaved[frame * 2 + ch] - interleaved[(frame - 1) * 2 + ch]).abs();
                max_delta = max_delta.max(delta);
            }
        }
        max_delta
    }

    fn rms(samples: &[f32]) -> f32 {
        if samples.is_empty() {
            return 0.0;
        }
        let sum_sq: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
        (sum_sq / samples.len() as f64).sqrt() as f32
    }

    fn estimate_channel_freq_hz(interleaved: &[f32], ch: usize, sr: u32) -> f32 {
        let channel: Vec<f32> = interleaved.iter().skip(ch).step_by(2).copied().collect();
        let crossings = channel
            .windows(2)
            .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
            .count();
        let secs = channel.len() as f32 / sr as f32;
        crossings as f32 / secs
    }

    fn assert_continuous_rms(
        interleaved: &[f32],
        sr: u32,
        min_5ms_rms: f32,
        min_20ms_rms: f32,
        label: &str,
    ) {
        let win_5ms = ((sr as usize * 5) / 1_000) * 2;
        for (idx, window) in interleaved.chunks_exact(win_5ms).enumerate() {
            let level = rms(window);
            assert!(
                level > min_5ms_rms,
                "{label}: dropout in 5 ms window {idx}, rms={level:.4} (expected > {min_5ms_rms})"
            );
        }
        let win_20ms = ((sr as usize * 20) / 1_000) * 2;
        for (idx, window) in interleaved.chunks_exact(win_20ms).enumerate() {
            let level = rms(window);
            assert!(
                level > min_20ms_rms,
                "{label}: dropout in 20 ms window {idx}, rms={level:.4} (expected > {min_20ms_rms})"
            );
        }
    }

    fn pitch_params(semitones: i32) -> PlaybackDspParams {
        PlaybackDspParams {
            tempo_ratio: 1.0,
            pitch_semitones: semitones,
            fine_tune_cents: 0,
        }
    }

    fn render_stitched_chunks(
        renderer: &mut PlaybackRenderer,
        prev_last_frame: [f32; 2],
        chunks: usize,
        chunk_frames: usize,
        label: &str,
    ) -> Vec<f32> {
        let mut stitched = Vec::with_capacity((1 + chunks * chunk_frames) * 2);
        stitched.extend_from_slice(&prev_last_frame);
        let mut buf = vec![0.0_f32; chunk_frames * 2];
        let mut prev_pos = renderer.position_ms();
        for _ in 0..chunks {
            renderer.render_interleaved(&mut buf);
            assert!(buf.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
            let next_pos = renderer.position_ms();
            assert!(next_pos > prev_pos, "{label}: playhead stalled");
            prev_pos = next_pos;
            stitched.extend_from_slice(&buf);
        }
        stitched
    }

    #[test]
    fn entering_dsp_from_bypass_crossfades_smoothly_without_pop_or_rt_prime() {
        let sr = 48_000_u32;
        let chunk_frames = 512_usize;

        for (label, track, check_pitch) in [
            ("sine440", stereo_sine_track(sr, 4, 440.0, 0.7), true),
            ("multiharm", stereo_multi_harmonic_track(sr, 4), false),
        ] {
            let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
            renderer.load_track(track);
            renderer.set_playing(true);

            let mut pre = vec![0.0_f32; chunk_frames * 2];
            for _ in 0..8 {
                renderer.render_interleaved(&mut pre);
            }
            let steady_step = max_stereo_sample_step(&pre);
            let pos_before = renderer.position_ms();
            assert_eq!(renderer.stretcher_prime_count(), 0);

            renderer
                .set_playback_dsp(pitch_params(1))
                .expect("enter +1 st");
            assert_eq!(renderer.stretcher_prime_count(), 1);

            let post_chunks = 20_usize;
            let stitched = render_stitched_chunks(
                &mut renderer,
                [pre[pre.len() - 2], pre[pre.len() - 1]],
                post_chunks,
                chunk_frames,
                label,
            );
            assert_eq!(renderer.stretcher_prime_count(), 1);

            let max_step = max_stereo_sample_step(&stitched);
            assert!(
                max_step <= steady_step * 1.5,
                "{label}: 0 -> +1 st step pop: max_step={max_step:.5}, steady={steady_step:.5}"
            );
            assert_continuous_rms(&stitched[2..], sr, 0.15, 0.20, label);

            let expected_ms =
                pos_before + (((post_chunks * chunk_frames) as i64 * 1_000) / i64::from(sr));
            assert!((renderer.position_ms() - expected_ms).abs() <= 2);

            if check_pitch {
                let expected_hz = 440.0 * 2.0_f32.powf(1.0 / 12.0);
                let tail = &stitched[2 + 4_800 * 2..];
                for ch in 0..2 {
                    let measured = estimate_channel_freq_hz(tail, ch, sr);
                    assert!(
                        (measured - expected_hz).abs() < 15.0,
                        "{label} ch {ch}: expected ~{expected_hz:.1} Hz, got {measured:.1} Hz"
                    );
                }
            }
        }
    }

    #[test]
    fn returning_to_bypass_from_dsp_crossfades_smoothly_without_pop_or_dropout() {
        let sr = 48_000_u32;
        let chunk_frames = 512_usize;

        for (label, track) in [
            ("sine440", stereo_sine_track(sr, 4, 440.0, 0.7)),
            ("multiharm", stereo_multi_harmonic_track(sr, 4)),
        ] {
            let source_samples = track.samples.clone();
            let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
            renderer.load_track(track);
            renderer.set_playback_dsp(pitch_params(1)).expect("set +1");
            renderer.set_playing(true);

            let mut pre = vec![0.0_f32; chunk_frames * 2];
            for _ in 0..10 {
                renderer.render_interleaved(&mut pre);
            }
            let steady_step = max_stereo_sample_step(&pre);
            let start_frame = 10 * chunk_frames;
            let pos_before = renderer.position_ms();

            renderer
                .set_playback_dsp(PlaybackDspParams::default())
                .expect("return to 0 st");
            assert_eq!(renderer.playback_dsp(), PlaybackDspParams::default());

            let post_chunks = 8_usize;
            let stitched = render_stitched_chunks(
                &mut renderer,
                [pre[pre.len() - 2], pre[pre.len() - 1]],
                post_chunks,
                chunk_frames,
                label,
            );
            let max_step = max_stereo_sample_step(&stitched);
            assert!(
                max_step <= steady_step * 1.5,
                "{label}: +1 -> 0 st step pop: max_step={max_step:.5}, steady={steady_step:.5}"
            );
            assert_continuous_rms(&stitched[2..], sr, 0.15, 0.20, label);

            let expected_ms =
                pos_before + (((post_chunks * chunk_frames) as i64 * 1_000) / i64::from(sr));
            assert!((renderer.position_ms() - expected_ms).abs() <= 2);

            let bypass_offset_frames = 512_usize;
            let rendered_bypass = &stitched[2 + bypass_offset_frames * 2..];
            let expected_start = (start_frame + bypass_offset_frames) * 2;
            let expected_bypass =
                &source_samples[expected_start..expected_start + rendered_bypass.len()];
            for (idx, (&actual, &expected)) in
                rendered_bypass.iter().zip(expected_bypass).enumerate()
            {
                assert!(
                    (actual - expected).abs() < 1e-6,
                    "{label}: post-crossfade sample {idx} diverged: actual={actual}, expected={expected}"
                );
            }
        }
    }

    #[test]
    fn live_dsp_semitone_steps_stay_continuous_without_pops() {
        let sr = 48_000_u32;
        let chunk_frames = 512_usize;
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(stereo_multi_harmonic_track(sr, 5));
        renderer.set_playback_dsp(pitch_params(1)).expect("set +1");
        renderer.set_playing(true);

        let mut warmup = vec![0.0_f32; chunk_frames * 2];
        for _ in 0..8 {
            renderer.render_interleaved(&mut warmup);
        }
        let steady_step = max_stereo_sample_step(&warmup);
        let initial_primes = renderer.stretcher_prime_count();
        let mut last_frame = [warmup[warmup.len() - 2], warmup[warmup.len() - 1]];

        for (label, next_semitones) in [("+1 -> +2 st", 2), ("+2 -> -1 st", -1)] {
            let pos_before = renderer.position_ms();
            renderer
                .set_playback_dsp(pitch_params(next_semitones))
                .expect("step semitones");
            assert_eq!(renderer.stretcher_prime_count(), initial_primes);

            let chunks = 12_usize;
            let stitched =
                render_stitched_chunks(&mut renderer, last_frame, chunks, chunk_frames, label);
            last_frame = [stitched[stitched.len() - 2], stitched[stitched.len() - 1]];

            let max_step = max_stereo_sample_step(&stitched);
            assert!(
                max_step <= steady_step * 1.6,
                "{label}: live DSP step pop: max_step={max_step:.5}, steady={steady_step:.5}"
            );
            assert_continuous_rms(&stitched[2..], sr, 0.08, 0.15, label);

            let expected_ms =
                pos_before + (((chunks * chunk_frames) as i64 * 1_000) / i64::from(sr));
            assert!((renderer.position_ms() - expected_ms).abs() <= 2);
        }
    }

    #[test]
    fn rapid_consecutive_semitone_steps_across_bypass_boundary_stay_smooth_and_track_playhead() {
        let sr = 48_000_u32;

        for chunk_frames in [256_usize, 512_usize] {
            let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
            renderer.load_track(stereo_sine_track(sr, 5, 440.0, 0.7));
            renderer.set_playing(true);

            let mut pre = vec![0.0_f32; chunk_frames * 2];
            for _ in 0..8 {
                renderer.render_interleaved(&mut pre);
            }
            let steady_step = max_stereo_sample_step(&pre);
            let pos_start = renderer.position_ms();

            // Zero-frame round-trip before rendering must leave audio continuous.
            renderer.set_playback_dsp(pitch_params(1)).expect("enter");
            renderer
                .set_playback_dsp(PlaybackDspParams::default())
                .expect("cancel");

            let sequence = [1, 2, 1, 0, -1, 0, 2, -1, 0, 3, 2, 0, -2, 1, 0];
            let mut stitched = Vec::with_capacity((1 + sequence.len() * chunk_frames) * 2);
            stitched.extend_from_slice(&pre[pre.len() - 2..]);
            let mut buf = vec![0.0_f32; chunk_frames * 2];
            let mut prev_pos = pos_start;
            for &semi in &sequence {
                renderer
                    .set_playback_dsp(pitch_params(semi))
                    .expect("rapid step");
                renderer.render_interleaved(&mut buf);
                assert!(buf.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
                let next_pos = renderer.position_ms();
                assert!(next_pos > prev_pos);
                prev_pos = next_pos;
                assert!(rms(&buf) > 0.12);
                stitched.extend_from_slice(&buf);
            }

            let max_step = max_stereo_sample_step(&stitched);
            assert!(
                max_step <= steady_step * 1.6,
                "chunk={chunk_frames}: rapid step pop: max_step={max_step:.5}, steady={steady_step:.5}"
            );
            let expected_ms =
                pos_start + (((sequence.len() * chunk_frames) as i64 * 1_000) / i64::from(sr));
            assert!((renderer.position_ms() - expected_ms).abs() <= 2);
        }
    }

    #[test]
    fn bypass_crossfade_preserves_active_metronome_click_voices_without_interruption() {
        let sr = 48_000_u32;
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(DecodedAudio {
            sample_rate: sr,
            channels: 2,
            duration_ms: 2_000,
            samples: vec![0.0_f32; sr as usize * 2 * 2],
        });
        renderer.set_mixer(MixerSettings {
            track_volume: 1.0,
            cue_volume: 1.0,
            track_muted: false,
            cue_muted: false,
        });
        renderer.set_scheduled_clicks(&[ScheduledClick {
            timestamp_ms: 20,
            accent: true,
        }]);
        renderer.set_playing(true);

        // Render past 5 ms declick ramp up to 22 ms so the accent click is actively sounding.
        let click_start_frame = (sr as usize * 20) / 1_000;
        let split_a = (sr as usize * 22) / 1_000;
        let mut part_a = vec![0.0_f32; split_a * 2];
        renderer.render_interleaved(&mut part_a);

        // Cross Bypass -> DSP while the click is mid-waveform.
        renderer
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 2,
                fine_tune_cents: 0,
            })
            .expect("enter dsp mid-click");
        let split_b = 256_usize;
        let mut part_b = vec![0.0_f32; split_b * 2];
        renderer.render_interleaved(&mut part_b);

        // Cross DSP -> Bypass while the click is still sounding.
        renderer
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("return bypass mid-click");
        let accent_pcm = synthesize_click(ClickSound::Woodblock, sr, true);
        let remaining_frames = accent_pcm.len() + 64;
        let mut part_c = vec![0.0_f32; remaining_frames * 2];
        renderer.render_interleaved(&mut part_c);

        let mut combined = Vec::with_capacity(part_a.len() + part_b.len() + part_c.len());
        combined.extend_from_slice(&part_a);
        combined.extend_from_slice(&part_b);
        combined.extend_from_slice(&part_c);

        for (offset, &expected) in accent_pcm.iter().enumerate() {
            let frame = click_start_frame + offset;
            for ch in 0..2 {
                let actual = combined[frame * 2 + ch];
                assert!(
                    (actual - expected).abs() < 1e-6,
                    "click frame {offset} ch {ch} disrupted during DSP crossfade: actual={actual}, expected={expected}"
                );
            }
        }
    }

    #[test]
    fn in_flight_dsp_to_bypass_crossfade_resets_cleanly_on_seek_and_pause() {
        let sr = 48_000_u32;
        let mut samples = stereo_sine_track(sr, 1, 440.0, 0.7).samples;
        samples.extend(vec![0.0_f32; sr as usize * 2]);
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(DecodedAudio {
            sample_rate: sr,
            channels: 2,
            duration_ms: 2_000,
            samples,
        });
        renderer
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 0.75,
                pitch_semitones: 3,
                fine_tune_cents: 0,
            })
            .expect("enter dsp");
        renderer.set_playing(true);

        let mut warmup = vec![0.0_f32; 4_800 * 2];
        renderer.render_interleaved(&mut warmup);
        assert!(rms(&warmup[warmup.len() - 480 * 2..]) > 0.2);

        // Start DSP -> Bypass crossfade, render half of it (240 frames = 5 ms), then seek to silence.
        renderer
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("start return to bypass");
        let mut mid_fade = vec![0.0_f32; 240 * 2];
        renderer.render_interleaved(&mut mid_fade);
        assert!(rms(&mid_fade) > 0.15);

        renderer.seek_ms(1_300);
        let mut after_seek = vec![1.0_f32; 2_048 * 2];
        renderer.render_interleaved(&mut after_seek);
        assert!(
            after_seek.iter().all(|&s| s == 0.0),
            "expected zero stale stretcher tail after seeking during DSP -> Bypass crossfade"
        );
        assert_eq!(renderer.playback_dsp(), PlaybackDspParams::default());

        // Start another DSP -> Bypass crossfade mid-flight, then pause and verify smooth fade to silence.
        renderer.seek_ms(100);
        renderer
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 1.0,
                pitch_semitones: 2,
                fine_tune_cents: 0,
            })
            .expect("re-enter dsp");
        renderer.render_interleaved(&mut warmup);
        let last_before_pause = [warmup[warmup.len() - 2], warmup[warmup.len() - 1]];

        renderer
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("start second return to bypass");
        renderer.set_playing(false);
        let mut fade_out = vec![0.0_f32; 512 * 2];
        renderer.render_interleaved(&mut fade_out);
        let mut stitched = Vec::with_capacity(fade_out.len() + 2);
        stitched.extend_from_slice(&last_before_pause);
        stitched.extend_from_slice(&fade_out);
        assert!(
            max_stereo_sample_step(&stitched) < 0.08,
            "pause during in-flight crossfade must fade smoothly without popping"
        );
        assert!(
            fade_out[240 * 2..].iter().all(|&s| s == 0.0),
            "pause fade-out should reach exact silence after 5 ms"
        );
    }

    #[test]
    fn off_lock_bypass_to_dsp_prime_commits_smoothly_across_concurrent_render_advancement() {
        let sr = 48_000_u32;
        let chunk_frames = 512_usize;
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(stereo_sine_track(sr, 4, 440.0, 0.7));
        renderer.set_playing(true);

        let mut pre = vec![0.0_f32; chunk_frames * 2];
        for _ in 0..8 {
            renderer.render_interleaved(&mut pre);
        }
        let steady_step = max_stereo_sample_step(&pre);

        // Step 1: capture off-lock prime request without mutating live bypass state yet.
        let plan = renderer
            .prepare_live_dsp_transition(pitch_params(1))
            .expect("prepare");
        let DspTransitionPlan::NeedsOffLockPrime(req) = plan else {
            panic!("expected NeedsOffLockPrime for live Bypass -> DSP");
        };
        assert_eq!(renderer.playback_dsp(), PlaybackDspParams::default());
        assert_eq!(renderer.stretcher_prime_count(), 0);

        // Step 2: prime staging stretcher off-lock while a concurrent RT callback advances playback.
        let mut staging = AudioStretcher::new(sr, 2).expect("staging");
        let (mut primed_pos, mut feed_cursor) =
            prime_stretcher_for_request(&mut staging, &req).expect("prime off-lock");

        let mut concurrent_cb = vec![0.0_f32; chunk_frames * 2];
        renderer.render_interleaved(&mut concurrent_cb);
        let pos_after_cb = renderer.position_ms();

        // Step 3: first commit sees playback advanced and asks for a short off-lock catch-up.
        let outcome =
            renderer.commit_primed_dsp_transition(&req, &mut staging, primed_pos, feed_cursor);
        let DspCommitResult::CatchUp { live_pos } = outcome else {
            panic!("expected CatchUp after concurrent callback, got {outcome:?}");
        };
        catch_up_primed_stretcher(
            &mut staging,
            &req,
            &mut primed_pos,
            &mut feed_cursor,
            live_pos,
        );

        // Step 4: second commit swaps the caught-up stretcher in and arms the crossfade.
        let committed =
            renderer.commit_primed_dsp_transition(&req, &mut staging, primed_pos, feed_cursor);
        assert_eq!(committed, DspCommitResult::Committed);
        assert_eq!(renderer.playback_dsp(), pitch_params(1));
        assert_eq!(renderer.stretcher_prime_count(), 1);

        let stitched = render_stitched_chunks(
            &mut renderer,
            [
                concurrent_cb[concurrent_cb.len() - 2],
                concurrent_cb[concurrent_cb.len() - 1],
            ],
            12,
            chunk_frames,
            "off-lock catch-up commit",
        );
        assert_eq!(renderer.stretcher_prime_count(), 1);
        assert!(max_stereo_sample_step(&stitched) <= steady_step * 1.5);
        assert_continuous_rms(&stitched[2..], sr, 0.15, 0.20, "off-lock catch-up commit");
        let expected_ms = pos_after_cb + (((12 * chunk_frames) as i64 * 1_000) / i64::from(sr));
        assert!((renderer.position_ms() - expected_ms).abs() <= 2);
    }

    #[test]
    fn off_lock_bypass_to_dsp_commit_rejects_stale_prime_after_concurrent_seek_or_pause() {
        let sr = 48_000_u32;
        let mut samples = stereo_sine_track(sr, 1, 440.0, 0.7).samples;
        samples.extend(vec![0.0_f32; sr as usize * 2]);
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(DecodedAudio {
            sample_rate: sr,
            channels: 2,
            duration_ms: 2_000,
            samples,
        });
        renderer.set_playing(true);

        let mut warmup = vec![0.0_f32; 4_800 * 2];
        renderer.render_interleaved(&mut warmup);
        assert!(
            rms(&warmup[warmup.len() - 480 * 2..]) > 0.2,
            "positive control: warmup audio before seek must be audible"
        );

        let DspTransitionPlan::NeedsOffLockPrime(req_seek) = renderer
            .prepare_live_dsp_transition(pitch_params(2))
            .expect("prepare before seek")
        else {
            panic!("expected NeedsOffLockPrime");
        };
        let mut staging = AudioStretcher::new(sr, 2).expect("staging");
        let (primed_pos, feed_cursor) =
            prime_stretcher_for_request(&mut staging, &req_seek).expect("prime");

        // Concurrent seek into silent tail invalidates the in-flight prime.
        renderer.seek_ms(1_300);
        let outcome =
            renderer.commit_primed_dsp_transition(&req_seek, &mut staging, primed_pos, feed_cursor);
        assert_eq!(outcome, DspCommitResult::Stale);
        assert_eq!(renderer.playback_dsp(), PlaybackDspParams::default());
        assert_eq!(renderer.stretcher_prime_count(), 0);
        let mut silent_check = vec![1.0_f32; 1_024 * 2];
        renderer.render_interleaved(&mut silent_check);
        assert!(silent_check.iter().all(|&s| s == 0.0));

        // Concurrent pause also invalidates an in-flight prime.
        renderer.seek_ms(100);
        renderer.render_interleaved(&mut warmup);
        let DspTransitionPlan::NeedsOffLockPrime(req_pause) = renderer
            .prepare_live_dsp_transition(pitch_params(2))
            .expect("prepare before pause")
        else {
            panic!("expected NeedsOffLockPrime");
        };
        let (primed_pos, feed_cursor) =
            prime_stretcher_for_request(&mut staging, &req_pause).expect("prime");
        renderer.set_playing(false);
        let outcome = renderer.commit_primed_dsp_transition(
            &req_pause,
            &mut staging,
            primed_pos,
            feed_cursor,
        );
        assert_eq!(outcome, DspCommitResult::Stale);
        assert_eq!(renderer.playback_dsp(), PlaybackDspParams::default());
        assert_eq!(renderer.stretcher_prime_count(), 0);
    }

    #[test]
    fn divergent_tempo_crossfade_reversals_stay_smooth_and_clamp_near_track_end() {
        let sr = 48_000_u32;
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(stereo_sine_track(sr, 2, 440.0, 0.7));
        renderer.set_playing(true);

        let mut warmup = vec![0.0_f32; 4_800 * 2];
        renderer.render_interleaved(&mut warmup);
        let steady_step = max_stereo_sample_step(&warmup);

        // Divergent-tempo mid-crossfade reversal: Bypass -> 0.75x +2 st -> 5 ms -> Bypass -> 3 ms -> 1.25x -1 st.
        renderer
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 0.75,
                pitch_semitones: 2,
                fine_tune_cents: 0,
            })
            .expect("enter 0.75x");
        let mut seg1 = vec![0.0_f32; 240 * 2];
        renderer.render_interleaved(&mut seg1);

        renderer
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("reverse to bypass");
        let mut seg2 = vec![0.0_f32; 144 * 2];
        renderer.render_interleaved(&mut seg2);

        renderer
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 1.25,
                pitch_semitones: -1,
                fine_tune_cents: 0,
            })
            .expect("reverse back to 1.25x");
        let mut seg3 = vec![0.0_f32; 1_024 * 2];
        renderer.render_interleaved(&mut seg3);

        let mut stitched = Vec::with_capacity(2 + seg1.len() + seg2.len() + seg3.len());
        stitched.extend_from_slice(&warmup[warmup.len() - 2..]);
        stitched.extend_from_slice(&seg1);
        stitched.extend_from_slice(&seg2);
        stitched.extend_from_slice(&seg3);
        assert!(stitched.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
        assert!(
            max_stereo_sample_step(&stitched) <= steady_step * 1.8,
            "divergent-tempo reversal produced discontinuity: max_step={:.5}",
            max_stereo_sample_step(&stitched)
        );

        // Reversing ToBypass -> ToDsp with tempo_ratio = 1.5 near track end must clamp playhead <= duration.
        renderer
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 1.5,
                pitch_semitones: 1,
                fine_tune_cents: 0,
            })
            .expect("set 1.5x");
        renderer.seek_ms(1_985);
        let mut approach = vec![0.0_f32; 240 * 2];
        renderer.render_interleaved(&mut approach);
        // Now near 1_992.5 ms; start ToBypass and render 6 ms (stretcher fading branch advances 9 ms -> > 2_000 ms).
        renderer
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("to bypass near end");
        let mut mid = vec![0.0_f32; 288 * 2];
        renderer.render_interleaved(&mut mid);
        assert!(renderer.is_playing());
        renderer
            .set_playback_dsp(PlaybackDspParams {
                tempo_ratio: 1.5,
                pitch_semitones: 1,
                fine_tune_cents: 0,
            })
            .expect("reverse near track end");
        assert!(
            renderer.position_ms() <= 2_000,
            "clamped playhead must never exceed track duration, got {} ms",
            renderer.position_ms()
        );
    }

    #[test]
    fn zero_frame_dsp_to_bypass_to_dsp_reversal_preserves_primed_stretcher_without_reprime() {
        let sr = 48_000_u32;
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(stereo_sine_track(sr, 4, 440.0, 0.7));
        renderer.set_playback_dsp(pitch_params(1)).expect("set +1");
        renderer.set_playing(true);

        let mut pre = vec![0.0_f32; 4_800 * 2];
        renderer.render_interleaved(&mut pre);
        let steady_step = max_stereo_sample_step(&pre);
        let primes_before = renderer.stretcher_prime_count();
        assert_eq!(primes_before, 1);

        // Zero frames rendered between DSP -> Bypass and Bypass -> DSP: cancels crossfade cleanly.
        renderer
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("to bypass");
        renderer
            .set_playback_dsp(pitch_params(2))
            .expect("back to +2");
        assert_eq!(renderer.stretcher_prime_count(), primes_before);
        assert!(renderer.dsp_crossfade.is_none());

        let stitched = render_stitched_chunks(
            &mut renderer,
            [pre[pre.len() - 2], pre[pre.len() - 1]],
            8,
            512,
            "zero-frame DSP->Bypass->DSP",
        );
        assert_eq!(renderer.stretcher_prime_count(), primes_before);
        assert!(max_stereo_sample_step(&stitched) <= steady_step * 1.5);
    }

    #[test]
    fn mid_crossfade_loop_and_track_end_boundaries_reset_crossfade_cleanly() {
        let sr = 48_000_u32;
        let track = stereo_sine_track(sr, 2, 440.0, 0.7);
        let source_samples = track.samples.clone();
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(track);
        renderer
            .set_loop_bounds(LoopBounds {
                start_ms: 500,
                end_ms: 1_000,
            })
            .expect("loop bounds");
        renderer
            .set_loop_config(
                true,
                Some(LoopSettings {
                    repeat_mode: LoopRepeatMode::Seamless,
                    ..LoopSettings::default()
                }),
            )
            .expect("enable loop");
        renderer.set_playback_dsp(pitch_params(2)).expect("set +2");
        renderer.seek_ms(980);
        renderer.set_playing(true);

        // Advance 16 ms to 996 ms (4 ms before loop end B = 1,000 ms).
        let mut approach = vec![0.0_f32; ((sr as usize * 16) / 1_000) * 2];
        renderer.render_interleaved(&mut approach);

        // Start 10 ms DSP -> Bypass crossfade 4 ms before loop end B, then render 20 ms across B.
        renderer
            .set_playback_dsp(PlaybackDspParams::default())
            .expect("return bypass near loop end");
        let mut across_loop = vec![0.0_f32; ((sr as usize * 20) / 1_000) * 2];
        renderer.render_interleaved(&mut across_loop);
        assert!(renderer.is_playing());
        assert!(renderer.dsp_crossfade.is_none());
        assert_eq!(renderer.playback_dsp(), PlaybackDspParams::default());
        assert!((renderer.position_ms() - 516).abs() <= 2);

        // Verify post-wrap playback is bit-transparent bypass at the new playhead.
        let pos_frames = (renderer.source_frame_pos.round() as usize) * 2;
        let mut post_loop = vec![0.0_f32; 256 * 2];
        renderer.render_interleaved(&mut post_loop);
        for (&actual, &expected) in post_loop
            .iter()
            .zip(&source_samples[pos_frames..pos_frames + post_loop.len()])
        {
            assert!((actual - expected).abs() < 1e-6);
        }

        // Now disable loop, seek near track end (1,990 ms), enter DSP 4 ms before end, and render past end.
        renderer.set_loop_config(false, None).expect("disable loop");
        renderer.seek_ms(1_986);
        let mut pre_end = vec![0.0_f32; ((sr as usize * 10) / 1_000) * 2];
        renderer.render_interleaved(&mut pre_end);
        renderer
            .set_playback_dsp(pitch_params(1))
            .expect("enter dsp 4 ms before track end");
        let mut past_end = vec![1.0_f32; ((sr as usize * 12) / 1_000) * 2];
        renderer.render_interleaved(&mut past_end);
        assert!(!renderer.is_playing());
        assert!(renderer.dsp_crossfade.is_none());
        assert_eq!(renderer.position_ms(), 2_000);
        // Samples past the remaining 4 ms (~192 frames) must be exact silence.
        assert!(past_end[240 * 2..].iter().all(|&s| s == 0.0));
    }

    #[test]
    fn bypass_to_dsp_during_negative_preroll_preserves_clicks_and_transitions_cleanly_at_zero() {
        let sr = 48_000_u32;
        let mut renderer = PlaybackRenderer::new(sr, 2).expect("renderer");
        renderer.load_track(stereo_sine_track(sr, 2, 440.0, 0.6));
        renderer.set_mixer(MixerSettings {
            track_volume: 1.0,
            cue_volume: 1.0,
            track_muted: false,
            cue_muted: false,
        });
        renderer.set_scheduled_clicks(&[ScheduledClick {
            timestamp_ms: -60,
            accent: true,
        }]);
        renderer.seek_ms(-80);
        renderer.set_playing(true);

        // Render 22 ms (-80 ms -> -58 ms): past 5 ms declick ramp, accent click is mid-waveform.
        let part_a_frames = (sr as usize * 22) / 1_000;
        let mut part_a = vec![0.0_f32; part_a_frames * 2];
        renderer.render_interleaved(&mut part_a);
        assert!(renderer.position_ms() < 0);

        // Switch Bypass -> DSP during negative pre-roll: must not drop click voices or start track crossfade.
        renderer
            .set_playback_dsp(pitch_params(2))
            .expect("enter dsp during pre-roll");
        assert!(renderer.dsp_crossfade.is_none());

        // Render remaining 58 ms of pre-roll up to 0 ms.
        let part_b_frames = (sr as usize * 58) / 1_000;
        let mut part_b = vec![0.0_f32; part_b_frames * 2];
        renderer.render_interleaved(&mut part_b);
        assert_eq!(renderer.position_ms(), 0);

        let mut preroll = Vec::with_capacity(part_a.len() + part_b.len());
        preroll.extend_from_slice(&part_a);
        preroll.extend_from_slice(&part_b);
        let accent_pcm = synthesize_click(ClickSound::Woodblock, sr, true);
        let click_start = (sr as usize * 20) / 1_000; // -60 ms is 20 ms after -80 ms
        for (offset, &expected) in accent_pcm.iter().enumerate() {
            let frame = click_start + offset;
            for ch in 0..2 {
                let actual = preroll[frame * 2 + ch];
                assert!(
                    (actual - expected).abs() < 1e-6,
                    "pre-roll click frame {offset} ch {ch} disrupted: actual={actual}, expected={expected}"
                );
            }
        }

        // Entering track audio at 0 ms advances smoothly in DSP mode.
        let mut track_start = vec![0.0_f32; 4_800 * 2];
        renderer.render_interleaved(&mut track_start);
        assert_eq!(renderer.position_ms(), 100);
        assert!(track_start.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
        assert!(rms(&track_start[480 * 2..]) > 0.15);
    }
}
