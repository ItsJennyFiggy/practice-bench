import { untrack } from 'svelte';
import * as api from './api';
import type { Checkpoint, Track, WaveformOverview } from './api';
import type { PreviewSession } from './preview-session.svelte';
import type { TransportStore } from './stores/transport.svelte';
import { advanceInterpolatedPosition } from './waveform-math';

export interface PlaybackControllerOptions {
  transport: TransportStore;
  preview: PreviewSession | null;
  getActiveTrack: () => Track | null;
  getCheckpoints: () => readonly Checkpoint[];
  isTrackOffline: (trackId: string) => boolean;
  markTrackOffline: (track: Track) => void;
  markTrackOnline: (trackId: string) => void;
  clearActionError: () => void;
  setActionError: (message: string) => void;
  recordUnexpectedError: (error: unknown) => void;
}

/**
 * Reactive Svelte 5 controller coordinating active track audio loading,
 * checkpoint selection, 60fps playhead interpolation with 200ms snapshot
 * polling, and transport actions (seek, play/pause, checkpoint navigation).
 */
export class PlaybackController {
  readonly #transport: TransportStore;
  readonly #preview: PreviewSession | null;
  readonly #getActiveTrack: () => Track | null;
  readonly #getCheckpoints: () => readonly Checkpoint[];
  readonly #isTrackOffline: (trackId: string) => boolean;
  readonly #markTrackOffline: (track: Track) => void;
  readonly #markTrackOnline: (trackId: string) => void;
  readonly #clearActionError: () => void;
  readonly #setActionError: (message: string) => void;
  readonly #recordUnexpectedError: (error: unknown) => void;

  #audioLoadSeq = 0;
  #transportActionSeq = 0;
  #nonSeekActionSeq = 0;
  #seekSeq = 0;
  #seekInFlight = false;
  #pendingSeekMs: number | null = null;
  #seekDrainPromise: Promise<void> | null = null;
  #lastLoadedAudioKey: string | null = null;
  #rafId: number | null = null;
  #lastFrameAt = 0;
  #lastPollAt = 0;
  #disposed = false;
  #stopEffects: (() => void) | null = null;

  displayPositionMs = $state<number>(0);
  liveSelectedCheckpointId = $state<string | null>(null);

  selectedCheckpointId = $derived.by((): string | null =>
    this.#preview
      ? this.#preview.selectedCheckpointId
      : this.liveSelectedCheckpointId,
  );

  isActiveTrackOffline = $derived.by((): boolean => {
    if (this.#preview) {
      return this.#preview.isActiveTrackOffline;
    }
    const track = this.#getActiveTrack();
    return track !== null && this.#isTrackOffline(track.id);
  });

  isTrackReady = $derived.by((): boolean => {
    if (this.#preview) {
      return this.#preview.isTrackReady;
    }
    const track = this.#getActiveTrack();
    return (
      track !== null &&
      !this.isActiveTrackOffline &&
      !this.#transport.loading &&
      this.#transport.trackId === track.id
    );
  });

  waveform = $derived.by((): WaveformOverview | null =>
    this.#preview
      ? this.#preview.waveform
      : this.isTrackReady
        ? this.#transport.waveform
        : null,
  );

  isPlaying = $derived.by((): boolean =>
    this.#preview ? this.#preview.isPlaying : this.#transport.isPlaying,
  );

  positionMs = $derived.by((): number =>
    this.#preview ? this.#preview.positionMs : this.displayPositionMs,
  );

  durationMs = $derived.by((): number =>
    this.#preview
      ? this.#preview.durationMs
      : !this.isTrackReady
        ? 0
        : this.#transport.durationMs > 0
          ? this.#transport.durationMs
          : (this.#transport.waveform?.duration_ms ?? 0),
  );

  constructor(options: PlaybackControllerOptions) {
    this.#transport = options.transport;
    this.#preview = options.preview;
    this.#getActiveTrack = options.getActiveTrack;
    this.#getCheckpoints = options.getCheckpoints;
    this.#isTrackOffline = options.isTrackOffline;
    this.#markTrackOffline = options.markTrackOffline;
    this.#markTrackOnline = options.markTrackOnline;
    this.#clearActionError = options.clearActionError;
    this.#setActionError = options.setActionError;
    this.#recordUnexpectedError = options.recordUnexpectedError;
  }

  setSelectedCheckpointId(id: string | null): void {
    this.liveSelectedCheckpointId = id;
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
        const matchingTrack = this.#getActiveTrack();
        const offline = this.isActiveTrackOffline;
        const nextKey = matchingTrack
          ? `${matchingTrack.id}:${matchingTrack.file_path}:${offline}`
          : null;
        if (nextKey === this.#lastLoadedAudioKey) {
          return;
        }
        this.#lastLoadedAudioKey = nextKey;
        untrack(() => {
          void this.syncActiveTrackAudio(matchingTrack);
        });
      });

