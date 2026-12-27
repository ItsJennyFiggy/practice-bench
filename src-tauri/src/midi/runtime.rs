use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};

use super::bridge::{
    DEFAULT_LIVE_MONITOR_CAPACITY, MidiBridgeState, MidiConnectionState, PortReconcileAction,
};
use super::matcher::{
    BindingResolver, DEFAULT_CHORD_WINDOW_MS, MidiMatcher, MidiTrigger, PracticeAction,
    SongOverride, parse_practice_action,
};
use super::parser::{MidiEvent, parse_midi_message};

/// Combined output emitted on live MIDI packet ingestion for UI monitoring and triggered actions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MidiIngestResult {
    pub event: Option<MidiEvent>,
    pub monitor_entry: Option<String>,
    pub triggered_actions: Vec<PracticeAction>,
}

/// Snapshot of current MIDI port connection state, preference, and recent raw live monitor entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MidiStatusSnapshot {
    pub status: MidiConnectionState,
    pub preferred_port: Option<String>,
    pub monitor_entries: Vec<String>,
}

/// Persisted binding row input projected cleanly without importing `library` types into `midi`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BindingSpecRow {
    pub song_id: Option<String>,
    pub action: String,
    pub trigger_spec: Option<String>,
    pub disabled: bool,
}

/// Error returned when a JSON `trigger_spec` string fails validation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvalidTriggerSpec {
    spec: String,
}

impl fmt::Display for InvalidTriggerSpec {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "invalid MIDI trigger spec: {}", self.spec)
    }
}

impl std::error::Error for InvalidTriggerSpec {}

/// Parses and validates a JSON `trigger_spec` string, reusing the exact same
/// normalization rules as live binding resolution so malformed specs are
/// rejected at the IPC boundary instead of being persisted.
pub fn parse_trigger_spec(spec: &str) -> Result<MidiTrigger, InvalidTriggerSpec> {
    serde_json::from_str::<MidiTrigger>(spec)
        .ok()
        .and_then(normalize_trigger)
        .ok_or_else(|| InvalidTriggerSpec {
            spec: spec.to_string(),
        })
}

/// Resolves effective bindings from persisted rows for an optional active song.
pub fn resolve_binding_specs(
    rows: &[BindingSpecRow],
    active_song_id: Option<&str>,
) -> BTreeMap<PracticeAction, MidiTrigger> {
    let mut resolver = BindingResolver::default();
    for row in rows {
        let Some(action) = parse_practice_action(&row.action) else {
            continue;
        };
        let parsed_trigger = row
            .trigger_spec
            .as_deref()
            .and_then(|spec| parse_trigger_spec(spec).ok());

        match &row.song_id {
            None => {
                if !row.disabled
                    && let Some(trigger) = parsed_trigger
                {
                    resolver.set_global(action, trigger);
                }
            }
            Some(song_id) => {
                if row.disabled {
                    resolver.set_song_override(song_id.clone(), action, SongOverride::Disabled);
                } else if let Some(trigger) = parsed_trigger {
                    resolver.set_song_override(
                        song_id.clone(),
                        action,
                        SongOverride::Bound(trigger),
                    );
                }
            }
        }
    }
    resolver.effective_bindings(active_song_id)
}

/// Pure, clock-injected coordinator combining MIDI port reconciliation, live monitor, and matcher.
#[derive(Debug, Clone)]
pub struct MidiRuntime {
    bridge: MidiBridgeState,
    matcher: MidiMatcher,
}

impl Default for MidiRuntime {
    fn default() -> Self {
        Self::new()
    }
}

impl MidiRuntime {
    pub fn new() -> Self {
        Self {
            bridge: MidiBridgeState::new(DEFAULT_LIVE_MONITOR_CAPACITY),
            matcher: MidiMatcher::new(BTreeMap::new(), DEFAULT_CHORD_WINDOW_MS),
        }
    }

    pub fn status_snapshot(&self) -> MidiStatusSnapshot {
        MidiStatusSnapshot {
            status: self.bridge.status().clone(),
            preferred_port: self.bridge.preferred_port().map(ToOwned::to_owned),
            monitor_entries: self.bridge.monitor_entries(),
        }
    }

    pub fn status(&self) -> MidiConnectionState {
        self.bridge.status().clone()
    }

    pub fn set_preferred_port(&mut self, port: Option<String>) {
        self.bridge.set_preferred_port(port);
    }

    pub fn reconcile_ports(&mut self, available_ports: &[String]) -> PortReconcileAction {
        self.bridge.reconcile_ports(available_ports)
    }

    pub fn mark_connected(&mut self, port_name: impl Into<String>) {
        self.bridge.mark_connected(port_name);
    }

    pub fn mark_disconnected(&mut self) {
        self.bridge.mark_disconnected();
    }

    pub fn mark_user_disconnected(&mut self) {
        self.bridge.mark_user_disconnected();
    }

    pub fn clear_reconnect_suppression(&mut self) {
        self.bridge.clear_reconnect_suppression();
    }

    pub fn set_bindings(&mut self, bindings: BTreeMap<PracticeAction, MidiTrigger>) {
        self.matcher.set_bindings(bindings);
    }

    pub fn set_chord_window_ms(&mut self, chord_window_ms: u64) {
        self.matcher.set_chord_window_ms(chord_window_ms);
    }

    pub fn ingest_raw_bytes(&mut self, bytes: &[u8], now_ms: u64) -> MidiIngestResult {
        let event = parse_midi_message(bytes);
        let monitor_entry = self.bridge.record_raw_bytes(bytes);
        let triggered_actions = self.matcher.handle_raw(bytes, now_ms);
        MidiIngestResult {
            event,
            monitor_entry,
            triggered_actions,
        }
    }

    pub fn poll_expired(&mut self, now_ms: u64) -> Vec<PracticeAction> {
        self.matcher.poll_expired(now_ms)
    }

    pub fn clear_pending_notes(&mut self) {
        self.matcher.clear_pending_notes();
    }
}

fn normalize_trigger(trigger: MidiTrigger) -> Option<MidiTrigger> {
    match trigger {
        MidiTrigger::Note(note) => (note < 0x80).then_some(MidiTrigger::Note(note)),
        MidiTrigger::Chord(notes) => MidiTrigger::chord(notes),
        MidiTrigger::ControlChange {
            controller,
            threshold,
        } => (controller < 0x80 && threshold > 0 && threshold < 0x80).then_some(
            MidiTrigger::ControlChange {
                controller,
                threshold,
            },
        ),
        MidiTrigger::PedalCombo {
            controller,
            threshold,
            notes,
        } => MidiTrigger::pedal_combo_with_threshold(controller, threshold, notes),
    }
}
