import * as api from '../api';
import type {
  AppError,
  LoadedTrackAudio,
  LoopBounds,
  LoopSettings,
  PlaybackDspParams,
  ScheduledClick,
  SpeedRampConfig,
  SpeedRampSnapshot,
  TransportSnapshot,
  WaveformOverview,
} from '../api';
import {
  clampPlaybackDsp,
  DEFAULT_FINE_TUNE_CENTS,
  DEFAULT_PITCH_SEMITONES,
  DEFAULT_TEMPO_RATIO,
} from '../playback-dsp';
import {
  clampLoopSettings,
  clampSpeedRampConfig,
  DEFAULT_LOOP_SETTINGS,
  DEFAULT_SPEED_RAMP_SNAPSHOT,
} from '../loop-contract';

export const DEFAULT_WAVEFORM_BUCKETS = 1024;

export type TransportApi = Pick<
  typeof api,
  | 'loadTrackAudio'
  | 'unloadTrackAudio'
  | 'syncActiveTrackMarkers'
  | 'setPlaying'
  | 'seekMs'
  | 'jumpToCheckpoint'
  | 'restartCheckpoint'
  | 'previousCheckpoint'
  | 'nextCheckpoint'
  | 'getTransportSnapshot'
  | 'setPlaybackDsp'
  | 'setLoopBounds'
  | 'clearLoopBounds'
  | 'setLoopConfig'
  | 'setSpeedRamp'
>;

/**
 * Reactive Svelte 5 store coordinating decoded audio transport, waveform overview, and count-in pre-roll.
 */
export class TransportStore {
  #api: TransportApi;
  #transportToken = 0;
  #loadToken = 0;
  #pollToken = 0;
  #latestOpToken = 0;
  #pendingLoads = 0;
  #dspQueue: Promise<void> = Promise.resolve();

  trackId = $state<string | null>(null);
  isPlaying = $state(false);
  positionMs = $state(0);
  durationMs = $state(0);
  tempoRatio = $state(DEFAULT_TEMPO_RATIO);
  pitchSemitones = $state(DEFAULT_PITCH_SEMITONES);
  fineTuneCents = $state(DEFAULT_FINE_TUNE_CENTS);
  loopBounds = $state.raw<LoopBounds | null>(null);
  loopEnabled = $state(false);
  loopSettings = $state.raw<LoopSettings>({ ...DEFAULT_LOOP_SETTINGS });
  speedRamp = $state.raw<SpeedRampSnapshot>({
    ...DEFAULT_SPEED_RAMP_SNAPSHOT,
  });
  activeCountIn = $state.raw<readonly ScheduledClick[]>([]);
  waveform = $state.raw<WaveformOverview | null>(null);
  loading = $state(false);
  error = $state<AppError | null>(null);

  hasTrack = $derived(this.trackId !== null);
  isInPreRoll = $derived(this.positionMs < 0);

  constructor(client: TransportApi = api) {
    this.#api = client;
  }

  clearError(): void {
    this.error = null;
  }

  #applySnapshot(snapshot: TransportSnapshot): void {
    if (snapshot.track_id === null || snapshot.track_id !== this.trackId) {
      this.waveform = null;
    }
    this.trackId = snapshot.track_id;
    this.isPlaying = snapshot.is_playing;
    this.positionMs = snapshot.position_ms;
    this.durationMs = snapshot.duration_ms;
    this.tempoRatio = snapshot.tempo_ratio;
    this.pitchSemitones = snapshot.pitch_semitones;
    this.fineTuneCents = snapshot.fine_tune_cents;
    this.loopBounds = snapshot.loop_state.bounds;
    this.loopEnabled = snapshot.loop_state.enabled;
    this.loopSettings = snapshot.loop_state.settings;
    this.speedRamp = snapshot.speed_ramp;
    this.activeCountIn = snapshot.active_count_in;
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

