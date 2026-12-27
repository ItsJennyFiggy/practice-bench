pub mod bridge;
pub mod matcher;
pub mod parser;
pub mod runtime;
pub mod watcher;

pub use bridge::{
    DEFAULT_LIVE_MONITOR_CAPACITY, LiveMidiSession, MidiBridgeError, MidiBridgeState,
    MidiConnectionState, PortReconcileAction, list_midi_input_ports,
    list_midi_input_ports_cancellable, open_midi_input_cancellable, retry_midi_init,
    sleep_cancellable,
};
pub use matcher::{
    BindingResolver, DEFAULT_CC_THRESHOLD, DEFAULT_CHORD_WINDOW_MS, InvalidChordWindow,
    MAX_CHORD_WINDOW_MS, MIN_CHORD_WINDOW_MS, MidiMatcher, MidiTrigger, PracticeAction,
    SongOverride, parse_practice_action, validate_chord_window_ms,
};
pub use parser::{
    MidiEvent, format_cc_name, format_live_monitor_event, format_note_name, parse_midi_message,
};
pub use runtime::{
    BindingSpecRow, InvalidTriggerSpec, MidiIngestResult, MidiRuntime, MidiStatusSnapshot,
    parse_trigger_spec, resolve_binding_specs,
};
pub use watcher::{
    DEFAULT_TOPOLOGY_DEBOUNCE, MidiDeviceWatcher, TopologyCoalescer, TopologySignal,
};
