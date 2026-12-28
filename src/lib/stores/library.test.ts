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
    importTrackAsSong: unexpected('importTrackAsSong'),
    addVersion: unexpected('addVersion'),
    renameSong: unexpected('renameSong'),
    renameTrack: unexpected('renameTrack'),
    setTrackDefaultBpm: unexpected('setTrackDefaultBpm'),
    setTrackVolumeOverride: unexpected('setTrackVolumeOverride'),
    updateTrackDsp: unexpected('updateTrackDsp'),
    updateTrackLoop: unexpected('updateTrackLoop'),
    updateTrackSpeedRamp: unexpected('updateTrackSpeedRamp'),
    setActiveTrack: unexpected('setActiveTrack'),
    moveTrack: unexpected('moveTrack'),
    deleteTrack: unexpected('deleteTrack'),
    deleteSong: unexpected('deleteSong'),
    addCheckpoint: unexpected('addCheckpoint'),
    updateCheckpoint: unexpected('updateCheckpoint'),
    deleteCheckpoint: unexpected('deleteCheckpoint'),
    relinkTrack: unexpected('relinkTrack'),
    discoverSiblingRelinks: unexpected('discoverSiblingRelinks'),
    exportLibraryToFile: unexpected('exportLibraryToFile'),
    importLibraryFromFile: unexpected('importLibraryFromFile'),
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

  it('ignores out-of-order track and checkpoint responses when switching songs rapidly', async () => {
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

  it('ignores an out-of-order load failure without overwriting newer error or loading state', async () => {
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

  it('keeps the switched track id while ignoring out-of-order checkpoints when song and track switches race', async () => {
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

  it('rejects switching versions with invalid_input when no song is selected', async () => {
    const store = createLibraryStore(createFakeApi());

    await expect(store.selectTrack('t1')).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(store.error?.code).toBe('invalid_input');
  });

  it('dismisses an active library error when clearError is called', async () => {
    const store = createLibraryStore(createFakeApi());

    await expect(store.selectTrack('t1')).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(store.error?.code).toBe('invalid_input');

    store.clearError();
    expect(store.error).toBeNull();
  });

  it('imports a track as a new song and selects it immediately', async () => {
    const existing = makeSong('s1', 't1');
    const importedSong = makeSong('s2', 't2');
    const importedTrack = makeTrack('t2', 's2');
    let songs = [existing];

    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => songs,
        listTracks: async (id) =>
          id === 's2' ? [importedTrack] : [makeTrack('t1', 's1')],
        importTrackAsSong: async () => {
          songs = [importedSong, existing];
          return [importedSong, importedTrack];
        },
      }),
    );

    await store.refresh('s1');
    await store.importSong({ path: '/audio/new.flac' });

    expect(store.activeSongId).toBe('s2');
    expect(store.activeTrack?.id).toBe('t2');
  });

  it('preserves seeded library state when importSong fails', async () => {
    const song = makeSong('s1', 't1');
    const store = createLibraryStore(
      createSingleSongApi({
        importTrackAsSong: async () => {
          throw { code: 'io', message: 'file missing' };
        },
      }),
    );

    await store.refresh();
    await expect(
      store.importSong({ path: '/missing.wav' }),
    ).rejects.toMatchObject({ code: 'io' });

    expect(store.error?.code).toBe('io');
    expect(store.songs).toEqual([song]);
    expect(store.activeSongId).toBe('s1');
  });

  it('adds a version to the active song and reloads its tracks', async () => {
    const tracks = [makeTrack('t1', 's1', 0)];
    const store = createLibraryStore(
      createSingleSongApi({
        listTracks: async () => [...tracks],
        addVersion: async () => {
          const added = makeTrack('t2', 's1', 1);
          tracks.push(added);
          return added;
        },
      }),
    );

    await store.refresh();
    await store.addVersion({ songId: 's1', path: '/audio/live.wav' });

    expect(store.tracks.map((t) => t.id)).toEqual(['t1', 't2']);
  });

  it('when adding a version to a non-selected song, keeps song order and active song without reloading songs and fills in a missing active track', async () => {
    const listSongs = vi.fn(async () => [
      makeSong('s1', 't1'),
      makeSong('s2', null),
    ]);
    const listTracks = vi.fn(async (songId: string) =>
      songId === 's1' ? [makeTrack('t1', 's1', 0)] : [],
    );
    const store = createLibraryStore(
      createFakeApi({
        listSongs,
        listTracks,
        addVersion: async () => makeTrack('t-new', 's2', 0),
      }),
    );

    await store.refresh('s1');
    listSongs.mockClear();

    await store.addVersion({ songId: 's2', path: '/audio/other.wav' });

    expect(listSongs).not.toHaveBeenCalled();
    expect(store.songs.map((song) => song.id)).toEqual(['s1', 's2']);
    expect(store.activeSongId).toBe('s1');
    expect(store.tracks.map((track) => track.id)).toEqual(['t1']);
    expect(store.songs.find((song) => song.id === 's2')?.active_track_id).toBe(
      't-new',
    );
  });

  it('renames a song in place without altering other songs', async () => {
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => [makeSong('s1', 't1'), makeSong('s2', 't2')],
        listTracks: async (id) => [makeTrack(`t${id.slice(1)}`, id)],
        renameSong: async (songId, newTitle) => ({
          ...makeSong(songId, 't1'),
          title: newTitle,
        }),
      }),
    );

    await store.refresh('s1');
    await store.renameSong('s1', 'Autumn Leaves');

    expect(store.activeSong?.title).toBe('Autumn Leaves');
    expect(store.songs.find((s) => s.id === 's2')?.title).toBe('Song s2');
  });

  it('renames a track in place across both tracks and offlineTracks', async () => {
    const t1 = makeTrack('t1', 's1');
    const store = createLibraryStore(
      createSingleSongApi({
        listOfflineTracks: async () => [t1],
        renameTrack: async (_id, label) => ({ ...t1, label }),
      }),
    );

    await store.refresh();
    await store.renameTrack('t1', 'Live Take');

    expect(store.activeTrack?.label).toBe('Live Take');
    expect(store.offlineTracks[0]?.label).toBe('Live Take');
  });

  it('applies overlapping track edits in call order, keeping BPM on failure and accepting later edits', async () => {
    const renameGate = deferred<void>();
    let track: Track = { ...makeTrack('t1', 's1'), default_bpm: 112 };
    const callOrder: string[] = [];

    const store = createLibraryStore(
      createSingleSongApi({
        listTracks: async () => [track],
        renameTrack: async (_id, label) => {
          callOrder.push('rename');
          await renameGate.promise;
          track = { ...track, label };
          return track;
        },
        setTrackDefaultBpm: async (_id, bpm) => {
          callOrder.push(`bpm:${bpm}`);
          if (bpm !== null && bpm <= 0) {
            throw { code: 'invalid_input', message: 'bpm must be positive' };
          }
          track = { ...track, default_bpm: bpm };
          return track;
        },
      }),
    );

    await store.refresh();
    const renaming = store.renameTrack('t1', 'Acoustic');
    const badBpm = store.setTrackDefaultBpm('t1', -10);
    const recoveredBpm = store.setTrackDefaultBpm('t1', 124);
    await Promise.resolve();
    expect(callOrder).toEqual(['rename']);

    renameGate.resolve();
    await renaming;
    await expect(badBpm).rejects.toMatchObject({ code: 'invalid_input' });
    await recoveredBpm;

    expect(callOrder).toEqual(['rename', 'bpm:-10', 'bpm:124']);
    expect(store.activeTrack?.label).toBe('Acoustic');
    expect(store.activeTrack?.default_bpm).toBe(124);
    expect(store.error).toBeNull();
  });

  it('preserves both title and active_track_id when renameSong and selectTrack overlap', async () => {
    const renameGate = deferred<void>();
    const store = createLibraryStore(
      createSingleSongApi({
        listTracks: async () => [
          makeTrack('t1', 's1', 0),
          makeTrack('t2', 's1', 1),
        ],
        renameSong: async (songId, title) => {
          await renameGate.promise;
          return { ...makeSong(songId, 't1'), title, updated_at: 200 };
        },
        setActiveTrack: async (songId, trackId) => ({
          ...makeSong(songId, trackId),
          updated_at: 210,
        }),
      }),
    );

    await store.refresh();
    const renaming = store.renameSong('s1', 'Blue in Green');
    await store.selectTrack('t2');
    renameGate.resolve();
    await renaming;

    expect(store.activeSong?.title).toBe('Blue in Green');
    expect(store.activeSong?.active_track_id).toBe('t2');
    expect(store.activeTrack?.id).toBe('t2');
  });

  it('ignores an out-of-order track update after the track moved to another song', async () => {
    const renameGate = deferred<void>();
    const moved = makeTrack('t1', 's2', 1);
    let movedDone = false;
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () =>
          movedDone
            ? [makeSong('s2', 't2')]
            : [makeSong('s1', 't1'), makeSong('s2', 't2')],
        listTracks: async (id) =>
          id === 's1'
            ? movedDone
              ? []
              : [makeTrack('t1', 's1')]
            : movedDone
              ? [makeTrack('t2', 's2'), moved]
              : [makeTrack('t2', 's2')],
        renameTrack: async (_id, label) => {
          await renameGate.promise;
          return { ...makeTrack('t1', 's1'), label };
        },
        moveTrack: async () => {
          movedDone = true;
          return moved;
        },
      }),
    );

    await store.refresh('s2');
    const staleRename = store.renameTrack('t1', 'Old Name');
    await store.moveTrack({
      trackId: 't1',
      targetSongId: 's2',
      confirmEmptySource: true,
    });
    renameGate.resolve();
    await staleRename;

    expect(store.tracks.find((t) => t.id === 't1')?.song_id).toBe('s2');
    expect(store.tracks.find((t) => t.id === 't1')?.label).toBe('Track t1');
  });

  it('preserves library state and surfaces last_track_guard when deleting a final track', async () => {
    const song = makeSong('s1', 't1');
    const track = makeTrack('t1', 's1');
    const store = createLibraryStore(
      createSingleSongApi({
        deleteTrack: async () => {
          throw {
            code: 'last_track_guard',
            message: 'cannot remove final track t1 without confirmation',
          };
        },
      }),
    );

    await store.refresh();
    await expect(store.deleteTrack('t1')).rejects.toMatchObject({
      code: 'last_track_guard',
    });

    expect(store.error?.code).toBe('last_track_guard');
    expect(store.songs).toEqual([song]);
    expect(store.tracks).toEqual([track]);
  });

  it('selects the next song when removing a song’s final version deletes the song', async () => {
    let deleted = false;
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () =>
          deleted
            ? [makeSong('s2', 't2')]
            : [makeSong('s1', 't1'), makeSong('s2', 't2')],
        listTracks: async (id) =>
          id === 's1'
            ? deleted
              ? []
              : [makeTrack('t1', 's1')]
            : [makeTrack('t2', 's2')],
        deleteTrack: async (_id, confirmEmptySong) => {
          deleted = Boolean(confirmEmptySong);
          return null;
        },
      }),
    );

    await store.refresh('s1');
    const updatedSong = await store.deleteTrack('t1', true);

    expect(updatedSong).toBeNull();
    expect(store.loading).toBe(false);
    expect(store.activeSongId).toBe('s2');
    expect(store.activeTrack?.id).toBe('t2');
  });

  it('promotes the remaining version when deleteTrack removes the active version', async () => {
    let tracks = [makeTrack('t1', 's1', 0), makeTrack('t2', 's1', 1)];
    let activeTrackId = 't1';
    const store = createLibraryStore(
      createSingleSongApi({
        listSongs: async () => [makeSong('s1', activeTrackId)],
        listTracks: async () => [...tracks],
        listCheckpoints: async (id) => [makeCheckpoint(`cp-${id}`, id, 2000)],
        deleteTrack: async () => {
          tracks = [tracks[1]];
          activeTrackId = 't2';
          return makeSong('s1', 't2');
        },
      }),
    );

    await store.refresh();
    await store.deleteTrack('t1');

    expect(store.loading).toBe(false);
    expect(store.activeTrack?.id).toBe('t2');
    expect(store.checkpoints.map((c) => c.id)).toEqual(['cp-t2']);
  });

  it('switches to the remaining song when moving a song’s final version deletes the emptied song', async () => {
    let movedDone = false;
    const moved = makeTrack('t1', 's2', 1);
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () =>
          movedDone
            ? [makeSong('s2', 't2')]
            : [makeSong('s1', 't1'), makeSong('s2', 't2')],
        listTracks: async (id) =>
          id === 's1'
            ? movedDone
              ? []
              : [makeTrack('t1', 's1')]
            : movedDone
              ? [makeTrack('t2', 's2', 0), moved]
              : [makeTrack('t2', 's2', 0)],
        moveTrack: async () => {
          movedDone = true;
          return moved;
        },
      }),
    );

    await store.refresh('s1');
    await store.moveTrack({
      trackId: 't1',
      targetSongId: 's2',
      confirmEmptySource: true,
    });

    expect(store.loading).toBe(false);
    expect(store.activeSongId).toBe('s2');
    expect(store.songs.map((song) => song.id)).toEqual(['s2']);
    expect(store.tracks.map((track) => track.id)).toEqual(['t2', 't1']);
  });

  it('selects the next remaining song after deleting the active song', async () => {
    let songs = [makeSong('s1', 't1'), makeSong('s2', 't2')];
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => songs,
        listTracks: async (id) => [makeTrack(`t-${id}`, id)],
        deleteSong: async (songId) => {
          songs = songs.filter((song) => song.id !== songId);
        },
      }),
    );

    await store.refresh('s1');
    await store.deleteSong('s1');

    expect(store.activeSongId).toBe('s2');
    expect(store.activeTrack?.id).toBe('t-s2');
  });

  it('reloads active track checkpoints in backend order after addCheckpoint', async () => {
    const checkpoints = [makeCheckpoint('c2', 't1', 30000)];
    const store = createLibraryStore(
      createSingleSongApi({
        listCheckpoints: async () => [...checkpoints],
        addCheckpoint: async () => {
          const added = makeCheckpoint('c1', 't1', 10000);
          checkpoints.unshift(added);
          return added;
        },
      }),
    );

    await store.refresh();
    await store.addCheckpoint({
      trackId: 't1',
      name: 'Intro',
      timestampMs: 10000,
      countInBeats: 4,
      cueDuringPlayback: false,
    });

    expect(store.checkpoints.map((cp) => cp.id)).toEqual(['c1', 'c2']);
  });

  it('reloads checkpoints after updateCheckpoint succeeds', async () => {
    let current = [makeCheckpoint('c1', 't1', 4000)];
    const store = createLibraryStore(
      createSingleSongApi({
        listCheckpoints: async () => [...current],
        updateCheckpoint: async ({ checkpointId, name, timestampMs }) => {
          const updated = makeCheckpoint(checkpointId, 't1', timestampMs);
          updated.name = name;
          current = [updated];
          return updated;
        },
      }),
    );

    await store.refresh();
    await store.updateCheckpoint({
      checkpointId: 'c1',
      name: 'Verse',
      timestampMs: 8000,
      countInBeats: 4,
      cueDuringPlayback: true,
    });

    expect(store.checkpoints[0]?.name).toBe('Verse');
    expect(store.checkpoints[0]?.timestamp_ms).toBe(8000);
  });

  it('preserves seeded checkpoints when updateCheckpoint fails', async () => {
    const store = createLibraryStore(
      createSingleSongApi({
        updateCheckpoint: async () => {
          throw { code: 'invalid_input', message: 'blank name' };
        },
      }),
    );

    await store.refresh();
    await expect(
      store.updateCheckpoint({
        checkpointId: 'c1',
        name: ' ',
        timestampMs: 4000,
        countInBeats: 4,
        cueDuringPlayback: false,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    expect(store.checkpoints.map((c) => c.name)).toEqual(['CP c1']);
    expect(store.error?.code).toBe('invalid_input');
  });

  it('applies overlapping checkpoint edits in call order and still accepts later edits after one fails', async () => {
    const firstGate = deferred<void>();
    const calls: string[] = [];
    let current = [makeCheckpoint('c1', 't1', 4000)];

    const store = createLibraryStore(
      createSingleSongApi({
        listCheckpoints: async () => [...current],
        addCheckpoint: async ({ name }) => {
          calls.push(`add:${name}`);
          if (name === 'Bad') {
            throw { code: 'invalid_input', message: 'duplicate name' };
          }
          await firstGate.promise;
          const added = makeCheckpoint('c2', 't1', 8000);
          added.name = name;
          current = [...current, added];
          return added;
        },
        deleteCheckpoint: async (id) => {
          calls.push(`delete:${id}`);
          current = current.filter((cp) => cp.id !== id);
        },
      }),
    );

    await store.refresh();
    const first = store.addCheckpoint({
      trackId: 't1',
      name: 'Bridge',
      timestampMs: 8000,
      countInBeats: 4,
      cueDuringPlayback: false,
    });
    const failed = store.addCheckpoint({
      trackId: 't1',
      name: 'Bad',
      timestampMs: 9000,
      countInBeats: 4,
      cueDuringPlayback: false,
    });
    const recovered = store.deleteCheckpoint('c1');
    await Promise.resolve();
    expect(calls).toEqual(['add:Bridge']);

    firstGate.resolve();
    await first;
    await expect(failed).rejects.toMatchObject({ code: 'invalid_input' });
    await recovered;

    expect(calls).toEqual(['add:Bridge', 'add:Bad', 'delete:c1']);
    expect(store.checkpoints.map((cp) => cp.name)).toEqual(['Bridge']);
    expect(store.error).toBeNull();
  });

  it('reloads remaining checkpoints after deleteCheckpoint', async () => {
    let current = [
      makeCheckpoint('c1', 't1', 4000),
      makeCheckpoint('c2', 't1', 9000),
    ];
    const store = createLibraryStore(
      createSingleSongApi({
        listCheckpoints: async () => [...current],
        deleteCheckpoint: async (id) => {
          current = current.filter((cp) => cp.id !== id);
        },
      }),
    );

    await store.refresh();
    await store.deleteCheckpoint('c1');

    expect(store.checkpoints.map((cp) => cp.id)).toEqual(['c2']);
  });

  it('ignores a checkpoint reload from the previous song after switching songs', async () => {
    const addGate = deferred<void>();
    const cp2 = makeCheckpoint('cp-s2', 't2', 5000);
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => [makeSong('s1', 't1'), makeSong('s2', 't2')],
        listTracks: async (id) =>
          id === 's1' ? [makeTrack('t1', 's1')] : [makeTrack('t2', 's2')],
        listCheckpoints: async (id) => (id === 't2' ? [cp2] : []),
        addCheckpoint: async () => {
          await addGate.promise;
          return makeCheckpoint('cp-s1', 't1', 1000);
        },
      }),
    );

    await store.refresh('s1');
    const adding = store.addCheckpoint({
      trackId: 't1',
      name: 'Verse',
      timestampMs: 1000,
      countInBeats: 4,
      cueDuringPlayback: false,
    });
    await store.selectSong('s2');
    addGate.resolve();
    await adding;

    expect(store.activeSongId).toBe('s2');
    expect(store.checkpoints).toEqual([cp2]);
  });

  it('updates track path and clears offline status after relinkTrack succeeds', async () => {
    let offline = [makeTrack('t1', 's1')];
    const store = createLibraryStore(
      createSingleSongApi({
        listOfflineTracks: async () => [...offline],
        relinkTrack: async ({ newPath }) => {
          offline = [];
          return { ...makeTrack('t1', 's1'), file_path: newPath };
        },
      }),
    );

    await store.refresh();
    expect(store.isActiveTrackOffline).toBe(true);

    await store.relinkTrack({ trackId: 't1', newPath: '/moved/t1.wav' });

    expect(store.isActiveTrackOffline).toBe(false);
    expect(store.activeTrack?.file_path).toBe('/moved/t1.wav');
  });

  it('preserves seeded offline state and surfaces fingerprint_mismatch when relinkTrack rejects', async () => {
    const t1 = makeTrack('t1', 's1');
    const store = createLibraryStore(
      createSingleSongApi({
        listOfflineTracks: async () => [t1],
        relinkTrack: async () => {
          throw {
            code: 'fingerprint_mismatch',
            message: 'fingerprint mismatch',
          };
        },
      }),
    );

    await store.refresh();
    await expect(
      store.relinkTrack({ trackId: 't1', newPath: '/wrong.wav' }),
    ).rejects.toMatchObject({ code: 'fingerprint_mismatch' });

    expect(store.error?.code).toBe('fingerprint_mismatch');
    expect(store.isActiveTrackOffline).toBe(true);
    expect(store.activeTrack?.file_path).toBe('/audio/t1.wav');
  });

  it('merges imported library and returns summary after importLibrary succeeds', async () => {
    let songs = [makeSong('s1', 't1')];
    const store = createLibraryStore(
      createFakeApi({
        listSongs: async () => songs,
        listTracks: async (id) => [makeTrack(`t-${id}`, id)],
        importLibraryFromFile: async () => {
          songs = [makeSong('s1', 't1'), makeSong('s2', 't2')];
          return { songs_imported: 1, songs_skipped: 0 };
        },
      }),
    );

    await store.refresh('s1');
    const summary = await store.importLibrary('/tmp/backup.json');

    expect(summary).toEqual({ songs_imported: 1, songs_skipped: 0 });
    expect(store.songs.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(store.activeSongId).toBe('s1');
  });

  it('preserves seeded library state and surfaces invalid_export when importLibrary fails', async () => {
    const song = makeSong('s1', 't1');
    const store = createLibraryStore(
      createSingleSongApi({
        importLibraryFromFile: async () => {
          throw { code: 'invalid_export', message: 'unsupported format' };
        },
      }),
    );

    await store.refresh();
    await expect(store.importLibrary('/tmp/bad.json')).rejects.toMatchObject({
      code: 'invalid_export',
    });

    expect(store.error?.code).toBe('invalid_export');
    expect(store.songs).toEqual([song]);
    expect(store.activeSongId).toBe('s1');
  });

  it('ignores an out-of-order offline status response when refreshing offline tracks overlaps', async () => {
    const t1 = makeTrack('t1', 's1');
    const t2 = makeTrack('t2', 's1');
    const firstCheck = deferred<Track[]>();
    const secondCheck = deferred<Track[]>();
    let callCount = 0;

    const store = createLibraryStore(
      createSingleSongApi({
        listOfflineTracks: () => {
          callCount += 1;
          if (callCount === 1) {
            return Promise.resolve([]);
          }
          return callCount === 2 ? firstCheck.promise : secondCheck.promise;
        },
      }),
    );

    await store.refresh();

    const pendingFirst = store.refreshOfflineTracks();
    const pendingSecond = store.refreshOfflineTracks();

    secondCheck.resolve([t2]);
    await pendingSecond;
    expect(store.offlineTrackIds.has('t2')).toBe(true);
    expect(store.offlineTrackIds.has('t1')).toBe(false);

    firstCheck.resolve([t1]);
    await pendingFirst;

    expect(store.offlineTrackIds.has('t2')).toBe(true);
    expect(store.offlineTrackIds.has('t1')).toBe(false);
  });

  it('keeps an explicit offline or online track update even when an earlier offline scan resolves afterward', async () => {
    const t1 = makeTrack('t1', 's1');
    const firstScan = deferred<Track[]>();
    const secondScan = deferred<Track[]>();
    let scanCalls = 0;

    const store = createLibraryStore(
      createSingleSongApi({
        listOfflineTracks: () => {
          scanCalls += 1;
          if (scanCalls === 1) {
            return Promise.resolve([]);
          }
          return scanCalls === 2 ? firstScan.promise : secondScan.promise;
        },
      }),
    );

    await store.refresh();

    const firstScanPromise = store.refreshOfflineTracks();
    store.markTrackOffline(t1);
    expect(store.isActiveTrackOffline).toBe(true);

    firstScan.resolve([]);
    await firstScanPromise;
    expect(store.isActiveTrackOffline).toBe(true);

    const secondScanPromise = store.refreshOfflineTracks();
    store.markTrackOnline('t1');
    expect(store.isActiveTrackOffline).toBe(false);

    secondScan.resolve([t1]);
    await secondScanPromise;
    expect(store.isActiveTrackOffline).toBe(false);
  });

  it('keeps existing offline state and error state unchanged when refreshing offline tracks fails', async () => {
    const t1 = makeTrack('t1', 's1');
    let shouldFail = false;

    const store = createLibraryStore(
      createSingleSongApi({
        listOfflineTracks: async () => {
          if (shouldFail) {
            throw { code: 'io', message: 'bridge unavailable' };
          }
          return [t1];
        },
      }),
    );

    await store.refresh();
    expect(store.isActiveTrackOffline).toBe(true);

    shouldFail = true;
    await store.refreshOfflineTracks();

    expect(store.isActiveTrackOffline).toBe(true);
    expect(store.error).toBeNull();
  });
});
