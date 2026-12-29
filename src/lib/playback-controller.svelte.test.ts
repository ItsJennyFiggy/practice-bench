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
import { makeTransportSnapshot } from '../test/app-test-harness';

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
    loop_start_ms: null,
    loop_end_ms: null,
    loop_repeat_mode: null,
    loop_gap_ms: null,
    loop_count_in_beats: null,
    ramp_start_ratio: null,
    ramp_target_ratio: null,
    ramp_step_ratio: null,
    ramp_repeats_per_step: null,
    ramp_bump_mode: null,
    ramp_completion_mode: null,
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
  return makeTransportSnapshot({
    track_id: 't1',
    duration_ms: 120_000,
    ...overrides,
  });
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
    setLoopBounds: vi.fn<TransportApi['setLoopBounds']>(),
    clearLoopBounds: vi.fn<TransportApi['clearLoopBounds']>(),
    setLoopConfig: vi.fn<TransportApi['setLoopConfig']>(),
    setSpeedRamp: vi.fn<TransportApi['setSpeedRamp']>(),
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

  it('immediately updates displayPositionMs optimistically and clamps seek targets before seekMs resolves', async () => {
    const pendingSeek = deferred<TransportSnapshot>();
    transportMocks.seekMs.mockReturnValueOnce(pendingSeek.promise);

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    const promise = ctrl.handleSeek(42_345.7);
    expect(ctrl.displayPositionMs).toBe(42_346);

    pendingSeek.resolve(makeSnapshot({ position_ms: 42_346 }));
    await promise;
    expect(ctrl.displayPositionMs).toBe(42_346);

    const overMax = deferred<TransportSnapshot>();
    transportMocks.seekMs.mockReturnValueOnce(overMax.promise);
    const overPromise = ctrl.handleSeek(999_999);
    expect(ctrl.displayPositionMs).toBe(120_000);
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(120_000);
    overMax.resolve(makeSnapshot({ position_ms: 120_000 }));
    await overPromise;

    const invalid = deferred<TransportSnapshot>();
    transportMocks.seekMs.mockReturnValueOnce(invalid.promise);
    const invalidPromise = ctrl.handleSeek(Number.NaN);
    expect(ctrl.displayPositionMs).toBe(0);
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(0);
    invalid.resolve(makeSnapshot({ position_ms: 0 }));
    await invalidPromise;
  });

  it('rounds fractional seek targets to non-negative integers even when duration is zero', async () => {
    transportMocks.loadTrackAudio.mockResolvedValueOnce(
      makeLoadedAudio('t1', 0, 0),
    );
    const pendingSeek = deferred<TransportSnapshot>();
    transportMocks.seekMs.mockReturnValueOnce(pendingSeek.promise);

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });
    expect(ctrl.durationMs).toBe(0);

    const seekPromise = ctrl.handleSeek(1_234.6);
    expect(ctrl.displayPositionMs).toBe(1_235);
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(1_235);
    pendingSeek.resolve(makeSnapshot({ position_ms: 1_235, duration_ms: 0 }));
    await seekPromise;
    expect(ctrl.displayPositionMs).toBe(1_235);
  });

  it('ignores an in-flight checkpoint jump response that resolves after a subsequent seek', async () => {
    const checkpointJump = deferred<TransportSnapshot>();
    const pendingSeek = deferred<TransportSnapshot>();
    transportMocks.jumpToCheckpoint.mockReturnValueOnce(checkpointJump.promise);
    transportMocks.seekMs.mockReturnValueOnce(pendingSeek.promise);

    const cp = makeCheckpoint('c1', 't1', 80_000);
    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
      checkpoints: [cp],
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    const jumpPromise = ctrl.handleSelectCheckpoint(cp);
    const seekPromise = ctrl.handleSeek(45_000);
    expect(ctrl.displayPositionMs).toBe(45_000);

    pendingSeek.resolve(makeSnapshot({ position_ms: 45_000 }));
    await seekPromise;
    expect(ctrl.displayPositionMs).toBe(45_000);

    checkpointJump.resolve(makeSnapshot({ position_ms: 80_000 }));
    await jumpPromise;
    await tick();
    expect(ctrl.displayPositionMs).toBe(45_000);
  });

  it('coalesces overlapping seeks into single-flight IPC calls without snapping backwards while paused', async () => {
    const firstSeek = deferred<TransportSnapshot>();
    const finalSeek = deferred<TransportSnapshot>();
    transportMocks.seekMs
      .mockImplementationOnce(() => firstSeek.promise)
      .mockImplementationOnce(() => finalSeek.promise);

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    const p1 = ctrl.handleSeek(10_000);
    expect(ctrl.displayPositionMs).toBe(10_000);
    expect(transportMocks.seekMs).toHaveBeenCalledTimes(1);
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(10_000);

    const p2 = ctrl.handleSeek(25_000);
    const p3 = ctrl.handleSeek(55_000);
    expect(ctrl.displayPositionMs).toBe(55_000);
    expect(transportMocks.seekMs).toHaveBeenCalledTimes(1);
    expect(p2).toBe(p1);
    expect(p3).toBe(p1);

    firstSeek.resolve(makeSnapshot({ position_ms: 10_000 }));
    await vi.waitFor(() => {
      expect(transportMocks.seekMs).toHaveBeenCalledTimes(2);
    });
    flushSync();
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(55_000);
    expect(ctrl.displayPositionMs).toBe(55_000);

    finalSeek.resolve(makeSnapshot({ position_ms: 55_000 }));
    await p1;
    flushSync();
    expect(ctrl.displayPositionMs).toBe(55_000);
  });

  it('discards queued seeks and ignores the in-flight seek response when superseded by a checkpoint jump', async () => {
    const firstSeek = deferred<TransportSnapshot>();
    const checkpointJump = deferred<TransportSnapshot>();
    transportMocks.seekMs.mockReturnValueOnce(firstSeek.promise);
    transportMocks.jumpToCheckpoint.mockReturnValueOnce(checkpointJump.promise);

    const cp = makeCheckpoint('c1', 't1', 80_000);
    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
      checkpoints: [cp],
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    const seekPromise = ctrl.handleSeek(10_000);
    void ctrl.handleSeek(55_000);
    const jumpPromise = ctrl.handleSelectCheckpoint(cp);

    checkpointJump.resolve(makeSnapshot({ position_ms: 80_000 }));
    await jumpPromise;
    expect(ctrl.displayPositionMs).toBe(80_000);

    firstSeek.resolve(makeSnapshot({ position_ms: 10_000 }));
    await seekPromise;
    await tick();

    expect(transportMocks.seekMs).toHaveBeenCalledTimes(1);
    expect(transportMocks.seekMs).toHaveBeenCalledWith(10_000);
    expect(ctrl.displayPositionMs).toBe(80_000);
  });

  it('discards queued seeks when superseded by toggling play/pause and serializes subsequent seeks behind the in-flight call', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});

    const firstSeek = deferred<TransportSnapshot>();
    const nextSeek = deferred<TransportSnapshot>();
    transportMocks.seekMs
      .mockReturnValueOnce(firstSeek.promise)
      .mockReturnValueOnce(nextSeek.promise);

    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    const seekPromise = ctrl.handleSeek(10_000);
    void ctrl.handleSeek(55_000);

    const togglePromise = ctrl.handleTogglePlayPause();
    await togglePromise;

    const freshSeekPromise = ctrl.handleSeek(30_000);
    expect(freshSeekPromise).toBe(seekPromise);
    expect(ctrl.displayPositionMs).toBe(30_000);
    expect(transportMocks.seekMs).toHaveBeenCalledTimes(1);

    firstSeek.resolve(makeSnapshot({ position_ms: 10_000 }));
    await vi.waitFor(() => {
      expect(transportMocks.seekMs).toHaveBeenCalledTimes(2);
    });
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(30_000);
    expect(ctrl.displayPositionMs).toBe(30_000);

    nextSeek.resolve(makeSnapshot({ position_ms: 30_000 }));
    await freshSeekPromise;
    expect(ctrl.displayPositionMs).toBe(30_000);
  });

  it('serializes a seek issued after a checkpoint jump behind an earlier in-flight seek', async () => {
    const firstSeek = deferred<TransportSnapshot>();
    const checkpointJump = deferred<TransportSnapshot>();
    const secondSeek = deferred<TransportSnapshot>();
    transportMocks.seekMs
      .mockReturnValueOnce(firstSeek.promise)
      .mockReturnValueOnce(secondSeek.promise);
    transportMocks.jumpToCheckpoint.mockReturnValueOnce(checkpointJump.promise);

    const cp = makeCheckpoint('c1', 't1', 50_000);
    const { controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
      checkpoints: [cp],
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    const firstPromise = ctrl.handleSeek(10_000);
    const jumpPromise = ctrl.handleSelectCheckpoint(cp);
    const secondPromise = ctrl.handleSeek(80_000);

    expect(secondPromise).toBe(firstPromise);
    expect(ctrl.displayPositionMs).toBe(80_000);
    expect(transportMocks.seekMs).toHaveBeenCalledTimes(1);
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(10_000);

    checkpointJump.resolve(makeSnapshot({ position_ms: 50_000 }));
    await jumpPromise;
    expect(transportMocks.seekMs).toHaveBeenCalledTimes(1);
    expect(ctrl.displayPositionMs).toBe(80_000);

    firstSeek.resolve(makeSnapshot({ position_ms: 10_000 }));
    await vi.waitFor(() => {
      expect(transportMocks.seekMs).toHaveBeenCalledTimes(2);
    });
    expect(transportMocks.seekMs).toHaveBeenLastCalledWith(80_000);
    expect(ctrl.displayPositionMs).toBe(80_000);

    secondSeek.resolve(makeSnapshot({ position_ms: 80_000 }));
    await firstPromise;
    expect(ctrl.displayPositionMs).toBe(80_000);
  });

  it('rolls back displayPositionMs, clears queued seeks, and records an error when a seek rejects', async () => {
    const failingSeek = deferred<TransportSnapshot>();
    const recoverySeek = deferred<TransportSnapshot>();
    transportMocks.seekMs
      .mockImplementationOnce(async (pos) => makeSnapshot({ position_ms: pos }))
      .mockReturnValueOnce(failingSeek.promise)
      .mockReturnValueOnce(recoverySeek.promise);

    const { controller: ctrl, unexpectedErrors } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    await ctrl.handleSeek(20_000);
    expect(ctrl.displayPositionMs).toBe(20_000);

    const seekPromise = ctrl.handleSeek(40_000);
    void ctrl.handleSeek(65_000);
    expect(ctrl.displayPositionMs).toBe(65_000);

    failingSeek.reject({ code: 'audio_decode', message: 'seek failed' });
    await seekPromise;
    flushSync();

    expect(transportMocks.seekMs).toHaveBeenCalledTimes(2);
    expect(ctrl.displayPositionMs).toBe(20_000);
    expect(unexpectedErrors).toHaveLength(1);

    const recoveryPromise = ctrl.handleSeek(35_000);
    expect(ctrl.displayPositionMs).toBe(35_000);
    recoverySeek.resolve(makeSnapshot({ position_ms: 35_000 }));
    await recoveryPromise;
    expect(ctrl.displayPositionMs).toBe(35_000);
  });

  it('ignores a background snapshot poll resolving while a seek is in flight', async () => {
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
    const pendingSeek = deferred<TransportSnapshot>();
    transportMocks.getTransportSnapshot.mockReturnValue(pollSnapshot.promise);
    transportMocks.seekMs.mockReturnValueOnce(pendingSeek.promise);

    const { transport, controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    await ctrl.handleTogglePlayPause();
    flushSync();

    // Start the seek first so the subsequent 200ms poll shares its transportToken
    // and returns a non-null stale snapshot while the seek is still in flight.
    const seekPromise = ctrl.handleSeek(70_000);
    expect(ctrl.displayPositionMs).toBe(70_000);

    const [id, cb] = rafCallbacks.entries().next().value!;
    rafCallbacks.delete(id);
    now = 1_250;
    cb(now);
    expect(transportMocks.getTransportSnapshot).toHaveBeenCalledTimes(1);
    // The 250ms rAF step interpolates forward by MAX_INTERPOLATION_DELTA_MS (100ms).
    const positionAfterFrame = ctrl.displayPositionMs;
    expect(positionAfterFrame).toBe(70_100);

    pollSnapshot.resolve(makeSnapshot({ is_playing: true, position_ms: 250 }));
    await pollSnapshot.promise;
    await vi.waitFor(() => {
      expect(transport.positionMs).toBe(250);
    });
    expect(ctrl.displayPositionMs).toBe(positionAfterFrame);

    pendingSeek.resolve(
      makeSnapshot({ is_playing: true, position_ms: 70_000 }),
    );
    await seekPromise;
    expect(ctrl.displayPositionMs).toBe(70_000);
  });

  it('ignores a snapshot poll issued mid-seek even when it resolves after the seek finishes', async () => {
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
    const pendingSeek = deferred<TransportSnapshot>();
    transportMocks.getTransportSnapshot.mockReturnValue(pollSnapshot.promise);
    transportMocks.seekMs.mockReturnValueOnce(pendingSeek.promise);

    const { transport, controller: ctrl } = setupHarness({
      track: makeTrack('t1'),
    });
    await vi.waitFor(() => {
      expect(ctrl.isTrackReady).toBe(true);
    });

    await ctrl.handleTogglePlayPause();
    flushSync();

    const seekPromise = ctrl.handleSeek(70_000);
    const [id, cb] = rafCallbacks.entries().next().value!;
    rafCallbacks.delete(id);
    now = 1_250;
    cb(now);
    expect(transportMocks.getTransportSnapshot).toHaveBeenCalledTimes(1);

    pendingSeek.resolve(
      makeSnapshot({ is_playing: true, position_ms: 70_000 }),
    );
    await seekPromise;
    expect(ctrl.displayPositionMs).toBe(70_000);

    pollSnapshot.resolve(makeSnapshot({ is_playing: true, position_ms: 250 }));
    await pollSnapshot.promise;
    await vi.waitFor(() => {
      expect(transport.positionMs).toBe(250);
    });
    expect(ctrl.displayPositionMs).toBe(70_000);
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
