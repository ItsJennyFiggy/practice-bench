use std::fmt::Write as _;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use sha2::{Digest, Sha256};

use super::models::{FileFingerprint, LibraryError};

const CHUNK_BYTES: usize = 65_536;

/// Computes a lightweight read-only partial fingerprint (`size` + first/last 64 KiB SHA-256).
pub fn fingerprint_file(path: &Path) -> Result<FileFingerprint, LibraryError> {
    let mut file = File::open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Err(LibraryError::InvalidInput(
            "audio path must be a regular file",
        ));
    }
    let len = meta.len();

    let mut hasher = Sha256::new();
    hasher.update(len.to_le_bytes());

    let head_len = usize::try_from(len.min(CHUNK_BYTES as u64)).unwrap_or(CHUNK_BYTES);
    let mut buf = vec![0_u8; head_len];
    file.read_exact(&mut buf)?;
    hasher.update(&buf);

    let remaining = len.saturating_sub(head_len as u64);
    if remaining > 0 {
        let tail_len = usize::try_from(remaining.min(CHUNK_BYTES as u64)).unwrap_or(CHUNK_BYTES);
        file.seek(SeekFrom::Start(len - tail_len as u64))?;
        let mut tail = vec![0_u8; tail_len];
        file.read_exact(&mut tail)?;
        hasher.update(&tail);
    }

    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(&mut hex, "{byte:02x}");
    }

    Ok(FileFingerprint {
        file_size: len,
        hash: format!("{len}:{hex}"),
    })
}

/// Derives a clean UI display name from an audio file stem without modifying disk state.
pub fn default_display_name(path: &Path) -> String {
    path.file_stem()
        .and_then(|stem| stem.to_str())
        .map(str::trim)
        .filter(|stem| !stem.is_empty())
        .unwrap_or("Untitled")
        .to_string()
}
