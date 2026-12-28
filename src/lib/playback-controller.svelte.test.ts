import { flushSync, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Checkpoint,
  LoadedTrackAudio,
  Track,
  TransportSnapshot,
} from './api';
import {
  createPlaybackController,
  type PlaybackController,
} from './playback-controller.svelte';
import { createPreviewSession } from './preview-session.svelte';
import {
  createTransportStore,
  type TransportApi,
} from './stores/transport.svelte';

function makeTrack(id: string, songId = 's1'): Track {
  return {
    id,
    song_id: songId,
    label: `Track ${id}`,
    file_path: `/music/${id}.flac`,
    file_size: 2048,
    fingerprint: `fp-${id}`,
    default_bpm: 112,
    volume_override: null,
    tempo_ratio: null,
    pitch_semitones: null,
    fine_tune_cents: null,
    sort_order: 0,
    created_at: 100,
    updated_at: 100,
  };
}

function makeCheckpoint(
  id: string,
  trackId: string,
  timestampMs: number,
): Checkpoint {
  return {
    id,
    track_id: trackId,
    name: `CP ${id}`,
    timestamp_ms: timestampMs,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
  };
}

function makeSnapshot(
  overrides: Partial<TransportSnapshot> = {},
): TransportSnapshot {
  return {
    track_id: 't1',
    is_playing: false,
    position_ms: 0,
    duration_ms: 120_000,
    active_count_in: [],
    tempo_ratio: 1,
    pitch_semitones: 0,
    fine_tune_cents: 0,
    loop_state: {
      bounds: null,
      enabled: false,
      settings: { repeat_mode: 'seamless', gap_ms: 1500, count_in_beats: 4 },
    },
    speed_ramp: {
      enabled: false,
      config: {
        start_ratio: 0.7,
        target_ratio: 1.0,
        step_ratio: 0.05,
        repeats_per_step: 2,
        bump_mode: 'count_in',
        completion_mode: 'hold_tempo',
      },
      current_pass: 0,
      total_passes: 14,
      current_step_index: 0,
      total_steps: 7,
      repeats_completed_in_step: 0,
      active_tempo_ratio: 0.7,
      next_tempo_ratio: 0.75,
      completed: false,
    },
    ...overrides,
  };
}

