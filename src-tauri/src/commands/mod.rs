pub mod audio;
pub mod library;
pub mod midi;
pub mod preferences;

use std::fmt;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

use serde::Serialize;

use crate::audio::{AudioError, AudioOutputHost, PlaybackSession};
use crate::library::{LibraryError, LibraryStore};
use crate::midi::{LiveMidiSession, MidiBridgeError, MidiRuntime};

const LIBRARY_DB_FILENAME: &str = "practice-bench.sqlite3";
const DEFAULT_AUDIO_SAMPLE_RATE: u32 = 48_000;
const DEFAULT_AUDIO_CHANNELS: u16 = 2;

macro_rules! define_app_error_codes {
    ($(($variant:ident, $wire:literal)),+ $(,)?) => {
        /// Stable wire error codes returned across the Tauri IPC boundary.
        ///
        /// Any variant added or renamed here must also update `shared/ipc-error-codes.json`
        /// and `src/lib/api.ts` (enforced by both `cargo test` and `npm test`).
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
        #[serde(rename_all = "snake_case")]
        pub enum AppErrorCode {
            $($variant,)+
        }

        impl AppErrorCode {
            /// All backend IPC error codes; compared against `shared/ipc-error-codes.json` in tests.
            pub const ALL: &'static [Self] = &[$(Self::$variant,)+];

            pub const fn as_str(self) -> &'static str {
                match self {
                    $(Self::$variant => $wire,)+
                }
            }
        }
    };
}

define_app_error_codes!(
    (Db, "db"),
    (Io, "io"),
    (InvalidInput, "invalid_input"),
    (NotFound, "not_found"),
    (InvalidExport, "invalid_export"),
    (LastTrackGuard, "last_track_guard"),
    (FingerprintMismatch, "fingerprint_mismatch"),
    (AudioDecode, "audio_decode"),
    (UnsupportedTrack, "unsupported_track"),
    (AudioOutput, "audio_output"),
    (MidiInit, "midi_init"),
    (MidiConnect, "midi_connect"),
    (MidiPortNotFound, "midi_port_not_found"),
    (Internal, "internal"),
);

impl fmt::Display for AppErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Structured error returned across the Tauri IPC boundary.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppError {
    pub code: AppErrorCode,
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
            LibraryError::Db(_) => AppErrorCode::Db,
            LibraryError::Io(_) => AppErrorCode::Io,
            LibraryError::InvalidInput(_) => AppErrorCode::InvalidInput,
            LibraryError::NotFound { .. } => AppErrorCode::NotFound,
            LibraryError::InvalidExport(_) => AppErrorCode::InvalidExport,
            LibraryError::LastTrackGuard { .. } => AppErrorCode::LastTrackGuard,
            LibraryError::FingerprintMismatch { .. } => AppErrorCode::FingerprintMismatch,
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
            AudioError::Io(_) => AppErrorCode::Io,
            AudioError::Decode(_) => AppErrorCode::AudioDecode,
            AudioError::UnsupportedTrack(_) => AppErrorCode::UnsupportedTrack,
            AudioError::InvalidInput(_) => AppErrorCode::InvalidInput,
            AudioError::Output(_) => AppErrorCode::AudioOutput,
        };
        Self {
            code,
            message: err.to_string(),
        }
    }
}

impl From<MidiBridgeError> for AppError {
    fn from(err: MidiBridgeError) -> Self {
        let code = match &err {
            MidiBridgeError::Init(_) => AppErrorCode::MidiInit,
            MidiBridgeError::Connect(_) => AppErrorCode::MidiConnect,
            MidiBridgeError::PortNotFound(_) => AppErrorCode::MidiPortNotFound,
        };
        Self {
            code,
            message: err.to_string(),
        }
    }
}

impl From<crate::midi::InvalidTriggerSpec> for AppError {
    fn from(err: crate::midi::InvalidTriggerSpec) -> Self {
        Self {
            code: AppErrorCode::InvalidInput,
            message: err.to_string(),
        }
    }
}

impl From<crate::midi::InvalidChordWindow> for AppError {
    fn from(err: crate::midi::InvalidChordWindow) -> Self {
        Self {
            code: AppErrorCode::InvalidInput,
            message: err.to_string(),
        }
    }
}

/// Thread-safe backend state managed by Tauri for IPC command handlers.
pub struct AppState {
    library: Mutex<LibraryStore>,
    audio_session: Mutex<PlaybackSession>,
    audio_host: AudioOutputHost,
    audio_load_gen: AtomicU64,
    midi_runtime: Arc<Mutex<MidiRuntime>>,
    midi_session: Mutex<Option<LiveMidiSession>>,
    midi_lifecycle: Mutex<()>,
    midi_disconnect_requested: Arc<AtomicBool>,
    midi_epoch: Instant,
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

