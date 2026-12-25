import type { PracticeAction } from './api';

/**
 * Active MIDI Trigger feedback window (DESIGN.md — Motion & Micro-interaction /
 * Interaction State Contracts): the violet pulse on the invoked control, the
 * bottom MIDI status-dot flash, and the action-bar echo all decay after 180ms.
 */
export const MIDI_DISPATCH_FEEDBACK_MS = 180;

/**
 * Renderable transient state for one normal-mode MIDI dispatch. The sequence
 * makes repeated triggers distinguishable so a retrigger re-fires the
 * feedback instead of being swallowed as a duplicate.
 */
export interface DispatchFeedbackState {
  readonly seq: number;
  readonly action: PracticeAction;
  /** Bound trigger label (e.g. "Sostenuto (CC66)"); null when none resolves. */
  readonly triggerLabel: string | null;
}

/**
 * Sentence-case action labels for the action-bar echo, mirroring the MIDI
 * Mappings drawer's MAPPABLE_MIDI_ACTIONS wording ("Play / Pause" matches
 * the DESIGN.md Active MIDI Trigger example verbatim).
 */
export const DISPATCH_ACTION_LABELS: Record<PracticeAction, string> = {
  PlayPause: 'Play / Pause',
  PreviousTrack: 'Previous track',
  NextTrack: 'Next track',
  LoopToggle: 'Loop A–B',
  PrevCheckpoint: 'Previous checkpoint',
  RestartCheckpoint: 'Restart checkpoint',
  NextCheckpoint: 'Next checkpoint',
  MetronomeToggle: 'Metronome',
};

/**
 * Formats the action-bar echo as `<trigger> → <action>`, falling back to the
 * bare action label when no trigger label resolves.
 */
export function formatDispatchEcho(
  action: PracticeAction,
  triggerLabel: string | null,
): string {
  const actionLabel = DISPATCH_ACTION_LABELS[action];
  return triggerLabel === null
    ? actionLabel
    : `${triggerLabel} → ${actionLabel}`;
}

/**
 * Transient dispatch-feedback state with epoch-guarded decay. Every fire
 * advances the sequence and starts its own decay timer; each timer captures
 * its sequence and clears the state only when it still owns it, so a
 * retriggered pulse is never cut short by a stale timer.
 */
export class DispatchFeedbackStore {
  #seq = 0;
  #timers = new Set<ReturnType<typeof setTimeout>>();

  current = $state<DispatchFeedbackState | null>(null);

  fire(action: PracticeAction, triggerLabel: string | null): void {
    const seq = ++this.#seq;
    this.current = { seq, action, triggerLabel };
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      if (this.current?.seq === seq) {
        this.current = null;
      }
    }, MIDI_DISPATCH_FEEDBACK_MS);
    this.#timers.add(timer);
  }

  dispose(): void {
    for (const timer of this.#timers) {
      clearTimeout(timer);
    }
    this.#timers.clear();
    this.current = null;
  }
}

export function createDispatchFeedbackStore(): DispatchFeedbackStore {
  return new DispatchFeedbackStore();
}
