use std::fmt;

use serde::{Deserialize, Serialize};
use signalsmith_stretch_rust::{Config, Stretcher};

use super::waveform::AudioError;

/// Bounds and defaults kept synchronized with `shared/playback-dsp-contract.json`.
pub const MIN_TEMPO_RATIO: f64 = 0.3;
pub const MAX_TEMPO_RATIO: f64 = 1.5;
pub const DEFAULT_TEMPO_RATIO: f64 = 1.0;
pub const MIN_PITCH_SEMITONES: i32 = -12;
pub const MAX_PITCH_SEMITONES: i32 = 12;
pub const DEFAULT_PITCH_SEMITONES: i32 = 0;
pub const MIN_FINE_TUNE_CENTS: i32 = -50;
pub const MAX_FINE_TUNE_CENTS: i32 = 50;
pub const DEFAULT_FINE_TUNE_CENTS: i32 = 0;

const MAX_OUT_CHUNK_FRAMES: usize = 512;
const MAX_IN_CHUNK_FRAMES: usize = 1_024;
pub const MAX_AUDIO_CHANNELS: u16 = 16;
const MAX_STACK_CHANNELS: usize = MAX_AUDIO_CHANNELS as usize;

/// Live playback time-stretch and pitch-shift parameters.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PlaybackDspParams {
    pub tempo_ratio: f64,
    pub pitch_semitones: i32,
    pub fine_tune_cents: i32,
}

impl Default for PlaybackDspParams {
    fn default() -> Self {
        Self {
            tempo_ratio: DEFAULT_TEMPO_RATIO,
            pitch_semitones: DEFAULT_PITCH_SEMITONES,
            fine_tune_cents: DEFAULT_FINE_TUNE_CENTS,
        }
    }
}

impl PlaybackDspParams {
    /// Rejects non-finite tempo ratios and out-of-range tempo, semitone, or cent values.
    pub fn validate(&self) -> Result<(), AudioError> {
        if !self.tempo_ratio.is_finite()
            || !(MIN_TEMPO_RATIO..=MAX_TEMPO_RATIO).contains(&self.tempo_ratio)
        {
            return Err(AudioError::InvalidInput(
                "tempo ratio must be finite and between 0.3 and 1.5",
            ));
        }
        if !(MIN_PITCH_SEMITONES..=MAX_PITCH_SEMITONES).contains(&self.pitch_semitones) {
            return Err(AudioError::InvalidInput(
                "pitch semitones must be between -12 and 12",
            ));
        }
        if !(MIN_FINE_TUNE_CENTS..=MAX_FINE_TUNE_CENTS).contains(&self.fine_tune_cents) {
            return Err(AudioError::InvalidInput(
                "fine tune cents must be between -50 and 50",
            ));
        }
        Ok(())
    }

    /// True when playback can skip DSP completely for bit-transparent pass-through.
    pub fn is_bypass(&self) -> bool {
        self.tempo_ratio == DEFAULT_TEMPO_RATIO
            && self.pitch_semitones == DEFAULT_PITCH_SEMITONES
            && self.fine_tune_cents == DEFAULT_FINE_TUNE_CENTS
    }

    /// Combined pitch shift in semitones including fine-tune cents.
    pub fn total_semitones(&self) -> f32 {
        (f64::from(self.pitch_semitones) + f64::from(self.fine_tune_cents) / 100.0) as f32
    }
}

/// Real-time-safe wrapper around Signalsmith Stretch with pre-allocated planar scratch buffers.
pub struct AudioStretcher {
    stretcher: Stretcher,
    sample_rate: u32,
    channels: u16,
    params: PlaybackDspParams,
    in_planar: Vec<f32>,
    out_planar: Vec<f32>,
    in_stride: usize,
    out_stride: usize,
}

impl fmt::Debug for AudioStretcher {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AudioStretcher")
            .field("sample_rate", &self.sample_rate)
            .field("channels", &self.channels)
            .field("params", &self.params)
            .field("input_latency", &self.stretcher.input_latency())
            .field("output_latency", &self.stretcher.output_latency())
            .finish()
    }
}

