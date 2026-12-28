import * as api from '../api';
import type {
  AppError,
  Checkpoint,
  LibraryImportSummary,
  SiblingRelinkCandidate,
  Song,
  Track,
} from '../api';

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
  | 'setTrackVolumeOverride'
  | 'updateTrackDsp'
  | 'updateTrackLoop'
  | 'updateTrackSpeedRamp'
  | 'setActiveTrack'
  | 'moveTrack'
  | 'deleteTrack'
  | 'deleteSong'
  | 'addCheckpoint'
  | 'updateCheckpoint'
  | 'deleteCheckpoint'
  | 'relinkTrack'
  | 'discoverSiblingRelinks'
  | 'exportLibraryToFile'
  | 'importLibraryFromFile'
>;

interface SongDetails {
  tracks: Track[];
  checkpoints: Checkpoint[];
}

type QueueLane = 'songRename' | 'trackPatch' | 'checkpoint';

/**
 * Reactive Svelte 5 store managing library queries, selection, offline relinking, mutations, and backups.
 */
export class LibraryStore {
  #api: LibraryApi;
  #selectionToken = 0;
  #offlineToken = 0;
  #latestOpToken = 0;
  #pendingLoads = 0;
  #queues: Record<QueueLane, Promise<void>> = {
    songRename: Promise.resolve(),
    trackPatch: Promise.resolve(),
    checkpoint: Promise.resolve(),
  };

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

  #enqueue<T>(lane: QueueLane, action: () => Promise<T>): Promise<T> {
    const next = this.#queues[lane].then(action);
    this.#queues[lane] = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async #reloadActiveCheckpoints(
    trackId: string | null,
    token: number,
  ): Promise<void> {
    if (
      !trackId ||
      token !== this.#selectionToken ||
      trackId !== this.activeTrack?.id
    ) {
      return;
    }
    const checkpoints = await this.#api.listCheckpoints(trackId);
    if (token !== this.#selectionToken || trackId !== this.activeTrack?.id) {
      return;
    }
    this.checkpoints = checkpoints;
  }

  async #syncLibraryState(
    preferredSongId: string | null | undefined,
  ): Promise<void> {
    const token = ++this.#selectionToken;
    const offlineToken = ++this.#offlineToken;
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
    if (offlineToken === this.#offlineToken) {
      this.offlineTracks = offlineTracks;
    }
    this.activeSongId = nextSong?.id ?? null;
    this.tracks = details.tracks;
    this.checkpoints = details.checkpoints;
  }

  async refreshOfflineTracks(): Promise<void> {
    const offlineToken = ++this.#offlineToken;
    try {
      const offlineTracks = await this.#api.listOfflineTracks();
      if (offlineToken === this.#offlineToken) {
        this.offlineTracks = offlineTracks;
      }
    } catch {
      // Ignore outside Tauri runtime.
    }
  }

  markTrackOffline(track: Track): void {
    this.#offlineToken += 1;
    if (!this.offlineTracks.some((candidate) => candidate.id === track.id)) {
      this.offlineTracks = [...this.offlineTracks, track];
    }
  }

  markTrackOnline(trackId: string): void {
    this.#offlineToken += 1;
    if (this.offlineTracks.some((candidate) => candidate.id === trackId)) {
      this.offlineTracks = this.offlineTracks.filter(
        (candidate) => candidate.id !== trackId,
      );
    }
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
      if (params.songId === this.activeSongId) {
        await this.#syncLibraryState(this.activeSongId);
      } else {
        this.#patchSong(params.songId, (song) =>
          song.active_track_id === null
            ? { ...song, active_track_id: track.id }
            : song,
        );
      }
      return track;
    });
  }

  renameSong(songId: string, newTitle: string): Promise<Song> {
    return this.#enqueue('songRename', () =>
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
    return this.#enqueue('trackPatch', () =>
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
    return this.#enqueue('trackPatch', () =>
      this.#run(async () => {
        const updated = await this.#api.setTrackDefaultBpm(trackId, defaultBpm);
        this.#replaceTrack(updated);
        return updated;
      }),
    );
  }

  setTrackVolumeOverride(
    trackId: string,
    volumeOverride: number | null,
  ): Promise<Track> {
    return this.#enqueue('trackPatch', () =>
      this.#run(async () => {
        const updated = await this.#api.setTrackVolumeOverride(
          trackId,
          volumeOverride,
        );
        this.#replaceTrack(updated);
        return updated;
      }),
    );
  }

  updateTrackDsp(
    params: Parameters<LibraryApi['updateTrackDsp']>[0],
  ): Promise<Track> {
    return this.#enqueue('trackPatch', () =>
      this.#run(async () => {
        const updated = await this.#api.updateTrackDsp(params);
        this.#replaceTrack(updated);
        return updated;
      }),
    );
  }

  updateTrackLoop(
    params: Parameters<LibraryApi['updateTrackLoop']>[0],
  ): Promise<Track> {
    return this.#enqueue('trackPatch', () =>
      this.#run(async () => {
        const updated = await this.#api.updateTrackLoop(params);
        this.#replaceTrack(updated);
        return updated;
      }),
    );
  }

  updateTrackSpeedRamp(
    trackId: string,
    config: Parameters<LibraryApi['updateTrackSpeedRamp']>[1],
  ): Promise<Track> {
    return this.#enqueue('trackPatch', () =>
      this.#run(async () => {
        const updated = await this.#api.updateTrackSpeedRamp(trackId, config);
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

  async deleteTrack(
    trackId: string,
    confirmEmptySong = false,
  ): Promise<Song | null> {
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

  addCheckpoint(
    params: Parameters<LibraryApi['addCheckpoint']>[0],
  ): Promise<Checkpoint> {
    return this.#enqueue('checkpoint', () =>
      this.#run(async () => {
        const token = this.#selectionToken;
        const created = await this.#api.addCheckpoint(params);
        await this.#reloadActiveCheckpoints(params.trackId, token);
        return created;
      }),
    );
  }

  updateCheckpoint(
    params: Parameters<LibraryApi['updateCheckpoint']>[0],
  ): Promise<Checkpoint> {
    return this.#enqueue('checkpoint', () =>
      this.#run(async () => {
        const token = this.#selectionToken;
        const updated = await this.#api.updateCheckpoint(params);
        await this.#reloadActiveCheckpoints(updated.track_id, token);
        return updated;
      }),
    );
  }

  deleteCheckpoint(checkpointId: string): Promise<void> {
    return this.#enqueue('checkpoint', () =>
      this.#run(async () => {
        const token = this.#selectionToken;
        const trackId = this.activeTrack?.id ?? null;
        await this.#api.deleteCheckpoint(checkpointId);
        await this.#reloadActiveCheckpoints(trackId, token);
      }),
    );
  }

  relinkTrack(
    params: Parameters<LibraryApi['relinkTrack']>[0],
  ): Promise<Track> {
    return this.#enqueue('trackPatch', () =>
      this.#run(async () => {
        const updated = await this.#api.relinkTrack(params);
        this.#replaceTrack(updated);
        const offlineToken = ++this.#offlineToken;
        const offlineTracks = await this.#api.listOfflineTracks();
        if (offlineToken === this.#offlineToken) {
          this.offlineTracks = offlineTracks;
        }
        return updated;
      }),
    );
  }

  discoverSiblingRelinks(
    folder: string,
    excludeTrackId?: string | null,
  ): Promise<SiblingRelinkCandidate[]> {
    return this.#run(() =>
      this.#api.discoverSiblingRelinks(folder, excludeTrackId),
    );
  }

  exportLibrary(path: string): Promise<void> {
    return this.#run(() => this.#api.exportLibraryToFile(path));
  }

  importLibrary(path: string): Promise<LibraryImportSummary> {
    return this.#run(async () => {
      const summary = await this.#api.importLibraryFromFile(path);
      await this.#syncLibraryState(this.activeSongId);
      return summary;
    });
  }
}

export function createLibraryStore(client?: LibraryApi): LibraryStore {
  return new LibraryStore(client);
}
