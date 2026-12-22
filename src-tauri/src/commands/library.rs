use std::path::Path;

use tauri::State;

use crate::audio::read_audio_title;
use crate::commands::{AppError, AppState};
use crate::library::{Checkpoint, LibraryImportSummary, SiblingRelinkCandidate, Song, Track};

#[tauri::command(async)]
pub fn list_songs(state: State<'_, AppState>) -> Result<Vec<Song>, AppError> {
    state.with_library(|store| store.list_songs())
}

#[tauri::command(async)]
pub fn get_song(state: State<'_, AppState>, song_id: String) -> Result<Song, AppError> {
    state.with_library(|store| store.get_song(&song_id))
}

#[tauri::command(async)]
pub fn get_track(state: State<'_, AppState>, track_id: String) -> Result<Track, AppError> {
    state.with_library(|store| store.get_track(&track_id))
}

#[tauri::command(async)]
pub fn list_tracks(state: State<'_, AppState>, song_id: String) -> Result<Vec<Track>, AppError> {
    state.with_library(|store| store.list_tracks(&song_id))
}

#[tauri::command(async)]
pub fn import_track_as_song(
    state: State<'_, AppState>,
    path: String,
    title: Option<String>,
    label: Option<String>,
    default_bpm: Option<f64>,
) -> Result<(Song, Track), AppError> {
    let path_ref = Path::new(&path);
    let metadata_title = if title.is_none() || label.is_none() {
        read_audio_title(path_ref)
    } else {
        None
    };
    state.with_library(|store| {
        store.import_track_as_song(
            path_ref,
            title.as_deref().or(metadata_title.as_deref()),
            label.as_deref().or(metadata_title.as_deref()),
            default_bpm,
        )
    })
}

#[tauri::command(async)]
pub fn add_version(
    state: State<'_, AppState>,
    song_id: String,
    path: String,
    label: Option<String>,
    default_bpm: Option<f64>,
) -> Result<Track, AppError> {
    let path_ref = Path::new(&path);
    let metadata_title = if label.is_none() {
        read_audio_title(path_ref)
    } else {
        None
    };
    state.with_library(|store| {
        store.add_version(
            &song_id,
            path_ref,
            label.as_deref().or(metadata_title.as_deref()),
            default_bpm,
        )
    })
}

#[tauri::command(async)]
pub fn rename_song(
    state: State<'_, AppState>,
    song_id: String,
    new_title: String,
) -> Result<Song, AppError> {
    state.with_library(|store| store.rename_song(&song_id, &new_title))
}

#[tauri::command(async)]
pub fn rename_track(
    state: State<'_, AppState>,
    track_id: String,
    new_label: String,
) -> Result<Track, AppError> {
    state.with_library(|store| store.rename_track(&track_id, &new_label))
}

#[tauri::command(async)]
pub fn set_track_default_bpm(
    state: State<'_, AppState>,
    track_id: String,
    default_bpm: Option<f64>,
) -> Result<Track, AppError> {
    state.with_library(|store| store.set_track_default_bpm(&track_id, default_bpm))
}

#[tauri::command(async)]
pub fn set_active_track(
    state: State<'_, AppState>,
    song_id: String,
    track_id: String,
) -> Result<Song, AppError> {
    state.with_library(|store| store.set_active_track(&song_id, &track_id))
}

#[tauri::command(async)]
pub fn move_track(
    state: State<'_, AppState>,
    track_id: String,
    target_song_id: String,
    confirm_empty_source: bool,
) -> Result<Track, AppError> {
    state.with_library(|store| store.move_track(&track_id, &target_song_id, confirm_empty_source))
}

#[tauri::command(async)]
pub fn delete_track(
    state: State<'_, AppState>,
    track_id: String,
    confirm_empty_song: bool,
) -> Result<Option<Song>, AppError> {
    state.with_library(|store| store.delete_track(&track_id, confirm_empty_song))
}

#[tauri::command(async)]
pub fn delete_song(state: State<'_, AppState>, song_id: String) -> Result<(), AppError> {
    state.with_library(|store| store.delete_song(&song_id))
}

#[tauri::command(async)]
pub fn list_checkpoints(
    state: State<'_, AppState>,
    track_id: String,
) -> Result<Vec<Checkpoint>, AppError> {
    state.with_library(|store| store.list_checkpoints(&track_id))
}

#[tauri::command(async)]
pub fn add_checkpoint(
    state: State<'_, AppState>,
    track_id: String,
    name: String,
    timestamp_ms: u64,
    bpm_override: Option<f64>,
    count_in_beats: u32,
    cue_during_playback: bool,
) -> Result<Checkpoint, AppError> {
    state.with_library(|store| {
        store.add_checkpoint(
            &track_id,
            &name,
            timestamp_ms,
            bpm_override,
            count_in_beats,
            cue_during_playback,
        )
    })
}

#[tauri::command(async)]
pub fn update_checkpoint(
    state: State<'_, AppState>,
    checkpoint_id: String,
    name: String,
    timestamp_ms: u64,
    bpm_override: Option<f64>,
    count_in_beats: u32,
    cue_during_playback: bool,
) -> Result<Checkpoint, AppError> {
    state.with_library(|store| {
        store.update_checkpoint(
            &checkpoint_id,
            &name,
            timestamp_ms,
            bpm_override,
            count_in_beats,
            cue_during_playback,
        )
    })
}

#[tauri::command(async)]
pub fn delete_checkpoint(
    state: State<'_, AppState>,
    checkpoint_id: String,
) -> Result<(), AppError> {
    state.with_library(|store| store.delete_checkpoint(&checkpoint_id))
}

#[tauri::command(async)]
pub fn is_track_online(state: State<'_, AppState>, track_id: String) -> Result<bool, AppError> {
    state.with_library(|store| store.is_track_online(&track_id))
}

#[tauri::command(async)]
pub fn list_offline_tracks(state: State<'_, AppState>) -> Result<Vec<Track>, AppError> {
    state.with_library(|store| store.list_offline_tracks())
}

#[tauri::command(async)]
pub fn relink_track(
    state: State<'_, AppState>,
    track_id: String,
    new_path: String,
    allow_fingerprint_mismatch: bool,
) -> Result<Track, AppError> {
    state.with_library(|store| {
        store.relink_track(&track_id, Path::new(&new_path), allow_fingerprint_mismatch)
    })
}

#[tauri::command(async)]
pub fn discover_sibling_relinks(
    state: State<'_, AppState>,
    folder: String,
    exclude_track_id: Option<String>,
) -> Result<Vec<SiblingRelinkCandidate>, AppError> {
    state.with_library(|store| {
        store.discover_sibling_relinks(Path::new(&folder), exclude_track_id.as_deref())
    })
}

#[tauri::command(async)]
pub fn export_library_to_file(state: State<'_, AppState>, path: String) -> Result<(), AppError> {
    state.with_library(|store| store.export_library_to_file(Path::new(&path)))
}

#[tauri::command(async)]
pub fn import_library_from_file(
    state: State<'_, AppState>,
    path: String,
) -> Result<LibraryImportSummary, AppError> {
    state.with_library(|store| store.import_library_from_file(Path::new(&path)))
}