      $effect(() => {
        if (this.#preview) {
          return;
        }
        const checkpoints = this.#getCheckpoints();
        const currentSelected = untrack(() => this.liveSelectedCheckpointId);
        if (
          checkpoints.length > 0 &&
          !checkpoints.some((cp) => cp.id === currentSelected)
        ) {
          this.liveSelectedCheckpointId = checkpoints[0].id;
        } else if (checkpoints.length === 0 && currentSelected !== null) {
          this.liveSelectedCheckpointId = null;
        }
      });

      $effect(() => {
        if (this.#preview || !this.isTrackReady) {
          return;
        }
        const snapshotPosition = this.#transport.positionMs;
        if (
          !this.isPlaying &&
          !this.#seekInFlight &&
          this.#pendingSeekMs === null
        ) {
          this.displayPositionMs = snapshotPosition;
        }
      });

      $effect(() => {
        if (this.#preview || !this.isPlaying || !this.isTrackReady) {
          if (this.#rafId !== null) {
            cancelAnimationFrame(this.#rafId);
            this.#rafId = null;
          }
          return;
        }
        this.#lastFrameAt = performance.now();
        this.#lastPollAt = this.#lastFrameAt;
        let cancelled = false;

        const step = (now: number) => {
          if (cancelled || this.#disposed) {
            return;
          }
          const deltaMs = now - this.#lastFrameAt;
          this.#lastFrameAt = now;
          this.displayPositionMs = advanceInterpolatedPosition(
            this.displayPositionMs,
            deltaMs,
            this.isPlaying,
            this.durationMs,
            this.#transport.tempoRatio,
          );
          if (now - this.#lastPollAt >= 200) {
            this.#lastPollAt = now;
            const seekSeqAtIssue = this.#seekSeq;
            const pollIssuedDuringSeek =
              this.#seekInFlight || this.#pendingSeekMs !== null;
            void this.#transport
              .syncSnapshot()
              .then((snapshot) => {
                if (
                  !cancelled &&
                  !this.#disposed &&
                  snapshot &&
                  !pollIssuedDuringSeek &&
                  seekSeqAtIssue === this.#seekSeq &&
                  !this.#seekInFlight &&
                  this.#pendingSeekMs === null
                ) {
                  this.displayPositionMs = snapshot.position_ms;
                }
              })
              .catch(() => {});
          }
          this.#rafId = requestAnimationFrame(step);
        };
        this.#rafId = requestAnimationFrame(step);
        return () => {
          cancelled = true;
          if (this.#rafId !== null) {
            cancelAnimationFrame(this.#rafId);
            this.#rafId = null;
          }
        };
      });
    });