impl AudioStretcher {
    pub fn new(sample_rate: u32, channels: u16) -> Result<Self, AudioError> {
        validate_format(sample_rate, channels)?;
        let stretcher = build_stretcher(sample_rate, channels);
        let seek_len = stretcher.block_samples() + stretcher.interval_samples();
        let in_stride = MAX_IN_CHUNK_FRAMES.max(seek_len);
        let out_stride = MAX_OUT_CHUNK_FRAMES.max(seek_len);
        let ch = usize::from(channels);
        Ok(Self {
            stretcher,
            sample_rate,
            channels,
            params: PlaybackDspParams::default(),
            in_planar: vec![0.0_f32; ch * in_stride],
            out_planar: vec![0.0_f32; ch * out_stride],
            in_stride,
            out_stride,
        })
    }

    pub fn reconfigure(&mut self, sample_rate: u32, channels: u16) -> Result<(), AudioError> {
        validate_format(sample_rate, channels)?;
        if self.sample_rate == sample_rate && self.channels == channels {
            self.reset();
            return Ok(());
        }
        let mut stretcher = build_stretcher(sample_rate, channels);
        stretcher.set_transpose_semitones(self.params.total_semitones(), 0.0);
        let seek_len = stretcher.block_samples() + stretcher.interval_samples();
        let in_stride = MAX_IN_CHUNK_FRAMES.max(seek_len);
        let out_stride = MAX_OUT_CHUNK_FRAMES.max(seek_len);
        let ch = usize::from(channels);
        self.stretcher = stretcher;
        self.sample_rate = sample_rate;
        self.channels = channels;
        self.in_stride = in_stride;
        self.out_stride = out_stride;
        self.in_planar.resize(ch * in_stride, 0.0);
        self.in_planar.fill(0.0);
        self.out_planar.resize(ch * out_stride, 0.0);
        self.out_planar.fill(0.0);
        Ok(())
    }

    pub fn params(&self) -> PlaybackDspParams {
        self.params
    }

    /// Validates and updates live DSP parameters without resetting active STFT buffers.
    pub fn set_params(&mut self, params: PlaybackDspParams) -> Result<(), AudioError> {
        params.validate()?;
        self.params = params;
        self.stretcher
            .set_transpose_semitones(params.total_semitones(), 0.0);
        Ok(())
    }

    pub fn is_bypass(&self) -> bool {
        self.params.is_bypass()
    }

    pub fn reset(&mut self) {
        self.stretcher.reset();
    }

    pub fn input_latency(&self) -> usize {
        self.stretcher.input_latency()
    }

    pub fn output_latency(&self) -> usize {
        self.stretcher.output_latency()
    }

    pub fn seek_length(&self) -> usize {
        self.stretcher.block_samples() + self.stretcher.interval_samples()
    }

    /// Zero-allocation seek priming using a per-sample reader `(source_frame, channel) -> f32`.
    ///
    /// Feeds `block_samples + interval_samples` source frames ending at
    /// `target_source_frame + input_latency()` (zero-padded before frame 0), then pre-rolls and
    /// discards `output_latency()` output frames so the very next emitted frame aligns with
    /// `target_source_frame`. Returns the next source frame index to feed into `process_chunk`.
    pub(crate) fn seek_prime_with(
        &mut self,
        target_source_frame: f64,
        tempo_ratio: f64,
        mut read_sample: impl FnMut(i64, usize) -> f32,
    ) -> i64 {
        self.stretcher.reset();
        let rate = tempo_ratio.clamp(MIN_TEMPO_RATIO, MAX_TEMPO_RATIO);
        let in_lat = self.stretcher.input_latency() as i64;
        let out_lat = self.stretcher.output_latency();
        let seek_len = self.seek_length().min(self.in_stride);

        let seek_end = target_source_frame.round() as i64 + in_lat;
        let seek_start = seek_end - seek_len as i64;
        self.fill_input_planar(seek_len, |offset, ch| {
            read_sample(seek_start + offset as i64, ch)
        });
        let ch_count = usize::from(self.channels);
        with_in_slices(&self.in_planar, self.in_stride, ch_count, seek_len, |ins| {
            self.stretcher.seek_with_rate(ins, rate);
        });

        let mut feed_cursor = seek_end;
        let mut prerolled = 0usize;
        while prerolled < out_lat {
            let chunk = (out_lat - prerolled).min(MAX_OUT_CHUNK_FRAMES);
            let next_prerolled = prerolled + chunk;
            let target_in =
                (target_source_frame + (next_prerolled as f64) * rate).round() as i64 + in_lat;
            let in_frames = (target_in - feed_cursor).max(0) as usize;
            let start_in = feed_cursor;
            self.process_chunk(in_frames, chunk, |offset, ch| {
                read_sample(start_in + offset as i64, ch)
            });
            feed_cursor += in_frames as i64;
            prerolled = next_prerolled;
        }
        feed_cursor
    }

