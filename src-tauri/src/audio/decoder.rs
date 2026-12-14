use std::fs::File;
use std::io::ErrorKind;
use std::path::Path;

use symphonia::core::codecs::audio::{AudioDecoder, AudioDecoderOptions};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

use super::waveform::{AudioError, WaveformOverview, compute_waveform_overview};

/// Decoded interleaved `f32` PCM audio extracted read-only from a local file.
#[derive(Debug, Clone, PartialEq)]
pub struct DecodedAudio {
    pub sample_rate: u32,
    pub channels: u16,
    pub duration_ms: u64,
    pub samples: Vec<f32>,
}

/// Decodes a local FLAC, MP3, WAV, or Ogg file read-only into interleaved `f32` PCM.
pub fn decode_audio_file(path: &Path) -> Result<DecodedAudio, AudioError> {
    let file = File::open(path)?;
    if !file.metadata()?.is_file() {
        return Err(AudioError::InvalidInput(
            "audio path must be a regular file",
        ));
    }

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|value| value.to_str()) {
        hint.with_extension(ext);
    }

    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(map_symphonia_err)?;

    let (mut track_id, mut decoder) = open_track_decoder(format.as_ref())?;
    let mut samples: Vec<f32> = Vec::new();
    let mut packet_samples: Vec<f32> = Vec::new();
    let mut format_info: Option<(u32, u16)> = None;

    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            Err(SymphoniaError::IoError(err)) if err.kind() == ErrorKind::UnexpectedEof => break,
            Err(SymphoniaError::ResetRequired) => {
                (track_id, decoder) = open_track_decoder(format.as_ref())?;
                continue;
            }
            Err(err) => return Err(map_symphonia_err(err)),
        };

        if packet.track_id != track_id {
            continue;
        }

        match decoder.decode(&packet) {
            Ok(decoded) => {
                let spec = decoded.spec();
                let ch_count = u16::try_from(spec.channels().count())
                    .map_err(|_| AudioError::UnsupportedTrack("unsupported channel count"))?;
                let sample_rate = spec.rate();
                if sample_rate == 0 || ch_count == 0 {
                    return Err(AudioError::UnsupportedTrack(
                        "decoded packet had zero sample rate or channels",
                    ));
                }
                match format_info {
                    None => format_info = Some((sample_rate, ch_count)),
                    Some((expected_rate, expected_ch))
                        if expected_rate != sample_rate || expected_ch != ch_count =>
                    {
                        return Err(AudioError::UnsupportedTrack(
                            "audio stream changed sample rate or channel count mid-stream",
                        ));
                    }
                    _ => {}
                }
                packet_samples.clear();
                decoded.copy_to_vec_interleaved(&mut packet_samples);
                samples.extend_from_slice(&packet_samples);
            }
            Err(SymphoniaError::IoError(_) | SymphoniaError::DecodeError(_)) => continue,
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(err) => return Err(map_symphonia_err(err)),
        }
    }

    let (sample_rate, channels) = format_info.ok_or_else(|| {
        AudioError::Decode("audio stream contained no decodable audio frames".to_string())
    })?;
    let total_frames = samples.len() / usize::from(channels);
    let duration_ms =
        u64::try_from((total_frames as u128 * 1_000) / u128::from(sample_rate)).unwrap_or(u64::MAX);

    Ok(DecodedAudio {
        sample_rate,
        channels,
        duration_ms,
        samples,
    })
}

/// Decodes a local audio file read-only and returns its Peak/RMS waveform overview.
pub fn decode_waveform_overview(
    path: &Path,
    bucket_count: usize,
) -> Result<WaveformOverview, AudioError> {
    let decoded = decode_audio_file(path)?;
    compute_waveform_overview(
        &decoded.samples,
        decoded.channels,
        decoded.sample_rate,
        bucket_count,
    )
}

fn open_track_decoder(
    format: &dyn FormatReader,
) -> Result<(u32, Box<dyn AudioDecoder>), AudioError> {
    let track = format
        .default_track(TrackType::Audio)
        .ok_or(AudioError::UnsupportedTrack("container has no audio track"))?;
    let audio_params = track
        .codec_params
        .as_ref()
        .and_then(|params| params.audio())
        .ok_or(AudioError::UnsupportedTrack(
            "audio track missing codec parameters",
        ))?;
    let decoder = symphonia::default::get_codecs()
        .make_audio_decoder(audio_params, &AudioDecoderOptions::default())
        .map_err(|err| match err {
            SymphoniaError::Unsupported(msg) => AudioError::UnsupportedTrack(msg),
            other => map_symphonia_err(other),
        })?;
    Ok((track.id, decoder))
}

fn map_symphonia_err(err: SymphoniaError) -> AudioError {
    match err {
        SymphoniaError::IoError(io_err) => AudioError::Io(io_err),
        other => AudioError::Decode(other.to_string()),
    }
}