    return () => this.dispose();
  }

  #invalidatePendingSeek(): void {
    this.#nonSeekActionSeq += 1;
    this.#pendingSeekMs = null;
  }

  dispose(): void {
    this.#disposed = true;
    this.#audioLoadSeq += 1;
    this.#transportActionSeq += 1;
    this.#invalidatePendingSeek();
    if (this.#rafId !== null) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = null;
    }
    if (this.#stopEffects) {
      this.#stopEffects();
      this.#stopEffects = null;
    }
  }

  async syncActiveTrackAudio(track: Track | null): Promise<void> {
    if (this.#preview || this.#disposed) {
      return;
    }
    const seq = ++this.#audioLoadSeq;
    this.#transportActionSeq += 1;
    this.#invalidatePendingSeek();
    if (!track) {
      await this.#transport.unloadTrack().catch(() => {});
      if (!this.#disposed && seq === this.#audioLoadSeq) {
        this.displayPositionMs = 0;
        this.liveSelectedCheckpointId = null;
      }
      return;
    }

    if (this.#isTrackOffline(track.id)) {
      await this.#transport.unloadTrack().catch(() => {});
      if (!this.#disposed && seq === this.#audioLoadSeq) {
        this.displayPositionMs = 0;
      }
      return;
    }

    try {
      await this.#transport.loadTrack(track.id);
      if (!this.#disposed && seq === this.#audioLoadSeq) {
        this.displayPositionMs = this.#transport.positionMs;
        this.#clearActionError();
        if (this.#isTrackOffline(track.id)) {
          this.#markTrackOnline(track.id);
        }
      }
    } catch (error) {
      if (!this.#disposed && seq === this.#audioLoadSeq) {
        const appErr = api.toAppError(error);
        if (appErr.code === 'io' || appErr.code === 'not_found') {
          this.#transport.clearError();
          this.#markTrackOffline(track);
          await this.#transport.unloadTrack().catch(() => {});
          if (!this.#disposed && seq === this.#audioLoadSeq) {
            this.displayPositionMs = 0;
          }
        } else {
          await this.#transport.unloadTrack().catch(() => {});
          if (!this.#disposed && seq === this.#audioLoadSeq) {
            this.displayPositionMs = 0;
            this.#setActionError(appErr.message);
          }
        }
      }
    }
  }

  async handleSelectCheckpoint(cp: Checkpoint): Promise<void> {
    if (this.#preview) {
      this.#preview.selectCheckpoint(cp);
      return;
    }
    this.liveSelectedCheckpointId = cp.id;
    if (!this.isTrackReady) {
      return;
    }
    const seq = ++this.#transportActionSeq;
    this.#invalidatePendingSeek();
    try {
      const snap = await this.#transport.jumpToCheckpoint(cp.id);
      if (!this.#disposed && snap && seq === this.#transportActionSeq) {
        this.displayPositionMs = snap.position_ms;
      }
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleTransportNav(kind: 'prev' | 'restart' | 'next'): Promise<void> {
    if (!this.isTrackReady || this.#getCheckpoints().length === 0) {
      return;
    }
    if (this.#preview) {
      this.#preview.transportNav(kind);
      return;
    }
    const seq = ++this.#transportActionSeq;
    this.#invalidatePendingSeek();
    try {
      const snap =
        kind === 'prev'
          ? await this.#transport.previousCheckpoint()
          : kind === 'next'
            ? await this.#transport.nextCheckpoint()
            : await this.#transport.restartCheckpoint();
      if (!this.#disposed && snap && seq === this.#transportActionSeq) {
        this.displayPositionMs = snap.position_ms;
      }
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  async handleTogglePlayPause(): Promise<void> {
    if (!this.isTrackReady) {
      return;
    }
    if (this.#preview) {
      this.#preview.togglePlayPause();
      return;
    }
    const seq = ++this.#transportActionSeq;
    this.#invalidatePendingSeek();
    try {
      const snap = await this.#transport.togglePlayPause();
      if (!this.#disposed && snap && seq === this.#transportActionSeq) {
        this.displayPositionMs = snap.position_ms;
      }
    } catch (error) {
      this.#recordUnexpectedError(error);
    }
  }

  /**
   * Updates the playhead optimistically and drains seeks single-flight, returning
   * a promise that resolves once the coalesced drain finishes.
   */
  handleSeek(targetMs: number): Promise<void> {
    if (!this.isTrackReady) {
      return Promise.resolve();
    }
    if (this.#preview) {
      this.#preview.seek(targetMs);
      return Promise.resolve();
    }
    this.#transportActionSeq += 1;
    this.#seekSeq += 1;
    const roundedMs = Number.isFinite(targetMs) ? Math.round(targetMs) : 0;
    const clampedMs = Math.max(
      0,
      Math.min(
        this.durationMs > 0 ? Math.round(this.durationMs) : roundedMs,
        roundedMs,
      ),
    );
    this.displayPositionMs = clampedMs;
    this.#lastFrameAt = performance.now();
    this.#pendingSeekMs = clampedMs;
    if (this.#seekDrainPromise) {
      return this.#seekDrainPromise;
    }

    this.#seekInFlight = true;
    const drain = (async () => {
      try {
        while (this.#pendingSeekMs !== null && !this.#disposed) {
          const nextMs = this.#pendingSeekMs;
          const iterNonSeekSeq = this.#nonSeekActionSeq;
          const iterSeekSeq = this.#seekSeq;
          this.#pendingSeekMs = null;
          try {
            const snap = await this.#transport.seekMs(nextMs);
            if (
              !this.#disposed &&
              this.#nonSeekActionSeq === iterNonSeekSeq &&
              this.#seekSeq === iterSeekSeq &&
              this.#pendingSeekMs === null
            ) {
              this.displayPositionMs = snap.position_ms;
              this.#lastFrameAt = performance.now();
            }
          } catch (error) {
            if (this.#nonSeekActionSeq === iterNonSeekSeq) {
              this.#pendingSeekMs = null;
              if (!this.#disposed) {
                this.displayPositionMs = this.#transport.positionMs;
                this.#recordUnexpectedError(error);
              }
            }
          }
        }
      } finally {
        this.#seekInFlight = false;
        this.#seekDrainPromise = null;
      }
    })();
    this.#seekDrainPromise = drain;
    return drain;
  }
}

export function createPlaybackController(
  options: PlaybackControllerOptions,
): PlaybackController {
  return new PlaybackController(options);
}
