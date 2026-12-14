use serde::{Deserialize, Serialize};

const NOTE_NAMES: [&str; 12] = [
    "C", "C#", "D", "E♭", "E", "F", "F#", "G", "A♭", "A", "B♭", "B",
];

/// Parsed 3-byte channel voice MIDI event used by the pure matcher and live monitor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MidiEvent {
    NoteOn {
        channel: u8,
        note: u8,
        velocity: u8,
    },
    NoteOff {
        channel: u8,
        note: u8,
        velocity: u8,
    },
    ControlChange {
        channel: u8,
        controller: u8,
        value: u8,
    },
}

/// Parses raw 3-byte MIDI wire bytes, normalizing `NoteOn` with velocity 0 to `NoteOff`.
pub fn parse_midi_message(bytes: &[u8]) -> Option<MidiEvent> {
    if bytes.len() != 3 || bytes[0] < 0x80 || bytes[1] >= 0x80 || bytes[2] >= 0x80 {
        return None;
    }

    let status = bytes[0] & 0xF0;
    let channel = bytes[0] & 0x0F;
    let data1 = bytes[1];
    let data2 = bytes[2];

    match status {
        0x80 => Some(MidiEvent::NoteOff {
            channel,
            note: data1,
            velocity: data2,
        }),
        0x90 if data2 == 0 => Some(MidiEvent::NoteOff {
            channel,
            note: data1,
            velocity: 0,
        }),
        0x90 => Some(MidiEvent::NoteOn {
            channel,
            note: data1,
            velocity: data2,
        }),
        0xB0 => Some(MidiEvent::ControlChange {
            channel,
            controller: data1,
            value: data2,
        }),
        _ => None,
    }
}

/// Formats a MIDI note number (`0..=127`) using canonical concert pitch names (e.g. `A0`, `B♭0`, `C#2`, `C4`).
pub fn format_note_name(note: u8) -> String {
    let clamped = note.min(127);
    let pitch = NOTE_NAMES[usize::from(clamped % 12)];
    let octave = i16::from(clamped / 12) - 1;
    format!("{pitch}{octave}")
}

/// Formats standard sustain/sostenuto/soft pedals and falls back to `CC{n}` for other controllers.
pub fn format_cc_name(controller: u8) -> String {
    match controller {
        64 => "Sustain (CC64)".to_string(),
        66 => "Sostenuto (CC66)".to_string(),
        67 => "Soft Pedal (CC67)".to_string(),
        other => format!("CC{other}"),
    }
}

/// Formats a raw parsed MIDI event for the hardware live monitor without relative timestamps.
pub fn format_live_monitor_event(event: MidiEvent) -> String {
    match event {
        MidiEvent::NoteOn { note, velocity, .. } => {
            format!("Note On · {} · vel {}", format_note_name(note), velocity)
        }
        MidiEvent::NoteOff { note, .. } => format!("Note Off · {}", format_note_name(note)),
        MidiEvent::ControlChange {
            controller, value, ..
        } => format!("{} · val {}", format_cc_name(controller), value),
    }
}
