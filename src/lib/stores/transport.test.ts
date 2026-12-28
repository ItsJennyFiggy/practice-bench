import { describe, expect, it, vi } from 'vitest';
import type { LoadedTrackAudio, TransportSnapshot } from '../api';
import { makeTransportSnapshot } from '../../test/app-test-harness';
import { createTransportStore, type TransportApi } from './transport.svelte';

const makeSnapshot = (
  overrides: Partial<TransportSnapshot> = {},
): TransportSnapshot =>
  makeTransportSnapshot({
    track_id: 't1',
    duration_ms: 120000,
    ...overrides,
  });

const makeLoaded = (
  trackId: string,
  durationMs = 120000,
): LoadedTrackAudio => ({
  track_id: trackId,
  duration_ms: durationMs,
  waveform: {
    duration_ms: durationMs,
    sample_rate: 48000,
    channels: 2,
    peaks: [0.2, 0.8],
    rms: [0.1, 0.4],
  },
  snapshot: makeSnapshot({ track_id: trackId, duration_ms: durationMs }),
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function unexpected<K extends keyof TransportApi>(name: K): TransportApi[K] {
  return vi.fn(async () => {
    throw new Error(`Unexpected ${name} call`);
  }) as unknown as TransportApi[K];
}

function createFakeApi(overrides: Partial<TransportApi> = {}): TransportApi {
  return {
    loadTrackAudio: unexpected('loadTrackAudio'),
    unloadTrackAudio: unexpected('unloadTrackAudio'),
    syncActiveTrackMarkers: unexpected('syncActiveTrackMarkers'),
    setPlaying: unexpected('setPlaying'),
    seekMs: unexpected('seekMs'),
    jumpToCheckpoint: unexpected('jumpToCheckpoint'),
    restartCheckpoint: unexpected('restartCheckpoint'),
    previousCheckpoint: unexpected('previousCheckpoint'),
    nextCheckpoint: unexpected('nextCheckpoint'),
    getTransportSnapshot: unexpected('getTransportSnapshot'),
    setPlaybackDsp: unexpected('setPlaybackDsp'),
    setLoopBounds: unexpected('setLoopBounds'),
    clearLoopBounds: unexpected('clearLoopBounds'),
    setLoopConfig: unexpected('setLoopConfig'),
    setSpeedRamp: unexpected('setSpeedRamp'),
    ...overrides,
  };
}

describe('TransportStore', () => {
  it('loads decoded waveform and paused transport snapshot on loadTrack', async () => {
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => makeLoaded(id, 95000),
      }),
    );

    await store.loadTrack('t1');

    expect(store.loading).toBe(false);
    expect(store.hasTrack).toBe(true);
    expect(store.trackId).toBe('t1');
    expect(store.durationMs).toBe(95000);
    expect(store.waveform?.peaks).toEqual([0.2, 0.8]);
    expect(store.isPlaying).toBe(false);
  });

  it('unloads the active track, clearing waveform and resetting transport fields', async () => {
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => makeLoaded(id),
        unloadTrackAudio: async () =>
          makeSnapshot({ track_id: null, duration_ms: 0 }),
      }),
    );

    await store.loadTrack('t1');
    await store.unloadTrack();

    expect(store.hasTrack).toBe(false);
    expect(store.trackId).toBeNull();
    expect(store.durationMs).toBe(0);
    expect(store.waveform).toBeNull();
  });

  it('ignores an out-of-order track load and clears loading only when the newest load settles', async () => {
    const first = deferred<LoadedTrackAudio>();
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: (id) =>
          id === 't1'
            ? first.promise
            : Promise.resolve(makeLoaded('t2', 45000)),
      }),
    );

    const loadingFirst = store.loadTrack('t1');
    await store.loadTrack('t2');

    expect(store.loading).toBe(true);
    expect(store.trackId).toBe('t2');
    expect(store.waveform?.duration_ms).toBe(45000);

    first.resolve(makeLoaded('t1', 90000));
    await loadingFirst;

    expect(store.loading).toBe(false);
    expect(store.trackId).toBe('t2');
    expect(store.durationMs).toBe(45000);
    expect(store.waveform?.duration_ms).toBe(45000);
  });

  it('preserves prior track state and resets loading when loadTrackAudio fails', async () => {
    let failNext = false;
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => {
          if (failNext) {
            throw { code: 'audio_decode', message: 'corrupt header' };
          }
          return makeLoaded(id, 60000);
        },
      }),
    );

    await store.loadTrack('t1');
    failNext = true;
    await expect(store.loadTrack('t2')).rejects.toMatchObject({
      code: 'audio_decode',
    });

    expect(store.loading).toBe(false);
    expect(store.error?.code).toBe('audio_decode');
    expect(store.trackId).toBe('t1');
    expect(store.durationMs).toBe(60000);
  });

  it('does not overwrite the seeked position when an older position update arrives late', async () => {
    const poll = deferred<TransportSnapshot>();
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => makeLoaded(id),
        getTransportSnapshot: () => poll.promise,
        seekMs: async (pos) => makeSnapshot({ position_ms: pos }),
      }),
    );

    await store.loadTrack('t1');
    const polling = store.syncSnapshot();
    await store.seekMs(42000);
    poll.resolve(makeSnapshot({ position_ms: 1000 }));

    expect(await polling).toBeNull();
    expect(store.positionMs).toBe(42000);
  });

  it('preserves an existing command error during syncSnapshot polling', async () => {
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => makeLoaded(id),
        seekMs: async () => {
          throw { code: 'invalid_input', message: 'position out of bounds' };
        },
        getTransportSnapshot: async () => makeSnapshot({ position_ms: 5000 }),
      }),
    );

    await store.loadTrack('t1');
    await expect(store.seekMs(999999)).rejects.toMatchObject({
      code: 'invalid_input',
    });

    await store.syncSnapshot();

    expect(store.positionMs).toBe(5000);
    expect(store.error?.code).toBe('invalid_input');
  });

  it('toggles between playing and paused', async () => {
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => makeLoaded(id),
        setPlaying: async (playing) => makeSnapshot({ is_playing: playing }),
      }),
    );

    await store.loadTrack('t1');
    await store.togglePlayPause();
    expect(store.isPlaying).toBe(true);

    await store.togglePlayPause();
    expect(store.isPlaying).toBe(false);
  });

  it('shows negative pre-roll position and count-in when jumping to a checkpoint with count-in', async () => {
    const countIn = [{ timestamp_ms: -1000, accent: true }];
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => makeLoaded(id),
        jumpToCheckpoint: async () =>
          makeSnapshot({
            is_playing: true,
            position_ms: -2000,
            active_count_in: countIn,
          }),
      }),
    );

    await store.loadTrack('t1');
    await store.jumpToCheckpoint('cp1');
    expect(store.positionMs).toBe(-2000);
    expect(store.isInPreRoll).toBe(true);
    expect(store.activeCountIn).toEqual(countIn);
  });

  it('ignores an out-of-order transport failure without overwriting a newer command error', async () => {
    const staleSeek = deferred<TransportSnapshot>();
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => makeLoaded(id),
        seekMs: () => staleSeek.promise,
        setPlaying: async () => {
          throw { code: 'audio_output', message: 'device disconnected' };
        },
      }),
    );

    await store.loadTrack('t1');
    const pendingSeek = store.seekMs(5000);
    await expect(store.setPlaying(true)).rejects.toMatchObject({
      code: 'audio_output',
    });
    staleSeek.reject({ code: 'invalid_input', message: 'stale error' });
    await expect(pendingSeek).rejects.toMatchObject({ code: 'invalid_input' });

    expect(store.error?.code).toBe('audio_output');
  });

  it('clears a command error via clearError', async () => {
    const store = createTransportStore(
      createFakeApi({
        seekMs: async () => {
          throw { code: 'invalid_input', message: 'no track loaded' };
        },
      }),
    );

    await expect(store.seekMs(1000)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(store.error?.code).toBe('invalid_input');

    store.clearError();
    expect(store.error).toBeNull();
  });

  it('keeps the new track waveform even if play runs while the track is loading', async () => {
    const nextLoad = deferred<LoadedTrackAudio>();
    const t2Loaded: LoadedTrackAudio = {
      ...makeLoaded('t2', 45_000),
      waveform: {
        duration_ms: 45_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.1, 0.9],
        rms: [0.05, 0.45],
      },
    };
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: (id) =>
          id === 't1'
            ? Promise.resolve(makeLoaded('t1', 90_000))
            : nextLoad.promise,
        setPlaying: async (playing) =>
          makeSnapshot({ track_id: 't1', is_playing: playing }),
        getTransportSnapshot: async () =>
          makeSnapshot({
            track_id: 't2',
            is_playing: false,
            duration_ms: 45_000,
          }),
      }),
    );

    await store.loadTrack('t1');
    const switching = store.loadTrack('t2');
    await store.setPlaying(true);

    nextLoad.resolve(t2Loaded);
    await switching;
    expect(store.isPlaying).toBe(false);
    expect(store.positionMs).toBe(0);

    await store.syncSnapshot();

    expect(store.trackId).toBe('t2');
    expect(store.durationMs).toBe(45_000);
    expect(store.waveform?.peaks).toEqual([0.1, 0.9]);
  });

  it('keeps the track unloaded even if an earlier track load finishes late', async () => {
    const slowLoad = deferred<LoadedTrackAudio>();
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: () => slowLoad.promise,
        unloadTrackAudio: async () =>
          makeSnapshot({ track_id: null, duration_ms: 0, is_playing: false }),
      }),
    );

    const pendingLoad = store.loadTrack('t1');
    await store.unloadTrack();

    slowLoad.resolve(makeLoaded('t1', 60_000));
    await pendingLoad;

    expect(store.trackId).toBeNull();
    expect(store.isPlaying).toBe(false);
    expect(store.waveform).toBeNull();
  });

  it('stops playing immediately when starting to load another track', async () => {
    const nextLoad = deferred<LoadedTrackAudio>();
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: (id) =>
          id === 't1'
            ? Promise.resolve(makeLoaded('t1', 90_000))
            : nextLoad.promise,
        setPlaying: async (playing) =>
          makeSnapshot({ track_id: 't1', is_playing: playing }),
      }),
    );

    await store.loadTrack('t1');
    await store.setPlaying(true);
    expect(store.isPlaying).toBe(true);

    const pendingSwitch = store.loadTrack('t2');
    expect(store.loading).toBe(true);
    expect(store.isPlaying).toBe(false);

    nextLoad.resolve(makeLoaded('t2', 45_000));
    await pendingSwitch;
  });

  it('hydrates tempo and pitch fields from transport snapshots and updates them via setPlaybackDsp', async () => {
    const setPlaybackDsp = vi.fn(async (params) =>
      makeSnapshot({
        tempo_ratio: params.tempo_ratio,
        pitch_semitones: params.pitch_semitones,
        fine_tune_cents: params.fine_tune_cents,
      }),
    );
    const store = createTransportStore(
      createFakeApi({
        loadTrackAudio: async (id) => ({
          ...makeLoaded(id),
          snapshot: makeSnapshot({
            track_id: id,
            tempo_ratio: 0.75,
            pitch_semitones: -2,
            fine_tune_cents: 12,
          }),
        }),
        setPlaybackDsp,
      }),
    );

    await store.loadTrack('t1');
    expect(store.tempoRatio).toBe(0.75);
    expect(store.pitchSemitones).toBe(-2);
    expect(store.fineTuneCents).toBe(12);

    await store.setPlaybackDsp({
      tempo_ratio: 2,
      pitch_semitones: -20,
      fine_tune_cents: 75,
    });
    expect(setPlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 1.5,
      pitch_semitones: -12,
      fine_tune_cents: 50,
    });
    expect(store.tempoRatio).toBe(1.5);
    expect(store.pitchSemitones).toBe(-12);
    expect(store.fineTuneCents).toBe(50);
  });

  it('serializes applyPlaybackDsp calls and skips queued entries whose guard turns false', async () => {
    const first = deferred<TransportSnapshot>();
    const setPlaybackDsp = vi.fn((params) =>
      params.tempo_ratio === 0.75
        ? first.promise
        : Promise.resolve(makeSnapshot(params)),
    );
    const store = createTransportStore(createFakeApi({ setPlaybackDsp }));

    let activeSeq = 1;
    const p1 = store.applyPlaybackDsp(
      () => ({ tempo_ratio: 0.75, pitch_semitones: 0, fine_tune_cents: 0 }),
      () => activeSeq === 1,
    );
    await vi.waitFor(() => {
      expect(setPlaybackDsp).toHaveBeenCalledTimes(1);
    });
    activeSeq = 2;
    const p2 = store.applyPlaybackDsp(
      () => ({ tempo_ratio: 0.5, pitch_semitones: 0, fine_tune_cents: 0 }),
      () => activeSeq === 2,
    );
    activeSeq = 3;
    const p3 = store.applyPlaybackDsp(
      () => ({ tempo_ratio: 1.2, pitch_semitones: 3, fine_tune_cents: -5 }),
      () => activeSeq === 3,
    );

    first.resolve(makeSnapshot({ tempo_ratio: 0.75 }));
    await p1;
    expect(await p2).toBeNull();
    await p3;

    expect(setPlaybackDsp.mock.calls.map(([arg]) => arg.tempo_ratio)).toEqual([
      0.75, 1.2,
    ]);
    expect(store.tempoRatio).toBe(1.2);
    expect(store.pitchSemitones).toBe(3);
    expect(store.fineTuneCents).toBe(-5);
  });

  it('applyLoopState pushes persisted bounds then settings, always disabled', async () => {
    const setLoopBounds = vi.fn(async (startMs: number, endMs: number) =>
      makeSnapshot({
        loop_state: {
          bounds: { start_ms: startMs, end_ms: endMs },
          enabled: false,
          settings: {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
      }),
    );
    const setLoopConfig = vi.fn(async (params) =>
      makeSnapshot({
        loop_state: {
          bounds: { start_ms: 34_200, end_ms: 52_600 },
          enabled: params.enabled,
          settings: params.settings ?? {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
      }),
    );
    const store = createTransportStore(
      createFakeApi({ setLoopBounds, setLoopConfig }),
    );

    await store.applyLoopState(() => ({
      bounds: { start_ms: 34_200, end_ms: 52_600 },
      settings: { repeat_mode: 'gap', gap_ms: 2_000, count_in_beats: 2 },
    }));

    expect(setLoopBounds).toHaveBeenCalledWith(34_200, 52_600);
    expect(setLoopConfig).toHaveBeenCalledWith({
      enabled: false,
      settings: { repeat_mode: 'gap', gap_ms: 2_000, count_in_beats: 2 },
    });
    expect(store.loopBounds).toEqual({ start_ms: 34_200, end_ms: 52_600 });
    expect(store.loopEnabled).toBe(false);
    expect(store.loopSettings).toEqual({
      repeat_mode: 'gap',
      gap_ms: 2_000,
      count_in_beats: 2,
    });
  });

  it('applyLoopState skips the bounds call when the track has none and does nothing when stale', async () => {
    const setLoopBounds = vi.fn(async () => makeSnapshot());
    const setLoopConfig = vi.fn(async () => makeSnapshot());
    const store = createTransportStore(
      createFakeApi({ setLoopBounds, setLoopConfig }),
    );

    await store.applyLoopState(() => ({
      bounds: null,
      settings: { repeat_mode: 'seamless', gap_ms: 1500, count_in_beats: 4 },
    }));
    expect(setLoopBounds).not.toHaveBeenCalled();
    expect(setLoopConfig).toHaveBeenCalledTimes(1);

    setLoopConfig.mockClear();
    const stale = await store.applyLoopState(
      () => ({
        bounds: { start_ms: 1_000, end_ms: 5_000 },
        settings: { repeat_mode: 'seamless', gap_ms: 1500, count_in_beats: 4 },
      }),
      () => false,
    );
    expect(stale).toBeNull();
    expect(setLoopBounds).not.toHaveBeenCalled();
    expect(setLoopConfig).not.toHaveBeenCalled();
  });

  it('stores speedRamp snapshot from setSpeedRamp and clamps out-of-range configs', async () => {
    const setSpeedRamp = vi.fn(async (params) =>
      makeSnapshot({
        speed_ramp: {
          enabled: params.enabled,
          config: params.config ?? {
            start_ratio: 0.7,
            target_ratio: 1.0,
            step_ratio: 0.05,
            repeats_per_step: 2,
            bump_mode: 'count_in',
            completion_mode: 'hold_tempo',
          },
          current_pass: params.enabled ? 1 : 0,
          total_passes: 6,
          current_step_index: 0,
          total_steps: 6,
          repeats_completed_in_step: 0,
          active_tempo_ratio: 0.75,
          next_tempo_ratio: 0.8,
          completed: false,
        },
      }),
    );
    const store = createTransportStore(createFakeApi({ setSpeedRamp }));

    await store.setSpeedRamp({
      enabled: true,
      config: {
        start_ratio: 0.2,
        target_ratio: 1.8,
        step_ratio: 0.9,
        repeats_per_step: 30,
        bump_mode: 'gap',
        completion_mode: 'restart_cycle',
      },
    });

    expect(setSpeedRamp).toHaveBeenCalledWith({
      enabled: true,
      config: {
        start_ratio: 0.3,
        target_ratio: 1.5,
        step_ratio: 0.5,
        repeats_per_step: 20,
        bump_mode: 'gap',
        completion_mode: 'restart_cycle',
      },
    });
    expect(store.speedRamp.enabled).toBe(true);
    expect(store.speedRamp.current_pass).toBe(1);
    expect(store.speedRamp.total_passes).toBe(6);
  });

  it('applySpeedRampState pushes persisted config disarmed and skips stale switches', async () => {
    const setSpeedRamp = vi.fn(async (params) =>
      makeSnapshot({
        speed_ramp: {
          enabled: params.enabled,
          config: params.config!,
          current_pass: 0,
          total_passes: 6,
          current_step_index: 0,
          total_steps: 6,
          repeats_completed_in_step: 0,
          active_tempo_ratio: params.config!.start_ratio,
          next_tempo_ratio: 0.8,
          completed: false,
        },
      }),
    );
    const store = createTransportStore(createFakeApi({ setSpeedRamp }));

    await store.applySpeedRampState(() => ({
      start_ratio: 0.75,
      target_ratio: 1.0,
      step_ratio: 0.05,
      repeats_per_step: 1,
      bump_mode: 'seamless',
      completion_mode: 'stop_playback',
    }));

    expect(setSpeedRamp).toHaveBeenCalledWith({
      enabled: false,
      config: {
        start_ratio: 0.75,
        target_ratio: 1.0,
        step_ratio: 0.05,
        repeats_per_step: 1,
        bump_mode: 'seamless',
        completion_mode: 'stop_playback',
      },
    });
    expect(store.speedRamp.enabled).toBe(false);

    setSpeedRamp.mockClear();
    const stale = await store.applySpeedRampState(
      () => ({
        start_ratio: 0.6,
        target_ratio: 0.9,
        step_ratio: 0.05,
        repeats_per_step: 2,
        bump_mode: 'count_in',
        completion_mode: 'hold_tempo',
      }),
      () => false,
    );
    expect(stale).toBeNull();
    expect(setSpeedRamp).not.toHaveBeenCalled();
  });
});
