import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MidiEvent, MidiTrigger } from './api';
import { createMidiCaptureSession } from './midi-capture';

function noteOn(note: number, velocity = 90): MidiEvent {
  return { NoteOn: { channel: 0, note, velocity } };
}

function noteOff(note: number): MidiEvent {
  return { NoteOff: { channel: 0, note, velocity: 0 } };
}

function cc(controller: number, value: number): MidiEvent {
  return { ControlChange: { channel: 0, controller, value } };
}

function createSession() {
  const commits: MidiTrigger[] = [];
  const session = createMidiCaptureSession({
    chordWindowMs: () => 80,
    onCommit: (trigger) => commits.push(trigger),
  });
  return { session, commits };
}

describe('MidiCaptureSession', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('when a single key is pressed while armed, captures a Note trigger once the chord window expires', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(noteOn(60));
    expect(commits).toEqual([]);

    vi.advanceTimersByTime(79);
    expect(commits).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(commits).toEqual([{ Note: 60 }]);
  });

  it('when distinct keys arrive inside the chord window, captures a sorted deduplicated Chord trigger', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(noteOn(64));
    vi.advanceTimersByTime(50);
    session.handleEvent(noteOn(60));
    session.handleEvent(noteOn(64));
    vi.advanceTimersByTime(30);

    expect(commits).toEqual([{ Chord: [60, 64] }]);
  });

  it('when a key arrives after the chord window expired, never joins the committed trigger and captures fresh only after re-arming', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(noteOn(60));
    vi.advanceTimersByTime(80);
    expect(commits).toEqual([{ Note: 60 }]);

    session.handleEvent(noteOn(64));
    vi.advanceTimersByTime(200);
    expect(commits).toEqual([{ Note: 60 }]);

    session.setArmed(true);
    session.handleEvent(noteOn(64));
    vi.advanceTimersByTime(80);
    expect(commits).toEqual([{ Note: 60 }, { Note: 64 }]);
  });

  it('when a pedal is tapped while armed with no notes pressed, defers the press and captures a ControlChange trigger on release', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(cc(64, 0));
    expect(commits).toEqual([]);

    session.handleEvent(cc(64, 127));
    expect(commits).toEqual([]);

    session.handleEvent(cc(64, 0));
    expect(commits).toEqual([
      { ControlChange: { controller: 64, threshold: 64 } },
    ]);
  });

  it('when an analog pedal stream holds above the threshold, captures once per press and again only after dropping below it', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(cc(11, 30));
    session.handleEvent(cc(11, 70));
    session.handleEvent(cc(11, 90));
    session.handleEvent(cc(11, 127));
    expect(commits).toEqual([]);

    session.handleEvent(cc(11, 30));
    expect(commits).toEqual([
      { ControlChange: { controller: 11, threshold: 64 } },
    ]);

    session.setArmed(true);
    session.handleEvent(cc(11, 90));
    session.handleEvent(cc(11, 127));
    expect(commits).toHaveLength(1);

    session.handleEvent(cc(11, 30));
    expect(commits).toEqual([
      { ControlChange: { controller: 11, threshold: 64 } },
      { ControlChange: { controller: 11, threshold: 64 } },
    ]);
  });

  it('when a pedal crosses the threshold again after a capture without re-arming, no second trigger is captured', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(cc(64, 0));
    session.handleEvent(cc(64, 127));
    session.handleEvent(cc(64, 0));
    expect(commits).toEqual([
      { ControlChange: { controller: 64, threshold: 64 } },
    ]);

    session.handleEvent(cc(64, 127));
    session.handleEvent(cc(64, 0));
    expect(commits).toHaveLength(1);
  });

  it('when a note-off or a zero-velocity key press arrives while armed, captures nothing', async () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(noteOff(60));
    session.handleEvent(noteOn(60, 0));
    await vi.advanceTimersByTimeAsync(200);
    expect(commits).toEqual([]);

    session.handleEvent(noteOn(60));
    await vi.advanceTimersByTimeAsync(80);
    expect(commits).toEqual([{ Note: 60 }]);
  });

  it('when a pending capture is cancelled by disarming or a song switch, the abandoned window timer commits nothing', async () => {
    for (const cancel of ['disarm', 'song switch'] as const) {
      const { session, commits } = createSession();
      session.setArmed(true);
      session.handleEvent(noteOn(60));

      if (cancel === 'disarm') {
        session.setArmed(false);
      } else {
        session.reset();
      }

      await vi.advanceTimersByTimeAsync(200);
      expect(commits, cancel).toEqual([]);
    }

    const { session, commits } = createSession();
    session.setArmed(true);
    session.handleEvent(noteOn(60));
    await vi.advanceTimersByTimeAsync(80);
    expect(commits).toEqual([{ Note: 60 }]);
  });

  it('when a pedal is pressed and released while armed, captures at exactly 64 but not one step below', () => {
    for (const [value, expectedCommits] of [
      [63, 0],
      [64, 1],
      [65, 1],
    ] as const) {
      const { session, commits } = createSession();
      session.setArmed(true);
      session.handleEvent(cc(11, 0));
      session.handleEvent(cc(11, value));
      session.handleEvent(cc(11, 0));
      expect(commits, `pedal value ${value}`).toHaveLength(expectedCommits);
    }
  });

  it('when a pedal held before arming is released alone, commits nothing, and a fresh press captures only on its own release', () => {
    const { session, commits } = createSession();
    // Previous values are tracked continuously, even while disarmed, so the
    // held pedal reads as already-above-threshold once armed.
    session.handleEvent(cc(64, 127));

    session.setArmed(true);
    session.handleEvent(cc(64, 127));
    expect(commits).toEqual([]);

    session.handleEvent(cc(64, 0));
    expect(commits).toEqual([]);

    session.handleEvent(cc(64, 127));
    expect(commits).toEqual([]);

    session.handleEvent(cc(64, 0));
    expect(commits).toEqual([
      { ControlChange: { controller: 64, threshold: 64 } },
    ]);
  });

  it('when a cancelled capture is re-armed, the abandoned window timer never commits the fresh capture early', () => {
    const { session, commits } = createSession();
    session.setArmed(true);
    session.handleEvent(noteOn(60));

    vi.advanceTimersByTime(10);
    session.setArmed(false);
    session.setArmed(true);
    session.handleEvent(noteOn(64));

    vi.advanceTimersByTime(69);
    expect(commits).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(commits).toEqual([]);

    vi.advanceTimersByTime(10);
    expect(commits).toEqual([{ Note: 64 }]);
  });

  it('when a pedal is held and a single key is pressed while armed, captures a PedalCombo trigger once the chord window expires', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(cc(64, 127));
    session.handleEvent(noteOn(60));
    expect(commits).toEqual([]);

    vi.advanceTimersByTime(79);
    expect(commits).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(commits).toEqual([
      { PedalCombo: { controller: 64, threshold: 64, notes: [60] } },
    ]);
  });

  it('when a pedal is held and distinct keys arrive inside the chord window, captures a sorted PedalCombo trigger', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(cc(64, 127));
    session.handleEvent(noteOn(64));
    vi.advanceTimersByTime(50);
    session.handleEvent(noteOn(60));
    session.handleEvent(noteOn(64));
    vi.advanceTimersByTime(30);

    expect(commits).toEqual([
      { PedalCombo: { controller: 64, threshold: 64, notes: [60, 64] } },
    ]);
  });

  it('when a pedal held before arming is still held as a key is pressed, captures a PedalCombo tagged with that pedal', () => {
    const { session, commits } = createSession();
    session.handleEvent(cc(64, 127));

    session.setArmed(true);
    session.handleEvent(noteOn(60));
    vi.advanceTimersByTime(80);

    expect(commits).toEqual([
      { PedalCombo: { controller: 64, threshold: 64, notes: [60] } },
    ]);
  });

  it('when the pedal is released after a note was pressed inside the window, commits the PedalCombo immediately without the timer double-firing', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(cc(64, 127));
    session.handleEvent(noteOn(60));
    vi.advanceTimersByTime(30);

    session.handleEvent(cc(64, 0));
    expect(commits).toEqual([
      { PedalCombo: { controller: 64, threshold: 64, notes: [60] } },
    ]);

    vi.advanceTimersByTime(200);
    expect(commits).toHaveLength(1);
  });

  it('when a pending pedal combo is cancelled by disarming, the abandoned timer and pedal state commit nothing and a fresh capture starts clean', async () => {
    const { session, commits } = createSession();
    session.setArmed(true);
    session.handleEvent(cc(64, 127));
    session.handleEvent(noteOn(60));

    session.setArmed(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(commits).toEqual([]);

    session.setArmed(true);
    // Releasing the still-held pedal must not commit a stray ControlChange.
    session.handleEvent(cc(64, 0));
    session.handleEvent(noteOn(64));
    await vi.advanceTimersByTimeAsync(80);
    expect(commits).toEqual([{ Note: 64 }]);
  });

  it('when a pedal is already held before arming and another pedal is pressed while armed, tags the PedalCombo with the newly pressed pedal', () => {
    const { session, commits } = createSession();
    session.handleEvent(cc(64, 127));

    session.setArmed(true);
    session.handleEvent(cc(66, 127));
    session.handleEvent(noteOn(60));
    vi.advanceTimersByTime(80);

    expect(commits).toEqual([
      { PedalCombo: { controller: 66, threshold: 64, notes: [60] } },
    ]);
  });

  it('when multiple pedals were already held before arming, tags the PedalCombo with the lowest controller number', () => {
    const { session, commits } = createSession();
    session.handleEvent(cc(66, 127));
    session.handleEvent(cc(64, 127));

    session.setArmed(true);
    session.handleEvent(noteOn(60));
    vi.advanceTimersByTime(80);

    expect(commits).toEqual([
      { PedalCombo: { controller: 64, threshold: 64, notes: [60] } },
    ]);
  });

  it('when a pedal is pressed after a bare note opened the chord window, still commits a bare Chord', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(noteOn(60));
    vi.advanceTimersByTime(20);
    session.handleEvent(cc(64, 127));
    session.handleEvent(noteOn(64));
    vi.advanceTimersByTime(60);

    expect(commits).toEqual([{ Chord: [60, 64] }]);
  });

  it('when a second pedal is pressed after a pedal-tagged note opened the chord window, keeps the original pedal tag and commits on its release', () => {
    const { session, commits } = createSession();
    session.setArmed(true);

    session.handleEvent(cc(64, 127));
    session.handleEvent(noteOn(60));
    vi.advanceTimersByTime(20);
    session.handleEvent(cc(66, 127));
    session.handleEvent(noteOn(64));

    session.handleEvent(cc(64, 0));
    expect(commits).toEqual([
      { PedalCombo: { controller: 64, threshold: 64, notes: [60, 64] } },
    ]);
  });
});
