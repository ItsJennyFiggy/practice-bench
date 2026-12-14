use std::path::Path;

use tauri::State;

use crate::audio::{
    AudioError, AudioOutputDeviceInfo, AudioStreamInfo, CheckpointMarker, ClickSound,
    LoadedTrackAudio, MixerSettings, TransportSnapshot, decode_audio_file, list_output_devices,
};
use crate::commands::{AppError, AppState};
use crate::library::Checkpoint;

fn to_marker(cp: Checkpoint) -> CheckpointMarker {
    CheckpointMarker {
        id: cp.id,
        timestamp_ms: cp.timestamp_ms,
        bpm_override: cp.bpm_override,
        count_in_beats: cp.count_in_beats,
        cue_during_playback: cp.cue_during_playback,
    }
}

#[tauri::command(async)]
pub fn load_track_audio(
    state: State<'_, AppState>,
    track_id: String,
    waveform_buckets: usize,
) -> Result<LoadedTrackAudio, AppError> {
    let (track, checkpoints) = state.with_library(|store| {
        let track = store.get_track(&track_id)?;
        let checkpoints = store.list_checkpoints(&track_id)?;
        Ok((track, checkpoints))
    })?;
    let decoded = decode_audio_file(Path::new(&track.file_path))?;
    let markers: Vec<CheckpointMarker> = checkpoints.into_iter().map(to_marker).collect();
    state.with_audio_session(|session| {
        session.load_decoded_track(
            track.id,
            decoded,
            track.default_bpm,
            markers,
            waveform_buckets,
        )
    })
}

#[tauri::command(async)]
pub fn unload_track_audio(state: State<'_, AppState>) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.unload_track())
}

#[tauri::command(async)]
pub fn sync_active_track_markers(
    state: State<'_, AppState>,
    track_id: String,
) -> Result<TransportSnapshot, AppError> {
    let (track, checkpoints) = state.with_library(|store| {
        let track = store.get_track(&track_id)?;
        let checkpoints = store.list_checkpoints(&track_id)?;
        Ok((track, checkpoints))
    })?;
    let markers: Vec<CheckpointMarker> = checkpoints.into_iter().map(to_marker).collect();
    state.with_audio_session(|session| {
        if session.active_track_id() == Some(track.id.as_str()) {
            session.sync_markers(track.default_bpm, markers)
        } else {
            session.snapshot()
        }
    })
}

#[tauri::command(async)]
pub fn set_playing(
    state: State<'_, AppState>,
    playing: bool,
) -> Result<TransportSnapshot, AppError> {
    if playing {
        let renderer = state.with_audio_session(|session| {
            if session.active_track_id().is_none() {
                return Err(AudioError::InvalidInput("no track loaded"));
            }
            Ok(session.renderer())
        })?;
        state.audio_host().ensure_open(None, renderer)?;
    }
    state.with_audio_session(|session| session.set_playing(playing))
}

#[tauri::command(async)]
pub fn seek_ms(
    state: State<'_, AppState>,
    position_ms: u64,
) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.seek_ms(position_ms))
}

#[tauri::command(async)]
pub fn jump_to_checkpoint(
    state: State<'_, AppState>,
    checkpoint_id: String,
) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.jump_to_checkpoint(&checkpoint_id))
}

#[tauri::command(async)]
pub fn restart_checkpoint(state: State<'_, AppState>) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.restart_checkpoint())
}

#[tauri::command(async)]
pub fn previous_checkpoint(state: State<'_, AppState>) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.previous_checkpoint())
}

#[tauri::command(async)]
pub fn next_checkpoint(state: State<'_, AppState>) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.next_checkpoint())
}

#[tauri::command(async)]
pub fn get_transport_snapshot(state: State<'_, AppState>) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.snapshot())
}

#[tauri::command(async)]
pub fn set_mixer(state: State<'_, AppState>, mixer: MixerSettings) -> Result<(), AppError> {
    state.with_audio_session(|session| session.set_mixer(mixer))
}

#[tauri::command(async)]
pub fn set_click_sound(state: State<'_, AppState>, sound: ClickSound) -> Result<(), AppError> {
    state.with_audio_session(|session| session.set_click_sound(sound))
}

#[tauri::command(async)]
pub fn list_audio_output_devices() -> Result<Vec<AudioOutputDeviceInfo>, AppError> {
    list_output_devices().map_err(Into::into)
}

#[tauri::command(async)]
pub fn select_audio_output_device(
    state: State<'_, AppState>,
    device_name: Option<String>,
) -> Result<AudioStreamInfo, AppError> {
    let renderer = state.with_audio_session(|session| Ok(session.renderer()))?;
    state
        .audio_host()
        .open(device_name, renderer)
        .map_err(Into::into)
}
