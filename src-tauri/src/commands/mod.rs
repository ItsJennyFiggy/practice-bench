pub mod library;
pub mod preferences;

use std::fs;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;

use crate::library::{LibraryError, LibraryStore};

const LIBRARY_DB_FILENAME: &str = "practice-bench.sqlite3";

/// Structured error returned across the Tauri IPC boundary.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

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

/// Thread-safe backend state managed by Tauri for IPC command handlers.
pub struct AppState {
    library: Mutex<LibraryStore>,
}

impl AppState {
    /// Opens or creates the persistent SQLite library database inside `data_dir`.
    pub fn open_in_dir(data_dir: &Path) -> Result<Self, LibraryError> {
        fs::create_dir_all(data_dir)?;
        let store = LibraryStore::open_file(&data_dir.join(LIBRARY_DB_FILENAME))?;
        Ok(Self {
            library: Mutex::new(store),
        })
    }

    /// Creates an in-memory `AppState` backed by a fresh SQLite library store.
    pub fn in_memory() -> Result<Self, LibraryError> {
        let store = LibraryStore::open_in_memory()?;
        Ok(Self {
            library: Mutex::new(store),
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
}
