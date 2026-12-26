use std::f32::consts::{PI, TAU};

use serde::{Deserialize, Serialize};

/// Procedural metronome timbre options synthesized directly in Rust.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ClickSound {
    #[default]
    Woodblock,
    Soft,
    Digital,
}

struct ClickEnvelope {
    duration_secs: f32,
    attack_secs: f32,
    tail_fade_secs: f32,
    decay_rate: f32,
    target_peak: f32,
}

fn envelope_gain(idx: usize, sample_count: usize, sr: f32, env: &ClickEnvelope) -> f32 {
    let t = idx as f32 / sr;
    let attack_samples = (sr * env.attack_secs).max(1.0);
    let attack = if (idx as f32) < attack_samples {
        0.5 * (1.0 - (PI * idx as f32 / attack_samples).cos())
    } else {
        1.0
    };

    let tail_samples = (sr * env.tail_fade_secs).max(1.0);
    let remaining = sample_count.saturating_sub(1 + idx) as f32;
    let tail = if remaining < tail_samples {
        0.5 * (1.0 - (PI * remaining / tail_samples).cos())
    } else {
        1.0
    };

    attack * tail * (-t * env.decay_rate).exp()
}

fn synthesize_woodblock(sample_rate: u32, accent: bool) -> Vec<f32> {
    // 38 ms stays well under one beat at the 300 BPM UI cap (overlap begins near ~1579 BPM).
    let env = ClickEnvelope {
        duration_secs: 0.038,
        attack_secs: 0.0006,
        tail_fade_secs: 0.003,
        decay_rate: 110.0,
        target_peak: if accent { 0.90 } else { 0.66 },
    };
    let fundamental_hz = if accent { 1_180.0 } else { 880.0 };
    // Classic hollow woodblock ratio sits near 2.76x the cavity fundamental.
    let upper_mode_hz = fundamental_hz * 2.76;
    let lower_body_hz = fundamental_hz * 0.58;
    let transient_hz = fundamental_hz * 3.8;

    synthesize_buffer(sample_rate, &env, |t| {
        let fundamental = (TAU * fundamental_hz * t).sin();
        let upper_mode =
            0.38 * (TAU * upper_mode_hz * t).sin() * (-t * (env.decay_rate * 2.8)).exp();
        let lower_body =
            0.18 * (TAU * lower_body_hz * t).sin() * (-t * (env.decay_rate * 0.9)).exp();
        let attack_tap = 0.28 * (TAU * transient_hz * t).sin() * (-t * 1_200.0).exp();
        fundamental + upper_mode + lower_body + attack_tap
    })
}

fn synthesize_soft(sample_rate: u32, accent: bool) -> Vec<f32> {
    // 45 ms stays well under one beat at the 300 BPM UI cap (overlap begins near ~1333 BPM).
    let env = ClickEnvelope {
        duration_secs: 0.045,
        attack_secs: 0.0018,
        tail_fade_secs: 0.004,
        decay_rate: 88.0,
        target_peak: if accent { 0.70 } else { 0.56 },
    };
    let fundamental_hz = if accent { 720.0 } else { 520.0 };
    let harmonic_2_hz = fundamental_hz * 2.0;

    synthesize_buffer(sample_rate, &env, |t| {
        let fundamental = (TAU * fundamental_hz * t).sin();
        let harmonic_2 =
            0.18 * (TAU * harmonic_2_hz * t).sin() * (-t * (env.decay_rate * 2.6)).exp();
        fundamental + harmonic_2
    })
}

fn synthesize_digital(sample_rate: u32, accent: bool) -> Vec<f32> {
    // 22 ms stays well under one beat at the 300 BPM UI cap (overlap begins near ~2727 BPM).
    let env = ClickEnvelope {
        duration_secs: 0.022,
        attack_secs: 0.00025,
        tail_fade_secs: 0.002,
        decay_rate: 195.0,
        target_peak: if accent { 0.88 } else { 0.64 },
    };
    let fundamental_hz = if accent { 1_680.0 } else { 1_120.0 };
    let harmonic_2_hz = fundamental_hz * 2.0;
    let harmonic_3_hz = fundamental_hz * 3.0;

    synthesize_buffer(sample_rate, &env, |t| {
        let fundamental = (TAU * fundamental_hz * t).sin();
        let harmonic_2 =
            0.32 * (TAU * harmonic_2_hz * t).sin() * (-t * (env.decay_rate * 2.2)).exp();
        let harmonic_3 =
            0.16 * (TAU * harmonic_3_hz * t).sin() * (-t * (env.decay_rate * 3.0)).exp();
        fundamental + harmonic_2 + harmonic_3
    })
}

fn synthesize_buffer(
    sample_rate: u32,
    env: &ClickEnvelope,
    mut sample_fn: impl FnMut(f32) -> f32,
) -> Vec<f32> {
    let sr = sample_rate as f32;
    let sample_count = ((sr * env.duration_secs).round() as usize).max(1);

    let mut samples: Vec<f32> = (0..sample_count)
        .map(|idx| {
            let t = idx as f32 / sr;
            sample_fn(t) * envelope_gain(idx, sample_count, sr, env)
        })
        .collect();

    let peak = samples
        .iter()
        .fold(0.0_f32, |max_abs, &s| max_abs.max(s.abs()));
    if peak > 0.0 {
        let scale = env.target_peak.min(0.95) / peak;
        for sample in &mut samples {
            *sample = (*sample * scale).clamp(-1.0, 1.0);
        }
    }

    samples
}

/// Generates a bounded (`[-0.95, 0.95]`, safety-clamped to `[-1.0, 1.0]`) procedural click buffer at `sample_rate`.
pub fn synthesize_click(sound: ClickSound, sample_rate: u32, accent: bool) -> Vec<f32> {
    if sample_rate == 0 {
        return Vec::new();
    }

    match sound {
        ClickSound::Woodblock => synthesize_woodblock(sample_rate, accent),
        ClickSound::Soft => synthesize_soft(sample_rate, accent),
        ClickSound::Digital => synthesize_digital(sample_rate, accent),
    }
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
