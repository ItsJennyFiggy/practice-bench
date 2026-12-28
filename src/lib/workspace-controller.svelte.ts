import { untrack } from 'svelte';
import * as defaultApi from './api';
import type {
  Checkpoint,
  LibraryImportSummary,
  LoopSettings,
  SiblingRelinkCandidate,
  Song,
  SpeedRampConfig,
  Track,
} from './api';
import type { CheckpointPatch } from './components/CheckpointsPanel.svelte';
import type { PendingConfirmation } from './components/ConfirmDialog.svelte';
import { planAudioDrop, type DropTarget } from './drop-routing';
import { DEFAULT_CHECKPOINT_NAME } from './format';
import type { PreviewSession } from './preview-session.svelte';
import type { LibraryStore } from './stores/library.svelte';
import type { TransportStore } from './stores/transport.svelte';

export type WorkspaceApi = Pick<
  typeof defaultApi,
  | 'listTracks'
  | 'setActiveTrack'
  | 'pickAudioFiles'
  | 'pickJsonSavePath'
  | 'pickJsonOpenPath'
  | 'discoverSiblingRelinks'
  | 'toAppError'
>;

export interface SiblingRelinkBatch {
  folder: string;
  matches: SiblingRelinkCandidate[];
}

export interface WorkspaceControllerOptions {
  api?: WorkspaceApi;
  library: LibraryStore;
  transport: TransportStore;
  preview: PreviewSession | null;
  getDisplayPositionMs: () => number;
  setSelectedCheckpointId: (id: string | null) => void;
  onBeforeSongChange: () => void;
  clearAllErrors: () => void;
  recordUnexpectedError: (error: unknown) => void;
}

/**
 * Reactive Svelte 5 controller coordinating library songs/tracks, multi-song
 * track listings, audio import and drag-and-drop, offline relinking,
 * destructive-action confirmations, checkpoint CRUD, and library backups.
 */
export class WorkspaceController {
  readonly #api: WorkspaceApi;
  readonly #library: LibraryStore;
  readonly #transport: TransportStore;
  readonly #preview: PreviewSession | null;
  readonly #getDisplayPositionMs: () => number;
  readonly #setSelectedCheckpointId: (id: string | null) => void;
  readonly #onBeforeSongChange: () => void;
  readonly #clearAllErrors: () => void;
  readonly #recordUnexpectedError: (error: unknown) => void;

  #tracksSyncSeq = 0;
  #trackSelectSeq = 0;
  #recentSongTimer: ReturnType<typeof setTimeout> | null = null;
  #disposed = false;
  #stopEffects: (() => void) | null = null;

  liveTracksBySongId = $state<Record<string, Track[]>>({});
  siblingRelinks = $state<SiblingRelinkBatch | null>(null);
  confirmation = $state<PendingConfirmation | null>(null);
  recentlyUpdatedSongId = $state<string | null>(null);

  songs = $derived.by((): Song[] =>
    this.#preview ? this.#preview.songs : [...this.#library.songs],
  );

  tracksBySongId = $derived.by((): Record<string, Track[]> =>
    this.#preview ? this.#preview.tracksBySongId : this.liveTracksBySongId,
  );

  offlineTrackIds = $derived.by((): ReadonlySet<string> =>
    this.#preview
      ? this.#preview.offlineTrackIds
      : this.#library.offlineTrackIds,
  );

  activeSong = $derived.by((): Song | null =>
    this.#preview ? this.#preview.activeSong : this.#library.activeSong,
  );

  activeTracks = $derived.by((): Track[] =>
    this.#preview ? this.#preview.activeTracks : [...this.#library.tracks],
  );

  activeTrack = $derived.by((): Track | null =>
    this.#preview ? this.#preview.activeTrack : this.#library.activeTrack,
  );

  checkpoints = $derived.by((): Checkpoint[] =>
    this.#preview ? this.#preview.checkpoints : [...this.#library.checkpoints],
  );

  onlineSiblingTrack = $derived.by((): Track | null => {
    const active = this.activeTrack;
    if (!active) {
      return null;
    }
    return (
      this.activeTracks.find(
        (candidate) =>
          candidate.id !== active.id && !this.offlineTrackIds.has(candidate.id),
      ) ?? null
    );
  });

