import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPreviewSession } from './preview-session.svelte';

describe('PreviewSession', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.restoreAllMocks();
  });

  it('updates the track label in the song list, active tracks, and selected track when a track is renamed', () => {
    const session = createPreviewSession('workstation');
    const originalId = session.activeTrack!.id;
    const activeSongId = session.activeSong!.id;
    const originalLabel = session.activeTrack!.label;
    expect(originalLabel).not.toBe('Studio Take B');

    session.renameTrack(originalId, 'Studio Take B');

    expect(
      session.tracksBySongId[activeSongId].find((t) => t.id === originalId)
        ?.label,
    ).toBe('Studio Take B');
    expect(session.activeTracks.find((t) => t.id === originalId)?.label).toBe(
      'Studio Take B',
    );
    expect(session.activeTrack?.label).toBe('Studio Take B');
  });

  it('restores prior bindings, scope, and connection state while clearing the armed target when Map Mode is exited and re-entered', () => {
    const session = createPreviewSession('midi-map');
    const initialBindings = session.midiMap!.bindings;
    const initialScope = session.midiMap!.scope;
    const initialConnection = session.midiMap!.connectionState;
    expect(session.midiArmedTarget).not.toBeNull();

    session.exitMidiMapMode();
    expect(session.midiMapOpen).toBe(false);
    expect(session.midiArmedTarget).toBeNull();

    session.toggleMidiMapMode();
    expect(session.midiMapOpen).toBe(true);
    expect(session.midiMap!.bindings).toEqual(initialBindings);
    expect(session.midiMap!.scope).toBe(initialScope);
    expect(session.midiMap!.connectionState).toEqual(initialConnection);
    expect(session.midiArmedTarget).toBeNull();
  });

  it('keeps the MIDI Map toggle available after exiting Map Mode when launched in the MIDI Map preview', () => {
    const session = createPreviewSession('midi-map');
    expect(session.showMidiMap).toBe(true);

    session.exitMidiMapMode();

    expect(session.midiMapOpen).toBe(false);
    expect(session.showMidiMap).toBe(true);
  });

  it('clears the armed MIDI target only when switching to a different song', () => {
    const session = createPreviewSession('midi-map');
    const currentSongId = session.activeSong!.id;
    const otherSongId = session.songs.find((s) => s.id !== currentSongId)!.id;
    expect(session.midiArmedTarget).not.toBeNull();

    session.selectSong(currentSongId);
    expect(session.midiArmedTarget).not.toBeNull();

    session.selectSong(otherSongId);
    expect(session.activeSong?.id).toBe(otherSongId);
    expect(session.midiArmedTarget).toBeNull();
  });

  it('when a global binding is disabled for a song and then reset, restores the inherited global binding', () => {
    const session = createPreviewSession('midi-map');
    const before = session.midiMap!.bindings.find(
      (b) => b.action === 'PlayPause',
    )!;
    expect(before.origin).toBe('global');

    session.disableForSong('PlayPause');
    const disabled = session.midiMap!.bindings.find(
      (b) => b.action === 'PlayPause',
    )!;
    expect(disabled.origin).toBe('disabled');
    expect(disabled.trigger).toBeNull();
    expect(disabled.songOverride?.disabled).toBe(true);

    session.resetSongOverride('PlayPause');
    const restored = session.midiMap!.bindings.find(
      (b) => b.action === 'PlayPause',
    )!;
    expect(restored.origin).toBe('global');
    expect(restored.trigger).toEqual(before.trigger);
    expect(restored.label).toBe(before.label);
    expect(restored.songOverride).toBeNull();
  });

  it('opens settings once when mounted in the settings preview', () => {
    const session = createPreviewSession('settings');
    const openSettings = vi.fn();

    cleanups.push(
      session.mount({
        openSettings,
        handleMapModeKeys: () => false,
        dispatchFeedback: { dispose: vi.fn() },
        dispatchMidiActions: vi.fn(),
      }),
    );

    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('ignores dispatch keys typed in an editable input even though key 1 on the window routes to Play/Pause', () => {
    const session = createPreviewSession('workstation');
    const dispatchMidiActions = vi.fn();

    cleanups.push(
      session.mount({
        openSettings: vi.fn(),
        handleMapModeKeys: () => false,
        dispatchFeedback: { dispose: vi.fn() },
        dispatchMidiActions,
      }),
    );

    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '1',
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(dispatchMidiActions).not.toHaveBeenCalled();

      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '1',
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(dispatchMidiActions).toHaveBeenCalledWith(['PlayPause']);
    } finally {
      input.remove();
    }
  });

  it('routes key 1 on the window to Play/Pause when mounted in a preview', () => {
    const session = createPreviewSession('workstation');
    const dispatchMidiActions = vi.fn();

    cleanups.push(
      session.mount({
        openSettings: vi.fn(),
        handleMapModeKeys: () => false,
        dispatchFeedback: { dispose: vi.fn() },
        dispatchMidiActions,
      }),
    );

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '1',
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(dispatchMidiActions).toHaveBeenCalledWith(['PlayPause']);
  });

  it('stops dispatching window key 1 and disposes feedback when unmounted', () => {
    const session = createPreviewSession('workstation');
    const dispatchMidiActions = vi.fn();
    const dispose = vi.fn();

    const cleanup = session.mount({
      openSettings: vi.fn(),
      handleMapModeKeys: () => false,
      dispatchFeedback: { dispose },
      dispatchMidiActions,
    });
    cleanups.push(cleanup);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '1',
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(dispatchMidiActions).toHaveBeenCalledWith(['PlayPause']);

    cleanup();
    cleanups.pop();
    expect(dispose).toHaveBeenCalledTimes(1);

    dispatchMidiActions.mockClear();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '1',
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(dispatchMidiActions).not.toHaveBeenCalled();
  });

  it('keeps live mixer volumes unchanged when default volumes are updated in a preview', () => {
    const session = createPreviewSession('settings');
    const initialMixer = { ...session.mixer };

    session.updateDefaultVolume({ track_volume: 0.45, cue_volume: 0.3 });

    expect(session.defaultTrackVolume).toBe(0.45);
    expect(session.defaultCueVolume).toBe(0.3);
    expect(session.mixer).toEqual(initialMixer);
  });

  it('keeps persisted default volumes unchanged when live mixer settings change in a preview', () => {
    const session = createPreviewSession('popover');
    const initialDefaultTrack = session.defaultTrackVolume;
    const initialDefaultCue = session.defaultCueVolume;

    session.updateMixer({
      track_volume: 0.2,
      cue_volume: 0.1,
      track_muted: true,
    });

    expect(session.mixer.track_volume).toBe(0.2);
    expect(session.mixer.cue_volume).toBe(0.1);
    expect(session.mixer.track_muted).toBe(true);
    expect(session.defaultTrackVolume).toBe(initialDefaultTrack);
    expect(session.defaultCueVolume).toBe(initialDefaultCue);
  });

  function setupLoopPreviewSession() {
    const session = createPreviewSession('workstation');
    const sortedCps = [...session.checkpoints].sort(
      (a, b) => a.timestamp_ms - b.timestamp_ms,
    );
    expect(sortedCps.length).toBeGreaterThanOrEqual(3);
    const [beforeCp, insideCp, afterCp] = sortedCps;
    const bounds = {
      start_ms: insideCp.timestamp_ms,
      end_ms: Math.min(insideCp.timestamp_ms + 5_000, afterCp.timestamp_ms - 1),
    };
    expect(beforeCp.timestamp_ms).toBeLessThan(bounds.start_ms);
    expect(bounds.end_ms - bounds.start_ms).toBeGreaterThanOrEqual(500);
    expect(afterCp.timestamp_ms).toBeGreaterThan(bounds.end_ms);
    session.setLoopBounds(bounds.start_ms, bounds.end_ms);
    session.setSpeedRampEnabled(true);
    return { session, beforeCp, insideCp, afterCp, bounds };
  }

  it('keeps Loop A-B enabled and bounds intact across seeks and checkpoint jumps anywhere on the timeline', () => {
    const { session, beforeCp, insideCp, afterCp, bounds } =
      setupLoopPreviewSession();

    for (const targetMs of [
      beforeCp.timestamp_ms,
      bounds.start_ms,
      bounds.end_ms,
      bounds.end_ms + 1,
    ]) {
      session.seek(targetMs);
      expect(session.loopEnabled).toBe(true);
      expect(session.loopBounds).toEqual(bounds);
    }

    for (const cp of [beforeCp, insideCp, afterCp]) {
      session.selectCheckpoint(cp);
      expect(session.loopEnabled).toBe(true);
      expect(session.loopBounds).toEqual(bounds);
    }

    session.selectCheckpoint(insideCp);
    for (const kind of ['restart', 'prev', 'next'] as const) {
      session.transportNav(kind);
      expect(session.loopEnabled).toBe(true);
      expect(session.loopBounds).toEqual(bounds);
    }
  });

  it('disarms Speed Ramp when seeking or jumping strictly past loop end while keeping it armed at or before loop end', () => {
    const { session, beforeCp, insideCp, afterCp, bounds } =
      setupLoopPreviewSession();
    expect(session.speedRamp.enabled).toBe(true);

    // Seeking or jumping at or before B keeps Speed Ramp armed.
    session.seek(beforeCp.timestamp_ms);
    expect(session.speedRamp.enabled).toBe(true);

    session.seek(bounds.end_ms);
    expect(session.speedRamp.enabled).toBe(true);

    session.selectCheckpoint(beforeCp);
    expect(session.speedRamp.enabled).toBe(true);

    session.selectCheckpoint(insideCp);
    session.transportNav('restart');
    expect(session.positionMs).toBe(insideCp.timestamp_ms);
    expect(session.speedRamp.enabled).toBe(true);

    session.transportNav('prev');
    expect(session.positionMs).toBe(beforeCp.timestamp_ms);
    expect(session.speedRamp.enabled).toBe(true);

    // Seeking, selecting a checkpoint, or navigating next strictly past B disarms Speed Ramp.
    session.seek(bounds.end_ms + 1);
    expect(session.speedRamp.enabled).toBe(false);

    session.setSpeedRampEnabled(true);
    session.selectCheckpoint(afterCp);
    expect(session.speedRamp.enabled).toBe(false);

    session.selectCheckpoint(insideCp);
    session.setSpeedRampEnabled(true);
    session.transportNav('next');
    expect(session.positionMs).toBe(afterCp.timestamp_ms);
    expect(session.speedRamp.enabled).toBe(false);
  });

  it('disarms Speed Ramp when Loop A-B is explicitly disabled or its bounds are cleared', () => {
    const { session, bounds } = setupLoopPreviewSession();

    session.setLoopEnabled(false);
    expect(session.loopEnabled).toBe(false);
    expect(session.speedRamp.enabled).toBe(false);
    expect(session.loopBounds).toEqual(bounds);

    session.setSpeedRampEnabled(true);
    session.clearLoopBounds();
    expect(session.loopEnabled).toBe(false);
    expect(session.speedRamp.enabled).toBe(false);
    expect(session.loopBounds).toBeNull();
  });

  it('tracks live tempoRatio across Speed Ramp enable, config update, disable, manual DSP edit, and track switch without mutating persisted tempo_ratio', () => {
    const { session } = setupLoopPreviewSession();
    const initialTrackId = session.activeTrack!.id;
    const initialPersistedTempo = session.activeTrack!.tempo_ratio;

    expect(session.speedRamp.enabled).toBe(true);
    expect(session.tempoRatio).toBe(session.speedRamp.config.start_ratio);
    expect(session.activeTrack!.tempo_ratio).toBe(initialPersistedTempo);

    session.updateSpeedRampConfig({
      ...session.speedRamp.config,
      start_ratio: 0.8,
    });
    expect(session.tempoRatio).toBe(0.8);
    expect(session.activeTrack!.tempo_ratio).toBe(initialPersistedTempo);

    session.setSpeedRampEnabled(false);
    expect(session.tempoRatio).toBe(0.8);

    session.setTrackDsp(initialTrackId, {
      tempo_ratio: 0.95,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    });
    expect(session.tempoRatio).toBe(0.95);

    session.setSpeedRampEnabled(true);
    expect(session.tempoRatio).toBe(0.8);

    const otherTrack = Object.values(session.tracksBySongId)
      .flat()
      .find((t) => t.id !== initialTrackId)!;
    session.selectTrack(otherTrack.id);
    expect(session.tempoRatio).toBe(otherTrack.tempo_ratio ?? 1);
  });

  it('keeps live tempoRatio unchanged when editing Speed Ramp config while disarmed or updating DSP on a non-active track', () => {
    const { session } = setupLoopPreviewSession();
    const activeTrackId = session.activeTrack!.id;
    const otherTrack = Object.values(session.tracksBySongId)
      .flat()
      .find((t) => t.id !== activeTrackId)!;

    session.setSpeedRampEnabled(false);
    const heldLiveTempo = session.tempoRatio;

    session.updateSpeedRampConfig({
      ...session.speedRamp.config,
      start_ratio: 0.85,
    });
    expect(session.tempoRatio).toBe(heldLiveTempo);

    session.setTrackDsp(otherTrack.id, {
      tempo_ratio: 0.9,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    });
    expect(session.tempoRatio).toBe(heldLiveTempo);
  });

  it('preserves live tempoRatio and persisted tempo_ratio when adjusting pitch via setTrackPitch', () => {
    const { session } = setupLoopPreviewSession();
    const activeTrackId = session.activeTrack!.id;
    const initialPersistedTempo = session.activeTrack!.tempo_ratio;

    expect(session.tempoRatio).toBe(session.speedRamp.config.start_ratio);

    session.setTrackPitch(activeTrackId, 2, -5);

    expect(session.tempoRatio).toBe(session.speedRamp.config.start_ratio);
    expect(session.activeTrack!.tempo_ratio).toBe(initialPersistedTempo);
    expect(session.activeTrack!.pitch_semitones).toBe(2);
    expect(session.activeTrack!.fine_tune_cents).toBe(-5);
  });
});
