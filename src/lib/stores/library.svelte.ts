import * as api from '../api';
import type { AppError, Checkpoint, Song, Track } from '../api';

export type LibraryApi = Pick<
  typeof api,
  | 'listSongs'
  | 'listTracks'
  | 'listCheckpoints'
  | 'listOfflineTracks'
  | 'setActiveTrack'
>;

interface SongDetails {
  tracks: Track[];
  checkpoints: Checkpoint[];
}

/**
 * Reactive Svelte 5 store managing library read queries, song/version selection, and offline badges.
 */
export class LibraryStore {
  #api: LibraryApi;
  #selectionToken = 0;
  #latestOpToken = 0;
  #pendingLoads = 0;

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

  #replaceSong(updated: Song): void {
    this.songs = this.songs.map((song) =>
      song.id === updated.id ? updated : song,
    );
  }

  async refresh(preferredSongId?: string | null): Promise<void> {
    await this.#withLoading(() =>
      this.#run(async () => {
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
      }),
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
      this.#replaceSong(updatedSong);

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
}

export function createLibraryStore(client?: LibraryApi): LibraryStore {
  return new LibraryStore(client);
}
