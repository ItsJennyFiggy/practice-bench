import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDispatchFeedbackStore,
  formatDispatchEcho,
  MIDI_DISPATCH_ECHO_MS,
  MIDI_DISPATCH_FEEDBACK_MS,
} from './dispatch-feedback.svelte';

describe('DispatchFeedbackStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('when a dispatch fires, clears the dock pulse at 180ms while keeping the echo visible until 1200ms', () => {
    const store = createDispatchFeedbackStore();
    expect(store.current).toBeNull();
    expect(store.echo).toBeNull();

    store.fire('PlayPause', 'Sostenuto (CC66)');
    expect(store.current).toEqual({
      seq: 1,
      action: 'PlayPause',
      triggerLabel: 'Sostenuto (CC66)',
    });
    expect(store.echo).toEqual({
      seq: 1,
      action: 'PlayPause',
      triggerLabel: 'Sostenuto (CC66)',
    });

    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS - 1);
    expect(store.current).not.toBeNull();
    expect(store.echo).not.toBeNull();

    vi.advanceTimersByTime(1);
    expect(store.current).toBeNull();
    expect(store.echo).not.toBeNull();

    vi.advanceTimersByTime(
      MIDI_DISPATCH_ECHO_MS - MIDI_DISPATCH_FEEDBACK_MS - 1,
    );
    expect(store.current).toBeNull();
    expect(store.echo).not.toBeNull();

    vi.advanceTimersByTime(1);
    expect(store.echo).toBeNull();
  });

  it('when the same action retriggers within the pulse window, restarts both windows without letting earlier timers clear the newer feedback', () => {
    const store = createDispatchFeedbackStore();
    store.fire('PlayPause', 'Sostenuto (CC66)');

    vi.advanceTimersByTime(100);
    store.fire('PlayPause', 'Sostenuto (CC66)');

    // The retrigger is distinguishable from the first fire...
    expect(store.current?.seq).toBe(2);
    expect(store.echo?.seq).toBe(2);

    // ...and the first fire's pulse timer no longer owns current.
    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS - 100);
    expect(store.current).not.toBeNull();
    expect(store.echo).not.toBeNull();

    vi.advanceTimersByTime(100);
    expect(store.current).toBeNull();
    expect(store.echo).not.toBeNull();

    // The first fire's echo timer (at 1200ms total) must not clear the newer echo.
    vi.advanceTimersByTime(
      MIDI_DISPATCH_ECHO_MS - 100 - MIDI_DISPATCH_FEEDBACK_MS,
    );
    expect(store.echo).not.toBeNull();

    vi.advanceTimersByTime(99);
    expect(store.echo).not.toBeNull();

    vi.advanceTimersByTime(1);
    expect(store.echo).toBeNull();
  });

  it('when the same action retriggers during the echo-only window, re-fires the pulse and restarts the echo dwell without the stale echo timer clearing it', () => {
    const store = createDispatchFeedbackStore();
    store.fire('PlayPause', 'Sostenuto (CC66)');

    vi.advanceTimersByTime(200);
    expect(store.current).toBeNull();
    expect(store.echo?.seq).toBe(1);

    store.fire('PlayPause', 'Sostenuto (CC66)');
    expect(store.current).toEqual({
      seq: 2,
      action: 'PlayPause',
      triggerLabel: 'Sostenuto (CC66)',
    });
    expect(store.echo).toEqual({
      seq: 2,
      action: 'PlayPause',
      triggerLabel: 'Sostenuto (CC66)',
    });

    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS);
    expect(store.current).toBeNull();
    expect(store.echo?.seq).toBe(2);

    // The first fire's echo timer (at 1200ms total) must not clear the newer echo.
    vi.advanceTimersByTime(
      MIDI_DISPATCH_ECHO_MS - 200 - MIDI_DISPATCH_FEEDBACK_MS,
    );
    expect(store.echo?.seq).toBe(2);

    vi.advanceTimersByTime(199);
    expect(store.echo?.seq).toBe(2);

    vi.advanceTimersByTime(1);
    expect(store.echo).toBeNull();
  });

  it('when a different action retriggers within the pulse window, switches both pulse and echo to the latest action', () => {
    const store = createDispatchFeedbackStore();
    store.fire('PlayPause', 'Sostenuto (CC66)');

    vi.advanceTimersByTime(50);
    store.fire('NextCheckpoint', 'A0 + B0');

    expect(store.current).toEqual({
      seq: 2,
      action: 'NextCheckpoint',
      triggerLabel: 'A0 + B0',
    });
    expect(store.echo).toEqual({
      seq: 2,
      action: 'NextCheckpoint',
      triggerLabel: 'A0 + B0',
    });

    vi.advanceTimersByTime(MIDI_DISPATCH_FEEDBACK_MS);
    expect(store.current).toBeNull();
    expect(store.echo).toEqual({
      seq: 2,
      action: 'NextCheckpoint',
      triggerLabel: 'A0 + B0',
    });

    vi.advanceTimersByTime(MIDI_DISPATCH_ECHO_MS - MIDI_DISPATCH_FEEDBACK_MS);
    expect(store.echo).toBeNull();
  });

  it('when disposed mid-feedback, clears both pulse and echo and leaves no pending timers', () => {
    const store = createDispatchFeedbackStore();
    store.fire('PlayPause', 'Sostenuto (CC66)');
    expect(vi.getTimerCount()).toBe(2);

    store.dispose();
    expect(store.current).toBeNull();
    expect(store.echo).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(MIDI_DISPATCH_ECHO_MS * 2);
    expect(store.current).toBeNull();
    expect(store.echo).toBeNull();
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