  constructor(options: WorkspaceControllerOptions) {
    this.#api = options.api ?? defaultApi;
    this.#library = options.library;
    this.#transport = options.transport;
    this.#preview = options.preview;
    this.#getDisplayPositionMs = options.getDisplayPositionMs;
    this.#setSelectedCheckpointId = options.setSelectedCheckpointId;
    this.#onBeforeSongChange = options.onBeforeSongChange;
    this.#clearAllErrors = options.clearAllErrors;
    this.#recordUnexpectedError = options.recordUnexpectedError;
  }

  start(): () => void {
    if (this.#stopEffects) {
      return () => this.dispose();
    }
    this.#disposed = false;
    this.#stopEffects = $effect.root(() => {
      $effect(() => {
        if (this.#preview) {
          return;
        }
        const songId = this.#library.activeSongId;
        const currentTracks = this.#library.tracks;
        if (songId) {
          const existing = untrack(() => this.liveTracksBySongId);
          this.liveTracksBySongId = {
            ...existing,
            [songId]: [...currentTracks],
          };
        }
      });
    });
    return () => this.dispose();
  }

  #clearRecentSongTimer(): void {
    if (this.#recentSongTimer !== null) {
      clearTimeout(this.#recentSongTimer);
      this.#recentSongTimer = null;
    }
  }

  #flashUpdatedSong(songId: string): void {
    this.#clearRecentSongTimer();
    this.recentlyUpdatedSongId = songId;
    this.#recentSongTimer = setTimeout(() => {
      this.#recentSongTimer = null;
      if (!this.#disposed && this.recentlyUpdatedSongId === songId) {
        this.recentlyUpdatedSongId = null;
      }
    }, 1800);
  }

  dispose(): void {
    this.#disposed = true;
    this.#tracksSyncSeq += 1;
    this.#trackSelectSeq += 1;
    this.#clearRecentSongTimer();
    this.recentlyUpdatedSongId = null;
    if (this.#stopEffects) {
      this.#stopEffects();
      this.#stopEffects = null;
    }
  }

  async syncAllSongTracks(): Promise<void> {
    if (this.#preview || this.#disposed) {
      return;
    }
    const seq = ++this.#tracksSyncSeq;
    const currentSongs = this.#library.songs;
    const existing = this.liveTracksBySongId;
    const nextMap: Record<string, Track[]> = {};
    if (this.#library.activeSongId) {
      nextMap[this.#library.activeSongId] = [...this.#library.tracks];
    }
    await Promise.all(
      currentSongs.map(async (song) => {
        if (song.id === this.#library.activeSongId) {
          return;
        }
        try {
          const tracks = await this.#api.listTracks(song.id);
          nextMap[song.id] = tracks;
        } catch {
          if (existing[song.id]) {
            nextMap[song.id] = existing[song.id];
          }
        }
      }),
    );
    if (!this.#disposed && seq === this.#tracksSyncSeq) {
      const latestMap = this.liveTracksBySongId;
      for (const [songId, fetchedTracks] of Object.entries(nextMap)) {
        const currentList = latestMap[songId];
        if (!currentList) {
          continue;
        }
        const currentById = new Map(
          currentList.map((track) => [track.id, track]),
        );
        nextMap[songId] = fetchedTracks.map((track) => {
          const current = currentById.get(track.id);
          return current && current.updated_at > track.updated_at
            ? current
            : track;
        });
      }
      if (this.#library.activeSongId) {
        nextMap[this.#library.activeSongId] = [...this.#library.tracks];
      }
      this.liveTracksBySongId = nextMap;
    }
  }

  async refreshWorkspace(preferredSongId?: string | null): Promise<void> {
    await this.#library.refresh(preferredSongId);
    await this.syncAllSongTracks();
  }

  async handleFileDrop(paths: string[], target: DropTarget): Promise<void> {
    const plan = planAudioDrop(paths, target);
    if (plan.kind === 'none') {
      return;
    }
    this.#clearAllErrors();
    let addedToOtherSong: string | null = null;
    try {
      if (plan.kind === 'import-songs') {
        for (const path of plan.paths) {
          await this.#library.importSong({ path });
        }
      } else if (plan.kind === 'add-versions') {
        const isNonSelectedSong = plan.songId !== (this.activeSong?.id ?? null);
        for (const path of plan.paths) {
          await this.#library.addVersion({ songId: plan.songId, path });
          if (isNonSelectedSong) {
            addedToOtherSong = plan.songId;
          }
        }
      }
    } catch (error) {
      this.#recordUnexpectedError(error);
    } finally {
      if (
        !this.#preview &&
        !this.#disposed &&
        addedToOtherSong !== null &&
        addedToOtherSong !== (this.activeSong?.id ?? null)
      ) {
        this.#flashUpdatedSong(addedToOtherSong);
      }
      if (this.#preview) {
        return;
      }
      await this.syncAllSongTracks();
      await this.#library.refreshOfflineTracks();
    }
  }

  async handleImportAudioDialog(songId?: string): Promise<void> {
    if (this.#preview) {
      return;
    }
    try {
      const paths = await this.#api.pickAudioFiles({
        multiple: true,
        title: songId ? 'Add audio versions' : 'Import audio files',
      });
      if (paths.length === 0) {
        return;
      }
      const target: DropTarget = songId
        ? { kind: 'song', songId }
        : { kind: 'library' };
      await this.handleFileDrop(paths, target);
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  findTrackById(trackId: string): Track | null {
    for (const songTracks of Object.values(this.tracksBySongId)) {
      const found = songTracks.find((t) => t.id === trackId);
      if (found) {
        return found;
      }
    }
    return null;
  }

  async handleSelectTrack(trackId: string): Promise<void> {
    if (this.#preview) {
      this.#preview.selectTrack(trackId);
      return;
    }
    const seq = ++this.#trackSelectSeq;
    const track = this.findTrackById(trackId);
    if (!track) {
      return;
    }
    this.#clearAllErrors();
    try {
      if (track.song_id === this.#library.activeSongId) {
        await this.#library.selectTrack(track.id);
      } else {
        this.#onBeforeSongChange();
        await this.#api.setActiveTrack(track.song_id, track.id);
        if (this.#disposed || seq !== this.#trackSelectSeq) {
          return;
        }
        await this.#library.refresh(track.song_id);
      }
      if (!this.#disposed && seq === this.#trackSelectSeq) {
        await this.syncAllSongTracks();
      }
    } catch (error) {
      if (!this.#disposed && seq === this.#trackSelectSeq) {
        this.#recordUnexpectedError(error);
      }
    }
  }

  async handleSelectSong(songId: string): Promise<void> {
    if (this.#preview) {
      this.#preview.selectSong(songId);
      return;
    }
    if (songId !== this.#library.activeSongId) {
      this.#onBeforeSongChange();
    }
    const seq = ++this.#trackSelectSeq;
    this.#clearAllErrors();
    try {
      await this.#library.selectSong(songId);
      if (!this.#disposed && seq === this.#trackSelectSeq) {
        await this.syncAllSongTracks();
      }
    } catch (error) {
      if (!this.#disposed && seq === this.#trackSelectSeq) {
        this.#recordUnexpectedError(error);
      }
    }
  }

  async handleRenameSong(id: string, title: string): Promise<void> {
    if (this.#preview) {
      this.#preview.renameSong(id, title);
      return;
    }
    this.#clearAllErrors();
    try {
      await this.#library.renameSong(id, title);
      await this.syncAllSongTracks();
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleRenameTrack(id: string, label: string): Promise<void> {
    if (this.#preview) {
      this.#preview.renameTrack(id, label);
      return;
    }
    this.#clearAllErrors();
    try {
      await this.#library.renameTrack(id, label);
      await this.syncAllSongTracks();
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleMoveTrack(trackId: string, targetSongId: string): Promise<void> {
    if (this.#preview) {
      return;
    }
    this.#clearAllErrors();
    const track = this.findTrackById(trackId);
    const sourceSong = this.songs.find((s) => s.id === track?.song_id) ?? null;
    const targetSong = this.songs.find((s) => s.id === targetSongId) ?? null;
    try {
      await this.#library.moveTrack({
        trackId,
        targetSongId,
        confirmEmptySource: false,
      });
      await this.syncAllSongTracks();
    } catch (error) {
      const appErr = this.#api.toAppError(error);
      if (appErr.code === 'last_track_guard' && track) {
        this.#library.clearError();
        this.confirmation = {
          kind: 'move-last-track',
          track,
          sourceSongTitle: sourceSong?.title ?? 'this song',
          targetSongId,
          targetSongTitle: targetSong?.title ?? 'the target song',
        };
      } else {
        this.#recordUnexpectedError(error);
      }
    }
  }

  async handleDeleteTrack(trackId: string): Promise<void> {
    if (this.#preview) {
      return;
    }
    this.#clearAllErrors();
    const track = this.findTrackById(trackId);
    const song = this.songs.find((s) => s.id === track?.song_id) ?? null;
    try {
      await this.#library.deleteTrack(trackId, false);
      await this.syncAllSongTracks();
    } catch (error) {
      const appErr = this.#api.toAppError(error);
      if (appErr.code === 'last_track_guard' && track) {
        this.#library.clearError();
        this.confirmation = {
          kind: 'delete-last-track',
          track,
          songTitle: song?.title ?? 'this song',
        };
      } else {
        this.#recordUnexpectedError(error);
      }
    }
  }

  async handleDeleteSong(songId: string): Promise<void> {
    if (this.#preview) {
      return;
    }
    if (songId === this.#library.activeSongId) {
      this.#onBeforeSongChange();
    }
    this.#clearAllErrors();
    try {
      await this.#library.deleteSong(songId);
      await this.syncAllSongTracks();
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleChangeTrackBpm(
    trackId: string,
    bpm: number | null,
  ): Promise<void> {
    if (this.#preview) {
      return;
    }
    this.#clearAllErrors();
    try {
      await this.#library.setTrackDefaultBpm(trackId, bpm);
      await this.syncAllSongTracks();
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleSetTrackVolumeOverride(
    trackId: string,
    volumeOverride: number | null,
  ): Promise<Track | null> {
    if (this.#preview) {
      this.#preview.setTrackVolumeOverride(trackId, volumeOverride);
      return this.#preview.activeTrack;
    }
    const updated = await this.#library.setTrackVolumeOverride(
      trackId,
      volumeOverride,
    );
    if (!this.#disposed) {
      const songTracks = this.liveTracksBySongId[updated.song_id];
      if (songTracks?.some((track) => track.id === updated.id)) {
        this.liveTracksBySongId = {
          ...this.liveTracksBySongId,
          [updated.song_id]: songTracks.map((track) =>
            track.id === updated.id ? updated : track,
          ),
        };
      }
    }
    return updated;
  }

  async handleUpdateTrackDsp(params: {
    trackId: string;
    tempoRatio: number | null;
    pitchSemitones: number | null;
    fineTuneCents: number | null;
  }): Promise<Track | null> {
    if (this.#preview) {
      this.#preview.setTrackDsp(params.trackId, {
        tempo_ratio: params.tempoRatio,
        pitch_semitones: params.pitchSemitones,
        fine_tune_cents: params.fineTuneCents,
      });
      return this.#preview.activeTrack;
    }
    const updated = await this.#library.updateTrackDsp(params);
    if (!this.#disposed) {
      const songTracks = this.liveTracksBySongId[updated.song_id];
      if (songTracks?.some((track) => track.id === updated.id)) {
        this.liveTracksBySongId = {
          ...this.liveTracksBySongId,
          [updated.song_id]: songTracks.map((track) =>
            track.id === updated.id ? updated : track,
          ),
        };
      }
    }
    return updated;
  }

  /**
   * Persists a track's complete loop state (bounds plus settings); the
   * `update_track_loop` command overwrites all loop columns, so callers
   * always send the full desired state. Null bounds clear the region and
   * null settings restore contract defaults.
   */
  async handleUpdateTrackLoop(params: {
    trackId: string;
    startMs: number | null;
    endMs: number | null;
    settings: LoopSettings | null;
  }): Promise<Track | null> {
    if (this.#preview) {
      this.#preview.setTrackLoop(
        params.trackId,
        params.startMs,
        params.endMs,
        params.settings,
      );
      return this.#preview.activeTrack;
    }
    const updated = await this.#library.updateTrackLoop(params);
    if (!this.#disposed) {
      const songTracks = this.liveTracksBySongId[updated.song_id];
      if (songTracks?.some((track) => track.id === updated.id)) {
        this.liveTracksBySongId = {
          ...this.liveTracksBySongId,
          [updated.song_id]: songTracks.map((track) =>
            track.id === updated.id ? updated : track,
          ),
        };
      }
    }
    return updated;
  }

  /**
   * Persists a track's Speed Ramp configuration (`null` clears all six
   * `ramp_*` columns to contract defaults).
   */
  async handleUpdateTrackSpeedRamp(
    trackId: string,
    config: SpeedRampConfig | null,
  ): Promise<Track | null> {
    if (this.#preview) {
      this.#preview.setTrackSpeedRamp(trackId, config);
      return this.#preview.activeTrack;
    }
    const updated = await this.#library.updateTrackSpeedRamp(trackId, config);
    if (!this.#disposed) {
      const songTracks = this.liveTracksBySongId[updated.song_id];
      if (songTracks?.some((track) => track.id === updated.id)) {
        this.liveTracksBySongId = {
          ...this.liveTracksBySongId,
          [updated.song_id]: songTracks.map((track) =>
            track.id === updated.id ? updated : track,
          ),
        };
      }
    }
    return updated;
  }

  async handleAddCheckpoint(): Promise<void> {
    if (!this.activeTrack || this.#preview) {
      return;
    }
    this.#clearAllErrors();
    try {
      const created = await this.#library.addCheckpoint({
        trackId: this.activeTrack.id,
        name: DEFAULT_CHECKPOINT_NAME,
        timestampMs: Math.max(0, Math.round(this.#getDisplayPositionMs())),
        bpmOverride: null,
        countInBeats: 4,
        cueDuringPlayback: false,
      });
      this.#setSelectedCheckpointId(created.id);
      await this.#transport.syncMarkers(this.activeTrack.id);
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleUpdateCheckpoint(
    checkpointId: string,
    patch: CheckpointPatch,
  ): Promise<void> {
    if (this.#preview) {
      return;
    }
    this.#clearAllErrors();
    try {
      const updated = await this.#library.updateCheckpoint({
        checkpointId,
        name: patch.name,
        timestampMs: patch.timestampMs,
        bpmOverride: patch.bpmOverride,
        countInBeats: patch.countInBeats,
        cueDuringPlayback: patch.cueDuringPlayback,
      });
      await this.#transport.syncMarkers(updated.track_id);
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleDeleteCheckpoint(checkpointId: string): Promise<void> {
    if (this.#preview) {
      return;
    }
    this.#clearAllErrors();
    const trackId = this.activeTrack?.id ?? null;
    try {
      await this.#library.deleteCheckpoint(checkpointId);
      if (trackId) {
        await this.#transport.syncMarkers(trackId);
      }
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleRetryOffline(): Promise<void> {
    if (this.#preview || !this.activeTrack) {
      return;
    }
    this.#clearAllErrors();
    await this.#library.refreshOfflineTracks();
  }

  async handleRelocateActiveTrack(): Promise<void> {
    if (this.#preview || !this.activeTrack) {
      return;
    }
    this.#clearAllErrors();
    let pickedPath = '';
    try {
      const paths = await this.#api.pickAudioFiles({
        multiple: false,
        title: `Relocate "${this.activeTrack.label}"`,
      });
      const chosen = paths[0];
      if (!chosen) {
        return;
      }
      pickedPath = chosen;
      await this.finishRelink(this.activeTrack, chosen, false);
    } catch (error) {
      const appErr = this.#api.toAppError(error);
      if (appErr.code === 'fingerprint_mismatch' && pickedPath) {
        this.#library.clearError();
        const expected = this.activeTrack.fingerprint;
        this.confirmation = {
          kind: 'relink-mismatch',
          track: this.activeTrack,
          newFilePath: pickedPath,
          expectedFingerprint: expected.slice(0, 12),
          actualFingerprint: appErr.message,
        };
      } else {
        this.#recordUnexpectedError(error);
      }
    }
  }

  async finishRelink(
    track: Track,
    newPath: string,
    allowFingerprintMismatch: boolean,
  ): Promise<void> {
    await this.#library.relinkTrack({
      trackId: track.id,
      newPath,
      allowFingerprintMismatch,
    });
    await this.syncAllSongTracks();
    const sep = Math.max(newPath.lastIndexOf('/'), newPath.lastIndexOf('\\'));
    if (sep > 0) {
      const folder = newPath.slice(0, sep);
      try {
        const matches = await this.#api.discoverSiblingRelinks(
          folder,
          track.id,
        );
        if (!this.#disposed && matches.length > 0) {
          this.siblingRelinks = { folder, matches };
        }
      } catch {
        // Optional sibling scan errors must not hide a completed relink.
      }
    }
  }

  async handleRelinkAllSiblings(): Promise<void> {
    const batch = this.siblingRelinks;
    if (!batch) {
      return;
    }
    this.#clearAllErrors();
    const remaining: SiblingRelinkCandidate[] = [];
    try {
      for (const match of batch.matches) {
        try {
          await this.#library.relinkTrack({
            trackId: match.track_id,
            newPath: match.matched_path,
            allowFingerprintMismatch: false,
          });
        } catch (error) {
          remaining.push(match);
          this.#recordUnexpectedError(error);
        }
      }
      if (!this.#disposed) {
        this.siblingRelinks =
          remaining.length > 0
            ? { folder: batch.folder, matches: remaining }
            : null;
      }
    } finally {
      await Promise.all([
        this.syncAllSongTracks(),
        this.#library.refreshOfflineTracks(),
      ]);
    }
  }

  dismissSiblingRelinks(): void {
    this.siblingRelinks = null;
  }

  cancelConfirmation = (): void => {
    this.confirmation = null;
  };

  async handleConfirmDialogSubmit(
    pending: PendingConfirmation | null = this.confirmation,
  ): Promise<void> {
    this.confirmation = null;
    if (!pending) {
      return;
    }
    this.#clearAllErrors();
    try {
      if (pending.kind === 'delete-last-track') {
        await this.#library.deleteTrack(pending.track.id, true);
        await this.syncAllSongTracks();
      } else if (pending.kind === 'move-last-track') {
        await this.#library.moveTrack({
          trackId: pending.track.id,
          targetSongId: pending.targetSongId,
          confirmEmptySource: true,
        });
        await this.syncAllSongTracks();
      } else if (pending.kind === 'relink-mismatch') {
        await this.finishRelink(pending.track, pending.newFilePath, true);
      }
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  /**
   * Library backup handlers for the settings modal's Library section. The
   * pickers live here (not in the section) so preview mode never touches
   * Tauri dialogs: in preview the handlers return fixture results, which
   * simulates the section's confirmation/summary states with zero IPC. A
   * dismissed picker resolves null — a clean no-op with no error surface.
   * Post-import refreshes mirror the store's own sync plus the track-map
   * refresh every other library mutation performs.
   */
  async handleExportLibrary(): Promise<string | null> {
    if (this.#preview) {
      return 'practice-bench-library.json';
    }
    const path = await this.#api.pickJsonSavePath({ title: 'Export library' });
    if (path === null) {
      return null;
    }
    await this.#library.exportLibrary(path);
    return path.split(/[/\\]/).pop() ?? path;
  }

  async handleImportLibrary(): Promise<LibraryImportSummary | null> {
    if (this.#preview) {
      return { songs_imported: 2, songs_skipped: 1 };
    }
    const path = await this.#api.pickJsonOpenPath({ title: 'Import library' });
    if (path === null) {
      return null;
    }
    const summary = await this.#library.importLibrary(path);
    await this.syncAllSongTracks();
    return summary;
  }
}

export function createWorkspaceController(
  options: WorkspaceControllerOptions,
): WorkspaceController {
  return new WorkspaceController(options);
}
