import * as api from '../api';
import type { AppError, Checkpoint, Song, Track } from '../api';

export type LibraryApi = Pick<
  typeof api,
  | 'listSongs'
  | 'listTracks'
  | 'listCheckpoints'
  | 'listOfflineTracks'
  | 'importTrackAsSong'
  | 'addVersion'
  | 'renameSong'
  | 'renameTrack'
  | 'setTrackDefaultBpm'
  | 'setActiveTrack'
  | 'moveTrack'
  | 'deleteTrack'
  | 'deleteSong'
>;

interface SongDetails {
  tracks: Track[];
  checkpoints: Checkpoint[];
}

/**
 * Reactive Svelte 5 store managing library queries, selection, offline badges, and song/track mutations.
 */
export class LibraryStore {
  #api: LibraryApi;
  #selectionToken = 0;
  #latestOpToken = 0;
  #pendingLoads = 0;
  #songRenameQueue: Promise<void> = Promise.resolve();
  #trackPatchQueue: Promise<void> = Promise.resolve();

  songs = $state.raw<readonly Song[]>([]);
  activeSongId = $state<string | null>(null);
  tracks = $state.raw<readonly Track[]>([]);
  checkpoints = $state.raw<readonly Checkpoint[]>([]);
  offlineTracks = $state.raw<readonly Track[]>([]);
  loading = $state(false);
  error = $state<AppError | null>(null);

  activeSong = $derived(
    this.songs.find((song) => song.id === this.activeSongId) ?? null,
  );

  activeTrack = $derived.by((): Track | null => {
    const song = this.activeSong;
    if (!song) {
      return null;
    }
    const songTracks = this.tracks.filter((track) => track.song_id === song.id);
    return (
      songTracks.find((track) => track.id === song.active_track_id) ??
      songTracks[0] ??
      null
    );
  });

  offlineTrackIds = $derived<ReadonlySet<string>>(
    new Set(this.offlineTracks.map((track) => track.id)),
  );

  offlineSongIds = $derived<ReadonlySet<string>>(
    new Set(this.offlineTracks.map((track) => track.song_id)),
  );

  isActiveTrackOffline = $derived(
    this.activeTrack !== null && this.offlineTrackIds.has(this.activeTrack.id),
  );

  constructor(client: LibraryApi = api) {
    this.#api = client;
  }

  clearError(): void {
    this.error = null;
  }

