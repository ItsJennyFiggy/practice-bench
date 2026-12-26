import * as api from '../api';
import type {
  AppError,
  AudioOutputDeviceInfo,
  AudioStreamInfo,
  ClickSound,
  MixerSettings,
} from '../api';
import {
  DEFAULT_CLICK_SOUND,
  DEFAULT_CUE_VOLUME,
  DEFAULT_TRACK_VOLUME,
} from '../settings-contract';

export type AudioSettingsApi = Pick<
  typeof api,
  | 'setMixer'
  | 'setClickSound'
  | 'listAudioOutputDevices'
  | 'selectAudioOutputDevice'
>;

export const DEFAULT_MIXER_SETTINGS: Readonly<MixerSettings> = {
  track_volume: DEFAULT_TRACK_VOLUME,
  cue_volume: DEFAULT_CUE_VOLUME,
  track_muted: false,
  cue_muted: false,
};

type QueueLane = 'mixer' | 'clickSound' | 'outputSelect';

interface RunOptions {
  clearExistingError?: boolean;
  canReportError?: () => boolean;
}

/**
 * Reactive Svelte 5 store coordinating audio mixer, click sound, and output device selection.
 */
export class AudioSettingsStore {
  #api: AudioSettingsApi;
  #opSeq = 0;
  #errorEpoch = 0;
  #devicesToken = 0;
  #selectionSeq = 0;
  #pendingSelections = 0;
  #pendingDeviceLoads = 0;
  #trackVolumeEpoch = 0;
  #cueVolumeEpoch = 0;
  #queues: Record<QueueLane, Promise<void>> = {
    mixer: Promise.resolve(),
    clickSound: Promise.resolve(),
    outputSelect: Promise.resolve(),
  };

  mixer = $state.raw<Readonly<MixerSettings>>({ ...DEFAULT_MIXER_SETTINGS });
  clickSound = $state<ClickSound>(DEFAULT_CLICK_SOUND);
  outputDevices = $state.raw<readonly AudioOutputDeviceInfo[]>([]);
  preferredDevice = $state<string | null>(null);
  activeOutput = $state.raw<AudioStreamInfo | null>(null);
  loadingDevices = $state(false);
  error = $state<AppError | null>(null);

  defaultOutputDevice = $derived(
    this.outputDevices.find((device) => device.is_default) ?? null,
  );

  constructor(client: AudioSettingsApi = api) {
    this.#api = client;
  }

  clearError(): void {
    this.error = null;
    this.#errorEpoch = ++this.#opSeq;
  }

  async #run<T>(
    action: () => Promise<T>,
    options: RunOptions = {},
  ): Promise<T> {
    const { clearExistingError = true, canReportError = () => true } = options;
    const opSeq = ++this.#opSeq;
    if (clearExistingError) {
      this.error = null;
    }
    try {
      return await action();
    } catch (err) {
      const appError = api.toAppError(err);
      if (opSeq > this.#errorEpoch && canReportError()) {
        this.error = appError;
        this.#errorEpoch = opSeq;
      }
      throw appError;
    }
  }

  async #withLoadingDevices<T>(action: () => Promise<T>): Promise<T> {
    this.#pendingDeviceLoads += 1;
    this.loadingDevices = true;
    try {
      return await action();
    } finally {
      this.#pendingDeviceLoads -= 1;
      if (this.#pendingDeviceLoads === 0) {
        this.loadingDevices = false;
      }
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

  setMixer(next: MixerSettings): Promise<MixerSettings> {
    const snapshot = { ...next };
    this.#trackVolumeEpoch += 1;
    this.#cueVolumeEpoch += 1;
    return this.#enqueue('mixer', () =>
      this.#run(async () => {
        await this.#api.setMixer(snapshot);
        this.mixer = snapshot;
        return snapshot;
      }),
    );
  }

  updateMixer(patch: Partial<MixerSettings>): Promise<MixerSettings> {
    const patchSnapshot = { ...patch };
    if (patchSnapshot.track_volume !== undefined) {
      this.#trackVolumeEpoch += 1;
    }
    if (patchSnapshot.cue_volume !== undefined) {
      this.#cueVolumeEpoch += 1;
    }
    return this.#enqueue('mixer', () =>
      this.#run(async () => {
        const next = { ...this.mixer, ...patchSnapshot };
        await this.#api.setMixer(next);
        this.mixer = next;
        return next;
      }),
    );
  }

  setClickSound(sound: ClickSound): Promise<ClickSound> {
    return this.#enqueue('clickSound', () =>
      this.#run(async () => {
        await this.#api.setClickSound(sound);
        this.clickSound = sound;
        return sound;
      }),
    );
  }

  /**
   * Synchronizes the live track volume to the active track's effective level
   * (`volume_override ?? defaultTrackVolume`) without bumping the interactive
   * track-volume epoch, so late startup settings hydration can still apply
   * when the active track has no override. Skips the IPC when `canApply`
   * becomes false before execution or when the live level already matches.
   */
  applyTrackVolume(
    resolveVolume: number | (() => number),
    canApply: () => boolean = () => true,
  ): Promise<boolean> {
    if (!canApply()) {
      return Promise.resolve(false);
    }
    return this.#enqueue('mixer', () =>
      this.#run(
        async () => {
          if (!canApply()) {
            return false;
          }
          const nextVolume =
            typeof resolveVolume === 'function'
              ? resolveVolume()
              : resolveVolume;
          if (Math.abs(this.mixer.track_volume - nextVolume) <= 1e-9) {
            return false;
          }
          const next: MixerSettings = {
            ...this.mixer,
            track_volume: nextVolume,
          };
          await this.#api.setMixer(next);
          this.mixer = next;
          return true;
        },
        { clearExistingError: false, canReportError: () => false },
      ),
    ).catch(() => false);
  }

  /**
   * Applies the persisted default volumes read from settings at startup.
   * Best-effort and last-known-good, mirroring
   * `MidiStore.applyHydratedChordWindow`: skips any volume channel the user
   * already adjusted interactively or whose predicate returns false, resolves
   * `false` when nothing applies or the update rejects, and stays out of the
   * error strip so app start stays quiet.
   */
  applyHydratedDefaultVolumes(
    trackVolume: number,
    cueVolume: number,
    options?: {
      applyTrack?: boolean | (() => boolean);
      applyCue?: boolean | (() => boolean);
    },
  ): Promise<boolean> {
    const evalFlag = (flag: boolean | (() => boolean) | undefined): boolean =>
      typeof flag === 'function' ? flag() : flag !== false;
    const canApplyTrack = () =>
      evalFlag(options?.applyTrack) && this.#trackVolumeEpoch === 0;
    const canApplyCue = () =>
      evalFlag(options?.applyCue) && this.#cueVolumeEpoch === 0;
    if (!canApplyTrack() && !canApplyCue()) {
      return Promise.resolve(false);
    }
    return this.#enqueue('mixer', () =>
      this.#run(
        async () => {
          const shouldApplyTrack = canApplyTrack();
          const shouldApplyCue = canApplyCue();
          if (!shouldApplyTrack && !shouldApplyCue) {
            return false;
          }
          const next: MixerSettings = {
            ...this.mixer,
            ...(shouldApplyTrack ? { track_volume: trackVolume } : {}),
            ...(shouldApplyCue ? { cue_volume: cueVolume } : {}),
          };
          await this.#api.setMixer(next);
          this.mixer = next;
          return true;
        },
        { clearExistingError: false, canReportError: () => false },
      ),
    ).catch(() => false);
  }

  #needsDefaultOutputReconcile(): boolean {
    const osDefault = this.defaultOutputDevice;
    return (
      this.preferredDevice === null &&
      this.activeOutput !== null &&
      osDefault !== null &&
      osDefault.name !== this.activeOutput.device_name
    );
  }

  async #reconcileDefaultOutput(devicesToken: number): Promise<void> {
    const selectionSeq = this.#selectionSeq;
    await this.#enqueue('outputSelect', async () => {
      if (
        devicesToken !== this.#devicesToken ||
        selectionSeq !== this.#selectionSeq ||
        !this.#needsDefaultOutputReconcile()
      ) {
        return;
      }
      await this.#run(
        async () => {
          const stream = await this.#api.selectAudioOutputDevice(null);
          this.activeOutput = stream;
        },
        {
          clearExistingError: false,
          canReportError: () => devicesToken === this.#devicesToken,
        },
      );
    });
  }

  async refreshOutputDevices(): Promise<readonly AudioOutputDeviceInfo[]> {
    const token = ++this.#devicesToken;
    const devices = await this.#withLoadingDevices(() =>
      this.#run(
        async () => {
          const nextDevices = await this.#api.listAudioOutputDevices();
          if (token === this.#devicesToken) {
            this.outputDevices = nextDevices;
          }
          return nextDevices;
        },
        {
          clearExistingError: false,
          canReportError: () => token === this.#devicesToken,
        },
      ),
    );
    if (token === this.#devicesToken && this.#needsDefaultOutputReconcile()) {
      await this.#reconcileDefaultOutput(token);
    }
    return devices;
  }

  /**
   * Handles a backend `"audio://output-changed"` notification by immediately
   * applying the updated stream info (unless a newer explicit selection is in
   * flight) and refreshing the visible output device list.
   */
  async handleOutputChanged(info: AudioStreamInfo | null): Promise<void> {
    const selectionSeq = this.#selectionSeq;
    // The backend serializes stream opens and error invalidations on the single
    // AudioOutputHost worker thread (FIFO), so any in-flight explicit selection
    // will apply its own authoritative AudioStreamInfo once it resolves; skip
    // overwriting activeOutput here while an explicit selection is pending.
    if (this.#pendingSelections === 0) {
      this.activeOutput = info;
    }
    const token = ++this.#devicesToken;
    try {
      const nextDevices = await this.#withLoadingDevices(() =>
        this.#api.listAudioOutputDevices(),
      );
      if (token === this.#devicesToken) {
        this.outputDevices = nextDevices;
      }
    } catch {
      return;
    }
    if (
      token === this.#devicesToken &&
      selectionSeq === this.#selectionSeq &&
      this.#pendingSelections === 0 &&
      this.#needsDefaultOutputReconcile()
    ) {
      await this.#reconcileDefaultOutput(token).catch(() => {});
    }
  }

  /**
   * Synchronizes the OS default output stream at startup without surfacing
   * transient hardware errors in the error strip.
   */
  syncDefaultOutput(): Promise<boolean> {
    this.#selectionSeq += 1;
    this.#pendingSelections += 1;
    return this.#enqueue('outputSelect', async () => {
      try {
        return await this.#run(
          async () => {
            const stream = await this.#api.selectAudioOutputDevice(null);
            this.preferredDevice = null;
            this.activeOutput = stream;
            return true;
          },
          { clearExistingError: false, canReportError: () => false },
        );
      } finally {
        this.#pendingSelections -= 1;
      }
    }).catch(() => false);
  }

  selectOutputDevice(deviceName?: string | null): Promise<AudioStreamInfo> {
    const target = deviceName ?? null;
    this.#selectionSeq += 1;
    this.#pendingSelections += 1;
    return this.#enqueue('outputSelect', async () => {
      try {
        return await this.#run(async () => {
          const stream = await this.#api.selectAudioOutputDevice(target);
          this.preferredDevice = target;
          this.activeOutput = stream;
          return stream;
        });
      } finally {
        this.#pendingSelections -= 1;
      }
    });
  }
}

export function createAudioSettingsStore(
  client?: AudioSettingsApi,
): AudioSettingsStore {
  return new AudioSettingsStore(client);
}
