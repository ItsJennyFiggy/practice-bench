export type MidiMapScope = 'global' | 'song';

export type MidiLearnTarget =
  | { readonly scope: 'global'; readonly songId: null; readonly action: string }
  | {
      readonly scope: 'song';
      readonly songId: string;
      readonly action: string;
    };

export interface MidiLearnState {
  readonly active: boolean;
  readonly armed: MidiLearnTarget | null;
}

export type MidiCaptureResult<T> = {
  readonly nextState: MidiLearnState;
  readonly committed: (MidiLearnTarget & { readonly trigger: T }) | null;
};

export function createMidiLearnState(): MidiLearnState {
  return { active: false, armed: null };
}

export function enterMidiMapMode(state: MidiLearnState): MidiLearnState {
  return state.active ? state : { active: true, armed: null };
}

export function exitMidiMapMode(_state: MidiLearnState): MidiLearnState {
  return { active: false, armed: null };
}

export function armMidiAction(
  state: MidiLearnState,
  target: MidiLearnTarget,
): MidiLearnState {
  if (!state.active) {
    return state;
  }
  return { active: true, armed: { ...target } };
}

export function cancelMidiArm(state: MidiLearnState): MidiLearnState {
  if (state.armed === null) {
    return state;
  }
  return { ...state, armed: null };
}

export function captureMidiTrigger<T>(
  state: MidiLearnState,
  trigger: T,
): MidiCaptureResult<T> {
  if (!state.active || state.armed === null) {
    return { nextState: state, committed: null };
  }
  return {
    nextState: { active: true, armed: null },
    committed: { ...state.armed, trigger },
  };
}
