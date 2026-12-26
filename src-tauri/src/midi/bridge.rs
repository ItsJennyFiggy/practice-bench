use std::collections::VecDeque;
use std::fmt;
use std::thread;
use std::time::Duration;

use midir::{Ignore, MidiInput, MidiInputConnection};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use super::parser::{format_live_monitor_event, parse_midi_message};

/// Default bounded capacity for raw live MIDI monitor entries.
pub const DEFAULT_LIVE_MONITOR_CAPACITY: usize = 50;

const MIDI_INIT_MAX_ATTEMPTS: usize = 3;
const MIDI_INIT_RETRY_DELAY: Duration = Duration::from_millis(100);

/// Errors returned by OS MIDI port probing and device connection setup.
#[derive(Debug, Error)]
pub enum MidiBridgeError {
    #[error("failed to initialize MIDI input: {0}")]
    Init(String),
    #[error("failed to connect to MIDI port: {0}")]
    Connect(String),
    #[error("MIDI input port not found: {0}")]
    PortNotFound(String),
}

/// Observable hardware connection state tracked cleanly in the UI/transport layer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum MidiConnectionState {
    Disconnected,
    Connected { port_name: String },
}

/// Deterministic action produced by `MidiBridgeState::reconcile_ports`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PortReconcileAction {
    Stay,
    Connect(String),
    Disconnect,
}

/// Pure, hardware-isolated state machine for MIDI port hot-plug reconciliation and live monitor buffering.
#[derive(Debug, Clone)]
pub struct MidiBridgeState {
    status: MidiConnectionState,
    preferred_port: Option<String>,
    reconnect_suppressed: bool,
    monitor_capacity: usize,
    monitor_log: VecDeque<String>,
}

impl Default for MidiBridgeState {
    fn default() -> Self {
        Self::new(DEFAULT_LIVE_MONITOR_CAPACITY)
    }
}

impl MidiBridgeState {
    pub fn new(monitor_capacity: usize) -> Self {
        Self {
            status: MidiConnectionState::Disconnected,
            preferred_port: None,
            reconnect_suppressed: false,
            monitor_capacity,
            monitor_log: VecDeque::with_capacity(monitor_capacity),
        }
    }

    pub fn status(&self) -> &MidiConnectionState {
        &self.status
    }

    pub fn preferred_port(&self) -> Option<&str> {
        self.preferred_port.as_deref()
    }

    pub fn set_preferred_port(&mut self, port: Option<String>) {
        self.preferred_port = port;
    }

    pub fn mark_connected(&mut self, port_name: impl Into<String>) {
        self.status = MidiConnectionState::Connected {
            port_name: port_name.into(),
        };
    }

    pub fn mark_disconnected(&mut self) {
        self.status = MidiConnectionState::Disconnected;
    }

    /// Marks a user-initiated disconnect: the status drops to `Disconnected`
    /// and reconcile triggers stay disconnected for the rest of the session
    /// until an explicit port selection clears the suppression. Disconnects
    /// driven by `reconcile_ports` itself (hot-unplug) do NOT suppress
    /// reconnects — only the explicit user disconnect IPC calls this.
    pub fn mark_user_disconnected(&mut self) {
        self.status = MidiConnectionState::Disconnected;
        self.reconnect_suppressed = true;
    }

    /// Clears the user-disconnect suppression so reconcile can propose
    /// connections again. Called on explicit port selection.
    pub fn clear_reconnect_suppression(&mut self) {
        self.reconnect_suppressed = false;
    }

    /// Reconciles active/preferred MIDI ports for hot-plug handling.
    ///
    /// Transitions to `Disconnected` immediately on `Disconnect`; `Connect(port)` is a proposal
    /// that expects the caller to call `mark_connected(port)` once `open_midi_input` succeeds.
    /// While a user-initiated disconnect is latched, every reconcile stays
    /// `Stay` — refreshes, mounts, and hot-plug returns must not silently
    /// re-connect the port the user just disconnected.
    pub fn reconcile_ports(&mut self, available_ports: &[String]) -> PortReconcileAction {
        match &self.status {
            MidiConnectionState::Connected { port_name } => {
                if !available_ports.contains(port_name) {
                    self.status = MidiConnectionState::Disconnected;
                    return PortReconcileAction::Disconnect;
                }
                if let Some(pref) = &self.preferred_port
                    && pref != port_name
                    && available_ports.contains(pref)
                {
                    return PortReconcileAction::Connect(pref.clone());
                }
                PortReconcileAction::Stay
            }
            MidiConnectionState::Disconnected => {
                if self.reconnect_suppressed {
                    return PortReconcileAction::Stay;
                }
                match &self.preferred_port {
                    Some(pref) => {
                        if available_ports.contains(pref) {
                            PortReconcileAction::Connect(pref.clone())
                        } else {
                            PortReconcileAction::Stay
                        }
                    }
                    None => available_ports
                        .first()
                        .map_or(PortReconcileAction::Stay, |first| {
                            PortReconcileAction::Connect(first.clone())
                        }),
                }
            }
        }
    }

    /// Parses and buffers a raw MIDI packet for the live monitor, evicting oldest entries at capacity.
    pub fn record_raw_bytes(&mut self, bytes: &[u8]) -> Option<String> {
        let event = parse_midi_message(bytes)?;
        let formatted = format_live_monitor_event(event);
        if self.monitor_capacity > 0 {
            if self.monitor_log.len() >= self.monitor_capacity {
                self.monitor_log.pop_front();
            }
            self.monitor_log.push_back(formatted.clone());
        }
        Some(formatted)
    }

