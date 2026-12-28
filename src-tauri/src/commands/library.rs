use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::State;

use crate::audio::{LoopSettings, SpeedRampConfig, read_audio_title};
use crate::commands::{AppError, AppErrorCode, AppState};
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
pub fn set_track_volume_override(
    state: State<'_, AppState>,
    track_id: String,
    volume_override: Option<f64>,
) -> Result<Track, AppError> {
    state.with_library(|store| store.set_track_volume_override(&track_id, volume_override))
}

#[tauri::command(async)]
pub fn update_track_dsp(
    state: State<'_, AppState>,
    track_id: String,
    tempo_ratio: Option<f64>,
    pitch_semitones: Option<i32>,
    fine_tune_cents: Option<i32>,
) -> Result<Track, AppError> {
    state.with_library(|store| {
        store.update_track_dsp(&track_id, tempo_ratio, pitch_semitones, fine_tune_cents)
    })
}

#[tauri::command(async)]
pub fn update_track_loop(
    state: State<'_, AppState>,
    track_id: String,
    start_ms: Option<u64>,
    end_ms: Option<u64>,
    settings: Option<LoopSettings>,
) -> Result<Track, AppError> {
    state.with_library(|store| store.update_track_loop(&track_id, start_ms, end_ms, settings))
}

#[tauri::command(async)]
pub fn update_track_speed_ramp(
    state: State<'_, AppState>,
    track_id: String,
    config: Option<SpeedRampConfig>,
) -> Result<Track, AppError> {
    state.with_library(|store| store.update_track_speed_ramp(&track_id, config))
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

#[tauri::command(async)]
pub fn reveal_in_finder(path: String) -> Result<(), AppError> {
    let target = validate_reveal_path(&path)?;
    spawn_file_manager(&target)
}

fn validate_reveal_path(path: &str) -> Result<PathBuf, AppError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError {
            code: AppErrorCode::InvalidInput,
            message: "file path cannot be empty".to_string(),
        });
    }
    let target = PathBuf::from(trimmed);
    if !target.exists() {
        return Err(AppError {
            code: AppErrorCode::NotFound,
            message: format!("file not found: {trimmed}"),
        });
    }
    std::path::absolute(&target).map_err(|err| AppError {
        code: AppErrorCode::Io,
        message: format!("failed to resolve file path: {err}"),
    })
}

fn spawn_file_manager(target: &Path) -> Result<(), AppError> {
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg("-R").arg("--").arg(target);
        c
    };

    #[cfg(target_os = "windows")]
    let mut cmd = {
        use std::os::windows::process::CommandExt;

        let display = target.to_string_lossy();
        if display.contains('"') {
            return Err(AppError {
                code: AppErrorCode::InvalidInput,
                message: "file path cannot contain double quotes".to_string(),
            });
        }
        let mut c = Command::new("explorer");
        c.raw_arg(format!("/select,\"{display}\""));
        c
    };

    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let parent = target
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        let mut c = Command::new("xdg-open");
        c.arg(parent);
        c
    };

    spawn_and_reap(&mut cmd)
}

fn spawn_and_reap(cmd: &mut Command) -> Result<(), AppError> {
    cmd.spawn().map(reap_spawned_child).map_err(|err| AppError {
        code: AppErrorCode::Io,
        message: format!("failed to reveal file: {err}"),
    })
}

fn reap_spawned_child(child: std::process::Child) {
    #[cfg(unix)]
    {
        let mut child = child;
        // File manager launch already succeeded; if spawning the lightweight
        // reaper thread fails under extreme resource exhaustion, fall back to
        // dropping the handle rather than failing the user-visible reveal.
        let _ = std::thread::Builder::new()
            .name("reveal-reaper".to_string())
            .stack_size(64 * 1024)
            .spawn(move || {
                let _ = child.wait();
            });
    }

    #[cfg(not(unix))]
    {
        drop(child);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reveal_path_validation_rejects_blank_path() {
        let err = validate_reveal_path("   ").expect_err("blank path should fail");
        assert_eq!(err.code, AppErrorCode::InvalidInput);
    }

    #[test]
    fn reveal_path_validation_rejects_missing_path() {
        let dir = tempfile::tempdir().expect("create tempdir");
        let missing = dir.path().join("missing-target.wav");
        let err =
            validate_reveal_path(&missing.to_string_lossy()).expect_err("missing path should fail");
        assert_eq!(err.code, AppErrorCode::NotFound);
    }

    #[test]
    fn reveal_path_validation_accepts_existing_file_as_absolute_path() {
        let dir = tempfile::tempdir().expect("create tempdir");
        let existing = dir.path().join("existing-target.wav");
        std::fs::write(&existing, b"ok").expect("create temp file");
        let resolved =
            validate_reveal_path(&existing.to_string_lossy()).expect("existing file should pass");
        assert!(resolved.is_absolute());
        assert_eq!(resolved, std::path::absolute(&existing).expect("absolute"));
    }

    #[cfg(unix)]
    fn is_process_entry_present(pid: u32) -> bool {
        #[cfg(target_os = "linux")]
        {
            std::fs::read_to_string(format!("/proc/{pid}/stat")).is_ok()
        }
        #[cfg(not(target_os = "linux"))]
        {
            match Command::new("ps")
                .args(["-p", &pid.to_string(), "-o", "stat="])
                .output()
            {
                Ok(output) => {
                    if !output.status.success() {
                        let stderr = String::from_utf8_lossy(&output.stderr);
                        if stderr.trim().is_empty() {
                            return false;
                        }
                        panic!("ps failed checking pid {pid}: {stderr}");
                    }
                    !String::from_utf8_lossy(&output.stdout).trim().is_empty()
                }
                Err(err) => panic!("failed to check process state with ps: {err}"),
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn reaps_exited_child_process_without_leaving_a_zombie() {
        let dir = tempfile::tempdir().expect("create tempdir");
        let pid_file = dir.path().join("child.pid");
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "echo $$ > \"$1\"; sleep 0.05", "sh"])
            .arg(&pid_file);

        spawn_and_reap(&mut cmd).expect("spawn and reap child");

        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        let pid: u32 = loop {
            if let Ok(text) = std::fs::read_to_string(&pid_file)
                && let Ok(parsed) = text.trim().parse::<u32>()
            {
                break parsed;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "timed out waiting for child pid file"
            );
            std::thread::sleep(std::time::Duration::from_millis(5));
        };
        assert!(
            is_process_entry_present(pid),
            "expected spawned child process {pid} to appear before reaping"
        );

        while is_process_entry_present(pid) && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(10));
        }

        assert!(
            !is_process_entry_present(pid),
            "expected child process {pid} to be reaped cleanly"
        );
    }
}
