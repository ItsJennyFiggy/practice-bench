import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as waveformMath from './lib/waveform-math';
import {
  deferred,
  makeCheckpoint,
  makeSong,
  makeTrack,
  resetAppApiMocks,
  waitOutMidiHazardWindow,
} from './test/app-test-harness';

const apiMocks = await vi.hoisted(async () => {
  const { createAppApiMocks } = await import('./test/app-test-harness');
  return createAppApiMocks();
});

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    ...apiMocks,
  };
});

import App from './App.svelte';

describe('App playback and transport behavior', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let stubLoadTrackAudio!: ReturnType<
    typeof resetAppApiMocks
  >['stubLoadTrackAudio'];

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
    ({ stubLoadTrackAudio } = resetAppApiMocks(apiMocks));
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  it('ignores Space when a button is focused via keyboard navigation', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(playBtn.disabled).toBe(false);
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();

    playBtn.blur();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await vi.waitFor(() => {
      expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
    });
  });

  it('restarts the active checkpoint when R is pressed even when a button is keyboard-focused', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    apiMocks.listCheckpoints.mockResolvedValue([makeCheckpoint('c1', 't1')]);

    mounted = mount(App, { target });
    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(playBtn.disabled).toBe(false);
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'r',
        bubbles: true,
        cancelable: true,
      }),
    );
    await vi.waitFor(() => {
      expect(apiMocks.restartCheckpoint).toHaveBeenCalledTimes(1);
    });
  });

  it('toggles playback when Space is pressed even after clicking a button', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(playBtn.disabled).toBe(false);
    });

    // Enter keyboard navigation modality first to verify pointerdown resets it.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();

    playBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );

    await vi.waitFor(() => {
      expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
    });
  });

  it('adds a checkpoint at the current non-zero playhead position when M is pressed', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    stubLoadTrackAudio(async () => ({
      track_id: 't1',
      duration_ms: 120_000,
      waveform: {
        duration_ms: 120_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.5, 0.8],
        rms: [0.25, 0.4],
      },
      snapshot: {
        track_id: 't1',
        is_playing: false,
        position_ms: 24_500,
        duration_ms: 120_000,
        active_count_in: [],
        tempo_ratio: 1,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      },
    }));

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'm',
        bubbles: true,
        cancelable: true,
      }),
    );

    await vi.waitFor(() => {
      expect(apiMocks.addCheckpoint).toHaveBeenCalledWith({
        trackId: 't1',
        name: 'Checkpoint',
        timestampMs: 24_500,
        bpmOverride: null,
        countInBeats: 4,
        cueDuringPlayback: false,
      });
      expect(apiMocks.syncActiveTrackMarkers).toHaveBeenCalledWith('t1');
    });
  });

  it('ignores playback and checkpoint shortcuts when the active track is offline', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    apiMocks.listCheckpoints.mockResolvedValue([makeCheckpoint('c1', 't1')]);
    apiMocks.listOfflineTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[role="alert"]')).not.toBeNull();
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'r',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();

    expect(apiMocks.setPlaying).not.toHaveBeenCalled();
    expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
  });

  it('disables playback controls while switching to another track', async () => {
    const t1 = makeTrack('t1', 's1', 'Original Master');
    const t2 = makeTrack('t2', 's1', 'Piano Transcription');
    let resolveSecondLoad!: (
      value: Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>,
    ) => void;
    const secondLoadPromise = new Promise<
      Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
    >((res) => {
      resolveSecondLoad = res;
    });

    apiMocks.listSongs.mockResolvedValue([makeSong('s1', 'Alicia', 't1')]);
    apiMocks.listTracks.mockResolvedValue([t1, t2]);
    apiMocks.listCheckpoints.mockResolvedValue([makeCheckpoint('c1', 't1')]);
    apiMocks.setActiveTrack.mockResolvedValue(makeSong('s1', 'Alicia', 't2'));
    stubLoadTrackAudio(async (trackId: string) => {
      if (trackId === 't1') {
        return {
          track_id: 't1',
          duration_ms: 120_000,
          waveform: {
            duration_ms: 120_000,
            sample_rate: 48_000,
            channels: 2,
            peaks: [0.5, 0.8],
            rms: [0.25, 0.4],
          },
          snapshot: {
            track_id: 't1',
            is_playing: false,
            position_ms: 0,
            duration_ms: 120_000,
            active_count_in: [],
            tempo_ratio: 1,
            pitch_semitones: 0,
            fine_tune_cents: 0,
          },
        };
      }
      return secondLoadPromise;
    });

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });

    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    const prevBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Previous checkpoint"]',
    )!;
    const restartBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Restart checkpoint"]',
    )!;
    const nextBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Next checkpoint"]',
    )!;
    expect(playBtn.disabled).toBe(false);
    expect(prevBtn.disabled).toBe(false);

    target
      .querySelector<HTMLButtonElement>('[data-track-select-id="t2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't2',
        expect.any(Number),
      );
    });

    expect(playBtn.disabled).toBe(true);
    expect(prevBtn.disabled).toBe(true);
    expect(restartBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(true);
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();

    resolveSecondLoad({
      track_id: 't2',
      duration_ms: 90_000,
      waveform: {
        duration_ms: 90_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.4, 0.9],
        rms: [0.2, 0.45],
      },
      snapshot: {
        track_id: 't2',
        is_playing: false,
        position_ms: 0,
        duration_ms: 90_000,
        active_count_in: [],
        tempo_ratio: 1,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      },
    });
    await vi.waitFor(() => {
      expect(playBtn.disabled).toBe(false);
    });
  });

  it('renders the new track waveform peaks after switching tracks mid-play', async () => {
    const paintSpy = vi.spyOn(waveformMath, 'paintWaveformCanvas');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    const t2 = makeTrack('t2', 's1', 'Piano Transcription');
    let resolveSecondLoad!: (
      value: Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>,
    ) => void;
    const secondLoadPromise = new Promise<
      Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
    >((res) => {
      resolveSecondLoad = res;
    });

    apiMocks.listSongs.mockResolvedValue([makeSong('s1', 'Alicia', 't1')]);
    apiMocks.listTracks.mockResolvedValue([t1, t2]);
    apiMocks.setActiveTrack.mockResolvedValue(makeSong('s1', 'Alicia', 't2'));
    stubLoadTrackAudio(async (trackId: string) => {
      if (trackId === 't1') {
        return {
          track_id: 't1',
          duration_ms: 120_000,
          waveform: {
            duration_ms: 120_000,
            sample_rate: 48_000,
            channels: 2,
            peaks: [0.5, 0.8],
            rms: [0.25, 0.4],
          },
          snapshot: {
            track_id: 't1',
            is_playing: false,
            position_ms: 0,
            duration_ms: 120_000,
            active_count_in: [],
            tempo_ratio: 1,
            pitch_semitones: 0,
            fine_tune_cents: 0,
          },
        };
      }
      return secondLoadPromise;
    });

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });

    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    playBtn.click();
    await vi.waitFor(() => {
      expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      expect(playBtn.getAttribute('aria-label')).toBe('Pause playback');
    });
    // Before switching, t1 peaks must still be painted while playing.
    expect(paintSpy).toHaveBeenLastCalledWith(
      expect.any(HTMLCanvasElement),
      expect.any(HTMLElement),
      expect.objectContaining({ peaks: [0.5, 0.8], rms: [0.25, 0.4] }),
    );
    paintSpy.mockClear();

    target
      .querySelector<HTMLButtonElement>('[data-track-select-id="t2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't2',
        expect.any(Number),
      );
    });

    // Mid-switch: controls stay disabled and switching clears stale t1 peaks.
    expect(playBtn.disabled).toBe(true);
    expect(paintSpy).toHaveBeenLastCalledWith(
      expect.any(HTMLCanvasElement),
      expect.any(HTMLElement),
      expect.objectContaining({ peaks: [], rms: [] }),
    );

    paintSpy.mockClear();
    resolveSecondLoad({
      track_id: 't2',
      duration_ms: 90_000,
      waveform: {
        duration_ms: 90_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.4, 0.9],
        rms: [0.2, 0.45],
      },
      snapshot: {
        track_id: 't2',
        is_playing: false,
        position_ms: 0,
        duration_ms: 90_000,
        active_count_in: [],
        tempo_ratio: 1,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      },
    });

    await vi.waitFor(() => {
      expect(playBtn.disabled).toBe(false);
      expect(paintSpy).toHaveBeenCalledWith(
        expect.any(HTMLCanvasElement),
        expect.any(HTMLElement),
        expect.objectContaining({ peaks: [0.4, 0.9], rms: [0.2, 0.45] }),
      );
    });
    expect(target.querySelector('.ruler-tick:last-child')?.textContent).toBe(
      '01:30.0',
    );
  });

  describe('audio output change notifications', () => {
    it('when an audio output change notification arrives, immediately refreshes devices and updates active output readout without reopening', async () => {
      let emitOutputChanged!: (
        info: import('./lib/api').AudioStreamInfo | null,
      ) => void;
      apiMocks.onAudioOutputChanged.mockImplementation(
        async (
          handler: (info: import('./lib/api').AudioStreamInfo | null) => void,
        ) => {
          emitOutputChanged = handler;
          return () => {};
        },
      );

      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.onAudioOutputChanged).toHaveBeenCalledTimes(1);
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
        expect(apiMocks.selectAudioOutputDevice).toHaveBeenCalledTimes(1);
        expect(target.textContent).toContain('Default');
      });

      apiMocks.listAudioOutputDevices.mockClear();
      apiMocks.selectAudioOutputDevice.mockClear();
      apiMocks.listAudioOutputDevices.mockResolvedValue([
        { name: 'Built-in Output', is_default: false },
        { name: 'AirPods Pro', is_default: true },
      ]);

      emitOutputChanged({
        device_name: 'AirPods Pro',
        sample_rate: 44_100,
        channels: 2,
      });

      await vi.waitFor(() => {
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
        expect(target.textContent).toContain('AirPods Pro');
        expect(target.textContent).toContain('44,100 Hz');
      });
      expect(apiMocks.selectAudioOutputDevice).not.toHaveBeenCalled();
    });

    it('when the window closes, unsubscribes from audio output change notifications and ignores late events', async () => {
      let emitOutputChanged!: (
        info: import('./lib/api').AudioStreamInfo | null,
      ) => void;
      const unlisten = vi.fn();
      apiMocks.onAudioOutputChanged.mockImplementation(
        async (
          handler: (info: import('./lib/api').AudioStreamInfo | null) => void,
        ) => {
          emitOutputChanged = handler;
          return unlisten;
        },
      );

      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.onAudioOutputChanged).toHaveBeenCalledTimes(1);
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
      });

      // Positive control: notifications trigger refresh while mounted.
      apiMocks.listAudioOutputDevices.mockClear();
      emitOutputChanged({
        device_name: 'AirPods Pro',
        sample_rate: 48_000,
        channels: 2,
      });
      await vi.waitFor(() => {
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
      });

      apiMocks.listAudioOutputDevices.mockClear();
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      expect(unlisten).toHaveBeenCalledTimes(1);

      emitOutputChanged({
        device_name: 'USB DAC',
        sample_rate: 96_000,
        channels: 2,
      });
      await waitOutMidiHazardWindow();
      expect(apiMocks.listAudioOutputDevices).not.toHaveBeenCalled();
    });

    it('when the window closes while the audio output subscription is still pending, unsubscribes once it resolves and triggers no refresh', async () => {
      let emitOutputChanged!: (
        info: import('./lib/api').AudioStreamInfo | null,
      ) => void;
      const pendingListen = deferred<() => void>();
      const unlisten = vi.fn();
      apiMocks.onAudioOutputChanged.mockImplementation(
        (
          handler: (info: import('./lib/api').AudioStreamInfo | null) => void,
        ) => {
          emitOutputChanged = handler;
          return pendingListen.promise;
        },
      );

      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.onAudioOutputChanged).toHaveBeenCalledTimes(1);
      });

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      apiMocks.listAudioOutputDevices.mockClear();

      pendingListen.resolve(unlisten);
      await vi.waitFor(() => {
        expect(unlisten).toHaveBeenCalledTimes(1);
      });

      emitOutputChanged({
        device_name: 'USB DAC',
        sample_rate: 96_000,
        channels: 2,
      });
      await waitOutMidiHazardWindow();
      expect(apiMocks.listAudioOutputDevices).not.toHaveBeenCalled();
    });
  });
});
