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

  it('keeps Loop A-B sticky across seeks and disarms Speed Ramp only when seeking or jumping past loop end', () => {
    const session = createPreviewSession('workstation');
    const sortedCps = [...session.checkpoints].sort(
      (a, b) => a.timestamp_ms - b.timestamp_ms,
    );
    expect(sortedCps.length).toBeGreaterThanOrEqual(3);
    const beforeCp = sortedCps[0];
    const insideCp = sortedCps[1];
    const afterCp = sortedCps[2];
    const bounds = {
      start_ms: insideCp.timestamp_ms,
      end_ms: Math.min(insideCp.timestamp_ms + 5_000, afterCp.timestamp_ms - 1),
    };
    expect(beforeCp.timestamp_ms).toBeLessThan(bounds.start_ms);
    expect(bounds.end_ms - bounds.start_ms).toBeGreaterThanOrEqual(500);
    expect(afterCp.timestamp_ms).toBeGreaterThan(bounds.end_ms);

    session.setLoopBounds(bounds.start_ms, bounds.end_ms);
    session.setSpeedRampEnabled(true);
    expect(session.loopEnabled).toBe(true);
    expect(session.speedRamp.enabled).toBe(true);

    // Seeking or jumping before A or at/within [A, B] keeps both armed.
    session.seek(beforeCp.timestamp_ms);
    expect(session.loopEnabled).toBe(true);
    expect(session.speedRamp.enabled).toBe(true);

    session.seek(bounds.end_ms);
    expect(session.loopEnabled).toBe(true);
    expect(session.speedRamp.enabled).toBe(true);

    session.selectCheckpoint(beforeCp);
    expect(session.loopEnabled).toBe(true);
    expect(session.speedRamp.enabled).toBe(true);

    // Seeking strictly past B keeps Loop A-B enabled and bounds intact while disarming Speed Ramp.
    session.seek(bounds.end_ms + 1);
    expect(session.loopEnabled).toBe(true);
    expect(session.loopBounds).toEqual(bounds);
    expect(session.speedRamp.enabled).toBe(false);

    // Jumping to a checkpoint past B mirrors the same sticky policy.
    session.setSpeedRampEnabled(true);
    session.selectCheckpoint(afterCp);
    expect(session.loopEnabled).toBe(true);
    expect(session.loopBounds).toEqual(bounds);
    expect(session.speedRamp.enabled).toBe(false);

    // Transport checkpoint navigation mirrors the same policy: restart/prev at or before B keep
    // Speed Ramp armed, while next past B disarms Speed Ramp while keeping Loop A-B sticky.
    session.selectCheckpoint(insideCp);
    session.setSpeedRampEnabled(true);
    session.transportNav('restart');
    expect(session.positionMs).toBe(insideCp.timestamp_ms);
    expect(session.loopEnabled).toBe(true);
    expect(session.speedRamp.enabled).toBe(true);

    session.transportNav('prev');
    expect(session.positionMs).toBe(beforeCp.timestamp_ms);
    expect(session.loopEnabled).toBe(true);
    expect(session.speedRamp.enabled).toBe(true);

    session.selectCheckpoint(insideCp);
    session.transportNav('next');
    expect(session.positionMs).toBe(afterCp.timestamp_ms);
    expect(session.loopEnabled).toBe(true);
    expect(session.loopBounds).toEqual(bounds);
    expect(session.speedRamp.enabled).toBe(false);

    // Explicit loop disable or clear bounds disarms both.
    session.setSpeedRampEnabled(true);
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
});
