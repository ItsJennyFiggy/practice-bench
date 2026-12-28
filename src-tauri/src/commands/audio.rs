use std::path::Path;

use tauri::{AppHandle, Emitter, State};

use crate::audio::{
    AudioDeviceChange, AudioError, AudioOutputDeviceInfo, AudioStreamInfo, CheckpointMarker,
    ClickSound, DecodedAudio, LoadedTrackAudio, LoopSettings, MixerSettings, PlaybackDspParams,
    SpeedRampConfig, TransportSnapshot, WaveformOverview, decode_audio_file, list_output_devices,
};
use crate::commands::{AppError, AppState};
use crate::library::Checkpoint;

/// Event emitted when the OS audio output list, default output device, or live stream state
/// changes so the frontend can immediately refresh devices and active output metadata.
pub const AUDIO_OUTPUT_CHANGED_EVENT: &str = "audio://output-changed";

fn to_marker(cp: Checkpoint) -> CheckpointMarker {
    CheckpointMarker {
        id: cp.id,
        timestamp_ms: cp.timestamp_ms,
        bpm_override: cp.bpm_override,
        count_in_beats: cp.count_in_beats,
        cue_during_playback: cp.cue_during_playback,
    }
}

/// Decodes a track outside the audio lock while immediately stopping any active playback.
pub fn load_track_audio_with_decoder(
    state: &AppState,
    track_id: String,
    waveform_buckets: usize,
    decode: impl FnOnce(&Path) -> Result<DecodedAudio, AudioError>,
) -> Result<LoadedTrackAudio, AppError> {
    let track = state.with_library(|store| store.get_track(&track_id))?;
    let load_gen = state.with_audio_session(|session| {
        let generation = state.begin_audio_load();
        session.unload_track()?;
        Ok(generation)
    })?;

    let decoded = decode(Path::new(&track.file_path))?;
    if !state.is_current_audio_load(load_gen) {
        return state.with_audio_session(|session| {
            Ok(LoadedTrackAudio {
                track_id: track.id,
                duration_ms: decoded.duration_ms,
                waveform: WaveformOverview {
                    duration_ms: decoded.duration_ms,
                    sample_rate: decoded.sample_rate,
                    channels: decoded.channels,
                    peaks: Vec::new(),
                    rms: Vec::new(),
                },
                snapshot: session.snapshot()?,
            })
        });
    }

    let (fresh_track, checkpoints) = state.with_library(|store| {
        let t = store.get_track(&track_id)?;
        let cps = store.list_checkpoints(&track_id)?;
        Ok((t, cps))
    })?;
    let markers: Vec<CheckpointMarker> = checkpoints.into_iter().map(to_marker).collect();
    state.with_audio_session(|session| {
        if !state.is_current_audio_load(load_gen) {
            return Ok(LoadedTrackAudio {
                track_id: fresh_track.id,
                duration_ms: decoded.duration_ms,
                waveform: WaveformOverview {
                    duration_ms: decoded.duration_ms,
                    sample_rate: decoded.sample_rate,
                    channels: decoded.channels,
                    peaks: Vec::new(),
                    rms: Vec::new(),
                },
                snapshot: session.snapshot()?,
            });
        }
        session.load_decoded_track(
            fresh_track.id,
            decoded,
            fresh_track.default_bpm,
            markers,
            waveform_buckets,
        )
    })
}

/// Invalidates in-flight audio loads and silences the active track.
pub fn unload_track_audio_state(state: &AppState) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| {
        state.begin_audio_load();
        session.unload_track()
    })
}

#[tauri::command(async)]
pub fn load_track_audio(
    state: State<'_, AppState>,
    track_id: String,
    waveform_buckets: usize,
) -> Result<LoadedTrackAudio, AppError> {
    load_track_audio_with_decoder(&state, track_id, waveform_buckets, decode_audio_file)
}

#[tauri::command(async)]
pub fn unload_track_audio(state: State<'_, AppState>) -> Result<TransportSnapshot, AppError> {
    unload_track_audio_state(&state)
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
        state.audio_host().ensure_open(renderer)?;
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

/// Validates and applies live tempo/pitch DSP parameters to the active audio session.
pub fn set_playback_dsp_state(
    state: &AppState,
    params: PlaybackDspParams,
) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.set_playback_dsp(params))
}

#[tauri::command(async)]
pub fn set_playback_dsp(
    state: State<'_, AppState>,
    params: PlaybackDspParams,
) -> Result<TransportSnapshot, AppError> {
    set_playback_dsp_state(&state, params)
}

#[tauri::command(async)]
pub fn set_loop_bounds(
    state: State<'_, AppState>,
    start_ms: u64,
    end_ms: u64,
) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.set_loop_bounds(start_ms, end_ms))
}

#[tauri::command(async)]
pub fn clear_loop_bounds(state: State<'_, AppState>) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.clear_loop_bounds())
}

#[tauri::command(async)]
pub fn set_loop_config(
    state: State<'_, AppState>,
    enabled: bool,
    settings: Option<LoopSettings>,
) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.set_loop_config(enabled, settings))
}

#[tauri::command(async)]
pub fn set_speed_ramp(
    state: State<'_, AppState>,
    enabled: bool,
    config: Option<SpeedRampConfig>,
) -> Result<TransportSnapshot, AppError> {
    state.with_audio_session(|session| session.set_speed_ramp(enabled, config))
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

/// Testable orchestration for OS audio hardware changes: re-opens the stream on the new OS
/// default only when `default_output_changed` is set (and the host follows System Default),
/// then notifies listeners with the resulting active stream info.
pub fn handle_audio_device_change_with(
    state: &AppState,
    change: AudioDeviceChange,
    emit_output_changed: impl FnOnce(Option<AudioStreamInfo>),
) {
    let info = if change.default_output_changed {
        let Ok(renderer) = state.with_audio_session(|session| Ok(session.renderer())) else {
            emit_output_changed(None);
            return;
        };
        state
            .audio_host()
            .handle_default_output_changed(renderer)
            .ok()
            .flatten()
    } else {
        state.audio_host().active_stream_info()
    };
    emit_output_changed(info);
}

pub(crate) fn handle_audio_device_change(
    app: &AppHandle,
    state: &AppState,
    change: AudioDeviceChange,
) {
    handle_audio_device_change_with(state, change, |info| {
        let _ = app.emit(AUDIO_OUTPUT_CHANGED_EVENT, info);
    });
}
