use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use tauri::{AppHandle, Emitter, State};

use crate::commands::{AppError, AppState};
use crate::library::MidiBindingRecord;
use crate::midi::{
    BindingSpecRow, MidiConnectionState, MidiRuntime, MidiStatusSnapshot, PortReconcileAction,
    PracticeAction, list_midi_input_ports, list_midi_input_ports_cancellable,
    open_midi_input_cancellable, resolve_binding_specs, validate_chord_window_ms,
};

/// Event emitted when the OS MIDI topology changes so the frontend can immediately
/// refresh visible ports and connection status.
pub const MIDI_TOPOLOGY_CHANGED_EVENT: &str = "midi://topology-changed";

fn to_binding_spec(record: MidiBindingRecord) -> BindingSpecRow {
    BindingSpecRow {
        song_id: record.song_id,
        action: record.action,
        trigger_spec: record.trigger_spec,
        disabled: record.disabled,
    }
}

fn spawn_midi_connection(
    app: AppHandle,
    port_name: &str,
    runtime: Arc<Mutex<MidiRuntime>>,
    disconnect_flag: Arc<std::sync::atomic::AtomicBool>,
    epoch: Instant,
) -> Result<crate::midi::LiveMidiSession, AppError> {
    open_midi_input_cancellable(
        port_name,
        move || disconnect_flag.load(Ordering::Acquire),
        move |bytes| {
            let now_ms = u64::try_from(epoch.elapsed().as_millis()).unwrap_or(u64::MAX);
            let result = {
                let Ok(mut guard) = runtime.lock() else {
                    return;
                };
                guard.ingest_raw_bytes(bytes, now_ms)
            };
            if result.event.is_some() || !result.triggered_actions.is_empty() {
                let _ = app.emit("midi://input", &result);
            }
        },
    )
    .map_err(Into::into)
}

/// Testable decision flow for MIDI port reconciliation: aborts cleanly and
/// suppresses transient probe/open errors whenever disconnect is requested on
/// `state`, and never installs a stale session after disconnect cancellation.
pub fn reconcile_live_connection_with<S>(
    state: &AppState,
    list_ports: impl FnOnce(&Arc<std::sync::atomic::AtomicBool>) -> Result<Vec<String>, AppError>,
    spawn_session: impl FnOnce(&str, &Arc<std::sync::atomic::AtomicBool>) -> Result<S, AppError>,
    install_session: impl FnOnce(S) -> Result<(), AppError>,
) -> Result<MidiConnectionState, AppError> {
    let disconnect_flag = state.midi_disconnect_flag();
    if disconnect_flag.load(Ordering::Acquire) {
        return state.with_midi_runtime(|rt| Ok(rt.status()));
    }
    let ports = match list_ports(&disconnect_flag) {
        Ok(ports) => ports,
        Err(err) => {
            if disconnect_flag.load(Ordering::Acquire) {
                return state.with_midi_runtime(|rt| Ok(rt.status()));
            }
            return Err(err);
        }
    };
    if disconnect_flag.load(Ordering::Acquire) {
        return state.with_midi_runtime(|rt| Ok(rt.status()));
    }
    let action = state.with_midi_runtime(|rt| Ok(rt.reconcile_ports(&ports)))?;
    match action {
        PortReconcileAction::Stay => {}
        PortReconcileAction::Disconnect => {
            state.replace_midi_session(None)?;
        }
        PortReconcileAction::Connect(port) => {
            state.replace_midi_session(None)?;
            state.with_midi_runtime(|rt| {
                rt.mark_disconnected();
                Ok(())
            })?;
            if disconnect_flag.load(Ordering::Acquire) {
                return state.with_midi_runtime(|rt| Ok(rt.status()));
            }
            let session = match spawn_session(&port, &disconnect_flag) {
                Ok(session) => session,
                Err(err) => {
                    if disconnect_flag.load(Ordering::Acquire) {
                        return state.with_midi_runtime(|rt| Ok(rt.status()));
                    }
                    return Err(err);
                }
            };
            if disconnect_flag.load(Ordering::Acquire) {
                drop(session);
                return state.with_midi_runtime(|rt| Ok(rt.status()));
            }
            install_session(session)?;
            state.with_midi_runtime(|rt| {
                rt.mark_connected(port);
                Ok(())
            })?;
        }
    }
    state.with_midi_runtime(|rt| Ok(rt.status()))
}

fn reconcile_live_connection(
    app: &AppHandle,
    state: &AppState,
) -> Result<MidiConnectionState, AppError> {
    reconcile_live_connection_with(
        state,
        |flag| {
            list_midi_input_ports_cancellable(|| flag.load(Ordering::Acquire)).map_err(Into::into)
        },
        |port, flag| {
            spawn_midi_connection(
                app.clone(),
                port,
                state.midi_runtime_arc(),
                Arc::clone(flag),
                state.midi_epoch(),
            )
        },
        |session| state.replace_midi_session(Some(session)),
    )
}

/// Testable orchestration for OS MIDI topology changes: reconciles under the MIDI
/// lifecycle lock (preserving any user disconnect latch and preferred port), then
/// notifies listeners after releasing the lock so port lists stay current even while
/// disconnected.
pub fn handle_midi_topology_change_with<S>(
    state: &AppState,
    list_ports: impl FnOnce(&Arc<std::sync::atomic::AtomicBool>) -> Result<Vec<String>, AppError>,
    spawn_session: impl FnOnce(&str, &Arc<std::sync::atomic::AtomicBool>) -> Result<S, AppError>,
    install_session: impl FnOnce(S) -> Result<(), AppError>,
    emit_topology_changed: impl FnOnce(),
) -> Result<MidiConnectionState, AppError> {
    let result = {
        let _lifecycle = state.lock_midi_lifecycle()?;
        reconcile_live_connection_with(state, list_ports, spawn_session, install_session)
    };
    emit_topology_changed();
    result
}

