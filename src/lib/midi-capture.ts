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
 * - ControlChange captures `{ ControlChange: { controller, threshold: 64 } }`
 *   immediately on a rising edge (previous value below 64, new value at or
 *   above 64). Previous values are tracked continuously — even while
 *   disarmed — mirroring the Rust matcher, so a pedal already held above the
 *   threshold when arming does not capture until released and pressed again.
 * - Committing disarms the session; `setArmed(true)` starts a fresh capture.
 * - `setArmed` transitions and `reset()` (song switch) abandon any pending
 *   chord buffer. Expiry timers are never cleared; instead every timer carries
 *   an epoch token, so an abandoned timer fires into a stale epoch and commits
 *   nothing — not even into a newer capture's buffer.
 */
class MidiCaptureSession {
  readonly #chordWindowMs: () => number;
  readonly #onCommit: (trigger: MidiTrigger) => void;
  readonly #ccValues = new Map<number, number>();
  #armed = false;
  #epoch = 0;
  #pendingNotes: number[] = [];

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

  /** Abandons any pending chord buffer, e.g. when the active song switches. */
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
      const { controller, value } = event.ControlChange;
      const previous = this.#ccValues.get(controller) ?? 0;
      this.#ccValues.set(controller, value);
      if (
        this.#armed &&
        previous < CAPTURE_CC_THRESHOLD &&
        value >= CAPTURE_CC_THRESHOLD
      ) {
        this.#commit({
          ControlChange: { controller, threshold: CAPTURE_CC_THRESHOLD },
        });
      }
      return;
    }
    if ('NoteOff' in event) {
      return;
    }
    const { note, velocity } = event.NoteOn;
    if (velocity === 0 || !this.#armed) {
      return;
    }
    const opensWindow = this.#pendingNotes.length === 0;
    if (!this.#pendingNotes.includes(note)) {
      this.#pendingNotes.push(note);
    }
    if (opensWindow) {
      this.#scheduleWindowExpiry();
    }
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
    const notes = [...this.#pendingNotes].sort((a, b) => a - b);
    if (notes.length === 0) {
      this.#clearPending();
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
  }
}

export function createMidiCaptureSession(
  options: MidiCaptureSessionOptions,
): MidiCaptureSession {
  return new MidiCaptureSession(options);
}
