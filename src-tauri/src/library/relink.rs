use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{TransactionBehavior, params};

use super::fingerprint::fingerprint_file;
use super::models::{LibraryError, SiblingRelinkCandidate, Track};
use super::store::{LibraryStore, next_song_timestamp, query_song, query_track, row_to_track};

impl LibraryStore {
    /// Returns whether a track's recorded file path currently exists as a regular file on disk.
    pub fn is_track_online(&self, track_id: &str) -> Result<bool, LibraryError> {
        let track = query_track(self.connection(), track_id)?;
        Ok(is_regular_file(&track.file_path))
    }

    /// Lists all tracks whose file paths are missing from disk without mutating library metadata.
    pub fn list_offline_tracks(&self) -> Result<Vec<Track>, LibraryError> {
        let mut stmt = self.connection().prepare(
            "SELECT id, song_id, label, file_path, file_size, fingerprint, default_bpm, volume_override, tempo_ratio, pitch_semitones, fine_tune_cents, sort_order, created_at, updated_at
             FROM tracks ORDER BY song_id ASC, sort_order ASC, created_at ASC",
        )?;
        let tracks = stmt
            .query_map([], row_to_track)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(tracks
            .into_iter()
            .filter(|track| !is_regular_file(&track.file_path))
            .collect())
    }

    /// Updates a track's disk location read-only after verifying partial file fingerprint parity.
    pub fn relink_track(
        &mut self,
        track_id: &str,
        new_path: &Path,
        allow_fingerprint_mismatch: bool,
    ) -> Result<Track, LibraryError> {
        let new_path_str = new_path
            .to_str()
            .map(ToOwned::to_owned)
            .ok_or(LibraryError::InvalidInput("audio path must be valid UTF-8"))?;
        let fingerprint = fingerprint_file(new_path)?;
        let file_size_i64 = i64::try_from(fingerprint.file_size)
            .map_err(|_| LibraryError::InvalidInput("file size exceeds SQLite integer range"))?;

        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut track = query_track(&tx, track_id)?;
        let song = query_song(&tx, &track.song_id)?;

        if !allow_fingerprint_mismatch && fingerprint.hash != track.fingerprint {
            return Err(LibraryError::FingerprintMismatch {
                track_id: track.id,
                expected: track.fingerprint,
                actual: fingerprint.hash,
            });
        }

        let updated_at = next_song_timestamp(&tx, song.updated_at.max(track.updated_at))?;
        tx.execute(
            "UPDATE tracks
             SET file_path = ?1, file_size = ?2, fingerprint = ?3, updated_at = ?4
             WHERE id = ?5",
            params![
                new_path_str,
                file_size_i64,
                fingerprint.hash,
                updated_at,
                track_id
            ],
        )?;
        tx.execute(
            "UPDATE songs SET updated_at = ?1 WHERE id = ?2",
            params![updated_at, song.id],
        )?;
        tx.commit()?;

        track.file_path = new_path_str;
        track.file_size = fingerprint.file_size;
        track.fingerprint = fingerprint.hash;
        track.updated_at = updated_at;
        Ok(track)
    }

    /// Scans direct regular files in `directory` for other offline tracks matching by fingerprint.
    pub fn discover_sibling_relinks(
        &self,
        directory: &Path,
        exclude_track_id: Option<&str>,
    ) -> Result<Vec<SiblingRelinkCandidate>, LibraryError> {
        if !fs::metadata(directory)?.is_dir() {
            return Err(LibraryError::InvalidInput(
                "relink search path must be a directory",
            ));
        }

        let offline: Vec<Track> = self
            .list_offline_tracks()?
            .into_iter()
            .filter(|track| Some(track.id.as_str()) != exclude_track_id)
            .collect();
        if offline.is_empty() {
            return Ok(Vec::new());
        }

        let needed_sizes: HashSet<u64> = offline.iter().map(|track| track.file_size).collect();
        let mut candidate_paths: Vec<PathBuf> = Vec::new();
        for entry_res in fs::read_dir(directory)? {
            let Ok(entry) = entry_res else {
                continue;
            };
            let entry_path = entry.path();
            if let Ok(meta) = fs::metadata(&entry_path)
                && meta.is_file()
                && needed_sizes.contains(&meta.len())
            {
                candidate_paths.push(entry_path);
            }
        }
        candidate_paths.sort();

        let mut matched_by_fingerprint: HashMap<String, String> = HashMap::new();
        for candidate in candidate_paths {
            let Some(path_str) = candidate.to_str().map(ToOwned::to_owned) else {
                continue;
            };
            if let Ok(fp) = fingerprint_file(&candidate) {
                matched_by_fingerprint.entry(fp.hash).or_insert(path_str);
            }
        }

        Ok(offline
            .into_iter()
            .filter_map(|track| {
                matched_by_fingerprint
                    .get(&track.fingerprint)
                    .map(|matched_path| SiblingRelinkCandidate {
                        track_id: track.id,
                        song_id: track.song_id,
                        label: track.label,
                        old_path: track.file_path,
                        matched_path: matched_path.clone(),
                    })
            })
            .collect())
    }
}

fn is_regular_file(path: &str) -> bool {
    fs::metadata(path)
        .map(|meta| meta.is_file())
        .unwrap_or(false)
}
