import * as api from '../api';
import type {
  AppError,
  AudioOutputDeviceInfo,
  AudioStreamInfo,
  ClickSound,
  MixerSettings,
} from '../api';

export type AudioSettingsApi = Pick<
  typeof api,
  | 'setMixer'
  | 'setClickSound'
  | 'listAudioOutputDevices'
  | 'selectAudioOutputDevice'
>;

export const DEFAULT_MIXER_SETTINGS: Readonly<MixerSettings> = {
  track_volume: 1,
  cue_volume: 0.8,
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
  #pendingDeviceLoads = 0;
  #queues: Record<QueueLane, Promise<void>> = {
    mixer: Promise.resolve(),
    clickSound: Promise.resolve(),
    outputSelect: Promise.resolve(),
  };

  mixer = $state.raw<Readonly<MixerSettings>>({ ...DEFAULT_MIXER_SETTINGS });
  clickSound = $state<ClickSound>('Woodblock');
  outputDevices = $state.raw<readonly AudioOutputDeviceInfo[]>([]);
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

  refreshOutputDevices(): Promise<readonly AudioOutputDeviceInfo[]> {
    const token = ++this.#devicesToken;
    return this.#withLoadingDevices(() =>
      this.#run(
        async () => {
          const devices = await this.#api.listAudioOutputDevices();
          if (token === this.#devicesToken) {
            this.outputDevices = devices;
          }
          return devices;
        },
        {
          clearExistingError: false,
          canReportError: () => token === this.#devicesToken,
        },
      ),
    );
  }

  selectOutputDevice(deviceName?: string | null): Promise<AudioStreamInfo> {
    return this.#enqueue('outputSelect', () =>
      this.#run(async () => {
        const stream = await this.#api.selectAudioOutputDevice(deviceName);
        this.activeOutput = stream;
        return stream;
      }),
    );
  }
}

export function createAudioSettingsStore(
  client?: AudioSettingsApi,
): AudioSettingsStore {
  return new AudioSettingsStore(client);
}
