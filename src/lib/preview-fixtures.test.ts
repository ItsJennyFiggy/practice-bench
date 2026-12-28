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

  it('resolves the settings preview mode from the query string', () => {
    expect(resolvePreviewMode('?preview=settings')).toBe('settings');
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

describe('createPreviewFixture workstation mode', () => {
  it('models a connected controller with bound transport triggers for dispatch feedback', () => {
    const fixture = createPreviewFixture('workstation');

    expect(fixture.midiConnectionState).toEqual({
      Connected: { port_name: 'Roland FP-60X (USB)' },
    });
    expect(fixture.midiMap).toBeNull();

    const bindings = fixture.dispatchBindings!;
    expect(bindings.find((b) => b.action === 'PlayPause')?.label).toBe(
      'Sostenuto (CC66)',
    );
    expect(bindings.find((b) => b.action === 'PrevCheckpoint')?.label).toBe(
      'A0',
    );
    expect(bindings.find((b) => b.action === 'RestartCheckpoint')?.label).toBe(
      'Sustain (CC64)',
    );
    expect(bindings.find((b) => b.action === 'NextCheckpoint')?.label).toBe(
      'A0 + B0',
    );
  });

  it('leaves dispatch bindings unset for the other preview modes', () => {
    for (const mode of [
      'empty',
      'offline',
      'popover',
      'midi-map',
      'settings',
    ] as const) {
      expect(createPreviewFixture(mode).dispatchBindings).toBeUndefined();
    }
  });

  it('models an active A–B loop over Theme A so the loop lane and split-button render', () => {
    const fixture = createPreviewFixture('workstation');

    expect(fixture.loopBounds).toEqual({ start_ms: 34_200, end_ms: 52_600 });
    expect(fixture.loopEnabled).toBe(true);
    expect(fixture.loopSettings).toEqual({
      repeat_mode: 'seamless',
      gap_ms: 1500,
      count_in_beats: 4,
    });
    const activeTrack = fixture.tracksBySongId['s1'].find(
      (t) => t.id === 't2',
    )!;
    expect(activeTrack.loop_start_ms).toBe(34_200);
    expect(activeTrack.loop_end_ms).toBe(52_600);

    for (const mode of [
      'empty',
      'offline',
      'popover',
      'midi-map',
      'settings',
    ] as const) {
      const other = createPreviewFixture(mode);
      expect(other.loopBounds).toBeNull();
      expect(other.loopEnabled).toBe(false);
    }
  });

  it('models an active Speed Ramp at Pass 2 of 6 (75% → 80%) on the workstation fixture only', () => {
    const fixture = createPreviewFixture('workstation');

    expect(fixture.speedRamp.enabled).toBe(true);
    expect(fixture.speedRamp.current_pass).toBe(2);
    expect(fixture.speedRamp.total_passes).toBe(6);
    expect(fixture.speedRamp.active_tempo_ratio).toBe(0.75);
    expect(fixture.speedRamp.next_tempo_ratio).toBe(0.8);
    expect(fixture.speedRamp.completed).toBe(false);

    const activeTrack = fixture.tracksBySongId['s1'].find(
      (t) => t.id === 't2',
    )!;
    expect(activeTrack.ramp_start_ratio).toBe(0.7);
    expect(activeTrack.ramp_target_ratio).toBe(0.95);
    expect(activeTrack.ramp_step_ratio).toBe(0.05);
    expect(activeTrack.ramp_repeats_per_step).toBe(1);

    for (const mode of [
      'empty',
      'offline',
      'popover',
      'midi-map',
      'settings',
    ] as const) {
      expect(createPreviewFixture(mode).speedRamp.enabled).toBe(false);
    }
  });
});

describe('createPreviewFixture settings mode', () => {
  it('opens the settings modal over the workstation fixture with its audio state', () => {
    const fixture = createPreviewFixture('settings');

    expect(fixture.initialSettingsOpen).toBe(true);
    expect(fixture.songs.length).toBeGreaterThan(0);
    expect(fixture.clickSound).toBe('Woodblock');
    expect(fixture.outputDevices.map((device) => device.name)).toContain(
      'Roland FP-60X (USB)',
    );
    expect(fixture.activeOutput?.sample_rate).toBe(48_000);
    expect(fixture.mixer.track_volume).toBeGreaterThan(0);
  });

  it('keeps the settings modal closed for the existing preview modes', () => {
    for (const mode of [
      'workstation',
      'empty',
      'offline',
      'popover',
      'midi-map',
    ] as const) {
      expect(createPreviewFixture(mode).initialSettingsOpen).toBe(false);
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
