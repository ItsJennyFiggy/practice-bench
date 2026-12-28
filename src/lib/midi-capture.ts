import type { MidiEvent, MidiTrigger } from './api';

/**
 * Fixed CC value that counts as "pressed" for live learn capture, matching
 * `shared/factory-defaults.json` and the Rust matcher's `DEFAULT_CC_THRESHOLD`.
 */
export const CAPTURE_CC_THRESHOLD = 64;

interface MidiCaptureSessionOptions {
  /** Current chord simultaneity window; read lazily so live changes apply. */
  readonly chordWindowMs: () => number;
  /** Invoked at most once per arming with the captured trigger. */
  readonly onCommit: (trigger: MidiTrigger) => void;
}

/**
 * Converts a live MIDI event stream into at most one captured `MidiTrigger`
 * per arming, implementing the MIDI Map Mode learn policy:
 *
 * - Only NoteOn events with non-zero velocity count; NoteOff and velocity-zero
 *   NoteOn are ignored.
 * - The first NoteOn opens a chord window of `chordWindowMs()`; further
 *   distinct NoteOns inside the window accumulate. When the window expires,
 *   a single note commits `{ Note }` and two or more commit a sorted,
 *   deduplicated `{ Chord }`. The window is fixed from the first note and is
 *   never extended by later notes.
 * - A ControlChange rising edge (previous value below 64, new value at or
 *   above 64) while armed does not commit immediately: the pedal may modify
 *   upcoming notes, so the press is recorded and resolved on release. If the
 *   pedal is released with no notes pressed during the hold, a bare
 *   `{ ControlChange: { controller, threshold: 64 } }` commits. A pedal that
 *   was already held before arming and is released with no notes pressed
 *   commits nothing.
 * - Notes pressed while any pedal is held (preferring the pedal that rose
 *   while armed) are buffered for the chord window tagged with that pedal and
 *   commit `{ PedalCombo: { controller, threshold: 64, notes } }` when the
 *   window expires, or immediately when the tagging pedal is released after
 *   notes were already pressed during the hold.
 * - Previous CC values are tracked continuously — even while disarmed —
 *   mirroring the Rust matcher, so a pedal already held above the threshold
 *   when arming does not capture until released and pressed again.
 * - Committing disarms the session; `setArmed(true)` starts a fresh capture.
 * - `setArmed` transitions and `reset()` (song switch) abandon any pending
 *   capture state. Expiry timers are never cleared; instead every timer
 *   carries an epoch token, so an abandoned timer fires into a stale epoch
 *   and commits nothing — not even into a newer capture's buffer.
 */
class MidiCaptureSession {
  readonly #chordWindowMs: () => number;
  readonly #onCommit: (trigger: MidiTrigger) => void;
  readonly #ccValues = new Map<number, number>();
  #armed = false;
  #epoch = 0;
  #pendingNotes: number[] = [];
  #pendingPedal: number | null = null;
  #armedPedalPress: number | null = null;

  constructor(options: MidiCaptureSessionOptions) {
    this.#chordWindowMs = options.chordWindowMs;
    this.#onCommit = options.onCommit;
  }

  setArmed(armed: boolean): void {
    if (armed === this.#armed) {
      return;
    }
    this.#armed = armed;
    this.#clearPending();
  }

  /** Abandons any pending capture state, e.g. when the active song switches. */
  reset(): void {
    this.#clearPending();
  }

  dispose(): void {
    this.#clearPending();
  }

  handleEvent(event: MidiEvent | null): void {
    if (event === null) {
      return;
    }
    if ('ControlChange' in event) {
      this.#handleControlChange(
        event.ControlChange.controller,
        event.ControlChange.value,
      );
      return;
    }
    if ('NoteOff' in event) {
      return;
    }
    const { note, velocity } = event.NoteOn;
    if (velocity === 0 || !this.#armed) {
      return;
    }
    this.#bufferNote(note);
  }

  #handleControlChange(controller: number, value: number): void {
    const previous = this.#ccValues.get(controller) ?? 0;
    this.#ccValues.set(controller, value);
    if (!this.#armed) {
      return;
    }
    const rose =
      previous < CAPTURE_CC_THRESHOLD && value >= CAPTURE_CC_THRESHOLD;
    if (rose) {
      // Defer the commit: the pedal may modify upcoming notes, so record the
      // press and resolve it on release or chord-window expiry.
      this.#armedPedalPress = controller;
      return;
    }
    const fell =
      previous >= CAPTURE_CC_THRESHOLD && value < CAPTURE_CC_THRESHOLD;
    if (!fell) {
      return;
    }
    if (this.#pendingPedal === controller && this.#pendingNotes.length > 0) {
      // Notes were pressed during this hold: commit the combo immediately.
      this.#commitPending();
      return;
    }
    if (this.#armedPedalPress === controller) {
      this.#armedPedalPress = null;
      if (this.#pendingNotes.length === 0) {
        // Bare pedal tap: released with zero notes pressed during the hold.
        this.#commit({
          ControlChange: { controller, threshold: CAPTURE_CC_THRESHOLD },
        });
      }
    }
    // A pedal held before arming released with no notes pressed commits
    // nothing; pending notes keep their own window either way.
  }

  #bufferNote(note: number): void {
    const opensWindow = this.#pendingNotes.length === 0;
    if (!this.#pendingNotes.includes(note)) {
      this.#pendingNotes.push(note);
    }
    if (opensWindow) {
      this.#pendingPedal = this.#heldPedal();
      this.#scheduleWindowExpiry();
    }
  }

  /**
   * Pedal modifying newly pressed notes: the pedal that rose while armed when
   * still held, otherwise any held pedal (lowest controller number wins for
   * determinism).
   */
  #heldPedal(): number | null {
    const armed = this.#armedPedalPress;
    if (
      armed !== null &&
      (this.#ccValues.get(armed) ?? 0) >= CAPTURE_CC_THRESHOLD
    ) {
      return armed;
    }
    let held: number | null = null;
    for (const [controller, value] of this.#ccValues) {
      if (
        value >= CAPTURE_CC_THRESHOLD &&
        (held === null || controller < held)
      ) {
        held = controller;
      }
    }
    return held;
  }

  #scheduleWindowExpiry(): void {
    const epoch = this.#epoch;
    setTimeout(() => {
      if (epoch !== this.#epoch) {
        return;
      }
      this.#flushPending();
    }, this.#chordWindowMs());
  }

  #flushPending(): void {
    if (this.#pendingNotes.length === 0) {
      this.#clearPending();
      return;
    }
    this.#commitPending();
  }

  #commitPending(): void {
    const notes = [...this.#pendingNotes].sort((a, b) => a - b);
    const pedal = this.#pendingPedal;
    if (pedal !== null) {
      this.#commit({
        PedalCombo: {
          controller: pedal,
          threshold: CAPTURE_CC_THRESHOLD,
          notes,
        },
      });
      return;
    }
    this.#commit(notes.length === 1 ? { Note: notes[0] } : { Chord: notes });
  }

  #commit(trigger: MidiTrigger): void {
    this.#clearPending();
    this.#armed = false;
    this.#onCommit(trigger);
  }

  #clearPending(): void {
    this.#epoch += 1;
    this.#pendingNotes = [];
    this.#pendingPedal = null;
    this.#armedPedalPress = null;
  }
}

export function createMidiCaptureSession(
  options: MidiCaptureSessionOptions,
): MidiCaptureSession {
  return new MidiCaptureSession(options);
}