    pub fn monitor_entries(&self) -> Vec<String> {
        self.monitor_log.iter().cloned().collect()
    }
}

/// Active OS MIDI input connection held open while `LiveMidiSession` stays alive.
pub struct LiveMidiSession {
    _conn: MidiInputConnection<()>,
    port_name: String,
}

impl LiveMidiSession {
    pub fn port_name(&self) -> &str {
        &self.port_name
    }
}

impl fmt::Debug for LiveMidiSession {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("LiveMidiSession")
            .field("port_name", &self.port_name)
            .finish()
    }
}

/// Retries MIDI input creation up to `attempts` times, aborting promptly
/// without sleeping further when `is_cancelled` returns true.
pub fn retry_midi_init<T, F, S>(
    attempts: usize,
    delay: Duration,
    is_cancelled: impl Fn() -> bool,
    mut create_fn: F,
    mut sleep_fn: S,
) -> Result<T, MidiBridgeError>
where
    F: FnMut() -> Result<T, String>,
    S: FnMut(Duration),
{
    let mut last_err = None;
    for attempt in 0..attempts {
        if is_cancelled() {
            return Err(MidiBridgeError::Init(
                "MIDI initialization cancelled by disconnect".to_string(),
            ));
        }
        match create_fn() {
            Ok(value) => return Ok(value),
            Err(err) => {
                last_err = Some(err);
                if attempt + 1 < attempts {
                    if is_cancelled() {
                        return Err(MidiBridgeError::Init(
                            "MIDI initialization cancelled by disconnect".to_string(),
                        ));
                    }
                    sleep_fn(delay);
                }
            }
        }
    }
    Err(MidiBridgeError::Init(last_err.unwrap_or_else(|| {
        "unknown MIDI initialization error".to_string()
    })))
}

/// Sleeps up to `total` in short slices, returning early once `is_cancelled`
/// reports true.
pub fn sleep_cancellable(total: Duration, is_cancelled: &impl Fn() -> bool) {
    const SLICE: Duration = Duration::from_millis(10);
    let mut remaining = total;
    while !remaining.is_zero() && !is_cancelled() {
        let step = remaining.min(SLICE);
        thread::sleep(step);
        remaining = remaining.saturating_sub(step);
    }
}

fn create_midi_input_cancellable(
    client_name: &str,
    is_cancelled: &impl Fn() -> bool,
) -> Result<MidiInput, MidiBridgeError> {
    retry_midi_init(
        MIDI_INIT_MAX_ATTEMPTS,
        MIDI_INIT_RETRY_DELAY,
        is_cancelled,
        || MidiInput::new(client_name).map_err(|err| err.to_string()),
        |delay| sleep_cancellable(delay, is_cancelled),
    )
}

/// Enumerates currently visible OS MIDI input port names cleanly.
pub fn list_midi_input_ports() -> Result<Vec<String>, MidiBridgeError> {
    list_midi_input_ports_cancellable(|| false)
}

/// Enumerates currently visible OS MIDI input port names, aborting startup
/// retries promptly when `is_cancelled` returns true.
pub fn list_midi_input_ports_cancellable(
    is_cancelled: impl Fn() -> bool,
) -> Result<Vec<String>, MidiBridgeError> {
    let midi_in = create_midi_input_cancellable("practice-bench-probe", &is_cancelled)?;
    Ok(midi_in
        .ports()
        .iter()
        .filter_map(|port| midi_in.port_name(port).ok())
        .collect())
}

/// Opens a live OS MIDI input stream for `port_name`, forwarding raw packets to `on_message`.
pub fn open_midi_input<F>(
    port_name: &str,
    on_message: F,
) -> Result<LiveMidiSession, MidiBridgeError>
where
    F: FnMut(&[u8]) + Send + 'static,
{
    open_midi_input_cancellable(port_name, || false, on_message)
}

/// Opens a live OS MIDI input stream for `port_name`, aborting startup retries
/// promptly when `is_cancelled` returns true.
pub fn open_midi_input_cancellable<F>(
    port_name: &str,
    is_cancelled: impl Fn() -> bool,
    mut on_message: F,
) -> Result<LiveMidiSession, MidiBridgeError>
where
    F: FnMut(&[u8]) + Send + 'static,
{
    let mut midi_in = create_midi_input_cancellable("practice-bench-input", &is_cancelled)?;
    if is_cancelled() {
        return Err(MidiBridgeError::Init(
            "MIDI initialization cancelled by disconnect".to_string(),
        ));
    }
    midi_in.ignore(Ignore::None);

    let port = midi_in
        .ports()
        .into_iter()
        .find(|candidate| midi_in.port_name(candidate).ok().as_deref() == Some(port_name))
        .ok_or_else(|| MidiBridgeError::PortNotFound(port_name.to_string()))?;

    let conn = midi_in
        .connect(
            &port,
            "practice-bench-input-conn",
            move |_timestamp, message, _| on_message(message),
            (),
        )
        .map_err(|err| MidiBridgeError::Connect(err.to_string()))?;

    Ok(LiveMidiSession {
        _conn: conn,
        port_name: port_name.to_string(),
    })
}
