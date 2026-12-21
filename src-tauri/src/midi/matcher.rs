use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};

use super::parser::{MidiEvent, parse_midi_message};

/// Default chord simultaneity window in milliseconds (`80ms`).
///
/// The three chord-window constants below are mirrored in
/// `shared/chord-window-contract.json` and `src/lib/settings-contract.ts`;
/// sync tests on both sides (`cargo test`, `npm test`) fail on drift.
pub const DEFAULT_CHORD_WINDOW_MS: u64 = 80;

/// Minimum accepted chord simultaneity window in milliseconds.
///
/// `0` is valid: only notes arriving within the same millisecond chord together.
pub const MIN_CHORD_WINDOW_MS: u64 = 0;

/// Maximum accepted chord simultaneity window in milliseconds.
///
/// `500ms` is the documented product range so deliberate extreme-register
/// clusters stay bindable while accidental chord triggers during normal
/// repertoire remain impossible.
pub const MAX_CHORD_WINDOW_MS: u64 = 500;

/// Error returned when a chord window falls outside `MIN_CHORD_WINDOW_MS..=MAX_CHORD_WINDOW_MS`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvalidChordWindow {
    window_ms: u64,
}

impl fmt::Display for InvalidChordWindow {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "MIDI chord window {} ms is outside the supported range {}..={} ms",
            self.window_ms, MIN_CHORD_WINDOW_MS, MAX_CHORD_WINDOW_MS
        )
    }
}

impl std::error::Error for InvalidChordWindow {}

/// Validates a chord window against the documented inclusive range, returning
/// the value unchanged when it is accepted.
pub fn validate_chord_window_ms(window_ms: u64) -> Result<u64, InvalidChordWindow> {
    (MIN_CHORD_WINDOW_MS..=MAX_CHORD_WINDOW_MS)
        .contains(&window_ms)
        .then_some(window_ms)
        .ok_or(InvalidChordWindow { window_ms })
}

/// Default momentary rising-edge CC pedal trigger threshold.
pub const DEFAULT_CC_THRESHOLD: u8 = 64;

/// Transport and practice actions controllable from MIDI triggers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum PracticeAction {
    PlayPause,
    PreviousTrack,
    NextTrack,
    LoopToggle,
    PrevCheckpoint,
    RestartCheckpoint,
    NextCheckpoint,
    MetronomeToggle,
}

impl PracticeAction {
    /// Every action, in declaration order.
    pub const ALL: [Self; 8] = [
        Self::PlayPause,
        Self::PreviousTrack,
        Self::NextTrack,
        Self::LoopToggle,
        Self::PrevCheckpoint,
        Self::RestartCheckpoint,
        Self::NextCheckpoint,
        Self::MetronomeToggle,
    ];

    /// Canonical PascalCase name — the IPC wire and storage format.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::PlayPause => "PlayPause",
            Self::PreviousTrack => "PreviousTrack",
            Self::NextTrack => "NextTrack",
            Self::LoopToggle => "LoopToggle",
            Self::PrevCheckpoint => "PrevCheckpoint",
            Self::RestartCheckpoint => "RestartCheckpoint",
            Self::NextCheckpoint => "NextCheckpoint",
            Self::MetronomeToggle => "MetronomeToggle",
        }
    }
}

/// Parses the canonical PascalCase action string (the IPC wire and storage
/// format) into `PracticeAction`. Any other casing is rejected so
/// non-canonical data surfaces instead of being silently tolerated.
pub fn parse_practice_action(raw: &str) -> Option<PracticeAction> {
    let raw = raw.trim();
    PracticeAction::ALL
        .into_iter()
        .find(|action| action.as_str() == raw)
}

/// Normalized trigger condition bound to a `PracticeAction`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum MidiTrigger {
    Note(u8),
    Chord(Vec<u8>),
    ControlChange { controller: u8, threshold: u8 },
}

impl MidiTrigger {
    /// Builds a deduplicated, sorted chord trigger; requires at least two valid `0..=127` notes.
    pub fn chord(mut notes: Vec<u8>) -> Option<Self> {
        if notes.iter().any(|&note| note >= 0x80) {
            return None;
        }
        notes.sort_unstable();
        notes.dedup();
        (notes.len() >= 2).then_some(Self::Chord(notes))
    }

    /// Builds a standard momentary rising-edge CC pedal trigger with threshold `64`.
    pub fn pedal(controller: u8) -> Self {
        Self::ControlChange {
            controller,
            threshold: DEFAULT_CC_THRESHOLD,
        }
    }
}

/// Per-song override entry layered over global MIDI bindings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SongOverride {
    Bound(MidiTrigger),
    Disabled,
}

/// Resolves effective MIDI bindings across Global defaults and optional Per-Song overrides.
#[derive(Debug, Default, Clone)]
pub struct BindingResolver {
    global: BTreeMap<PracticeAction, MidiTrigger>,
    per_song: BTreeMap<String, BTreeMap<PracticeAction, SongOverride>>,
}

impl BindingResolver {
    pub fn set_global(&mut self, action: PracticeAction, trigger: MidiTrigger) {
        self.global.insert(action, trigger);
    }

    pub fn set_song_override(
        &mut self,
        song_id: impl Into<String>,
        action: PracticeAction,
        rule: SongOverride,
    ) {
        self.per_song
            .entry(song_id.into())
            .or_default()
            .insert(action, rule);
    }