  async #run<T>(action: () => Promise<T>): Promise<T> {
    const opToken = ++this.#latestOpToken;
    this.error = null;
    try {
      return await action();
    } catch (err) {
      const appError = api.toAppError(err);
      if (opToken === this.#latestOpToken) {
        this.error = appError;
      }
      throw appError;
    }
  }

  async #withLoading<T>(action: () => Promise<T>): Promise<T> {
    this.#pendingLoads += 1;
    this.loading = true;
    try {
      return await action();
    } finally {
      this.#pendingLoads -= 1;
      if (this.#pendingLoads === 0) {
        this.loading = false;
      }
    }
  }

  async #fetchSongDetails(
    song: Song | null,
    token: number,
  ): Promise<SongDetails | null> {
    if (!song) {
      return { tracks: [], checkpoints: [] };
    }

    const tracks = await this.#api.listTracks(song.id);
    if (token !== this.#selectionToken) {
      return null;
    }

    const targetTrackId =
      tracks.find((track) => track.id === song.active_track_id)?.id ??
      tracks[0]?.id ??
      null;
    const checkpoints = targetTrackId
      ? await this.#api.listCheckpoints(targetTrackId)
      : [];
    if (token !== this.#selectionToken) {
      return null;
    }

    return { tracks, checkpoints };
  }

  #patchSong(songId: string, patch: (current: Song) => Song): void {
    if (!this.songs.some((song) => song.id === songId)) {
      return;
    }
    this.songs = this.songs.map((song) =>
      song.id === songId ? patch(song) : song,
    );
  }

  #replaceTrack(updated: Track): void {
    const matches = (track: Track) =>
      track.id === updated.id && track.song_id === updated.song_id;
    if (this.tracks.some(matches)) {
      this.tracks = this.tracks.map((track) =>
        matches(track) ? updated : track,
      );
    }
    if (this.offlineTracks.some(matches)) {
      this.offlineTracks = this.offlineTracks.map((track) =>
        matches(track) ? updated : track,
      );
    }
  }

  #enqueueTrackPatch<T>(action: () => Promise<T>): Promise<T> {
    const next = this.#trackPatchQueue.then(action);
    this.#trackPatchQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  #enqueueSongRename<T>(action: () => Promise<T>): Promise<T> {
    const next = this.#songRenameQueue.then(action);
    this.#songRenameQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async #syncLibraryState(
    preferredSongId: string | null | undefined,
  ): Promise<void> {
    const token = ++this.#selectionToken;
    const [songs, offlineTracks] = await Promise.all([
      this.#api.listSongs(),
      this.#api.listOfflineTracks(),
    ]);
    if (token !== this.#selectionToken) {
      return;
    }

    const preferredId =
      preferredSongId === undefined ? this.activeSongId : preferredSongId;
    const nextSong =
      songs.find((song) => song.id === preferredId) ?? songs[0] ?? null;

    const details = await this.#fetchSongDetails(nextSong, token);
    if (!details) {
      return;
    }

    this.songs = songs;
    this.offlineTracks = offlineTracks;
    this.activeSongId = nextSong?.id ?? null;
    this.tracks = details.tracks;
    this.checkpoints = details.checkpoints;
  }

  async refresh(preferredSongId?: string | null): Promise<void> {
    await this.#withLoading(() =>
      this.#run(() => this.#syncLibraryState(preferredSongId)),
    );
  }

  async selectSong(songId: string | null): Promise<void> {
    await this.#withLoading(() =>
      this.#run(async () => {
        const token = ++this.#selectionToken;
        if (songId === null) {
          this.activeSongId = null;
          this.tracks = [];
          this.checkpoints = [];
          return;
        }

        const song = this.songs.find((candidate) => candidate.id === songId);
        if (!song) {
          throw {
            code: 'not_found',
            message: `song not found: ${songId}`,
          } satisfies AppError;
        }

        const details = await this.#fetchSongDetails(song, token);
        if (!details) {
          return;
        }

        this.activeSongId = song.id;
        this.tracks = details.tracks;
        this.checkpoints = details.checkpoints;
      }),
    );
  }

  async selectTrack(trackId: string): Promise<Song> {
    return this.#run(async () => {
      if (!this.activeSongId) {
        throw {
          code: 'invalid_input',
          message: 'No active song selected',
        } satisfies AppError;
      }

      const token = ++this.#selectionToken;
      const updatedSong = await this.#api.setActiveTrack(
        this.activeSongId,
        trackId,
      );
      this.#patchSong(updatedSong.id, (song) => ({
        ...song,
        active_track_id: updatedSong.active_track_id,
        updated_at: updatedSong.updated_at,
      }));

      if (token !== this.#selectionToken) {
        return updatedSong;
      }

      const checkpoints = await this.#api.listCheckpoints(trackId);
      if (token !== this.#selectionToken) {
        return updatedSong;
      }

      this.checkpoints = checkpoints;
      return updatedSong;
    });
  }

  async importSong(
    params: Parameters<LibraryApi['importTrackAsSong']>[0],
  ): Promise<[Song, Track]> {
    return this.#run(async () => {
      const [song, track] = await this.#api.importTrackAsSong(params);
      await this.#syncLibraryState(song.id);
      return [song, track];
    });
  }

  async addVersion(
    params: Parameters<LibraryApi['addVersion']>[0],
  ): Promise<Track> {
    return this.#run(async () => {
      const track = await this.#api.addVersion(params);
      await this.#syncLibraryState(this.activeSongId);
      return track;
    });
  }

  renameSong(songId: string, newTitle: string): Promise<Song> {
    return this.#enqueueSongRename(() =>
      this.#run(async () => {
        const updated = await this.#api.renameSong(songId, newTitle);
        this.#patchSong(updated.id, (song) => ({
          ...song,
          title: updated.title,
          updated_at: updated.updated_at,
        }));
        return updated;
      }),
    );
  }

  renameTrack(trackId: string, newLabel: string): Promise<Track> {
    return this.#enqueueTrackPatch(() =>
      this.#run(async () => {
        const updated = await this.#api.renameTrack(trackId, newLabel);
        this.#replaceTrack(updated);
        return updated;
      }),
    );
  }

  setTrackDefaultBpm(
    trackId: string,
    defaultBpm: number | null,
  ): Promise<Track> {
    return this.#enqueueTrackPatch(() =>
      this.#run(async () => {
        const updated = await this.#api.setTrackDefaultBpm(trackId, defaultBpm);
        this.#replaceTrack(updated);
        return updated;
      }),
    );
  }

  async moveTrack(
    params: Parameters<LibraryApi['moveTrack']>[0],
  ): Promise<Track> {
    return this.#run(async () => {
      const moved = await this.#api.moveTrack(params);
      await this.#syncLibraryState(this.activeSongId);
      return moved;
    });
  }

  async deleteTrack(trackId: string, confirmEmptySong = false): Promise<Song> {
    return this.#run(async () => {
      const song = await this.#api.deleteTrack(trackId, confirmEmptySong);
      await this.#syncLibraryState(this.activeSongId);
      return song;
    });
  }

  async deleteSong(songId: string): Promise<void> {
    return this.#run(async () => {
      await this.#api.deleteSong(songId);
      const nextPreferred =
        this.activeSongId === songId ? null : this.activeSongId;
      await this.#syncLibraryState(nextPreferred);
    });
  }
}

export function createLibraryStore(client?: LibraryApi): LibraryStore {
  return new LibraryStore(client);
}
