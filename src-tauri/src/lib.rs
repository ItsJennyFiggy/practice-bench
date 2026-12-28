pub mod audio;
pub mod commands;
pub mod library;
pub mod midi;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{Emitter, Manager};

fn resolve_app_data_dir<R: tauri::Runtime>(app: &tauri::App<R>) -> tauri::Result<PathBuf> {
    #[cfg(all(feature = "webdriver-test", debug_assertions))]
    if let Some(override_dir) =
        std::env::var_os("PRACTICE_BENCH_DATA_DIR").filter(|value| !value.is_empty())
    {
        return Ok(PathBuf::from(override_dir));
    }

    app.path().app_data_dir()
}

/// Launches the PracticeBench Tauri application.
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    #[cfg(all(feature = "webdriver-test", debug_assertions))]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());

    builder
        .setup(|app| {
            let data_dir = resolve_app_data_dir(app)?;
            let state = commands::AppState::open_in_dir(&data_dir)?;

            let audio_err_handle = app.handle().clone();
            state
                .audio_host()
                .set_on_output_changed(Arc::new(move |info| {
                    let _ =
                        audio_err_handle.emit(commands::audio::AUDIO_OUTPUT_CHANGED_EVENT, info);
                }));

            app.manage(state);

            let midi_app_handle = app.handle().clone();
            let midi_watcher = midi::MidiDeviceWatcher::start(Arc::new(move || {
                if let Some(state) = midi_app_handle.try_state::<commands::AppState>() {
                    commands::midi::handle_midi_topology_change(&midi_app_handle, &state);
                }
            }))
            .inspect_err(|err| {
                #[allow(clippy::print_stderr)]
                {
                    eprintln!("MIDI device watcher unavailable (falling back to polling): {err}");
                }
            })
            .ok();
            app.manage(midi_watcher);

            let audio_app_handle = app.handle().clone();
            let audio_watcher = audio::AudioDeviceWatcher::start(Arc::new(move |change| {
                if let Some(state) = audio_app_handle.try_state::<commands::AppState>() {
                    commands::audio::handle_audio_device_change(&audio_app_handle, &state, change);
                }
            }))
            .inspect_err(|err| {
                #[allow(clippy::print_stderr)]
                {
                    eprintln!("Audio device watcher unavailable: {err}");
                }
            })
            .ok();
            app.manage(audio_watcher);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::library::list_songs,
            commands::library::get_song,
            commands::library::get_track,
            commands::library::list_tracks,
            commands::library::import_track_as_song,
            commands::library::add_version,
            commands::library::rename_song,
            commands::library::rename_track,
            commands::library::set_track_default_bpm,
            commands::library::set_track_volume_override,
            commands::library::update_track_dsp,
            commands::library::update_track_loop,
            commands::library::update_track_speed_ramp,
            commands::library::set_active_track,
            commands::library::move_track,
            commands::library::delete_track,
            commands::library::delete_song,
            commands::library::list_checkpoints,
            commands::library::add_checkpoint,
            commands::library::update_checkpoint,
            commands::library::delete_checkpoint,
            commands::library::is_track_online,
            commands::library::list_offline_tracks,
            commands::library::relink_track,
            commands::library::discover_sibling_relinks,
            commands::library::export_library_to_file,
            commands::library::import_library_from_file,
            commands::library::reveal_in_finder,
            commands::preferences::list_midi_bindings,
            commands::preferences::upsert_global_midi_binding,
            commands::preferences::delete_global_midi_binding,
            commands::preferences::upsert_song_midi_override,
            commands::preferences::reset_song_midi_override,
            commands::preferences::get_setting,
            commands::preferences::set_setting,
            commands::preferences::delete_setting,
            commands::preferences::list_settings,
            commands::audio::load_track_audio,
            commands::audio::unload_track_audio,
            commands::audio::sync_active_track_markers,
            commands::audio::set_playing,
            commands::audio::seek_ms,
            commands::audio::jump_to_checkpoint,
            commands::audio::restart_checkpoint,
            commands::audio::previous_checkpoint,
            commands::audio::next_checkpoint,
            commands::audio::get_transport_snapshot,
            commands::audio::set_mixer,
            commands::audio::set_click_sound,
            commands::audio::set_playback_dsp,
            commands::audio::set_loop_bounds,
            commands::audio::clear_loop_bounds,
            commands::audio::set_loop_config,
            commands::audio::set_speed_ramp,
            commands::audio::list_audio_output_devices,
            commands::audio::select_audio_output_device,
            commands::midi::list_midi_ports,
            commands::midi::get_midi_status,
            commands::midi::select_midi_port,
            commands::midi::reconcile_midi_ports,
            commands::midi::disconnect_midi_port,
            commands::midi::sync_midi_bindings,
            commands::midi::set_midi_chord_window,
            commands::midi::poll_expired_midi_actions,
            commands::midi::clear_pending_midi_notes,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PracticeBench application");
}
