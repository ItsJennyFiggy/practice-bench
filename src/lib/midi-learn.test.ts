import { describe, expect, it } from 'vitest';
import {
  armMidiAction,
  cancelMidiArm,
  captureMidiTrigger,
  createMidiLearnState,
  enterMidiMapMode,
  exitMidiMapMode,
} from './midi-learn';

describe('midi-learn state machine', () => {
  it('arms an action in MIDI Map Mode and clears armed target on capture', () => {
    const active = enterMidiMapMode(createMidiLearnState());
    const armed = armMidiAction(active, {
      scope: 'song',
      songId: 'song-1',
      action: 'play_pause',
    });

    const { nextState, committed } = captureMidiTrigger(armed, {
      kind: 'note',
      note: 21,
    });

    expect(committed).toEqual({
      scope: 'song',
      songId: 'song-1',
      action: 'play_pause',
      trigger: { kind: 'note', note: 21 },
    });
    expect(nextState).toEqual({ active: true, armed: null });
  });

  it('binds only the most recently armed action when the target switches mid-listen', () => {
    const active = enterMidiMapMode(createMidiLearnState());
    const firstArmed = armMidiAction(active, {
      scope: 'global',
      songId: null,
      action: 'play_pause',
    });
    const switched = armMidiAction(firstArmed, {
      scope: 'song',
      songId: 'song-7',
      action: 'next_checkpoint',
    });

    const { committed } = captureMidiTrigger(switched, { kind: 'cc', cc: 64 });

    expect(committed).toEqual({
      scope: 'song',
      songId: 'song-7',
      action: 'next_checkpoint',
      trigger: { kind: 'cc', cc: 64 },
    });
  });

  it('cancels an armed action without committing a binding', () => {
    const active = enterMidiMapMode(createMidiLearnState());
    const armed = armMidiAction(active, {
      scope: 'global',
      songId: null,
      action: 'next_checkpoint',
    });
    const canceled = cancelMidiArm(armed);

    expect(canceled).toEqual({ active: true, armed: null });
    expect(captureMidiTrigger(canceled, { kind: 'cc', cc: 64 })).toEqual({
      nextState: canceled,
      committed: null,
    });
  });

  it('clears armed state when exiting MIDI Map Mode', () => {
    const armed = armMidiAction(enterMidiMapMode(createMidiLearnState()), {
      scope: 'global',
      songId: null,
      action: 'play_pause',
    });

    expect(exitMidiMapMode(armed)).toEqual({ active: false, armed: null });
  });

  it('ignores arming requests while MIDI Map Mode is inactive', () => {
    const idle = createMidiLearnState();
    const target = {
      scope: 'global' as const,
      songId: null,
      action: 'play_pause',
    };

    expect(armMidiAction(idle, target)).toEqual(idle);
  });
});
