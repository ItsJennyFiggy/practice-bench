use std::f32::consts::TAU;

use serde::{Deserialize, Serialize};

const CLICK_DURATION_SECS: f32 = 0.03;

/// Procedural metronome timbre options synthesized directly in Rust.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ClickSound {
    #[default]
    Woodblock,
    Soft,
    Digital,
}

/// Generates a bounded (`[-1.0, 1.0]`) damped harmonic click buffer at `sample_rate`.
pub fn synthesize_click(sound: ClickSound, sample_rate: u32, accent: bool) -> Vec<f32> {
    if sample_rate == 0 {
        return Vec::new();
    }

    let (base_hz, overtone_ratio, decay_rate, gain) = match sound {
        ClickSound::Woodblock => (if accent { 1_320.0 } else { 990.0 }, 1.5, 130.0, 0.85),
        ClickSound::Soft => (if accent { 880.0 } else { 660.0 }, 2.0, 110.0, 0.7),
        ClickSound::Digital => (if accent { 1_760.0 } else { 1_175.0 }, 2.0, 160.0, 0.8),
    };
    let accent_gain = if accent { gain } else { gain * 0.72 };
    let sample_count = ((sample_rate as f32 * CLICK_DURATION_SECS).round() as usize).max(1);
    let sr = sample_rate as f32;
    let fade_samples = (sr * 0.002).max(1.0);

    (0..sample_count)
        .map(|idx| {
            let t = idx as f32 / sr;
            let attack = 1.0 - (-t * 2_500.0).exp();
            let tail = ((sample_count - idx) as f32 / fade_samples).min(1.0);
            let env = attack * tail * (-t * decay_rate).exp();
            let body =
                (TAU * base_hz * t).sin() + 0.35 * (TAU * base_hz * overtone_ratio * t).sin();
            (body * env * accent_gain).clamp(-1.0, 1.0)
        })
        .collect()
}

/// Independent gain and mute controls for track playback and metronome cues.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct MixerSettings {
    pub track_volume: f32,
    pub cue_volume: f32,
    pub track_muted: bool,
    pub cue_muted: bool,
}

impl Default for MixerSettings {
    fn default() -> Self {
        Self {
            track_volume: 1.0,
            cue_volume: 0.8,
            track_muted: false,
            cue_muted: false,
        }
    }
}

/// Mixes one track sample and one cue sample while sanitizing non-finite floats and clamping output.
pub fn mix_sample(track: f32, cue: f32, settings: MixerSettings) -> f32 {
    let track_gain = effective_gain(settings.track_volume, settings.track_muted);
    let cue_gain = effective_gain(settings.cue_volume, settings.cue_muted);
    let mixed = sanitize_sample(track) * track_gain + sanitize_sample(cue) * cue_gain;
    mixed.clamp(-1.0, 1.0)
}

fn sanitize_sample(sample: f32) -> f32 {
    if sample.is_finite() { sample } else { 0.0 }
}

fn effective_gain(volume: f32, muted: bool) -> f32 {
    if muted || !volume.is_finite() {
        0.0
    } else {
        volume.clamp(0.0, 1.0)
    }
}