    /// Processes a bounded chunk (`in_frames` -> `out_frames`) without heap allocation.
    pub(crate) fn process_chunk(
        &mut self,
        in_frames: usize,
        out_frames: usize,
        read_input: impl FnMut(usize, usize) -> f32,
    ) {
        let out_frames = out_frames.min(self.out_stride);
        if out_frames == 0 {
            return;
        }
        let in_frames = in_frames.min(self.in_stride);
        self.fill_input_planar(in_frames, read_input);
        let ch_count = usize::from(self.channels);
        let stretcher = &mut self.stretcher;
        let out_planar = &mut self.out_planar;
        let out_stride = self.out_stride;
        with_in_slices(
            &self.in_planar,
            self.in_stride,
            ch_count,
            in_frames,
            |ins| {
                with_out_slices(out_planar, out_stride, ch_count, out_frames, |outs| {
                    stretcher.process(ins, outs);
                });
            },
        );
    }

    #[inline]
    pub(crate) fn output_sample(&self, frame_idx: usize, ch: usize) -> f32 {
        self.out_planar[ch * self.out_stride + frame_idx]
    }

    pub(crate) const fn max_out_chunk_frames() -> usize {
        MAX_OUT_CHUNK_FRAMES
    }

    pub(crate) const fn max_in_chunk_frames() -> usize {
        MAX_IN_CHUNK_FRAMES
    }

    fn fill_input_planar(
        &mut self,
        frames: usize,
        mut read_sample: impl FnMut(usize, usize) -> f32,
    ) {
        let ch_count = usize::from(self.channels);
        for frame in 0..frames {
            for ch in 0..ch_count {
                self.in_planar[ch * self.in_stride + frame] = read_sample(frame, ch);
            }
        }
    }
}

fn validate_format(sample_rate: u32, channels: u16) -> Result<(), AudioError> {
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

fn build_stretcher(sample_rate: u32, channels: u16) -> Stretcher {
    Stretcher::new(
        Config::from_default_preset(u32::from(channels), sample_rate).split_computation(true),
    )
}

fn with_in_slices(
    planar: &[f32],
    stride: usize,
    ch_count: usize,
    frames: usize,
    f: impl FnOnce(&[&[f32]]),
) {
    debug_assert!(ch_count <= MAX_STACK_CHANNELS);
    let mut slices: [&[f32]; MAX_STACK_CHANNELS] = [&[]; MAX_STACK_CHANNELS];
    for (slot, chunk) in slices
        .iter_mut()
        .zip(planar.chunks_exact(stride))
        .take(ch_count)
    {
        *slot = &chunk[..frames];
    }
    f(&slices[..ch_count]);
}

fn with_out_slices(
    planar: &mut [f32],
    stride: usize,
    ch_count: usize,
    frames: usize,
    f: impl FnOnce(&mut [&mut [f32]]),
) {
    debug_assert!(ch_count <= MAX_STACK_CHANNELS);
    let mut slices: [&mut [f32]; MAX_STACK_CHANNELS] = std::array::from_fn(|_| &mut [][..]);
    for (slot, chunk) in slices
        .iter_mut()
        .zip(planar.chunks_exact_mut(stride))
        .take(ch_count)
    {
        *slot = &mut chunk[..frames];
    }
    f(&mut slices[..ch_count]);
}
