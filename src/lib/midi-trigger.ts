import type { MidiTrigger } from './api';

const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'E♭',
  'E',
  'F',
  'F#',
  'G',
  'A♭',
  'A',
  'B♭',
  'B',
] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMidiByte(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 127
  );
}

function normalizeMidiByte(value: number): number {
  return value === 0 ? 0 : value;
}

function clampMidiByte(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return normalizeMidiByte(Math.max(0, Math.min(127, Math.trunc(value))));
}

function sortAndDedupeNotes(notes: number[]): number[] {
  const unique = new Set(notes.map(normalizeMidiByte));
  return [...unique].sort((a, b) => a - b);
}

/**
 * Validates and canonicalizes a `MidiTrigger` payload matching Rust's `normalize_trigger`.
 */
export function normalizeMidiTrigger(trigger: unknown): MidiTrigger | null {
  if (!isPlainRecord(trigger)) {
    return null;
  }
  const keys = Object.keys(trigger);
  if (keys.length !== 1) {
    return null;
  }

  const key = keys[0];
  if (key === 'Note') {
    const note = trigger.Note;
    return isMidiByte(note) ? { Note: normalizeMidiByte(note) } : null;
  }

  if (key === 'Chord') {
    const rawNotes = trigger.Chord;
    if (!Array.isArray(rawNotes) || !rawNotes.every(isMidiByte)) {
      return null;
    }
    const deduped = sortAndDedupeNotes(rawNotes);
    return deduped.length >= 2 ? { Chord: deduped } : null;
  }

  if (key === 'ControlChange') {
    const cc = trigger.ControlChange;
    if (!isPlainRecord(cc) || Object.keys(cc).length !== 2) {
      return null;
    }
    const { controller, threshold } = cc;
    if (!isMidiByte(controller) || !isMidiByte(threshold) || threshold < 1) {
      return null;
    }
    return {
      ControlChange: {
        controller: normalizeMidiByte(controller),
        threshold,
      },
    };
  }

  if (key === 'PedalCombo') {
    const combo = trigger.PedalCombo;
    if (!isPlainRecord(combo) || Object.keys(combo).length !== 3) {
      return null;
    }
    const { controller, threshold, notes } = combo;
    if (
      !isMidiByte(controller) ||
      !isMidiByte(threshold) ||
      threshold < 1 ||
      !Array.isArray(notes) ||
      notes.length === 0 ||
      !notes.every(isMidiByte)
    ) {
      return null;
    }
    return {
      PedalCombo: {
        controller: normalizeMidiByte(controller),
        threshold,
        notes: sortAndDedupeNotes(notes),
      },
    };
  }

  return null;
}

/**
 * Parses a persisted JSON `trigger_spec` string into a normalized `MidiTrigger`.
 */
export function parseMidiTriggerSpec(
  spec: string | null | undefined,
): MidiTrigger | null {
  if (typeof spec !== 'string' || spec.trim().length === 0) {
    return null;
  }
  try {
    return normalizeMidiTrigger(JSON.parse(spec));
  } catch {
    return null;
  }
}

/**
 * Serializes a valid `MidiTrigger` into its canonical JSON wire representation.
 */
export function serializeMidiTriggerSpec(trigger: MidiTrigger): string | null {
  const normalized = normalizeMidiTrigger(trigger);
  return normalized ? JSON.stringify(normalized) : null;
}

/**
 * Formats a MIDI note number using canonical concert pitch names (`A0`, `B♭0`, `C#2`, `C4`).
 */
export function formatMidiNote(note: number): string {
  const clamped = clampMidiByte(note);
  const pitch = NOTE_NAMES[clamped % 12];
  const octave = Math.floor(clamped / 12) - 1;
  return `${pitch}${octave}`;
}

/**
 * Formats standard sustain, sostenuto, and soft pedals with generic `CC{n}` fallback.
 */
export function formatMidiCc(controller: number): string {
  const clamped = clampMidiByte(controller);
  switch (clamped) {
    case 64:
      return 'Sustain (CC64)';
    case 66:
      return 'Sostenuto (CC66)';
    case 67:
      return 'Soft Pedal (CC67)';
    default:
      return `CC${clamped}`;
  }
}

/**
 * Formats any `MidiTrigger` into a concise human-readable MIDI chip label.
 */
export function formatMidiTrigger(trigger: MidiTrigger): string {
  if ('Note' in trigger) {
    return formatMidiNote(trigger.Note);
  }
  if ('Chord' in trigger) {
    return sortAndDedupeNotes(trigger.Chord.map(clampMidiByte))
      .map(formatMidiNote)
      .join(' + ');
  }
  if ('ControlChange' in trigger) {
    return formatMidiCc(trigger.ControlChange.controller);
  }
  const combo = trigger.PedalCombo;
  const notes = sortAndDedupeNotes(combo.notes.map(clampMidiByte))
    .map(formatMidiNote)
    .join(' + ');
  return `${formatMidiCc(combo.controller)} + ${notes}`;
}
