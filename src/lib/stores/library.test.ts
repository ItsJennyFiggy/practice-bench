import { describe, expect, it, vi } from 'vitest';
import type { Checkpoint, Song, Track } from '../api';
import { createLibraryStore, type LibraryApi } from './library.svelte';

const makeSong = (id: string, activeTrackId: string | null = null): Song => ({
  id,
  title: `Song ${id}`,
  active_track_id: activeTrackId,
  created_at: 100,
  updated_at: 100,
});

const makeTrack = (id: string, songId: string, sortOrder = 0): Track => ({
  id,
  song_id: songId,
  label: `Track ${id}`,
  file_path: `/audio/${id}.wav`,
  file_size: 1024,
  fingerprint: `fp-${id}`,
  default_bpm: 112,
  sort_order: sortOrder,
  created_at: 100,
  updated_at: 100,
});

const makeCheckpoint = (
  id: string,
  trackId: string,
  ms: number,
): Checkpoint => ({
  id,
  track_id: trackId,
  name: `CP ${id}`,
  timestamp_ms: ms,
  bpm_override: null,
  count_in_beats: 4,
  cue_during_playback: false,
  sort_order: 0,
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

function unexpected<K extends keyof LibraryApi>(name: K): LibraryApi[K] {
  return vi.fn(async () => {
    throw new Error(`Unexpected ${name} call`);
  }) as unknown as LibraryApi[K];
}

function createFakeApi(overrides: Partial<LibraryApi> = {}): LibraryApi {
  return {
    listSongs: vi.fn(async () => []),
    listTracks: vi.fn(async () => []),
    listCheckpoints: vi.fn(async () => []),
    listOfflineTracks: vi.fn(async () => []),
    setActiveTrack: unexpected('setActiveTrack'),
    ...overrides,
  };
}

function createSingleSongApi(overrides: Partial<LibraryApi> = {}): LibraryApi {
  return createFakeApi({
    listSongs: async () => [makeSong('s1', 't1')],
    listTracks: async () => [makeTrack('t1', 's1')],
    listCheckpoints: async () => [makeCheckpoint('c1', 't1', 4000)],
    ...overrides,
  });
}

describe('LibraryStore', () => {
  it('loads songs, offline markers, active track, and checkpoints on refresh', async () => {
    const t1 = makeTrack('t1', 's1', 0);
    const t2 = makeTrack('t2', 's1', 1);
    const cp = makeCheckpoint('c1', 't2', 12000);
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => [makeSong('s1', 't2')],
        listOfflineTracks: async () => [t2],
        listTracks: async () => [t1, t2],
        listCheckpoints: async (trackId) => (trackId === 't2' ? [cp] : []),
      }),
    );

    await store.refresh();

    expect(store.loading).toBe(false);
    expect(store.activeSong?.id).toBe('s1');
    expect(store.activeTrack?.id).toBe('t2');
    expect(store.checkpoints).toEqual([cp]);
    expect(store.offlineTrackIds.has('t2')).toBe(true);
    expect(store.offlineTrackIds.has('t1')).toBe(false);
    expect(store.offlineSongIds.has('s1')).toBe(true);
    expect(store.isActiveTrackOffline).toBe(true);
  });

  it('clears active selection, tracks, and checkpoints when the library is empty', async () => {
    let empty = false;
    const store = createLibraryStore(
      createSingleSongApi({
        listSongs: async () => (empty ? [] : [makeSong('s1', 't1')]),
        listTracks: async () => (empty ? [] : [makeTrack('t1', 's1')]),
        listCheckpoints: async () =>
          empty ? [] : [makeCheckpoint('c1', 't1', 4000)],
      }),
    );

    await store.refresh();
    empty = true;
    await store.refresh();

    expect(store.activeSong).toBeNull();
    expect(store.activeTrack).toBeNull();
    expect(store.tracks).toEqual([]);
    expect(store.checkpoints).toEqual([]);
  });

  it('clears active selection, tracks, and checkpoints when deselecting with selectSong(null)', async () => {
    const store = createLibraryStore(createSingleSongApi());

    await store.refresh();
    await store.selectSong(null);

    expect(store.activeSong).toBeNull();
    expect(store.activeTrack).toBeNull();
    expect(store.tracks).toEqual([]);
    expect(store.checkpoints).toEqual([]);
  });

  it('preserves active song and surfaces not_found when selectSong receives an unknown id', async () => {
    const store = createLibraryStore(createSingleSongApi());

    await store.refresh();
    await expect(store.selectSong('missing')).rejects.toMatchObject({
      code: 'not_found',
    });

    expect(store.loading).toBe(false);
    expect(store.error?.code).toBe('not_found');
    expect(store.activeSong?.id).toBe('s1');
    expect(store.activeTrack?.id).toBe('t1');
    expect(store.checkpoints.map((c) => c.id)).toEqual(['c1']);
  });

  it('preserves prior song state without tearing and resets loading when listTracks fails', async () => {
    let failSecond = false;
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => [makeSong('s1', 't1'), makeSong('s2', 't2')],
        listTracks: async (songId) => {
          if (songId === 's2' && failSecond) {
            throw { code: 'db', message: 'read failed' };
          }
          return [makeTrack(`t-${songId}`, songId)];
        },
        listCheckpoints: async (id) => [makeCheckpoint(`c-${id}`, id, 3000)],
      }),
    );

    await store.refresh('s1');
    failSecond = true;
    await expect(store.selectSong('s2')).rejects.toMatchObject({ code: 'db' });

    expect(store.loading).toBe(false);
    expect(store.error?.code).toBe('db');
    expect(store.activeSong?.id).toBe('s1');
    expect(store.activeTrack?.id).toBe('t-s1');
    expect(store.checkpoints.map((c) => c.id)).toEqual(['c-t-s1']);
  });

  it('discards stale track and checkpoint responses when switching songs rapidly', async () => {
    let blockA = false;
    const trackA = deferred<Track[]>();
    const cpA = makeCheckpoint('cA', 'tA', 1000);
    const cpB = makeCheckpoint('cB', 'tB', 9000);
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => [makeSong('sA', 'tA'), makeSong('sB', 'tB')],
        listTracks: (songId) =>
          songId === 'sA' && blockA
            ? trackA.promise
            : Promise.resolve([makeTrack(`t${songId.slice(1)}`, songId)]),
        listCheckpoints: async (trackId) => (trackId === 'tB' ? [cpB] : [cpA]),
      }),
    );

    await store.refresh('sB');
    blockA = true;
    const pendingA = store.selectSong('sA');
    await store.selectSong('sB');
    trackA.resolve([makeTrack('tA', 'sA')]);
    await pendingA;

    expect(store.loading).toBe(false);
    expect(store.activeSongId).toBe('sB');
    expect(store.activeTrack?.id).toBe('tB');
    expect(store.checkpoints).toEqual([cpB]);
  });

  it('prevents a stale rejected load from clobbering newer error state or loading', async () => {
    let blockA = false;
    const trackA = deferred<Track[]>();
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => [makeSong('sA', 'tA'), makeSong('sB', 'tB')],
        listTracks: (songId) =>
          songId === 'sA' && blockA
            ? trackA.promise
            : Promise.resolve([makeTrack(`t${songId.slice(1)}`, songId)]),
      }),
    );

    await store.refresh('sB');
    blockA = true;
    const pendingA = store.selectSong('sA');
    await store.selectSong('sB');
    trackA.reject({ code: 'db', message: 'stale failure' });
    await expect(pendingA).rejects.toMatchObject({ code: 'db' });

    expect(store.loading).toBe(false);
    expect(store.error).toBeNull();
    expect(store.activeSongId).toBe('sB');
  });

  it('updates active track and reloads checkpoints when switching versions', async () => {
    const store = createLibraryStore(
      createSingleSongApi({
        listTracks: async () => [
          makeTrack('t1', 's1', 0),
          makeTrack('t2', 's1', 1),
        ],
        listCheckpoints: async (id) => [makeCheckpoint(`cp-${id}`, id, 5000)],
        setActiveTrack: async (songId, trackId) => makeSong(songId, trackId),
      }),
    );

    await store.refresh();
    await store.selectTrack('t2');

    expect(store.activeTrack?.id).toBe('t2');
    expect(store.checkpoints.map((cp) => cp.id)).toEqual(['cp-t2']);
  });

  it('preserves persisted active_track_id while discarding stale checkpoints when selectSong races selectTrack', async () => {
    const cp2 = deferred<Checkpoint[]>();
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => [makeSong('s1', 't1'), makeSong('s2', 't-s2')],
        listTracks: async (songId) =>
          songId === 's1'
            ? [makeTrack('t1', 's1', 0), makeTrack('t2', 's1', 1)]
            : [makeTrack('t-s2', 's2')],
        listCheckpoints: (id) =>
          id === 't2'
            ? cp2.promise
            : Promise.resolve([makeCheckpoint(`cp-${id}`, id, 5000)]),
        setActiveTrack: async (songId, trackId) => makeSong(songId, trackId),
      }),
    );

    await store.refresh('s1');
    const switchingTrack = store.selectTrack('t2');
    await Promise.resolve();
    await store.selectSong('s2');
    cp2.resolve([makeCheckpoint('cp2', 't2', 2000)]);
    await switchingTrack;

    expect(store.loading).toBe(false);
    expect(store.activeSongId).toBe('s2');
    expect(store.checkpoints.map((c) => c.id)).toEqual(['cp-t-s2']);
    expect(store.songs.find((s) => s.id === 's1')?.active_track_id).toBe('t2');
  });

  it('surfaces invalid_input when selectTrack runs with no active song and clears via clearError', async () => {
    const store = createLibraryStore(createFakeApi());

    await expect(store.selectTrack('t1')).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(store.error?.code).toBe('invalid_input');

    store.clearError();
    expect(store.error).toBeNull();
  });
});
