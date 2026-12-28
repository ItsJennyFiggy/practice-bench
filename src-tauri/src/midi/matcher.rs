use std::collections::{BTreeMap, BTreeSet};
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
    ControlChange {
        controller: u8,
        threshold: u8,
    },
    PedalCombo {
        controller: u8,
        threshold: u8,
        notes: Vec<u8>,
    },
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

    /// Builds a deduplicated, sorted pedal-combo trigger using the default CC threshold (`64`).
    /// Requires a valid `0..=127` controller and at least one valid `0..=127` note.
    pub fn pedal_combo(controller: u8, notes: Vec<u8>) -> Option<Self> {
        Self::pedal_combo_with_threshold(controller, DEFAULT_CC_THRESHOLD, notes)
    }

    /// Builds a deduplicated, sorted pedal-combo trigger with an explicit CC threshold (`1..=127`).
    pub fn pedal_combo_with_threshold(
        controller: u8,
        threshold: u8,
        mut notes: Vec<u8>,
    ) -> Option<Self> {
        if controller >= 0x80
            || threshold == 0
            || threshold >= 0x80
            || notes.iter().any(|&note| note >= 0x80)
        {
            return None;
        }
        notes.sort_unstable();
        notes.dedup();
        (!notes.is_empty()).then_some(Self::PedalCombo {
            controller,
            threshold,
            notes,
        })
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

#[derive(Debug, Clone, PartialEq, Eq)]
struct PendingNote {
    note: u8,
    started_at: u64,
    /// `None` for plain chord candidates; `Some(controllers)` for notes buffered while one or
    /// more multi-note `PedalCombo` bindings are active on those controllers.
    pedal_controllers: Option<Vec<u8>>,
}

/// Stateful, clock-injected MIDI matcher supporting single notes, chords, CC pedals, and pedal combos.
///
/// Precedence on each `NoteOn` is: longest active multi-note `PedalCombo` > active 1-note
/// `PedalCombo` > longest bare `Chord` (which may consume buffered notes when not subsumed by an
/// active multi-note `PedalCombo`) > bare `Note`. Incomplete pedal-tagged notes fall back only to
/// active 1-note `PedalCombo` bindings on expiry and drop silently on `NoteOff` or pedal release.
#[derive(Debug, Clone)]
pub struct MidiMatcher {
    chord_window_ms: u64,
    bindings: BTreeMap<PracticeAction, MidiTrigger>,
    pending_notes: Vec<PendingNote>,
    cc_values: BTreeMap<u8, u8>,
    deferred_cc: BTreeSet<PracticeAction>,
}

impl MidiMatcher {
    pub fn new(bindings: BTreeMap<PracticeAction, MidiTrigger>, chord_window_ms: u64) -> Self {
        Self {
            chord_window_ms,
            bindings,
            pending_notes: Vec::new(),
            cc_values: BTreeMap::new(),
            deferred_cc: BTreeSet::new(),
        }
    }

    /// Replaces effective bindings on song switch while clearing in-flight buffers.
    pub fn set_bindings(&mut self, bindings: BTreeMap<PracticeAction, MidiTrigger>) {
        self.bindings = bindings;
        self.clear_pending_notes();
    }

    /// Updates the chord simultaneity window in milliseconds.
    pub fn set_chord_window_ms(&mut self, chord_window_ms: u64) {
        self.chord_window_ms = chord_window_ms;
    }

    /// Drops buffered chord-member notes and combo deferral state, e.g. when Map Mode exits
    /// so input captured while mapping never dispatches afterwards.
    pub fn clear_pending_notes(&mut self) {
        self.pending_notes.clear();
        self.deferred_cc.clear();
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
            MidiEvent::NoteOff { note, .. } => {
                self.pending_notes.retain(|pending| {
                    !(pending.note == note && pending.pedal_controllers.is_some())
                });
            }
        }
        actions
    }

    /// Flushes buffered note candidates whose chord window has elapsed by `now_ms`.
    ///
    /// Plain pending notes fall back to bare `Note` bindings; pedal-tagged pending notes fall back
    /// only to active 1-note `PedalCombo` bindings and otherwise drop silently so incomplete
    /// multi-note combos never fire stray bare notes while a pedal is held.
    pub fn poll_expired(&mut self, now_ms: u64) -> Vec<PracticeAction> {
        let mut still_pending = Vec::new();
        let mut flushed = Vec::new();
        for pending in std::mem::take(&mut self.pending_notes) {
            if now_ms.saturating_sub(pending.started_at) <= self.chord_window_ms {
                still_pending.push(pending);
                continue;
            }
            match pending.pedal_controllers {
                Some(_) => {
                    self.fire_single_note_pedal_combos(pending.note, &mut flushed);
                }
                None => self.push_single_note_actions(pending.note, &mut flushed),
            }
        }
        self.pending_notes = still_pending;
        flushed
    }

    fn handle_note_on(&mut self, note: u8, now_ms: u64, actions: &mut Vec<PracticeAction>) {
        // 1. Check active multi-note PedalCombo completions (longest match wins).
        let matched_combo = self
            .active_pedal_combos()
            .filter(|(_, controller, notes)| {
                notes.len() >= 2
                    && notes.contains(&note)
                    && notes.iter().all(|&needed| {
                        needed == note
                            || self.pending_notes.iter().any(|p| {
                                p.note == needed
                                    && p.pedal_controllers
                                        .as_ref()
                                        .is_none_or(|ctrls| ctrls.contains(controller))
                            })
                    })
            })
            .max_by_key(|(_, _, notes)| notes.len())
            .map(|(action, controller, notes)| (action, controller, notes.to_vec()));

        if let Some((action, controller, matched_notes)) = matched_combo {
            actions.push(action);
            self.suppress_deferred_cc(controller);
            self.pending_notes.retain(|p| {
                !(matched_notes.contains(&p.note)
                    && p.pedal_controllers
                        .as_ref()
                        .is_none_or(|ctrls| ctrls.contains(&controller)))
            });
            return;
        }

        // 2. Check bare Chord completions unless an active 1-note PedalCombo claims this note
        //    or an active multi-note PedalCombo still subsumes the chord's notes.
        let has_active_one_note_combo = self
            .active_pedal_combos()
            .any(|(_, _, notes)| notes.len() == 1 && notes[0] == note);

        if !has_active_one_note_combo {
            let matched_chord = self
                .bindings
                .iter()
                .filter_map(|(&action, trigger)| match trigger {
                    MidiTrigger::Chord(notes)
                        if notes.contains(&note)
                            && notes.iter().all(|&needed| {
                                needed == note
                                    || self.pending_notes.iter().any(|p| p.note == needed)
                            })
                            && !self.active_pedal_combos().any(|(_, _, combo_notes)| {
                                combo_notes.len() >= 2
                                    && notes.iter().all(|n| combo_notes.contains(n))
                            }) =>
                    {
                        Some((action, notes))
                    }
                    _ => None,
                })
                .max_by_key(|(_, notes)| notes.len())
                .map(|(action, notes)| (action, notes.to_vec()));

            if let Some((action, matched_notes)) = matched_chord {
                actions.push(action);
                self.pending_notes
                    .retain(|p| !matched_notes.contains(&p.note));
                return;
            }
        }

        // 3. Buffer note if it belongs to any active multi-note PedalCombo.
        let mut active_pedals: Vec<u8> = self
            .active_pedal_combos()
            .filter(|(_, _, notes)| notes.len() >= 2 && notes.contains(&note))
            .map(|(_, controller, _)| controller)
            .collect();
        active_pedals.sort_unstable();
        active_pedals.dedup();
        if !active_pedals.is_empty() {
            self.pending_notes.retain(|p| p.note != note);
            self.pending_notes.push(PendingNote {
                note,
                started_at: now_ms,
                pedal_controllers: Some(active_pedals),
            });
            return;
        }

        // 4. Check active 1-note PedalCombo matches (PedalCombo > Chord > Note).
        if self.fire_single_note_pedal_combos(note, actions) {
            self.pending_notes.retain(|p| p.note != note);
            return;
        }

        // 5. Buffer bare Chord member or fire bare Note immediately.
        if self
            .bindings
            .values()
            .any(|trigger| matches!(trigger, MidiTrigger::Chord(notes) if notes.contains(&note)))
        {
            self.pending_notes
                .retain(|p| !(p.pedal_controllers.is_none() && p.note == note));
            self.pending_notes.push(PendingNote {
                note,
                started_at: now_ms,
                pedal_controllers: None,
            });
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
        let has_pedal_combo = self.bindings.values().any(|trigger| {
            matches!(
                trigger,
                MidiTrigger::PedalCombo { controller: cc, .. } if *cc == controller
            )
        });

        for (&action, trigger) in &self.bindings {
            if let MidiTrigger::ControlChange {
                controller: bound_cc,
                threshold,
            } = trigger
                && *bound_cc == controller
            {
                if prev < *threshold && value >= *threshold {
                    if has_pedal_combo {
                        self.deferred_cc.insert(action);
                    } else {
                        actions.push(action);
                    }
                } else if prev >= *threshold
                    && value < *threshold
                    && self.deferred_cc.remove(&action)
                {
                    actions.push(action);
                }
            }
        }

        // Drop pending pedal-combo notes whose pedals have all fallen below threshold.
        let bindings = &self.bindings;
        let cc_values = &self.cc_values;
        self.pending_notes
            .retain_mut(|p| match &mut p.pedal_controllers {
                Some(controllers) => {
                    if controllers.contains(&controller)
                        && !has_active_multi_note_pedal_combo(
                            bindings, cc_values, controller, p.note,
                        )
                    {
                        controllers.retain(|&c| c != controller);
                    }
                    !controllers.is_empty()
                }
                None => true,
            });
    }

    fn suppress_deferred_cc(&mut self, controller: u8) {
        let bindings = &self.bindings;
        self.deferred_cc.retain(|action| {
            !matches!(
                bindings.get(action),
                Some(MidiTrigger::ControlChange { controller: cc, .. }) if *cc == controller
            )
        });
    }

    fn active_pedal_combos(&self) -> impl Iterator<Item = (PracticeAction, u8, &[u8])> {
        self.bindings.iter().filter_map(|(&action, trigger)| {
            if let MidiTrigger::PedalCombo {
                controller,
                threshold,
                notes,
            } = trigger
                && self.cc_values.get(controller).copied().unwrap_or(0) >= *threshold
            {
                Some((action, *controller, notes.as_slice()))
            } else {
                None
            }
        })
    }

    fn fire_single_note_pedal_combos(
        &mut self,
        note: u8,
        actions: &mut Vec<PracticeAction>,
    ) -> bool {
        let matched: Vec<(PracticeAction, u8)> = self
            .active_pedal_combos()
            .filter(|&(_, _, notes)| notes.len() == 1 && notes[0] == note)
            .map(|(action, controller, _)| (action, controller))
            .collect();

        for &(action, controller) in &matched {
            actions.push(action);
            self.suppress_deferred_cc(controller);
        }
        !matched.is_empty()
    }

    fn push_single_note_actions(&self, note: u8, actions: &mut Vec<PracticeAction>) {
        for (&action, trigger) in &self.bindings {
            if matches!(trigger, MidiTrigger::Note(bound) if *bound == note) {
                actions.push(action);
            }
        }
    }
}

fn has_active_multi_note_pedal_combo(
    bindings: &BTreeMap<PracticeAction, MidiTrigger>,
    cc_values: &BTreeMap<u8, u8>,
    controller: u8,
    note: u8,
) -> bool {
    let cc_val = cc_values.get(&controller).copied().unwrap_or(0);
    bindings.values().any(|trigger| match trigger {
        MidiTrigger::PedalCombo {
            controller: bound_cc,
            threshold,
            notes,
        } => {
            *bound_cc == controller
                && notes.len() >= 2
                && cc_val >= *threshold
                && notes.contains(&note)
        }
        _ => false,
    })
}