    pub fn reset_song_override(&mut self, song_id: &str, action: PracticeAction) {
        if let Some(song_map) = self.per_song.get_mut(song_id) {
            song_map.remove(&action);
            if song_map.is_empty() {
                self.per_song.remove(song_id);
            }
        }
    }

    /// Computes effective bindings for `song_id` (`None` returns global defaults untouched).
    pub fn effective_bindings(
        &self,
        song_id: Option<&str>,
    ) -> BTreeMap<PracticeAction, MidiTrigger> {
        let mut resolved = self.global.clone();
        if let Some(overrides) = song_id.and_then(|id| self.per_song.get(id)) {
            for (&action, rule) in overrides {
                match rule {
                    SongOverride::Bound(trigger) => {
                        resolved.insert(action, trigger.clone());
                    }
                    SongOverride::Disabled => {
                        resolved.remove(&action);
                    }
                }
            }
        }
        resolved
    }
}

/// Stateful, clock-injected MIDI matcher supporting single notes, chords, and rising-edge CC pedals.
#[derive(Debug, Clone)]
pub struct MidiMatcher {
    chord_window_ms: u64,
    bindings: BTreeMap<PracticeAction, MidiTrigger>,
    pending_notes: Vec<(u8, u64)>,
    cc_values: BTreeMap<u8, u8>,
}

impl MidiMatcher {
    pub fn new(bindings: BTreeMap<PracticeAction, MidiTrigger>, chord_window_ms: u64) -> Self {
        Self {
            chord_window_ms,
            bindings,
            pending_notes: Vec::new(),
            cc_values: BTreeMap::new(),
        }
    }

    /// Replaces effective bindings on song switch while clearing in-flight chord buffers.
    pub fn set_bindings(&mut self, bindings: BTreeMap<PracticeAction, MidiTrigger>) {
        self.bindings = bindings;
        self.pending_notes.clear();
    }

    /// Updates the chord simultaneity window in milliseconds.
    pub fn set_chord_window_ms(&mut self, chord_window_ms: u64) {
        self.chord_window_ms = chord_window_ms;
    }

    /// Drops buffered chord-member notes, e.g. when Map Mode exits so input
    /// captured while mapping never dispatches afterwards.
    pub fn clear_pending_notes(&mut self) {
        self.pending_notes.clear();
    }

    /// Consumes raw MIDI bytes at `now_ms`, returning any triggered actions in deterministic order.
    pub fn handle_raw(&mut self, bytes: &[u8], now_ms: u64) -> Vec<PracticeAction> {
        let mut actions = self.poll_expired(now_ms);
        let Some(event) = parse_midi_message(bytes) else {
            return actions;
        };

        match event {
            MidiEvent::NoteOn { note, .. } => self.handle_note_on(note, now_ms, &mut actions),
            MidiEvent::ControlChange {
                controller, value, ..
            } => self.handle_control_change(controller, value, &mut actions),
            MidiEvent::NoteOff { .. } => {}
        }
        actions
    }

    /// Flushes buffered single-note candidates whose chord window has elapsed by `now_ms`.
    pub fn poll_expired(&mut self, now_ms: u64) -> Vec<PracticeAction> {
        let mut still_pending = Vec::new();
        let mut flushed = Vec::new();
        for &(note, started_at) in &self.pending_notes {
            if now_ms.saturating_sub(started_at) > self.chord_window_ms {
                self.push_single_note_actions(note, &mut flushed);
            } else {
                still_pending.push((note, started_at));
            }
        }
        self.pending_notes = still_pending;
        flushed
    }

    fn handle_note_on(&mut self, note: u8, now_ms: u64, actions: &mut Vec<PracticeAction>) {
        let matched = self
            .bindings
            .iter()
            .filter_map(|(&action, trigger)| match trigger {
                MidiTrigger::Chord(notes)
                    if notes.contains(&note)
                        && notes.iter().all(|&needed| {
                            needed == note || self.pending_notes.iter().any(|&(p, _)| p == needed)
                        }) =>
                {
                    Some((action, notes))
                }
                _ => None,
            })
            .max_by_key(|(_, notes)| notes.len())
            .map(|(action, notes)| (action, notes.to_vec()));

        if let Some((chord_action, matched_notes)) = matched {
            actions.push(chord_action);
            self.pending_notes
                .retain(|(pending, _)| !matched_notes.contains(pending));
            return;
        }

        let in_chord = self
            .bindings
            .values()
            .any(|trigger| matches!(trigger, MidiTrigger::Chord(notes) if notes.contains(&note)));
        if in_chord {
            self.pending_notes.retain(|&(pending, _)| pending != note);
            self.pending_notes.push((note, now_ms));
        } else {
            self.push_single_note_actions(note, actions);
        }
    }

    fn handle_control_change(
        &mut self,
        controller: u8,
        value: u8,
        actions: &mut Vec<PracticeAction>,
    ) {
        // Record latest hardware value unconditionally so unbound/disabled periods still track releases.
        let prev = self.cc_values.insert(controller, value).unwrap_or(0);
        for (&action, trigger) in &self.bindings {
            if let MidiTrigger::ControlChange {
                controller: bound_cc,
                threshold,
            } = trigger
                && *bound_cc == controller
                && prev < *threshold
                && value >= *threshold
            {
                actions.push(action);
            }
        }
    }

    fn push_single_note_actions(&self, note: u8, actions: &mut Vec<PracticeAction>) {
        for (&action, trigger) in &self.bindings {
            if matches!(trigger, MidiTrigger::Note(bound) if *bound == note) {
                actions.push(action);
            }
        }
    }
}
