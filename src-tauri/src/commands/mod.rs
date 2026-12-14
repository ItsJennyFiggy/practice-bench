pub mod audio;
pub mod library;
pub mod preferences;

use std::fmt;
use std::fs;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;

use crate::audio::{AudioError, AudioOutputHost, PlaybackSession};
use crate::library::{LibraryError, LibraryStore};

const LIBRARY_DB_FILENAME: &str = "practice-bench.sqlite3";
const DEFAULT_AUDIO_SAMPLE_RATE: u32 = 48_000;
const DEFAULT_AUDIO_CHANNELS: u16 = 2;

/// Structured error returned across the Tauri IPC boundary.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<LibraryError> for AppError {
    fn from(err: LibraryError) -> Self {
        let code = match &err {
            LibraryError::Db(_) => "db",
            LibraryError::Io(_) => "io",
            LibraryError::InvalidInput(_) => "invalid_input",
            LibraryError::NotFound { .. } => "not_found",
            LibraryError::InvalidExport(_) => "invalid_export",
            LibraryError::LastTrackGuard { .. } => "last_track_guard",
            LibraryError::FingerprintMismatch { .. } => "fingerprint_mismatch",
        };
        Self {
            code,
            message: err.to_string(),
        }
    }
}

impl From<AudioError> for AppError {
    fn from(err: AudioError) -> Self {
        let code = match &err {
            AudioError::Io(_) => "io",
            AudioError::Decode(_) => "audio_decode",
            AudioError::UnsupportedTrack(_) => "unsupported_track",
            AudioError::InvalidInput(_) => "invalid_input",
            AudioError::Output(_) => "audio_output",
        };
        Self {
            code,
            message: err.to_string(),
        }
    }
}

/// Thread-safe backend state managed by Tauri for IPC command handlers.
pub struct AppState {
    library: Mutex<LibraryStore>,
    audio_session: Mutex<PlaybackSession>,
    audio_host: AudioOutputHost,
}

impl AppState {
    /// Opens or creates the persistent SQLite library database inside `data_dir`.
    pub fn open_in_dir(data_dir: &Path) -> Result<Self, AppError> {
        fs::create_dir_all(data_dir).map_err(LibraryError::from)?;
        let store = LibraryStore::open_file(&data_dir.join(LIBRARY_DB_FILENAME))?;
        Self::from_store(store)
    }

    /// Creates an in-memory `AppState` backed by a fresh SQLite library store.
    pub fn in_memory() -> Result<Self, AppError> {
        let store = LibraryStore::open_in_memory()?;
        Self::from_store(store)
    }

    fn from_store(store: LibraryStore) -> Result<Self, AppError> {
        let audio_session =
            PlaybackSession::new(DEFAULT_AUDIO_SAMPLE_RATE, DEFAULT_AUDIO_CHANNELS)?;
        let audio_host = AudioOutputHost::new()?;
        Ok(Self {
            library: Mutex::new(store),
            audio_session: Mutex::new(audio_session),
            audio_host,
        })
    }

    /// Executes `f` under the library store lock, mapping poison and domain errors to `AppError`.
    pub fn with_library<T>(
        &self,
        f: impl FnOnce(&mut LibraryStore) -> Result<T, LibraryError>,
    ) -> Result<T, AppError> {
        let mut store = self.library.lock().map_err(|_| AppError {
            code: "internal",
            message: "library state lock poisoned".to_string(),
        })?;
        f(&mut store).map_err(Into::into)
    }

    /// Executes `f` under the audio session lock, mapping poison and domain errors to `AppError`.
    pub fn with_audio_session<T>(
        &self,
        f: impl FnOnce(&mut PlaybackSession) -> Result<T, AudioError>,
    ) -> Result<T, AppError> {
        let mut session = self.audio_session.lock().map_err(|_| AppError {
            code: "internal",
            message: "audio session lock poisoned".to_string(),
        })?;
        f(&mut session).map_err(Into::into)
    }

    pub fn audio_host(&self) -> &AudioOutputHost {
        &self.audio_host
    }
}
