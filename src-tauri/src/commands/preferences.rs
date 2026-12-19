use std::collections::BTreeMap;

use tauri::State;

use crate::commands::{AppError, AppState};
use crate::library::MidiBindingRecord;
use crate::midi::PracticeAction;

#[tauri::command(async)]
pub fn list_midi_bindings(
    state: State<'_, AppState>,
    song_id: Option<String>,
) -> Result<Vec<MidiBindingRecord>, AppError> {
    state.with_library(|store| store.list_midi_bindings(song_id.as_deref()))
}

#[tauri::command(async)]
pub fn upsert_global_midi_binding(
    state: State<'_, AppState>,
    action: PracticeAction,
    trigger_spec: String,
) -> Result<MidiBindingRecord, AppError> {
    state.with_library(|store| store.upsert_global_midi_binding(action.as_str(), &trigger_spec))
}

#[tauri::command(async)]
pub fn delete_global_midi_binding(
    state: State<'_, AppState>,
    action: PracticeAction,
) -> Result<(), AppError> {
    state.with_library(|store| store.delete_global_midi_binding(action.as_str()))
}

#[tauri::command(async)]
pub fn upsert_song_midi_override(
    state: State<'_, AppState>,
    song_id: String,
    action: PracticeAction,
    trigger_spec: Option<String>,
    disabled: bool,
) -> Result<MidiBindingRecord, AppError> {
    state.with_library(|store| {
        store.upsert_song_midi_override(
            &song_id,
            action.as_str(),
            trigger_spec.as_deref(),
            disabled,
        )
    })
}

#[tauri::command(async)]
pub fn reset_song_midi_override(
    state: State<'_, AppState>,
    song_id: String,
    action: PracticeAction,
) -> Result<(), AppError> {
    state.with_library(|store| store.reset_song_midi_override(&song_id, action.as_str()))
}

#[tauri::command(async)]
pub fn get_setting(state: State<'_, AppState>, key: String) -> Result<Option<String>, AppError> {
    state.with_library(|store| store.get_setting(&key))
}

#[tauri::command(async)]
pub fn set_setting(state: State<'_, AppState>, key: String, value: String) -> Result<(), AppError> {
    state.with_library(|store| store.set_setting(&key, &value))
}

#[tauri::command(async)]
pub fn delete_setting(state: State<'_, AppState>, key: String) -> Result<(), AppError> {
    state.with_library(|store| store.delete_setting(&key))
}

#[tauri::command(async)]
pub fn list_settings(state: State<'_, AppState>) -> Result<BTreeMap<String, String>, AppError> {
    state.with_library(|store| store.list_settings())
}
