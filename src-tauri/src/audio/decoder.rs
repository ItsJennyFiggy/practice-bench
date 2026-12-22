use std::fs::File;
use std::io::ErrorKind;
use std::path::Path;

use symphonia::core::codecs::audio::{AudioDecoder, AudioDecoderOptions};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataOptions, MetadataRevision, StandardTag};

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

/// Reads a trimmed `TrackTitle` metadata tag from a local audio file without decoding PCM.
pub fn read_audio_title(path: &Path) -> Option<String> {
    let file = File::open(path).ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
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
        .ok()?;

    let mut metadata = format.metadata();
    let rev = metadata.skip_to_latest()?;
    extract_track_title(rev)
}

fn extract_track_title(rev: &MetadataRevision) -> Option<String> {
    let from_tags = |tags: &[symphonia::core::meta::Tag]| {
        tags.iter().find_map(|tag| match &tag.std {
            Some(StandardTag::TrackTitle(value)) => {
                let trimmed = value.trim();
                (!trimmed.is_empty()).then(|| trimmed.to_string())
            }
            _ => None,
        })
    };

    from_tags(&rev.media.tags).or_else(|| {
        rev.per_track
            .iter()
            .find_map(|t| from_tags(&t.metadata.tags))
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

#[cfg(test)]
mod tests {
    use super::read_audio_title;
    use std::fs;
    use tempfile::tempdir;

    fn build_flac(title: Option<&str>) -> Vec<u8> {
        let mut flac = Vec::new();
        flac.extend_from_slice(b"fLaC");

        // STREAMINFO block (type 0, 34 bytes)
        let is_last_streaminfo = if title.is_some() { 0x00 } else { 0x80 };
        flac.push(is_last_streaminfo);
        flac.extend_from_slice(&[0x00, 0x00, 0x22]);
        flac.extend_from_slice(&4096_u16.to_be_bytes());
        flac.extend_from_slice(&4096_u16.to_be_bytes());
        flac.extend_from_slice(&[0_u8; 6]);
        // 44.1 kHz, mono (channels-1 = 0), 16-bit (bps-1 = 15), 0 total samples
        let packed = (44_100_u64 << 44) | (15_u64 << 36);
        flac.extend_from_slice(&packed.to_be_bytes());
        flac.extend_from_slice(&[0_u8; 16]);

        if let Some(name) = title {
            let vendor = b"pb";
            let entry = format!("TITLE={name}");
            let mut comment = Vec::new();
            comment.extend_from_slice(&(vendor.len() as u32).to_le_bytes());
            comment.extend_from_slice(vendor);
            comment.extend_from_slice(&1_u32.to_le_bytes());
            comment.extend_from_slice(&(entry.len() as u32).to_le_bytes());
            comment.extend_from_slice(entry.as_bytes());

            // VORBIS_COMMENT block (type 4, last = 0x84)
            let len = comment.len() as u32;
            flac.push(0x84);
            flac.push(((len >> 16) & 0xFF) as u8);
            flac.push(((len >> 8) & 0xFF) as u8);
            flac.push((len & 0xFF) as u8);
            flac.extend_from_slice(&comment);
        }

        // Minimal FLAC frame header (sync, 4096 samples, 44.1 kHz, mono, 16-bit, frame 0, CRC-8)
        let header = [0xFF_u8, 0xF8, 0xC9, 0x08, 0x00];
        let mut crc = 0_u8;
        for &byte in &header {
            crc ^= byte;
            for _ in 0..8 {
                crc = if (crc & 0x80) != 0 {
                    (crc << 1) ^ 0x07
                } else {
                    crc << 1
                };
            }
        }
        flac.extend_from_slice(&header);
        flac.push(crc);

        flac
    }

    #[test]
    fn reads_trimmed_track_title_from_tagged_audio_and_returns_none_when_untagged() {
        let dir = tempdir().expect("tempdir");

        let tagged = dir.path().join("track_01.flac");
        fs::write(&tagged, build_flac(Some("  Nocturne in Eb  "))).expect("write tagged flac");
        assert_eq!(read_audio_title(&tagged).as_deref(), Some("Nocturne in Eb"));

        let untagged = dir.path().join("track_02.flac");
        fs::write(&untagged, build_flac(None)).expect("write untagged flac");
        assert_eq!(read_audio_title(&untagged), None);

        let missing = dir.path().join("does_not_exist.flac");
        assert_eq!(read_audio_title(&missing), None);
    }
}
