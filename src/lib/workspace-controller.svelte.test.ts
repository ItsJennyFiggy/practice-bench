import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import type {
  Checkpoint,
  SiblingRelinkCandidate,
  Song,
  Track,
  TransportSnapshot,
} from './api';
import { createPreviewSession } from './preview-session.svelte';
import { createLibraryStore, type LibraryApi } from './stores/library.svelte';
import {
  createTransportStore,
  type TransportApi,
} from './stores/transport.svelte';
import {
  createWorkspaceController,
  type WorkspaceApi,
  type WorkspaceController,
} from './workspace-controller.svelte';
import { makeTransportSnapshot } from '../test/app-test-harness';

function makeSong(id: string, title: string, activeTrackId: string): Song {
  return {
    id,
    title,
    active_track_id: activeTrackId,
    created_at: 100,
    updated_at: 100,
  };
}

function makeTrack(id: string, songId: string, label = `Track ${id}`): Track {
  return {
    id,
    song_id: songId,
    label,
    file_path: `/music/${id}.flac`,
    file_size: 2048,
    fingerprint: `fp-${id}-0123456789abcdef`,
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

function makeSnapshot(): TransportSnapshot {
  return makeTransportSnapshot({
    track_id: 't1',
    duration_ms: 120_000,
  });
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

function createMocks() {
  const libraryApi = {
    listSongs: vi.fn<LibraryApi['listSongs']>(),
    listTracks: vi.fn<LibraryApi['listTracks']>(),
    listCheckpoints: vi.fn<LibraryApi['listCheckpoints']>(),
    listOfflineTracks: vi.fn<LibraryApi['listOfflineTracks']>(),
    importTrackAsSong: vi.fn<LibraryApi['importTrackAsSong']>(),
    addVersion: vi.fn<LibraryApi['addVersion']>(),
    renameSong: vi.fn<LibraryApi['renameSong']>(),
    renameTrack: vi.fn<LibraryApi['renameTrack']>(),
    setTrackDefaultBpm: vi.fn<LibraryApi['setTrackDefaultBpm']>(),
    setTrackVolumeOverride: vi.fn<LibraryApi['setTrackVolumeOverride']>(),
    updateTrackDsp: vi.fn<LibraryApi['updateTrackDsp']>(),
    updateTrackLoop: vi.fn<LibraryApi['updateTrackLoop']>(),
    updateTrackSpeedRamp: vi.fn<LibraryApi['updateTrackSpeedRamp']>(),
    setActiveTrack: vi.fn<LibraryApi['setActiveTrack']>(),
    moveTrack: vi.fn<LibraryApi['moveTrack']>(),
    deleteTrack: vi.fn<LibraryApi['deleteTrack']>(),
    deleteSong: vi.fn<LibraryApi['deleteSong']>(),
    addCheckpoint: vi.fn<LibraryApi['addCheckpoint']>(),
    updateCheckpoint: vi.fn<LibraryApi['updateCheckpoint']>(),
    deleteCheckpoint: vi.fn<LibraryApi['deleteCheckpoint']>(),
    relinkTrack: vi.fn<LibraryApi['relinkTrack']>(),
    discoverSiblingRelinks: vi.fn<LibraryApi['discoverSiblingRelinks']>(),
    exportLibraryToFile: vi.fn<LibraryApi['exportLibraryToFile']>(),
    importLibraryFromFile: vi.fn<LibraryApi['importLibraryFromFile']>(),
  } satisfies Record<keyof LibraryApi, ReturnType<typeof vi.fn>>;

  const transportApi = {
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

  const dialogApi = {
    pickAudioFiles: vi.fn<WorkspaceApi['pickAudioFiles']>(),
    pickJsonSavePath: vi.fn<WorkspaceApi['pickJsonSavePath']>(),
    pickJsonOpenPath: vi.fn<WorkspaceApi['pickJsonOpenPath']>(),
  };

  const workspaceApi: WorkspaceApi = {
    listTracks: libraryApi.listTracks,
    setActiveTrack: libraryApi.setActiveTrack,
    pickAudioFiles: dialogApi.pickAudioFiles,
    pickJsonSavePath: dialogApi.pickJsonSavePath,
    pickJsonOpenPath: dialogApi.pickJsonOpenPath,
    discoverSiblingRelinks: libraryApi.discoverSiblingRelinks,
    toAppError: api.toAppError,
  };

  libraryApi.listSongs.mockResolvedValue([]);
  libraryApi.listTracks.mockResolvedValue([]);
  libraryApi.listCheckpoints.mockResolvedValue([] as Checkpoint[]);
  libraryApi.listOfflineTracks.mockResolvedValue([]);
  libraryApi.discoverSiblingRelinks.mockResolvedValue([]);
  libraryApi.exportLibraryToFile.mockResolvedValue(undefined);
  libraryApi.importLibraryFromFile.mockResolvedValue({
    songs_imported: 0,
    songs_skipped: 0,
  });
  transportApi.syncActiveTrackMarkers.mockResolvedValue(makeSnapshot());
  dialogApi.pickAudioFiles.mockResolvedValue([]);
  dialogApi.pickJsonSavePath.mockResolvedValue(null);
  dialogApi.pickJsonOpenPath.mockResolvedValue(null);

  return { libraryApi, transportApi, dialogApi, workspaceApi };
}

describe('WorkspaceController', () => {
  let controller: WorkspaceController | null = null;
  let mocks: ReturnType<typeof createMocks>;

  beforeEach(() => {
    mocks = createMocks();
  });

  afterEach(() => {
    controller?.dispose();
    controller = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setupHarness(
    options: { previewMode?: 'workstation' | null; positionMs?: number } = {},
  ) {
    const library = createLibraryStore(mocks.libraryApi);
    const transport = createTransportStore(mocks.transportApi);
    const preview = options.previewMode
      ? createPreviewSession(options.previewMode)
      : null;
    const onBeforeSongChange = vi.fn();
    const clearAllErrors = vi.fn();
    const recordUnexpectedError = vi.fn();
    const setSelectedCheckpointId = vi.fn();

    controller = createWorkspaceController({
      api: mocks.workspaceApi,
      library,
      transport,
      preview,
      getDisplayPositionMs: () => options.positionMs ?? 0,
      setSelectedCheckpointId,
      onBeforeSongChange,
      clearAllErrors,
      recordUnexpectedError,
    });
    controller.start();
    flushSync();

    return {
      library,
      transport,
      preview,
      controller,
      onBeforeSongChange,
      clearAllErrors,
      recordUnexpectedError,
      setSelectedCheckpointId,
    };
  }

  it('ignores an out-of-order track list refresh when multiple track syncs overlap', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2-old');
    const t1 = makeTrack('t1', 's1', 'Master');
    const staleT2 = makeTrack('t2-old', 's2', 'Stale Label');
    const freshT2 = makeTrack('t2-new', 's2', 'Fresh Label');

    const firstS2 = deferred<Track[]>();
    const secondS2 = deferred<Track[]>();
    let s2Calls = 0;

    mocks.libraryApi.listSongs.mockResolvedValue([s1, s2]);
    mocks.libraryApi.listTracks.mockImplementation((songId) => {
      if (songId === 's1') {
        return Promise.resolve([t1]);
      }
      s2Calls += 1;
      if (s2Calls === 1) {
        return Promise.resolve([staleT2]);
      }
      return s2Calls === 2 ? firstS2.promise : secondS2.promise;
    });

    const { controller: ctrl } = setupHarness();
    await ctrl.refreshWorkspace('s1');
    flushSync();

    const firstSync = ctrl.syncAllSongTracks();
    const secondSync = ctrl.syncAllSongTracks();

    secondS2.resolve([freshT2]);
    await secondSync;
    expect(ctrl.tracksBySongId['s2']?.map((t) => t.id)).toEqual(['t2-new']);

    firstS2.resolve([staleT2]);
    await firstSync;

    expect(ctrl.tracksBySongId['s2']?.map((t) => t.id)).toEqual(['t2-new']);
  });

  it('ignores an earlier cross-song track selection when a newer song is selected before it finishes', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    const s3 = makeSong('s3', 'Arabesque', 't3');
    const t1 = makeTrack('t1', 's1');
    const t2 = makeTrack('t2', 's2');
    const t3 = makeTrack('t3', 's3');

    const slowSetActive = deferred<Song>();
    mocks.libraryApi.listSongs.mockResolvedValue([s1, s2, s3]);
    mocks.libraryApi.listTracks.mockImplementation(async (songId) => {
      if (songId === 's1') return [t1];
      if (songId === 's2') return [t2];
      return [t3];
    });
    mocks.libraryApi.setActiveTrack.mockReturnValue(slowSetActive.promise);

    const { controller: ctrl, onBeforeSongChange } = setupHarness();
    await ctrl.refreshWorkspace('s1');
    flushSync();

    const selectingT2 = ctrl.handleSelectTrack('t2');
    expect(onBeforeSongChange).toHaveBeenCalledTimes(1);

    await ctrl.handleSelectSong('s3');
    expect(ctrl.activeSong?.id).toBe('s3');

    slowSetActive.resolve(makeSong('s2', 'Clair de Lune', 't2'));
    await selectingT2;

    expect(ctrl.activeSong?.id).toBe('s3');
    expect(ctrl.activeTrack?.id).toBe('t3');
  });

  it('refreshes offline status when retrying an offline track', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1');
    let offline: Track[] = [t1];

    mocks.libraryApi.listSongs.mockResolvedValue([s1]);
    mocks.libraryApi.listTracks.mockResolvedValue([t1]);
    mocks.libraryApi.listOfflineTracks.mockImplementation(async () => offline);

    const { library, controller: ctrl } = setupHarness();
    await ctrl.refreshWorkspace('s1');
    flushSync();
    expect(ctrl.offlineTrackIds.has('t1')).toBe(true);
    expect(library.isActiveTrackOffline).toBe(true);

    mocks.libraryApi.listSongs.mockClear();
    offline = [];
    await ctrl.handleRetryOffline();

    expect(ctrl.offlineTrackIds.has('t1')).toBe(false);
    expect(library.isActiveTrackOffline).toBe(false);
    expect(mocks.libraryApi.listSongs).not.toHaveBeenCalled();
  });

  it('when relocating to a mismatched file, opens confirmation without keeping a library error and retains failed siblings during batch relink', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Master');
    const okSibling: SiblingRelinkCandidate = {
      track_id: 't2',
      song_id: 's2',
      label: 'Take 2',
      old_path: '/old/t2.flac',
      matched_path: '/moved/t2.flac',
    };
    const failingSibling: SiblingRelinkCandidate = {
      track_id: 't3',
      song_id: 's3',
      label: 'Take 3',
      old_path: '/old/t3.flac',
      matched_path: '/moved/t3.flac',
    };

    mocks.libraryApi.listSongs.mockResolvedValue([s1]);
    mocks.libraryApi.listTracks.mockResolvedValue([t1]);
    mocks.libraryApi.listOfflineTracks.mockResolvedValue([t1]);
    mocks.dialogApi.pickAudioFiles.mockResolvedValue(['/moved/t1.flac']);
    mocks.libraryApi.relinkTrack
      .mockRejectedValueOnce({
        code: 'fingerprint_mismatch',
        message: 'different hash',
      })
      .mockResolvedValueOnce({ ...t1, file_path: '/moved/t1.flac' })
      .mockResolvedValueOnce({
        ...makeTrack('t2', 's2'),
        file_path: '/moved/t2.flac',
      })
      .mockRejectedValueOnce({ code: 'io', message: 'permission denied' });
    mocks.libraryApi.discoverSiblingRelinks.mockResolvedValue([
      okSibling,
      failingSibling,
    ]);

    const { library, controller: ctrl, recordUnexpectedError } = setupHarness();
    await ctrl.refreshWorkspace('s1');
    flushSync();

    await ctrl.handleRelocateActiveTrack();
    expect(library.error).toBeNull();
    expect(ctrl.confirmation).toMatchObject({
      kind: 'relink-mismatch',
      newFilePath: '/moved/t1.flac',
    });

    await ctrl.handleConfirmDialogSubmit();
    expect(ctrl.confirmation).toBeNull();
    expect(ctrl.siblingRelinks).toEqual({
      folder: '/moved',
      matches: [okSibling, failingSibling],
    });

    await ctrl.handleRelinkAllSiblings();
    expect(ctrl.siblingRelinks).toEqual({
      folder: '/moved',
      matches: [failingSibling],
    });
    expect(recordUnexpectedError).toHaveBeenCalledTimes(1);
  });

  it('notifies the song-change callback before deleting the active song but not when deleting another song', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    mocks.libraryApi.listSongs.mockResolvedValue([s1, s2]);
    mocks.libraryApi.listTracks.mockImplementation(async (songId) => [
      makeTrack(songId === 's1' ? 't1' : 't2', songId),
    ]);
    mocks.libraryApi.deleteSong.mockResolvedValue(undefined);

    const { controller: ctrl, onBeforeSongChange } = setupHarness();
    await ctrl.refreshWorkspace('s1');
    flushSync();

    await ctrl.handleDeleteSong('s2');
    expect(onBeforeSongChange).not.toHaveBeenCalled();

    await ctrl.handleDeleteSong('s1');
    expect(onBeforeSongChange).toHaveBeenCalledTimes(1);
  });

  it('when adding a version to a non-selected song, syncs its track list and clears the temporary highlight after 1800ms', async () => {
    vi.useFakeTimers();
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    const t1 = makeTrack('t1', 's1', 'Master');
    const s2Tracks = [makeTrack('t2', 's2', 'Original')];

    mocks.libraryApi.listSongs.mockResolvedValue([s1, s2]);
    mocks.libraryApi.listTracks.mockImplementation(async (songId) =>
      songId === 's1' ? [t1] : [...s2Tracks],
    );
    mocks.libraryApi.addVersion.mockImplementation(async ({ songId }) => {
      const added = makeTrack('t2-live', songId, 'Live');
      s2Tracks.push(added);
      return added;
    });

    const { controller: ctrl } = setupHarness();
    await ctrl.refreshWorkspace('s1');
    flushSync();
    mocks.libraryApi.listSongs.mockClear();

    await ctrl.handleFileDrop(['/music/live.wav'], {
      kind: 'song',
      songId: 's2',
    });

    expect(mocks.libraryApi.listSongs).not.toHaveBeenCalled();
    expect(ctrl.songs.map((song) => song.id)).toEqual(['s1', 's2']);
    expect(ctrl.activeSong?.id).toBe('s1');
    expect(ctrl.tracksBySongId['s2']?.map((track) => track.id)).toEqual([
      't2',
      't2-live',
    ]);
    expect(ctrl.recentlyUpdatedSongId).toBe('s2');

    vi.advanceTimersByTime(1799);
    expect(ctrl.recentlyUpdatedSongId).toBe('s2');

    vi.advanceTimersByTime(1);
    expect(ctrl.recentlyUpdatedSongId).toBeNull();
  });

  it('does not set the temporary highlight when adding a version to the active song', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s1Tracks = [makeTrack('t1', 's1', 'Master')];

    mocks.libraryApi.listSongs.mockResolvedValue([s1]);
    mocks.libraryApi.listTracks.mockImplementation(async () => [...s1Tracks]);
    mocks.libraryApi.addVersion.mockImplementation(async ({ songId }) => {
      const added = makeTrack('t1-live', songId, 'Live');
      s1Tracks.push(added);
      return added;
    });

    const { controller: ctrl } = setupHarness();
    await ctrl.refreshWorkspace('s1');
    flushSync();

    await ctrl.handleFileDrop(['/music/live.wav'], {
      kind: 'song',
      songId: 's1',
    });

    expect(ctrl.tracksBySongId['s1']?.map((track) => track.id)).toEqual([
      't1',
      't1-live',
    ]);
    expect(ctrl.recentlyUpdatedSongId).toBeNull();
  });

  it('returns preview fixture results for library export and import without calling dialog or library IPC', async () => {
    const { controller: ctrl } = setupHarness({ previewMode: 'workstation' });

    expect(await ctrl.handleExportLibrary()).toBe(
      'practice-bench-library.json',
    );
    expect(await ctrl.handleImportLibrary()).toEqual({
      songs_imported: 2,
      songs_skipped: 1,
    });

    expect(mocks.dialogApi.pickJsonSavePath).not.toHaveBeenCalled();
    expect(mocks.dialogApi.pickJsonOpenPath).not.toHaveBeenCalled();
    expect(mocks.libraryApi.exportLibraryToFile).not.toHaveBeenCalled();
    expect(mocks.libraryApi.importLibraryFromFile).not.toHaveBeenCalled();
  });

  it('preserves a newer track volume override in cached song tracks even when an overlapping track sync returns older data', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    const staleT1: Track = {
      ...makeTrack('t1', 's1'),
      volume_override: null,
      updated_at: 100,
    };
    const updatedT1: Track = {
      ...staleT1,
      volume_override: 0.45,
      updated_at: 200,
    };
    const t2 = makeTrack('t2', 's2');

    mocks.libraryApi.listSongs.mockResolvedValue([s1, s2]);
    const slowSyncS1 = deferred<Track[]>();
    let s1ListCalls = 0;
    mocks.libraryApi.listTracks.mockImplementation(async (songId) => {
      if (songId === 's2') {
        return [t2];
      }
      s1ListCalls += 1;
      return s1ListCalls === 1 ? [staleT1] : slowSyncS1.promise;
    });
    mocks.libraryApi.setTrackVolumeOverride.mockResolvedValue(updatedT1);

    const { controller: ctrl } = setupHarness();
    await ctrl.refreshWorkspace('s2');
    flushSync();

    // Start syncing all song tracks (s1 returns stale data slowly), then
    // settle a newer override on s1 while the sync is still in flight.
    const syncing = ctrl.syncAllSongTracks();
    await ctrl.handleSetTrackVolumeOverride('t1', 0.45);
    expect(ctrl.liveTracksBySongId.s1[0].volume_override).toBe(0.45);

    slowSyncS1.resolve([staleT1]);
    await syncing;

    expect(ctrl.liveTracksBySongId.s1[0].volume_override).toBe(0.45);
    expect(ctrl.liveTracksBySongId.s1[0].updated_at).toBe(200);
  });

  it('adds checkpoints with a neutral default name without overwriting existing custom names when inserted earlier', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1');
    const existingCustom: Checkpoint = {
      id: 'cp-existing',
      track_id: 't1',
      name: 'Checkpoint 2',
      timestamp_ms: 40_000,
      bpm_override: null,
      count_in_beats: 4,
      cue_during_playback: false,
      sort_order: 0,
    };
    const stored: Checkpoint[] = [existingCustom];
    let nextId = 1;

    mocks.libraryApi.listSongs.mockResolvedValue([s1]);
    mocks.libraryApi.listTracks.mockResolvedValue([t1]);
    mocks.libraryApi.listCheckpoints.mockImplementation(async () =>
      [...stored].sort(
        (a, b) =>
          a.timestamp_ms - b.timestamp_ms || a.sort_order - b.sort_order,
      ),
    );
    mocks.libraryApi.addCheckpoint.mockImplementation(async (input) => {
      const created: Checkpoint = {
        id: `cp-new-${nextId}`,
        track_id: input.trackId,
        name: input.name,
        timestamp_ms: input.timestampMs,
        bpm_override: input.bpmOverride ?? null,
        count_in_beats: input.countInBeats,
        cue_during_playback: input.cueDuringPlayback,
        sort_order: nextId,
      };
      nextId += 1;
      stored.push(created);
      return created;
    });

    let positionMs = 15_000;
    const library = createLibraryStore(mocks.libraryApi);
    const transport = createTransportStore(mocks.transportApi);
    const setSelectedCheckpointId = vi.fn();
    controller = createWorkspaceController({
      api: mocks.workspaceApi,
      library,
      transport,
      preview: null,
      getDisplayPositionMs: () => positionMs,
      setSelectedCheckpointId,
      onBeforeSongChange: vi.fn(),
      clearAllErrors: vi.fn(),
      recordUnexpectedError: vi.fn(),
    });
    controller.start();
    flushSync();
    await controller.refreshWorkspace('s1');
    flushSync();

    await controller.handleAddCheckpoint();
    positionMs = 5_000;
    await controller.handleAddCheckpoint();

    expect(mocks.libraryApi.updateCheckpoint).not.toHaveBeenCalled();
    expect(
      controller.checkpoints.map((cp) => ({
        id: cp.id,
        name: cp.name,
        ts: cp.timestamp_ms,
      })),
    ).toEqual([
      { id: 'cp-new-2', name: 'Checkpoint', ts: 5_000 },
      { id: 'cp-new-1', name: 'Checkpoint', ts: 15_000 },
      { id: 'cp-existing', name: 'Checkpoint 2', ts: 40_000 },
    ]);
  });

  it('re-adds deleted checkpoints with the neutral default name instead of stale static counts', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1');
    const stored: Checkpoint[] = [
      {
        id: 'cp-1',
        track_id: 't1',
        name: 'Checkpoint',
        timestamp_ms: 10_000,
        bpm_override: null,
        count_in_beats: 4,
        cue_during_playback: false,
        sort_order: 0,
      },
      {
        id: 'cp-2',
        track_id: 't1',
        name: 'Bridge',
        timestamp_ms: 30_000,
        bpm_override: null,
        count_in_beats: 4,
        cue_during_playback: false,
        sort_order: 1,
      },
    ];

    mocks.libraryApi.listSongs.mockResolvedValue([s1]);
    mocks.libraryApi.listTracks.mockResolvedValue([t1]);
    mocks.libraryApi.listCheckpoints.mockImplementation(async () =>
      [...stored].sort(
        (a, b) =>
          a.timestamp_ms - b.timestamp_ms || a.sort_order - b.sort_order,
      ),
    );
    mocks.libraryApi.deleteCheckpoint.mockImplementation(
      async (checkpointId) => {
        const idx = stored.findIndex((cp) => cp.id === checkpointId);
        if (idx >= 0) {
          stored.splice(idx, 1);
        }
      },
    );
    mocks.libraryApi.addCheckpoint.mockImplementation(async (input) => {
      const created: Checkpoint = {
        id: 'cp-3',
        track_id: input.trackId,
        name: input.name,
        timestamp_ms: input.timestampMs,
        bpm_override: input.bpmOverride ?? null,
        count_in_beats: input.countInBeats,
        cue_during_playback: input.cueDuringPlayback,
        sort_order: 2,
      };
      stored.push(created);
      return created;
    });

    const { controller: ctrl } = setupHarness({ positionMs: 20_000 });
    await ctrl.refreshWorkspace('s1');
    flushSync();

    await ctrl.handleDeleteCheckpoint('cp-1');
    await ctrl.handleAddCheckpoint();

    expect(mocks.libraryApi.addCheckpoint).toHaveBeenCalledWith({
      trackId: 't1',
      name: 'Checkpoint',
      timestampMs: 20_000,
      bpmOverride: null,
      countInBeats: 4,
      cueDuringPlayback: false,
    });
    expect(ctrl.checkpoints.map((cp) => cp.name)).toEqual([
      'Checkpoint',
      'Bridge',
    ]);
  });
});
