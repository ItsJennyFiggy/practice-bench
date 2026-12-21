import { describe, expect, it } from 'vitest';
import {
  createEmptyPreviewMidiMapState,
  createPreviewFixture,
  resolvePreviewMode,
} from './preview-fixtures';

describe('resolvePreviewMode', () => {
  it('resolves the midi-map preview mode from the query string', () => {
    expect(resolvePreviewMode('?preview=midi-map')).toBe('midi-map');
  });

  it('keeps resolving the existing preview modes and rejects unknown values', () => {
    expect(resolvePreviewMode('?preview=workstation')).toBe('workstation');
    expect(resolvePreviewMode('?preview=empty')).toBe('empty');
    expect(resolvePreviewMode('?preview=offline')).toBe('offline');
    expect(resolvePreviewMode('?preview=popover')).toBe('popover');
    expect(resolvePreviewMode('?preview=unknown')).toBeNull();
    expect(resolvePreviewMode('')).toBeNull();
  });
});

describe('createPreviewFixture midi-map mode', () => {
  it('carries Map Mode state with the design-export bindings and labels', () => {
    const fixture = createPreviewFixture('midi-map');
    const midiMap = fixture.midiMap;
    expect(midiMap).not.toBeNull();

    const playPause = midiMap!.bindings.find((b) => b.action === 'PlayPause')!;
    expect(playPause.origin).toBe('global');
    expect(playPause.label).toBe('Sostenuto (CC66)');
    expect(playPause.trigger).toEqual({
      ControlChange: { controller: 66, threshold: 64 },
    });

    const next = midiMap!.bindings.find((b) => b.action === 'NextCheckpoint')!;
    expect(next.origin).toBe('global');
    expect(next.label).toBe('A0 + B0');
    expect(next.trigger).toEqual({ Chord: [21, 23] });

    const restart = midiMap!.bindings.find(
      (b) => b.action === 'RestartCheckpoint',
    )!;
    expect(restart.origin).toBe('unbound');
    expect(restart.trigger).toBeNull();
  });

  it('arms the previous-checkpoint action for the active song and shows a connected input', () => {
    const fixture = createPreviewFixture('midi-map');
    const midiMap = fixture.midiMap!;

    expect(midiMap.armedTarget).toEqual({
      scope: 'song',
      songId: 's1',
      action: 'PrevCheckpoint',
    });
    expect(midiMap.scope).toBe('song');
    expect(midiMap.connectionState).toEqual({
      Connected: { port_name: 'Roland FP-60X (USB)' },
    });
    expect(midiMap.monitorEntries.length).toBeGreaterThan(0);
  });

  it('leaves Map Mode state null for the existing preview modes', () => {
    for (const mode of [
      'workstation',
      'empty',
      'offline',
      'popover',
    ] as const) {
      expect(createPreviewFixture(mode).midiMap).toBeNull();
    }
  });
});

describe('createEmptyPreviewMidiMapState', () => {
  it('builds a disconnected Map Mode state with every action unbound', () => {
    const state = createEmptyPreviewMidiMapState();

    expect(state.armedTarget).toBeNull();
    expect(state.scope).toBe('global');
    expect(state.connectionState).toBe('Disconnected');
    expect(state.bindings.length).toBeGreaterThan(0);
    expect(state.bindings.every((b) => b.trigger === null)).toBe(true);
  });
});