  async #runTransport(
    action: () => Promise<TransportSnapshot>,
  ): Promise<TransportSnapshot> {
    return this.#run(async () => {
      const token = ++this.#transportToken;
      const snapshot = await action();
      if (token === this.#transportToken) {
        this.#applySnapshot(snapshot);
      }
      return snapshot;
    });
  }

  async loadTrack(
    trackId: string,
    waveformBuckets = DEFAULT_WAVEFORM_BUCKETS,
  ): Promise<LoadedTrackAudio> {
    return this.#withLoading(() =>
      this.#run(async () => {
        const loadToken = ++this.#loadToken;
        this.#transportToken += 1;
        this.isPlaying = false;
        const loaded = await this.#api.loadTrackAudio(trackId, waveformBuckets);
        if (loadToken === this.#loadToken) {
          this.#applySnapshot(loaded.snapshot);
          this.waveform = loaded.waveform;
          this.#transportToken += 1;
        }
        return loaded;
      }),
    );
  }

  async unloadTrack(): Promise<TransportSnapshot> {
    return this.#withLoading(() =>
      this.#run(async () => {
        const loadToken = ++this.#loadToken;
        this.#transportToken += 1;
        const snapshot = await this.#api.unloadTrackAudio();
        if (loadToken === this.#loadToken) {
          this.#applySnapshot(snapshot);
          this.#transportToken += 1;
        }
        return snapshot;
      }),
    );
  }

  syncMarkers(trackId: string): Promise<TransportSnapshot> {
    return this.#runTransport(() => this.#api.syncActiveTrackMarkers(trackId));
  }

  setPlaying(playing: boolean): Promise<TransportSnapshot> {
    return this.#runTransport(() => this.#api.setPlaying(playing));
  }

  togglePlayPause(): Promise<TransportSnapshot> {
    return this.setPlaying(!this.isPlaying);
  }

  seekMs(positionMs: number): Promise<TransportSnapshot> {
    return this.#runTransport(() => this.#api.seekMs(positionMs));
  }

  jumpToCheckpoint(checkpointId: string): Promise<TransportSnapshot> {
    return this.#runTransport(() => this.#api.jumpToCheckpoint(checkpointId));
  }

  restartCheckpoint(): Promise<TransportSnapshot> {
    return this.#runTransport(() => this.#api.restartCheckpoint());
  }

  previousCheckpoint(): Promise<TransportSnapshot> {
    return this.#runTransport(() => this.#api.previousCheckpoint());
  }

  nextCheckpoint(): Promise<TransportSnapshot> {
    return this.#runTransport(() => this.#api.nextCheckpoint());
  }

  #enqueueDsp<T>(action: () => Promise<T>): Promise<T> {
    const next = this.#dspQueue.then(action);
    this.#dspQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  setPlaybackDsp(params: PlaybackDspParams): Promise<TransportSnapshot> {
    const clamped = clampPlaybackDsp(params);
    return this.#enqueueDsp(() =>
      this.#runTransport(() => this.#api.setPlaybackDsp(clamped)),
    );
  }

  applyPlaybackDsp(
    resolveParams: () => PlaybackDspParams,
    canApply: () => boolean = () => true,
  ): Promise<TransportSnapshot | null> {
    if (!canApply()) {
      return Promise.resolve(null);
    }
    return this.#enqueueDsp(async () => {
      if (!canApply()) {
        return null;
      }
      const clamped = clampPlaybackDsp(resolveParams());
      return this.#runTransport(() => this.#api.setPlaybackDsp(clamped));
    });
  }

  /**
   * Loop commands share the DSP serialization queue so user actions always
   * order after any in-flight track-load hydration (which pushes persisted
   * bounds/settings disabled) instead of racing it.
   */
  setLoopBounds(startMs: number, endMs: number): Promise<TransportSnapshot> {
    return this.#enqueueDsp(() =>
      this.#runTransport(() => this.#api.setLoopBounds(startMs, endMs)),
    );
  }

  clearLoopBounds(): Promise<TransportSnapshot> {
    return this.#enqueueDsp(() =>
      this.#runTransport(() => this.#api.clearLoopBounds()),
    );
  }

  setLoopConfig(
    enabled: boolean,
    settings?: LoopSettings | null,
  ): Promise<TransportSnapshot> {
    const clamped = settings ? clampLoopSettings(settings) : null;
    return this.#enqueueDsp(() =>
      this.#runTransport(() =>
        this.#api.setLoopConfig({ enabled, settings: clamped }),
      ),
    );
  }

  /**
   * Hydrates a freshly loaded track's persisted loop bounds and settings into
   * the audio session. The loop always hydrates disabled (enabled state is
   * session-only, never persisted), and `canApply` guards against stale track
   * switches resolving out of order.
   */
  applyLoopState(
    resolveState: () => {
      bounds: LoopBounds | null;
      settings: LoopSettings;
    },
    canApply: () => boolean = () => true,
  ): Promise<TransportSnapshot | null> {
    if (!canApply()) {
      return Promise.resolve(null);
    }
    return this.#enqueueDsp(async () => {
      if (!canApply()) {
        return null;
      }
      const { bounds, settings } = resolveState();
      if (bounds) {
        await this.#runTransport(() =>
          this.#api.setLoopBounds(bounds.start_ms, bounds.end_ms),
        );
        if (!canApply()) {
          return null;
        }
      }
      return this.#runTransport(() =>
        this.#api.setLoopConfig({
          enabled: false,
          settings: clampLoopSettings(settings),
        }),
      );
    });
  }

  /**
   * Arms or disarms Speed Ramp (or updates its config while preserving the
   * current enabled flag). Serialized on the DSP queue so user toggles order
   * after any in-flight track-load hydration.
   */
  setSpeedRamp(params: {
    enabled: boolean;
    config?: SpeedRampConfig | null;
  }): Promise<TransportSnapshot> {
    const config = params.config ? clampSpeedRampConfig(params.config) : null;
    return this.#enqueueDsp(() =>
      this.#runTransport(() =>
        this.#api.setSpeedRamp({ enabled: params.enabled, config }),
      ),
    );
  }

  /**
   * Hydrates a freshly loaded track's persisted Speed Ramp config into the
   * audio session, always disarmed (enabled state is session-only, never
   * persisted). `canApply` guards against stale track switches resolving out
   * of order.
   */
  applySpeedRampState(
    resolveConfig: () => SpeedRampConfig,
    canApply: () => boolean = () => true,
  ): Promise<TransportSnapshot | null> {
    if (!canApply()) {
      return Promise.resolve(null);
    }
    return this.#enqueueDsp(async () => {
      if (!canApply()) {
        return null;
      }
      const config = clampSpeedRampConfig(resolveConfig());
      return this.#runTransport(() =>
        this.#api.setSpeedRamp({ enabled: false, config }),
      );
    });
  }

  async syncSnapshot(): Promise<TransportSnapshot | null> {
    const loadToken = this.#loadToken;
    const transportToken = this.#transportToken;
    const pollToken = ++this.#pollToken;
    try {
      const snapshot = await this.#api.getTransportSnapshot();
      if (
        loadToken !== this.#loadToken ||
        transportToken !== this.#transportToken ||
        pollToken !== this.#pollToken
      ) {
        return null;
      }
      this.#applySnapshot(snapshot);
      return snapshot;
    } catch (err) {
      throw api.toAppError(err);
    }
  }
}

export function createTransportStore(client?: TransportApi): TransportStore {
  return new TransportStore(client);
}