pub(crate) fn handle_midi_topology_change(app: &AppHandle, state: &AppState) {
    let _ = handle_midi_topology_change_with(
        state,
        |flag| {
            list_midi_input_ports_cancellable(|| flag.load(Ordering::Acquire)).map_err(Into::into)
        },
        |port, flag| {
            spawn_midi_connection(
                app.clone(),
                port,
                state.midi_runtime_arc(),
                Arc::clone(flag),
                state.midi_epoch(),
            )
        },
        |session| state.replace_midi_session(Some(session)),
        || {
            let _ = app.emit(MIDI_TOPOLOGY_CHANGED_EVENT, ());
        },
    );
}

#[tauri::command(async)]
pub fn list_midi_ports() -> Result<Vec<String>, AppError> {
    list_midi_input_ports().map_err(Into::into)
}

#[tauri::command(async)]
pub fn get_midi_status(state: State<'_, AppState>) -> Result<MidiStatusSnapshot, AppError> {
    state.with_midi_runtime(|rt| Ok(rt.status_snapshot()))
}

#[tauri::command(async)]
pub fn select_midi_port(
    app: AppHandle,
    state: State<'_, AppState>,
    port_name: Option<String>,
) -> Result<MidiConnectionState, AppError> {
    let _lifecycle = state.lock_midi_lifecycle()?;
    select_midi_port_state(&state, port_name)?;
    reconcile_live_connection(&app, &state)
}

/// Runtime-side body of the `select_midi_port` IPC, split out for direct
/// testing: an explicit selection clears any user-disconnect latch (so the
/// subsequent reconcile may connect again) and updates the preferred port.
pub fn select_midi_port_state(state: &AppState, port_name: Option<String>) -> Result<(), AppError> {
    state.clear_midi_disconnect_request();
    state.with_midi_runtime(|rt| {
        rt.clear_reconnect_suppression();
        rt.set_preferred_port(port_name);
        Ok(())
    })
}

#[tauri::command(async)]
pub fn reconcile_midi_ports(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<MidiConnectionState, AppError> {
    let _lifecycle = state.lock_midi_lifecycle()?;
    reconcile_live_connection(&app, &state)
}

#[tauri::command(async)]
pub fn disconnect_midi_port(state: State<'_, AppState>) -> Result<MidiConnectionState, AppError> {
    // Signal cancellation before waiting on the lifecycle lock so any in-flight
    // startup retry loop exits promptly instead of delaying user Disconnect.
    state.request_midi_disconnect();
    let _lifecycle = state.lock_midi_lifecycle()?;
    disconnect_midi_port_state(&state)
}

/// Body of the `disconnect_midi_port` IPC, split out for direct testing:
/// drops the live session, latches a user-initiated disconnect so reconcile
/// triggers (refreshes, hot-plug returns, mounts) cannot silently re-connect
/// the port within this session, and clears the runtime's preferred-port pin
/// so a later status refresh cannot resurrect the stale pin in the UI. An
/// explicit port selection clears the latch and sets a fresh pin.
pub fn disconnect_midi_port_state(state: &AppState) -> Result<MidiConnectionState, AppError> {
    state.request_midi_disconnect();
    state.replace_midi_session(None)?;
    state.with_midi_runtime(|rt| {
        rt.mark_user_disconnected();
        rt.set_preferred_port(None);
        Ok(rt.status())
    })
}

#[tauri::command(async)]
pub fn sync_midi_bindings(
    state: State<'_, AppState>,
    song_id: Option<String>,
) -> Result<(), AppError> {
    let records = state.with_library(|store| store.list_midi_bindings(song_id.as_deref()))?;
    let rows: Vec<BindingSpecRow> = records.into_iter().map(to_binding_spec).collect();
    let effective = resolve_binding_specs(&rows, song_id.as_deref());
    state.with_midi_runtime(|rt| {
        rt.set_bindings(effective);
        Ok(())
    })
}

/// Validates the chord window against the documented range before applying it
/// to the live matcher.
pub fn set_midi_chord_window_state(state: &AppState, window_ms: u64) -> Result<(), AppError> {
    let window_ms = validate_chord_window_ms(window_ms)?;
    state.with_midi_runtime(|rt| {
        rt.set_chord_window_ms(window_ms);
        Ok(())
    })
}

#[tauri::command(async)]
pub fn set_midi_chord_window(state: State<'_, AppState>, window_ms: u64) -> Result<(), AppError> {
    set_midi_chord_window_state(&state, window_ms)
}

#[tauri::command(async)]
pub fn poll_expired_midi_actions(
    state: State<'_, AppState>,
) -> Result<Vec<PracticeAction>, AppError> {
    let now_ms = state.midi_now_ms();
    state.with_midi_runtime(|rt| Ok(rt.poll_expired(now_ms)))
}

/// Body of the `clear_pending_midi_notes` IPC, split out for direct testing:
/// drops chord-member input the matcher buffered while Map Mode was open so
/// it can never dispatch after the user exits Map Mode.
pub fn clear_pending_midi_notes_state(state: &AppState) -> Result<(), AppError> {
    state.with_midi_runtime(|rt| {
        rt.clear_pending_notes();
        Ok(())
    })
}

#[tauri::command(async)]
pub fn clear_pending_midi_notes(state: State<'_, AppState>) -> Result<(), AppError> {
    clear_pending_midi_notes_state(&state)
}
