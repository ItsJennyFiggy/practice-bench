use std::any::Any;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, DeviceId, FromSample, SampleFormat, SizedSample, Stream, StreamConfig};
use serde::{Deserialize, Serialize};

use super::decoder::DecodedAudio;
use super::metronome::{ClickSound, MixerSettings, mix_sample, synthesize_click};
use super::transport::ScheduledClick;
use super::watcher::{DefaultOutputAction, decide_default_output_action};
use super::waveform::AudioError;

const DECLICK_RAMP_MS: u32 = 5;
const DECLICK_FADE_WAIT_MS: u64 = 12;

/// Metadata describing an OS audio output endpoint available for practice playback.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioOutputDeviceInfo {
    pub name: String,
    pub is_default: bool,
}

/// Real-time-safe, hardware-isolated mixer/resampler rendering decoded track PCM and click cues.
#[derive(Debug, Clone)]
pub struct PlaybackRenderer {
    track: Option<DecodedAudio>,
    output_sample_rate: u32,
    output_channels: u16,
    is_playing: bool,
    fading_out: bool,
    playback_epoch: u64,
    gain: f32,
    frame_cursor: i64,
    mixer: MixerSettings,
    click_sound: ClickSound,
    accent_pcm: Vec<f32>,
    regular_pcm: Vec<f32>,
    click_events: Vec<(i64, i64, bool)>,
}

impl PlaybackRenderer {
    pub fn new(output_sample_rate: u32, output_channels: u16) -> Result<Self, AudioError> {
        validate_output_format(output_sample_rate, output_channels)?;
        let click_sound = ClickSound::default();
        Ok(Self {
            track: None,
            output_sample_rate,
            output_channels,
            is_playing: false,
            fading_out: false,
            playback_epoch: 0,
            gain: 0.0,
            frame_cursor: 0,
            mixer: MixerSettings::default(),
            click_sound,
            accent_pcm: synthesize_click(click_sound, output_sample_rate, true),
            regular_pcm: synthesize_click(click_sound, output_sample_rate, false),
            click_events: Vec::new(),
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
            let current_ms = self.position_ms();
            self.output_sample_rate = output_sample_rate;
            self.frame_cursor = ms_to_frame(current_ms, output_sample_rate);
            self.accent_pcm = synthesize_click(self.click_sound, output_sample_rate, true);
            self.regular_pcm = synthesize_click(self.click_sound, output_sample_rate, false);
            for (ts_ms, start_frame, _) in &mut self.click_events {
                *start_frame = ms_to_frame(*ts_ms, output_sample_rate);
            }
        }
        self.output_channels = output_channels;
        self.gain = 0.0;
        self.fading_out = false;
        Ok(())
    }

    pub fn load_track(&mut self, track: DecodedAudio) {
        self.track = Some(track);
        self.frame_cursor = 0;
        self.is_playing = false;
        self.fading_out = false;
        self.playback_epoch = self.playback_epoch.wrapping_add(1);
        self.gain = 0.0;
        self.click_events.clear();
    }

    pub fn set_playing(&mut self, playing: bool) {
        self.playback_epoch = self.playback_epoch.wrapping_add(1);
        if playing {
            if !self.is_playing {
                self.is_playing = true;
                self.fading_out = false;
            }
        } else if self.is_playing {
            self.is_playing = false;
            self.fading_out = self.gain > 0.0;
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
            self.is_playing = true;
            self.fading_out = false;
        }
    }

    pub fn is_playing(&self) -> bool {
        self.is_playing
    }

    /// Seeks playback cursor in milliseconds (negative values represent pre-`0:00` count-in).
    pub fn seek_ms(&mut self, position_ms: i64) {
        self.frame_cursor = ms_to_frame(position_ms, self.output_sample_rate);
        self.gain = 0.0;
        self.fading_out = false;
    }

    pub fn position_ms(&self) -> i64 {
        let ms = (i128::from(self.frame_cursor) * 1_000) / i128::from(self.output_sample_rate);
        i64::try_from(ms).unwrap_or(if ms < 0 { i64::MIN } else { i64::MAX })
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
            let start_frame = ms_to_frame(click.timestamp_ms, self.output_sample_rate);
            self.click_events
                .push((click.timestamp_ms, start_frame, click.accent));
        }
    }

