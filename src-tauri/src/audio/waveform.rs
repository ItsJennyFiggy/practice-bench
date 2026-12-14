use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Errors returned by read-only audio decoding and waveform overview generation.
#[derive(Debug, Error)]
pub enum AudioError {
    #[error("filesystem error: {0}")]
    Io(#[from] std::io::Error),
    #[error("audio decode error: {0}")]
    Decode(String),
    #[error("unsupported audio track: {0}")]
    UnsupportedTrack(&'static str),
    #[error("invalid audio input: {0}")]
    InvalidInput(&'static str),
    #[error("audio output error: {0}")]
    Output(String),
}

/// Downsampled Peak and RMS waveform envelope extracted from decoded audio frames.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WaveformOverview {
    pub duration_ms: u64,
    pub sample_rate: u32,
    pub channels: u16,
    pub peaks: Vec<f32>,
    pub rms: Vec<f32>,
}

/// Computes normalized Peak and RMS amplitude buckets (`[0.0, 1.0]`) from interleaved PCM samples.
pub fn compute_waveform_overview(
    interleaved: &[f32],
    channels: u16,
    sample_rate: u32,
    bucket_count: usize,
) -> Result<WaveformOverview, AudioError> {
    if channels == 0 {
        return Err(AudioError::InvalidInput(
            "channel count must be greater than zero",
        ));
    }
    if sample_rate == 0 {
        return Err(AudioError::InvalidInput(
            "sample rate must be greater than zero",
        ));
    }
    if bucket_count == 0 {
        return Err(AudioError::InvalidInput(
            "bucket count must be greater than zero",
        ));
    }

    let channel_count = usize::from(channels);
    let total_frames = interleaved.len() / channel_count;
    let duration_ms =
        u64::try_from((total_frames as u128 * 1_000) / u128::from(sample_rate)).unwrap_or(u64::MAX);

    if total_frames == 0 {
        return Ok(WaveformOverview {
            duration_ms: 0,
            sample_rate,
            channels,
            peaks: Vec::new(),
            rms: Vec::new(),
        });
    }

    let actual_buckets = bucket_count.min(total_frames);
    let mut peaks = Vec::with_capacity(actual_buckets);
    let mut rms = Vec::with_capacity(actual_buckets);

    for bucket in 0..actual_buckets {
        let start = ((bucket as u128 * total_frames as u128) / actual_buckets as u128) as usize;
        let end = (((bucket + 1) as u128 * total_frames as u128) / actual_buckets as u128) as usize;
        let frame_span = end.saturating_sub(start).max(1);

        let mut peak: f32 = 0.0;
        let mut sum_sq: f64 = 0.0;

        for frame in start..end {
            let offset = frame * channel_count;
            let mono = interleaved[offset..offset + channel_count]
                .iter()
                .map(|&sample| {
                    if sample.is_finite() {
                        f64::from(sample)
                    } else {
                        0.0
                    }
                })
                .sum::<f64>()
                / f64::from(channels);
            let mag = (mono.abs().min(1.0)) as f32;
            peak = peak.max(mag);
            sum_sq += f64::from(mag) * f64::from(mag);
        }

        let bucket_rms = ((sum_sq / frame_span as f64).sqrt() as f32).min(peak);
        peaks.push(peak);
        rms.push(bucket_rms);
    }

    Ok(WaveformOverview {
        duration_ms,
        sample_rate,
        channels,
        peaks,
        rms,
    })
}