    /// Creates an in-memory `AppState` with a custom `AudioOutputHost` for hardware-free
    /// command-level audio tests.
    pub fn in_memory_with_audio_host(audio_host: AudioOutputHost) -> Result<Self, AppError> {
        let store = LibraryStore::open_in_memory()?;
        Self::from_store_with_audio_host(store, audio_host)
    }

    fn from_store(store: LibraryStore) -> Result<Self, AppError> {
        let audio_host = AudioOutputHost::new()?;
        Self::from_store_with_audio_host(store, audio_host)
    }

    fn from_store_with_audio_host(
        store: LibraryStore,
        audio_host: AudioOutputHost,
    ) -> Result<Self, AppError> {
        let audio_session =
            PlaybackSession::new(DEFAULT_AUDIO_SAMPLE_RATE, DEFAULT_AUDIO_CHANNELS)?;
        Ok(Self {
            library: Mutex::new(store),
            audio_session: Mutex::new(audio_session),
            audio_host,
            audio_load_gen: AtomicU64::new(0),
            midi_runtime: Arc::new(Mutex::new(MidiRuntime::new())),
            midi_session: Mutex::new(None),
            midi_lifecycle: Mutex::new(()),
            midi_disconnect_requested: Arc::new(AtomicBool::new(false)),
            midi_epoch: Instant::now(),
        })
    }

    /// Executes `f` under the library store lock, mapping poison and domain errors to `AppError`.
    pub fn with_library<T>(
        &self,
        f: impl FnOnce(&mut LibraryStore) -> Result<T, LibraryError>,
    ) -> Result<T, AppError> {
        let mut store = self.library.lock().map_err(|_| AppError {
            code: AppErrorCode::Internal,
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
            code: AppErrorCode::Internal,
            message: "audio session lock poisoned".to_string(),
        })?;
        f(&mut session).map_err(Into::into)
    }

    pub fn audio_host(&self) -> &AudioOutputHost {
        &self.audio_host
    }

    pub fn begin_audio_load(&self) -> u64 {
        self.audio_load_gen.fetch_add(1, Ordering::AcqRel) + 1
    }

    pub fn is_current_audio_load(&self, generation: u64) -> bool {
        self.audio_load_gen.load(Ordering::Acquire) == generation
    }

    /// Executes `f` under the MIDI runtime lock, mapping poison and bridge errors to `AppError`.
    pub fn with_midi_runtime<T>(
        &self,
        f: impl FnOnce(&mut MidiRuntime) -> Result<T, MidiBridgeError>,
    ) -> Result<T, AppError> {
        let mut runtime = self.midi_runtime.lock().map_err(|_| AppError {
            code: AppErrorCode::Internal,
            message: "midi runtime lock poisoned".to_string(),
        })?;
        f(&mut runtime).map_err(Into::into)
    }

    pub(crate) fn midi_runtime_arc(&self) -> Arc<Mutex<MidiRuntime>> {
        Arc::clone(&self.midi_runtime)
    }

    pub(crate) fn lock_midi_lifecycle(&self) -> Result<MutexGuard<'_, ()>, AppError> {
        self.midi_lifecycle.lock().map_err(|_| AppError {
            code: AppErrorCode::Internal,
            message: "midi lifecycle lock poisoned".to_string(),
        })
    }

    pub fn request_midi_disconnect(&self) {
        self.midi_disconnect_requested
            .store(true, Ordering::Release);
    }

    pub fn clear_midi_disconnect_request(&self) {
        self.midi_disconnect_requested
            .store(false, Ordering::Release);
    }

    pub fn is_midi_disconnect_requested(&self) -> bool {
        self.midi_disconnect_requested.load(Ordering::Acquire)
    }

    pub(crate) fn midi_disconnect_flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.midi_disconnect_requested)
    }

    // Drop any previous OS MIDI connection after releasing `midi_session` lock to avoid callback deadlock.
    pub(crate) fn replace_midi_session(
        &self,
        next: Option<LiveMidiSession>,
    ) -> Result<(), AppError> {
        let previous = {
            let mut guard = self.midi_session.lock().map_err(|_| AppError {
                code: AppErrorCode::Internal,
                message: "midi session lock poisoned".to_string(),
            })?;
            std::mem::replace(&mut *guard, next)
        };
        drop(previous);
        Ok(())
    }

    pub fn midi_epoch(&self) -> Instant {
        self.midi_epoch
    }

    pub fn midi_now_ms(&self) -> u64 {
        u64::try_from(self.midi_epoch.elapsed().as_millis()).unwrap_or(u64::MAX)
    }
}
