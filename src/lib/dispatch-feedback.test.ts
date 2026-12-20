import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDispatchFeedbackStore,
  formatDispatchEcho,
  MIDI_DISPATCH_FEEDBACK_MS,
} from './dispatch-feedback.svelte';

describe('DispatchFeedbackStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('when a dispatch fires, shows the feedback and clears it when the 180ms pulse window elapses', () => {
    const store = createDispatchFeedbackStore();
    expect(store.current).toBeNull();

    store.fire('PlayPause', 'Sostenuto (CC66)');
    expect(store.current).toEqual({
      seq: 1,
      action: 'PlayPause',
      triggerLabel: 'Sostenuto (CC66)',
    });

    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS - 1);
    expect(store.current).not.toBeNull();

    vi.advanceTimersByTime(1);
    expect(store.current).toBeNull();
  });

  it('when the same action retriggers within the pulse window, restarts the full window instead of letting the earlier decay clear it', () => {
    const store = createDispatchFeedbackStore();
    store.fire('PlayPause', 'Sostenuto (CC66)');

    vi.advanceTimersByTime(100);
    store.fire('PlayPause', 'Sostenuto (CC66)');

    // The retrigger is distinguishable from the first fire...
    expect(store.current?.seq).toBe(2);

    // ...and the first fire's decay no longer owns the state.
    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS - 100);
    expect(store.current).not.toBeNull();

    vi.advanceTimersByTime(100);
    expect(store.current).toBeNull();
  });

  it('when a different action retriggers within the pulse window, switches the feedback to the latest action', () => {
    const store = createDispatchFeedbackStore();
    store.fire('PlayPause', 'Sostenuto (CC66)');

    vi.advanceTimersByTime(50);
    store.fire('NextCheckpoint', 'A0 + B0');

    expect(store.current).toEqual({
      seq: 2,
      action: 'NextCheckpoint',
      triggerLabel: 'A0 + B0',
    });

    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS);
    expect(store.current).toBeNull();
  });

  it('when disposed mid-pulse, clears the feedback and leaves no pending decay', () => {
    const store = createDispatchFeedbackStore();
    store.fire('PlayPause', 'Sostenuto (CC66)');
    expect(vi.getTimerCount()).toBe(1);

    store.dispose();
    expect(store.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS * 2);
    expect(store.current).toBeNull();
  });
});

describe('formatDispatchEcho', () => {
  it('when a trigger label resolves, formats the echo as the trigger followed by the action label', () => {
    expect(formatDispatchEcho('PlayPause', 'Sostenuto (CC66)')).toBe(
      'Sostenuto (CC66) → Play / Pause',
    );
  });

  it('when no trigger label resolves, echoes only the action label', () => {
    expect(formatDispatchEcho('NextCheckpoint', null)).toBe('Next checkpoint');
  });
});
