use std::fs;
use std::path::PathBuf;

use practice_bench_lib::audio::{
    AudioError, compute_waveform_overview, decode_audio_file, decode_waveform_overview,
};
use tempfile::TempDir;

fn write_pcm_wav(
    dir: &TempDir,
    name: &str,
    sample_rate: u32,
    channels: u16,
    pcm: &[i16],
) -> PathBuf {
    let data_bytes = u32::try_from(pcm.len() * 2).expect("pcm size fits u32");
    let block_align = channels * 2;
    let byte_rate = sample_rate * u32::from(block_align);
    let mut bytes = Vec::with_capacity(44 + pcm.len() * 2);

    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_bytes).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16_u32.to_le_bytes());
    bytes.extend_from_slice(&1_u16.to_le_bytes());
    bytes.extend_from_slice(&channels.to_le_bytes());
    bytes.extend_from_slice(&sample_rate.to_le_bytes());
    bytes.extend_from_slice(&byte_rate.to_le_bytes());
    bytes.extend_from_slice(&block_align.to_le_bytes());
    bytes.extend_from_slice(&16_u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_bytes.to_le_bytes());
    for &sample in pcm {
        bytes.extend_from_slice(&sample.to_le_bytes());
    }

    let path = dir.path().join(name);
    fs::write(&path, bytes).expect("fixture wav writes cleanly");
    path
}

#[test]
fn decode_audio_file_decodes_pcm_wav_and_computes_duration() {
    let dir = TempDir::new().expect("tempdir");
    let samples = vec![16_384_i16; 16_000];
    let wav = write_pcm_wav(&dir, "tone.wav", 8_000, 1, &samples);

    let decoded = decode_audio_file(&wav).expect("valid wav should decode");
    assert_eq!(decoded.sample_rate, 8_000);
    assert_eq!(decoded.channels, 1);
    assert_eq!(decoded.duration_ms, 2_000);
    assert_eq!(decoded.samples.len(), 16_000);
    assert!((decoded.samples[0] - 0.5).abs() < 0.01);
}

#[test]
fn decode_audio_file_rejects_missing_and_directory_paths() {
    let dir = TempDir::new().expect("tempdir");
    let missing = dir.path().join("absent.wav");

    assert!(matches!(
        decode_audio_file(&missing),
        Err(AudioError::Io(_))
    ));
    assert!(matches!(
        decode_audio_file(dir.path()),
        Err(AudioError::InvalidInput(_))
    ));
}

#[test]
fn decode_audio_file_rejects_corrupt_audio_bytes() {
    let dir = TempDir::new().expect("tempdir");
    let corrupt = dir.path().join("corrupt.wav");
    fs::write(&corrupt, b"not-a-valid-audio-stream").expect("write corrupt");

    let err = decode_audio_file(&corrupt).expect_err("corrupt audio should fail");
    assert!(matches!(err, AudioError::Decode(_)));
}

#[test]
fn decode_audio_file_leaves_source_file_untouched_on_disk() {
    let dir = TempDir::new().expect("tempdir");
    let samples = vec![8_000_i16; 800];
    let wav = write_pcm_wav(&dir, "immutable.wav", 8_000, 2, &samples);
    let original_bytes = fs::read(&wav).expect("read before");

    let overview = decode_waveform_overview(&wav, 10).expect("overview");
    assert_eq!(overview.channels, 2);
    assert_eq!(fs::read(&wav).expect("read after"), original_bytes);
}

#[test]
fn waveform_overview_computes_bounded_peaks_and_rms_per_bucket() {
    let interleaved = vec![0.25_f32, -0.25, 0.5, 0.5, -0.8, 0.0, 1.0, -1.0];
    let overview = compute_waveform_overview(&interleaved, 2, 4_000, 2).expect("overview");

    assert_eq!(overview.duration_ms, 1);
    assert_eq!(overview.peaks.len(), 2);
    assert_eq!(overview.rms.len(), 2);
    assert!(overview.peaks[0] >= 0.49 && overview.peaks[0] <= 0.51);
    assert!(
        overview
            .rms
            .iter()
            .zip(&overview.peaks)
            .all(|(r, p)| *r >= 0.0 && r <= p && *p <= 1.0)
    );
}

#[test]
fn waveform_overview_rms_never_exceeds_peak_on_impulse_signal() {
    let mut frames = vec![0.0_f32; 100];
    frames[10] = 0.9;
    let overview = compute_waveform_overview(&frames, 1, 10_000, 4).expect("overview");

    assert!(overview.peaks[0] >= 0.89);
    assert!(overview.rms[0] < overview.peaks[0]);
    assert_eq!(overview.peaks[1], 0.0);
}

#[test]
fn waveform_overview_rejects_zero_channels_rate_or_buckets() {
    let samples = vec![0.1_f32; 4];

    assert!(matches!(
        compute_waveform_overview(&samples, 0, 44_100, 8),
        Err(AudioError::InvalidInput(_))
    ));
    assert!(matches!(
        compute_waveform_overview(&samples, 2, 0, 8),
        Err(AudioError::InvalidInput(_))
    ));
    assert!(matches!(
        compute_waveform_overview(&samples, 2, 44_100, 0),
        Err(AudioError::InvalidInput(_))
    ));
}

#[test]
fn waveform_overview_returns_empty_peaks_for_empty_samples() {
    let overview = compute_waveform_overview(&[], 2, 44_100, 16).expect("empty audio is valid");
    assert_eq!(overview.duration_ms, 0);
    assert!(overview.peaks.is_empty());
    assert!(overview.rms.is_empty());
}

#[test]
fn waveform_overview_sanitizes_and_clamps_out_of_range_samples() {
    let overview = compute_waveform_overview(&[f32::NAN, 3.0, f32::INFINITY, -2.5], 1, 4_000, 2)
        .expect("overview");
    assert_eq!(overview.peaks.len(), 2);
    assert!(overview.peaks.iter().all(|&p| p.is_finite() && p <= 1.0));
    assert!(
        overview
            .rms
            .iter()
            .zip(&overview.peaks)
            .all(|(r, p)| *r >= 0.0 && r <= p)
    );
}
