import { describe, expect, it } from 'vitest';
import { TapTempoTracker } from './tap-tempo';

describe('TapTempoTracker', () => {
  it('computes rolling-average BPM across varying intervals and returns null on first tap', () => {
    const tracker = new TapTempoTracker();

    expect(tracker.tap(1_000)).toBeNull();
    expect(tracker.tap(1_500)).toBe(120);
    // Second interval (1000ms) yields 750ms rolling average = 80 BPM.
    expect(tracker.tap(2_500)).toBe(80);
    expect(tracker.tapCount()).toBe(3);
  });

  it('resets rolling history when elapsed gap exceeds timeout', () => {
    const tracker = new TapTempoTracker({ resetMs: 2_000 });

    expect(tracker.tap(1_000)).toBeNull();
    expect(tracker.tap(1_500)).toBe(120);
    expect(tracker.tap(4_000)).toBeNull();
    expect(tracker.tapCount()).toBe(1);
    expect(tracker.tap(4_600)).toBe(100);
  });

  it('clamps out-of-range fast and slow tempos to [20, 300] BPM', () => {
    const fast = new TapTempoTracker({ resetMs: 5_000 });
    expect(fast.tap(1_000)).toBeNull();
    expect(fast.tap(1_050)).toBe(300);

    const slow = new TapTempoTracker({ resetMs: 5_000 });
    expect(slow.tap(0)).toBeNull();
    expect(slow.tap(4_000)).toBe(20);
  });

  it('ignores non-increasing and non-finite timestamps without altering tap count', () => {
    const tracker = new TapTempoTracker();

    expect(tracker.tap(1_000)).toBeNull();
    expect(tracker.tap(1_500)).toBe(120);
    expect(tracker.tap(1_500)).toBe(120);
    expect(tracker.tap(900)).toBe(120);
    expect(tracker.tap(Number.NaN)).toBe(120);
    expect(tracker.tapCount()).toBe(2);
  });
});