    /// Renders mixed track + cue frames into an interleaved `f32` buffer without heap allocation.
    pub fn render_interleaved(&mut self, output: &mut [f32]) {
        if !self.is_playing && !self.fading_out {
            output.fill(0.0);
            return;
        }

        let out_ch = usize::from(self.output_channels);
        let full_len = (output.len() / out_ch) * out_ch;
        output[full_len..].fill(0.0);

        let ramp_step = 1.0 / (ramp_frames_for_rate(self.output_sample_rate) as f32);
        let total_out_frames = self.total_track_output_frames();
        let mut rendered_samples = 0;

        for frame_slice in output[..full_len].chunks_exact_mut(out_ch) {
            if let Some(end_frame) = total_out_frames
                && self.frame_cursor >= end_frame
            {
                output[rendered_samples..full_len].fill(0.0);
                self.is_playing = false;
                self.fading_out = false;
                self.gain = 0.0;
                return;
            }

            let frame_gain = if self.fading_out {
                self.gain = (self.gain - ramp_step).max(0.0);
                self.gain
            } else {
                let current = self.gain;
                self.gain = (self.gain + ramp_step).min(1.0);
                current
            };

            let cue_sample = self.active_cue_sample();
            let interp = self.track_interp_at_cursor();
            for (ch_idx, out_sample) in frame_slice.iter_mut().enumerate() {
                let track_sample = interp
                    .map(|(f0, f1, frac)| self.interpolate_channel(f0, f1, frac, ch_idx, out_ch))
                    .unwrap_or(0.0);
                *out_sample = mix_sample(track_sample, cue_sample, self.mixer) * frame_gain;
            }
            self.frame_cursor = self.frame_cursor.saturating_add(1);
            rendered_samples += out_ch;

            if self.fading_out && self.gain <= 0.0 {
                self.fading_out = false;
                output[rendered_samples..full_len].fill(0.0);
                return;
            }
        }

        if let Some(end_frame) = total_out_frames
            && self.frame_cursor >= end_frame
        {
            self.is_playing = false;
            self.fading_out = false;
            self.gain = 0.0;
        }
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

    fn active_cue_sample(&self) -> f32 {
        let mut sum = 0.0_f32;
        for &(_, start_frame, accent) in &self.click_events {
            if self.frame_cursor >= start_frame {
                let offset = self.frame_cursor.abs_diff(start_frame);
                let pcm = if accent {
                    &self.accent_pcm
                } else {
                    &self.regular_pcm
                };
                if let Ok(idx) = usize::try_from(offset)
                    && let Some(&sample) = pcm.get(idx)
                {
                    sum += sample;
                }
            }
        }
        sum
    }

    fn track_interp_at_cursor(&self) -> Option<(usize, usize, f32)> {
        let track = self.track.as_ref()?;
        if self.frame_cursor < 0 || track.sample_rate == 0 || track.channels == 0 {
            return None;
        }
        let src_frames = track.samples.len() / usize::from(track.channels);
        if src_frames == 0 {
            return None;
        }
        let src_pos = (self.frame_cursor as f64)
            * (f64::from(track.sample_rate) / f64::from(self.output_sample_rate));
        let f0 = (src_pos.floor() as usize).min(src_frames - 1);
        let f1 = (f0 + 1).min(src_frames - 1);
        let frac = (src_pos - (f0 as f64)).clamp(0.0, 1.0) as f32;
        Some((f0, f1, frac))
    }

    fn interpolate_channel(
        &self,
        f0: usize,
        f1: usize,
        frac: f32,
        out_ch_idx: usize,
        out_ch_total: usize,
    ) -> f32 {
        let Some(track) = &self.track else {
            return 0.0;
        };
        let src_ch = usize::from(track.channels);
        let s0 = read_channel_sample(&track.samples, src_ch, f0, out_ch_idx, out_ch_total);
        let s1 = read_channel_sample(&track.samples, src_ch, f1, out_ch_idx, out_ch_total);
        s0 + (s1 - s0) * frac
    }
}

fn validate_output_format(sample_rate: u32, channels: u16) -> Result<(), AudioError> {
    if sample_rate == 0 {
        return Err(AudioError::InvalidInput(
            "output sample rate must be greater than zero",
        ));
    }
    if channels == 0 {
        return Err(AudioError::InvalidInput(
            "output channel count must be greater than zero",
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
            move |_err| {
                on_error();
            },
            None,
        )
        .map_err(|err| AudioError::Output(err.to_string()))
}