function makeLoadedAudio(
  trackId: string,
  positionMs = 0,
  durationMs = 120_000,
): LoadedTrackAudio {
  return {
    track_id: trackId,
    duration_ms: durationMs,
    waveform: {
      duration_ms: durationMs,
      sample_rate: 48_000,
      channels: 2,
      peaks: [0.5, 0.8],
      rms: [0.25, 0.4],
    },
    snapshot: makeSnapshot({
      track_id: trackId,
      position_ms: positionMs,
      duration_ms: durationMs,
    }),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createTransportMocks() {
  return {
    loadTrackAudio: vi.fn<TransportApi['loadTrackAudio']>(),
    unloadTrackAudio: vi.fn<TransportApi['unloadTrackAudio']>(),
    syncActiveTrackMarkers: vi.fn<TransportApi['syncActiveTrackMarkers']>(),
    setPlaying: vi.fn<TransportApi['setPlaying']>(),
    seekMs: vi.fn<TransportApi['seekMs']>(),
    jumpToCheckpoint: vi.fn<TransportApi['jumpToCheckpoint']>(),
    restartCheckpoint: vi.fn<TransportApi['restartCheckpoint']>(),
    previousCheckpoint: vi.fn<TransportApi['previousCheckpoint']>(),
    nextCheckpoint: vi.fn<TransportApi['nextCheckpoint']>(),
    getTransportSnapshot: vi.fn<TransportApi['getTransportSnapshot']>(),
    setPlaybackDsp: vi.fn<TransportApi['setPlaybackDsp']>(),
  } satisfies Record<keyof TransportApi, ReturnType<typeof vi.fn>>;
}

describe('PlaybackController', () => {
  let controller: PlaybackController | null = null;
  let transportMocks: ReturnType<typeof createTransportMocks>;

  beforeEach(() => {
    transportMocks = createTransportMocks();
    transportMocks.loadTrackAudio.mockImplementation(async (trackId) =>
      makeLoadedAudio(trackId),
    );
    transportMocks.unloadTrackAudio.mockResolvedValue(
      makeSnapshot({ track_id: null, duration_ms: 0 }),
    );
    transportMocks.syncActiveTrackMarkers.mockResolvedValue(makeSnapshot());
    transportMocks.setPlaying.mockImplementation(async (playing) =>
      makeSnapshot({ is_playing: playing }),
    );
    transportMocks.seekMs.mockImplementation(async (positionMs) =>
      makeSnapshot({ position_ms: positionMs }),
    );
    transportMocks.jumpToCheckpoint.mockResolvedValue(
      makeSnapshot({ position_ms: 15_000 }),
    );
    transportMocks.restartCheckpoint.mockResolvedValue(
      makeSnapshot({ position_ms: 10_000 }),
    );
    transportMocks.previousCheckpoint.mockResolvedValue(
      makeSnapshot({ position_ms: 5_000 }),
    );
    transportMocks.nextCheckpoint.mockResolvedValue(
      makeSnapshot({ position_ms: 25_000 }),
    );
    transportMocks.getTransportSnapshot.mockResolvedValue(makeSnapshot());
  });

  afterEach(() => {
    controller?.dispose();
    controller = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setupHarness(
    initial: {
      track?: Track | null;
      checkpoints?: Checkpoint[];
      offlineIds?: string[];
      previewMode?: 'workstation' | null;
    } = {},
  ) {
    const state = $state({
      activeTrack: initial.track ?? null,
      checkpoints: initial.checkpoints ?? [],
      offlineIds: new Set<string>(initial.offlineIds ?? []),
      actionError: null as string | null,
    });
    const unexpectedErrors: unknown[] = [];
    const transport = createTransportStore(transportMocks);
    const preview = initial.previewMode
      ? createPreviewSession(initial.previewMode)
      : null;

    controller = createPlaybackController({
      transport,
      preview,
      getActiveTrack: () => (preview ? preview.activeTrack : state.activeTrack),
      getCheckpoints: () => (preview ? preview.checkpoints : state.checkpoints),
      isTrackOffline: (trackId) => state.offlineIds.has(trackId),
      markTrackOffline: (track) => {
        const next = new Set(state.offlineIds);
        next.add(track.id);
        state.offlineIds = next;
      },
      markTrackOnline: (trackId) => {
        if (state.offlineIds.has(trackId)) {
          const next = new Set(state.offlineIds);
          next.delete(trackId);
          state.offlineIds = next;
        }
      },
      clearActionError: () => {
        state.actionError = null;
      },
      setActionError: (message) => {
        state.actionError = message;
      },
      recordUnexpectedError: (error) => {
        unexpectedErrors.push(error);
      },
    });
    controller.start();
    flushSync();

    return { state, transport, preview, controller, unexpectedErrors };
  }

  it('ignores an out-of-order track load response even when the earlier track finishes loading last', async () => {
    const firstLoad = deferred<LoadedTrackAudio>();
    const secondLoad = deferred<LoadedTrackAudio>();
    transportMocks.loadTrackAudio.mockImplementation((trackId) =>
      trackId === 't1' ? firstLoad.promise : secondLoad.promise,
    );

    const { state, controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    expect(transportMocks.loadTrackAudio).toHaveBeenCalledWith(
      't1',
      expect.any(Number),
    );

    state.activeTrack = makeTrack('t2');
    flushSync();
    expect(transportMocks.loadTrackAudio).toHaveBeenCalledWith(
      't2',
      expect.any(Number),
    );

    secondLoad.resolve(makeLoadedAudio('t2', 42_000, 90_000));
    await vi.waitFor(() => {
      expect(ctrl.displayPositionMs).toBe(42_000);
    });
    state.actionError = 'Keep current banner';

    firstLoad.resolve(makeLoadedAudio('t1', 7_500, 120_000));
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });
    flushSync();

    expect(ctrl.displayPositionMs).toBe(42_000);
    expect(ctrl.durationMs).toBe(90_000);
    expect(state.actionError).toBe('Keep current banner');
  });

  it('ignores an earlier track load failure when a newer track has already been selected', async () => {
    const firstLoad = deferred<LoadedTrackAudio>();
    const secondLoad = deferred<LoadedTrackAudio>();
    transportMocks.loadTrackAudio.mockImplementation((trackId) =>
      trackId === 't1' ? firstLoad.promise : secondLoad.promise,
    );

    const { state, controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });

    state.activeTrack = makeTrack('t2');
    flushSync();

    secondLoad.resolve(makeLoadedAudio('t2', 18_000, 90_000));
    await vi.waitFor(() => {
      expect(ctrl.displayPositionMs).toBe(18_000);
    });

    firstLoad.reject({ code: 'io', message: 'missing earlier file' });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });
    flushSync();

    expect(state.offlineIds.has('t1')).toBe(false);
    expect(state.actionError).toBeNull();
    expect(ctrl.displayPositionMs).toBe(18_000);
    expect(transportMocks.unloadTrackAudio).not.toHaveBeenCalled();
  });

  it('when loading fails because the file is missing, marks the track offline and unloads audio without an error message', async () => {
    transportMocks.loadTrackAudio.mockRejectedValue({
      code: 'not_found',
      message: 'audio file disappeared',
    });

    const {
      state,
      transport,
      controller: ctrl,
    } = setupHarness({
      track: makeTrack('t1'),
    });

    await vi.waitFor(() => {
      expect(state.offlineIds.has('t1')).toBe(true);
      expect(transportMocks.unloadTrackAudio).toHaveBeenCalled();
    });

    expect(state.actionError).toBeNull();
    expect(transport.error).toBeNull();
    expect(ctrl.isActiveTrackOffline).toBe(true);
    expect(ctrl.isTrackReady).toBe(false);
  });

  it('when loading fails with a corrupt file, surfaces the decode error and unloads audio', async () => {
    transportMocks.loadTrackAudio.mockRejectedValue({
      code: 'audio_decode',
      message: 'Corrupt FLAC stream',
    });

    const { state, controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });

    await vi.waitFor(() => {
      expect(state.actionError).toBe('Corrupt FLAC stream');
      expect(transportMocks.unloadTrackAudio).toHaveBeenCalled();
    });

    expect(state.offlineIds.has('t1')).toBe(false);
    expect(ctrl.displayPositionMs).toBe(0);
    expect(ctrl.isTrackReady).toBe(false);
  });

  it('keeps the later seek position even when an earlier seek resolves last', async () => {
    const firstSeek = deferred<TransportSnapshot>();
    const secondSeek = deferred<TransportSnapshot>();
    transportMocks.seekMs
      .mockImplementationOnce(() => firstSeek.promise)
      .mockImplementationOnce(() => secondSeek.promise);

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    const pendingFirst = ctrl.handleSeek(10_000);
    const pendingSecond = ctrl.handleSeek(55_000);

    secondSeek.resolve(makeSnapshot({ position_ms: 55_000 }));
    await pendingSecond;
    expect(ctrl.displayPositionMs).toBe(55_000);

    firstSeek.resolve(makeSnapshot({ position_ms: 10_000 }));
    await pendingFirst;

    expect(ctrl.displayPositionMs).toBe(55_000);
  });

  it('when playback is active, advances the playhead across animation frames and reconciles with backend snapshots', async () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      rafCallbacks.delete(id);
    });

    transportMocks.getTransportSnapshot.mockResolvedValue(
      makeSnapshot({ is_playing: true, position_ms: 260 }),
    );

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    await ctrl.handleTogglePlayPause();
    flushSync();
    expect(ctrl.isPlaying).toBe(true);
    expect(rafCallbacks.size).toBe(1);

    const runNextFrame = (timestamp: number) => {
      now = timestamp;
      const entry = rafCallbacks.entries().next().value;
      expect(entry).toBeDefined();
      const [id, cb] = entry!;
      rafCallbacks.delete(id);
      cb(timestamp);
    };

    runNextFrame(1_100);
    expect(ctrl.displayPositionMs).toBe(100);
    expect(transportMocks.getTransportSnapshot).not.toHaveBeenCalled();

    runNextFrame(1_220);
    expect(transportMocks.getTransportSnapshot).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(ctrl.displayPositionMs).toBe(260);
    });
  });

  it('ignores a stale snapshot poll response when the user seeks while the poll is still in flight', async () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      rafCallbacks.delete(id);
    });

    const pollSnapshot = deferred<TransportSnapshot>();
    transportMocks.getTransportSnapshot.mockReturnValue(pollSnapshot.promise);
    transportMocks.seekMs.mockResolvedValue(
      makeSnapshot({ is_playing: true, position_ms: 60_000 }),
    );

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    await ctrl.handleTogglePlayPause();
    flushSync();

    const [id, cb] = rafCallbacks.entries().next().value!;
    rafCallbacks.delete(id);
    now = 1_250;
    cb(now);
    expect(transportMocks.getTransportSnapshot).toHaveBeenCalledTimes(1);

    await ctrl.handleSeek(60_000);
    expect(ctrl.displayPositionMs).toBe(60_000);

    pollSnapshot.resolve(makeSnapshot({ is_playing: true, position_ms: 250 }));
    await pollSnapshot.promise;
    await tick();

    expect(ctrl.displayPositionMs).toBe(60_000);
  });

  it('when torn down mid-play, stops animation frames and ignores late snapshot responses', async () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const cancelSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    let nextRafId = 1;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);

    const pollSnapshot = deferred<TransportSnapshot>();
    transportMocks.getTransportSnapshot.mockReturnValue(pollSnapshot.promise);

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    await ctrl.handleTogglePlayPause();
    flushSync();

    const [id, cb] = rafCallbacks.entries().next().value!;
    rafCallbacks.delete(id);
    now = 1_250;
    cb(now);
    expect(transportMocks.getTransportSnapshot).toHaveBeenCalledTimes(1);
    const positionBeforeDispose = ctrl.displayPositionMs;
    expect(positionBeforeDispose).toBeGreaterThan(0);
    expect(rafCallbacks.size).toBe(1);

    ctrl.dispose();
    expect(cancelSpy).toHaveBeenCalled();
    expect(rafCallbacks.size).toBe(0);

    pollSnapshot.resolve(
      makeSnapshot({ is_playing: true, position_ms: 99_999 }),
    );
    await pollSnapshot.promise;
    await tick();

    expect(ctrl.displayPositionMs).toBe(positionBeforeDispose);
  });

  it('defaults to the first checkpoint when the selected checkpoint disappears', () => {
    const cp1 = makeCheckpoint('c1', 't1', 10_000);
    const cp2 = makeCheckpoint('c2', 't1', 30_000);
    const { state, controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
      checkpoints: [cp1, cp2],
    });

    expect(ctrl.selectedCheckpointId).toBe('c1');

    ctrl.setSelectedCheckpointId('c2');
    flushSync();
    expect(ctrl.selectedCheckpointId).toBe('c2');

    state.checkpoints = [cp1];
    flushSync();
    expect(ctrl.selectedCheckpointId).toBe('c1');
  });

  it('clears the selected checkpoint when no checkpoints remain', () => {
    const cp1 = makeCheckpoint('c1', 't1', 10_000);
    const { state, controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
      checkpoints: [cp1],
    });

    expect(ctrl.selectedCheckpointId).toBe('c1');

    state.checkpoints = [];
    flushSync();
    expect(ctrl.selectedCheckpointId).toBeNull();
  });

  it('routes play/pause, seek, and checkpoint navigation through the preview session without calling audio IPC', async () => {
    const { preview, controller: ctrl } = setupHarness({
      previewMode: 'workstation',
    });
    expect(preview).not.toBeNull();
    const initialPlaying = ctrl.isPlaying;

    void ctrl.handleTogglePlayPause();
    expect(ctrl.isPlaying).toBe(!initialPlaying);

    void ctrl.handleSeek(33_000);
    expect(ctrl.positionMs).toBe(33_000);

    const targetCheckpoint = preview!.checkpoints[1]!;
    void ctrl.handleSelectCheckpoint(targetCheckpoint);
    expect(ctrl.selectedCheckpointId).toBe(targetCheckpoint.id);
    expect(ctrl.positionMs).toBe(targetCheckpoint.timestamp_ms);

    void ctrl.handleTransportNav('prev');
    expect(ctrl.selectedCheckpointId).toBe(preview!.checkpoints[0]!.id);

    expect(transportMocks.loadTrackAudio).not.toHaveBeenCalled();
    expect(transportMocks.setPlaying).not.toHaveBeenCalled();
    expect(transportMocks.seekMs).not.toHaveBeenCalled();
    expect(transportMocks.jumpToCheckpoint).not.toHaveBeenCalled();
    expect(transportMocks.previousCheckpoint).not.toHaveBeenCalled();
  });
});
