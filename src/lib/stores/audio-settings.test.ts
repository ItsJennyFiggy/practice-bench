import { describe, expect, it, vi } from 'vitest';
import type { AudioOutputDeviceInfo, MixerSettings } from '../api';
import {
  DEFAULT_MIXER_SETTINGS,
  createAudioSettingsStore,
  type AudioSettingsApi,
} from './audio-settings.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function unexpected<K extends keyof AudioSettingsApi>(
  name: K,
): AudioSettingsApi[K] {
  return vi.fn(async () => {
    throw new Error(`Unexpected ${name} call`);
  }) as unknown as AudioSettingsApi[K];
}

function createFakeApi(
  overrides: Partial<AudioSettingsApi> = {},
): AudioSettingsApi {
  return {
    setMixer: unexpected('setMixer'),
    setClickSound: unexpected('setClickSound'),
    listAudioOutputDevices: unexpected('listAudioOutputDevices'),
    selectAudioOutputDevice: unexpected('selectAudioOutputDevice'),
    ...overrides,
  };
}

describe('AudioSettingsStore', () => {
  it('applies overlapping mixer patches in call order without losing earlier fields', async () => {
    const firstGate = deferred<void>();
    const payloads: MixerSettings[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async (mixer) => {
          payloads.push(mixer);
          if (payloads.length === 1) {
            await firstGate.promise;
          }
        },
      }),
    );

    const first = store.updateMixer({ track_muted: true });
    const second = store.updateMixer({ cue_volume: 0.4 });
    await Promise.resolve();
    expect(payloads).toHaveLength(1);

    firstGate.resolve();
    await Promise.all([first, second]);

    expect(payloads[1]).toEqual<MixerSettings>({
      track_volume: 1,
      cue_volume: 0.4,
      track_muted: true,
      cue_muted: false,
    });
    expect(store.mixer).toEqual(payloads[1]);
  });

  it('keeps previous mixer settings when an update fails and still accepts later edits', async () => {
    const seeded: MixerSettings = {
      track_volume: 0.6,
      cue_volume: 0.5,
      track_muted: true,
      cue_muted: false,
    };
    const setMixerMock = vi
      .fn<AudioSettingsApi['setMixer']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'invalid_input', message: 'bad gain' })
      .mockResolvedValueOnce(undefined);

    const store = createAudioSettingsStore(
      createFakeApi({ setMixer: setMixerMock }),
    );

    await store.setMixer(seeded);
    await expect(store.updateMixer({ track_volume: -1 })).rejects.toMatchObject(
      { code: 'invalid_input' },
    );
    expect(store.mixer).toEqual(seeded);
    expect(store.error?.code).toBe('invalid_input');

    await store.updateMixer({ cue_muted: true });
    expect(store.mixer).toEqual({ ...seeded, cue_muted: true });
    expect(store.error).toBeNull();
  });

  it('keeps the current click sound when switching click sound fails', async () => {
    const setClickMock = vi
      .fn<AudioSettingsApi['setClickSound']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'internal', message: 'synth busy' });

    const store = createAudioSettingsStore(
      createFakeApi({ setClickSound: setClickMock }),
    );

    await store.setClickSound('Digital');
    expect(store.clickSound).toBe('Digital');

    await expect(store.setClickSound('Soft')).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.clickSound).toBe('Digital');
    expect(store.error?.code).toBe('internal');
  });

  it('applies overlapping click sound switches in call order and still accepts a new one after a failure', async () => {
    const firstGate = deferred<void>();
    const calls: string[] = [];
    const setClickMock = vi.fn<AudioSettingsApi['setClickSound']>(
      async (sound) => {
        calls.push(sound);
        if (calls.length === 1) {
          await firstGate.promise;
          return;
        }
        if (sound === 'Soft') {
          throw { code: 'internal', message: 'failed' };
        }
      },
    );
    const store = createAudioSettingsStore(
      createFakeApi({ setClickSound: setClickMock }),
    );

    const first = store.setClickSound('Digital');
    const second = store.setClickSound('Soft');
    await Promise.resolve();
    expect(calls).toEqual(['Digital']);

    firstGate.resolve();
    await first;
    await expect(second).rejects.toMatchObject({ code: 'internal' });
    expect(store.clickSound).toBe('Digital');

    await store.setClickSound('Woodblock');
    expect(store.clickSound).toBe('Woodblock');
    expect(store.error).toBeNull();
  });

  it('lists audio output devices and derives the default device', async () => {
    const store = createAudioSettingsStore(
      createFakeApi({
        listAudioOutputDevices: async () => [
          { name: 'Built-in Output', is_default: true },
          { name: 'Scarlett 2i2', is_default: false },
        ],
      }),
    );

    await store.refreshOutputDevices();

    expect(store.loadingDevices).toBe(false);
    expect(store.outputDevices).toHaveLength(2);
    expect(store.defaultOutputDevice?.name).toBe('Built-in Output');
  });

  it('ignores an out-of-order device list and clears loading only when the newest refresh settles', async () => {
    const first = deferred<AudioOutputDeviceInfo[]>();
    let call = 0;
    const store = createAudioSettingsStore(
      createFakeApi({
        listAudioOutputDevices: () => {
          call += 1;
          return call === 1
            ? first.promise
            : Promise.resolve([{ name: 'Newest Device', is_default: true }]);
        },
      }),
    );

    const initialRefresh = store.refreshOutputDevices();
    await store.refreshOutputDevices();

    expect(store.loadingDevices).toBe(true);
    expect(store.outputDevices.map((d) => d.name)).toEqual(['Newest Device']);

    first.resolve([{ name: 'Stale Device', is_default: true }]);
    await initialRefresh;

    expect(store.loadingDevices).toBe(false);
    expect(store.outputDevices.map((d) => d.name)).toEqual(['Newest Device']);
  });

  it('applies overlapping output device switches in order and keeps the current device when one fails', async () => {
    const firstGate = deferred<void>();
    const calls: (string | null | undefined)[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: async (name) => {
          calls.push(name);
          if (name === 'Scarlett 2i2') {
            await firstGate.promise;
            return {
              device_name: 'Scarlett 2i2',
              sample_rate: 48000,
              channels: 2,
            };
          }
          throw { code: 'audio_output', message: 'device busy' };
        },
      }),
    );

    const first = store.selectOutputDevice('Scarlett 2i2');
    const second = store.selectOutputDevice('Broken');
    await Promise.resolve();
    expect(calls).toEqual(['Scarlett 2i2']);

    firstGate.resolve();
    await first;
    await expect(second).rejects.toMatchObject({ code: 'audio_output' });
    expect(store.activeOutput?.device_name).toBe('Scarlett 2i2');
    expect(store.preferredDevice).toBe('Scarlett 2i2');
    expect(store.error?.code).toBe('audio_output');
  });

  it('reopens system default output when the OS default device changes between refreshes', async () => {
    const selectMock = vi
      .fn<AudioSettingsApi['selectAudioOutputDevice']>()
      .mockResolvedValueOnce({
        device_name: 'Built-in Output',
        sample_rate: 48000,
        channels: 2,
      })
      .mockResolvedValueOnce({
        device_name: 'AirPods Pro',
        sample_rate: 48000,
        channels: 2,
      });

    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: selectMock,
        listAudioOutputDevices: async () => [
          { name: 'Built-in Output', is_default: false },
          { name: 'AirPods Pro', is_default: true },
        ],
      }),
    );

    await store.selectOutputDevice(null);
    await store.refreshOutputDevices();

    expect(selectMock).toHaveBeenNthCalledWith(1, null);
    expect(selectMock).toHaveBeenNthCalledWith(2, null);
    expect(store.activeOutput?.device_name).toBe('AirPods Pro');
    expect(store.defaultOutputDevice?.name).toBe('AirPods Pro');
    expect(store.preferredDevice).toBeNull();
  });

  it('keeps an explicitly selected output device when the OS default device changes', async () => {
    const selectMock = vi
      .fn<AudioSettingsApi['selectAudioOutputDevice']>()
      .mockResolvedValueOnce({
        device_name: 'Scarlett 2i2',
        sample_rate: 48000,
        channels: 2,
      });

    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: selectMock,
        listAudioOutputDevices: async () => [
          { name: 'Built-in Output', is_default: false },
          { name: 'Scarlett 2i2', is_default: false },
          { name: 'AirPods Pro', is_default: true },
        ],
      }),
    );

    await store.selectOutputDevice('Scarlett 2i2');
    await store.refreshOutputDevices();

    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(store.activeOutput?.device_name).toBe('Scarlett 2i2');
    expect(store.preferredDevice).toBe('Scarlett 2i2');
    expect(store.defaultOutputDevice?.name).toBe('AirPods Pro');
  });

  it('preserves activeOutput and reports error if switching to a new OS default fails', async () => {
    const selectMock = vi
      .fn<AudioSettingsApi['selectAudioOutputDevice']>()
      .mockResolvedValueOnce({
        device_name: 'Built-in Output',
        sample_rate: 48000,
        channels: 2,
      })
      .mockRejectedValueOnce({
        code: 'audio_output',
        message: 'device disconnected',
      });

    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: selectMock,
        listAudioOutputDevices: async () => [
          { name: 'Built-in Output', is_default: false },
          { name: 'AirPods Pro', is_default: true },
        ],
      }),
    );

    await store.selectOutputDevice(null);
    await expect(store.refreshOutputDevices()).rejects.toMatchObject({
      code: 'audio_output',
    });

    expect(store.error?.code).toBe('audio_output');
    expect(store.defaultOutputDevice?.name).toBe('AirPods Pro');
    expect(store.activeOutput?.device_name).toBe('Built-in Output');
    expect(store.preferredDevice).toBeNull();
  });

  it('skips OS default reconciliation when a concurrent explicit selection completes first', async () => {
    const explicitGate = deferred<void>();
    const selectedTargets: (string | null | undefined)[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: async (name) => {
          selectedTargets.push(name);
          if (name === 'Scarlett 2i2') {
            await explicitGate.promise;
            return {
              device_name: 'Scarlett 2i2',
              sample_rate: 48000,
              channels: 2,
            };
          }
          return {
            device_name: 'Built-in Output',
            sample_rate: 48000,
            channels: 2,
          };
        },
        listAudioOutputDevices: async () => [
          { name: 'Built-in Output', is_default: false },
          { name: 'AirPods Pro', is_default: true },
        ],
      }),
    );

    await store.selectOutputDevice(null);
    const explicit = store.selectOutputDevice('Scarlett 2i2');
    const refreshing = store.refreshOutputDevices();
    await Promise.resolve();
    explicitGate.resolve();
    await Promise.all([explicit, refreshing]);

    expect(selectedTargets).toEqual([null, 'Scarlett 2i2']);
    expect(store.activeOutput?.device_name).toBe('Scarlett 2i2');
    expect(store.preferredDevice).toBe('Scarlett 2i2');
  });

  it('surfaces an in-flight write error even when a concurrent device refresh succeeds', async () => {
    const selectGate = deferred<never>();
    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: () => selectGate.promise,
        listAudioOutputDevices: async () => [
          { name: 'Built-in Output', is_default: true },
        ],
      }),
    );

    const selecting = store.selectOutputDevice('Broken');
    await store.refreshOutputDevices();
    selectGate.reject({ code: 'audio_output', message: 'open failed' });
    await expect(selecting).rejects.toMatchObject({ code: 'audio_output' });

    expect(store.error?.code).toBe('audio_output');
  });

  it('keeps listed devices and newer error when an out-of-order refresh fails', async () => {
    const seeded: AudioOutputDeviceInfo[] = [
      { name: 'Built-in Output', is_default: true },
    ];
    const staleRefresh = deferred<AudioOutputDeviceInfo[]>();
    let first = true;
    const store = createAudioSettingsStore(
      createFakeApi({
        listAudioOutputDevices: () => {
          if (first) {
            first = false;
            return Promise.resolve(seeded);
          }
          return staleRefresh.promise;
        },
        selectAudioOutputDevice: async () => {
          throw { code: 'audio_output', message: 'stream failed' };
        },
      }),
    );

    await store.refreshOutputDevices();
    const staleRefreshing = store.refreshOutputDevices();
    await expect(store.selectOutputDevice('Broken')).rejects.toMatchObject({
      code: 'audio_output',
    });
    staleRefresh.reject({ code: 'internal', message: 'stale list error' });
    await expect(staleRefreshing).rejects.toMatchObject({ code: 'internal' });

    expect(store.loadingDevices).toBe(false);
    expect(store.outputDevices).toEqual(seeded);
    expect(store.error?.code).toBe('audio_output');
  });

  it('clears an active error via clearError', async () => {
    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: async () => {
          throw { code: 'audio_output', message: 'missing device' };
        },
      }),
    );

    await expect(store.selectOutputDevice('Missing')).rejects.toMatchObject({
      code: 'audio_output',
    });
    expect(store.error?.code).toBe('audio_output');

    store.clearError();
    expect(store.error).toBeNull();
  });

  it('applies hydrated default volumes over the current mixer without touching mutes', async () => {
    const payloads: MixerSettings[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async (mixer) => {
          payloads.push(mixer);
        },
      }),
    );
    await store.updateMixer({ track_muted: true });

    const applied = await store.applyHydratedDefaultVolumes(0.4, 0.25);

    expect(applied).toBe(true);
    expect(payloads[1]).toEqual<MixerSettings>({
      track_volume: 0.4,
      cue_volume: 0.25,
      track_muted: true,
      cue_muted: false,
    });
    expect(store.mixer).toEqual(payloads[1]);
    expect(store.error).toBeNull();
  });

  it('keeps the current mixer and stays quiet when the hydrated default volume apply fails', async () => {
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async () => {
          throw { code: 'audio_output', message: 'stream busy' };
        },
      }),
    );

    const applied = await store.applyHydratedDefaultVolumes(0.4, 0.25);

    expect(applied).toBe(false);
    expect(store.mixer).toEqual(DEFAULT_MIXER_SETTINGS);
    expect(store.error).toBeNull();

    // Positive control: the same store surfaces interactive write failures,
    // so the quiet apply above is not vacuous silence.
    await expect(store.updateMixer({ cue_volume: 0.5 })).rejects.toMatchObject({
      code: 'audio_output',
    });
    expect(store.error?.code).toBe('audio_output');
  });

  it('keeps an early live track volume adjustment while still applying the saved cue volume at startup', async () => {
    const payloads: MixerSettings[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async (mixer) => {
          payloads.push(mixer);
        },
      }),
    );

    await store.updateMixer({ track_volume: 0.3 });
    const applied = await store.applyHydratedDefaultVolumes(0.9, 0.45);

    expect(applied).toBe(true);
    expect(payloads[1]).toEqual<MixerSettings>({
      track_volume: 0.3,
      cue_volume: 0.45,
      track_muted: false,
      cue_muted: false,
    });
    expect(store.mixer).toEqual(payloads[1]);
  });

  it('keeps a live track volume adjustment made while startup defaults are still waiting to apply', async () => {
    const firstGate = deferred<void>();
    const payloads: MixerSettings[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async (mixer) => {
          payloads.push(mixer);
          if (payloads.length === 1) {
            await firstGate.promise;
          }
        },
      }),
    );

    // Mute starts an in-flight mixer update without touching volume epochs;
    // startup defaults enqueue behind it, then the user drags live track volume.
    const muteOp = store.updateMixer({ track_muted: true });
    const startupApply = store.applyHydratedDefaultVolumes(0.9, 0.45);
    const liveTrackEdit = store.updateMixer({ track_volume: 0.25 });

    firstGate.resolve();
    const [applied] = await Promise.all([startupApply, muteOp, liveTrackEdit]);

    expect(applied).toBe(true);
    // The queued startup task must only apply the untouched cue volume, never 0.9.
    expect(payloads[1]).toEqual<MixerSettings>({
      track_volume: 1,
      cue_volume: 0.45,
      track_muted: true,
      cue_muted: false,
    });
    expect(store.mixer).toEqual<MixerSettings>({
      track_volume: 0.25,
      cue_volume: 0.45,
      track_muted: true,
      cue_muted: false,
    });
  });

  it('skips applying startup default volumes when both live volumes were already adjusted', async () => {
    const setMixer = vi
      .fn<AudioSettingsApi['setMixer']>()
      .mockResolvedValue(undefined);
    const store = createAudioSettingsStore(createFakeApi({ setMixer }));

    await store.updateMixer({ track_volume: 0.3, cue_volume: 0.4 });
    setMixer.mockClear();

    const applied = await store.applyHydratedDefaultVolumes(0.9, 0.2);

    expect(applied).toBe(false);
    expect(setMixer).not.toHaveBeenCalled();
    expect(store.mixer.track_volume).toBe(0.3);
    expect(store.mixer.cue_volume).toBe(0.4);

    // Positive control: a fresh store applies startup defaults through setMixer.
    const freshSetMixer = vi
      .fn<AudioSettingsApi['setMixer']>()
      .mockResolvedValue(undefined);
    const freshStore = createAudioSettingsStore(
      createFakeApi({ setMixer: freshSetMixer }),
    );
    expect(await freshStore.applyHydratedDefaultVolumes(0.9, 0.2)).toBe(true);
    expect(freshSetMixer).toHaveBeenCalledWith(
      expect.objectContaining({ track_volume: 0.9, cue_volume: 0.2 }),
    );
  });

  it('applies only the untouched volume channel when startup skips the other channel', async () => {
    const setMixer = vi
      .fn<AudioSettingsApi['setMixer']>()
      .mockResolvedValue(undefined);
    const store = createAudioSettingsStore(createFakeApi({ setMixer }));

    const applied = await store.applyHydratedDefaultVolumes(0.5, 0.35, {
      applyTrack: false,
      applyCue: true,
    });

    expect(applied).toBe(true);
    expect(setMixer).toHaveBeenCalledWith({
      track_volume: DEFAULT_MIXER_SETTINGS.track_volume,
      cue_volume: 0.35,
      track_muted: false,
      cue_muted: false,
    });
  });

  it('keeps the newer track level when an earlier volume save is still waiting', async () => {
    const muteGate = deferred<void>();
    const payloads: MixerSettings[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async (mixer) => {
          payloads.push(mixer);
          if (payloads.length === 1) {
            await muteGate.promise;
          }
        },
      }),
    );

    let stillCurrent = true;
    const muteOp = store.updateMixer({ track_muted: true });
    const supersededSync = store.applyTrackVolume(0.4, () => stillCurrent);
    stillCurrent = false;

    muteGate.resolve();
    const [applied] = await Promise.all([supersededSync, muteOp]);

    expect(applied).toBe(false);
    expect(payloads).toHaveLength(1);
    expect(store.mixer.track_volume).toBe(DEFAULT_MIXER_SETTINGS.track_volume);

    // Positive control: a non-superseded sync applies through setMixer.
    expect(await store.applyTrackVolume(0.4, () => true)).toBe(true);
    expect(store.mixer.track_volume).toBe(0.4);
  });

  it('stays quiet when syncing a track volume fails and still lets startup defaults apply afterward', async () => {
    let shouldFail = true;
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async () => {
          if (shouldFail) {
            throw { code: 'audio_output', message: 'stream busy' };
          }
        },
      }),
    );

    const synced = await store.applyTrackVolume(0.45);
    expect(synced).toBe(false);
    expect(store.error).toBeNull();
    expect(store.mixer).toEqual(DEFAULT_MIXER_SETTINGS);

    // Track-sync does not count as an interactive edit, so startup defaults still apply.
    shouldFail = false;
    expect(await store.applyHydratedDefaultVolumes(0.7, 0.35)).toBe(true);
    expect(store.mixer.track_volume).toBe(0.7);
    expect(store.mixer.cue_volume).toBe(0.35);
  });

  it('skips the mixer write when the track level is already effectively unchanged', async () => {
    const setMixer = vi
      .fn<AudioSettingsApi['setMixer']>()
      .mockResolvedValue(undefined);
    const store = createAudioSettingsStore(createFakeApi({ setMixer }));

    expect(await store.applyTrackVolume(1 - 1e-10)).toBe(false);
    expect(setMixer).not.toHaveBeenCalled();

    // Positive control: a meaningfully different level sends setMixer.
    expect(await store.applyTrackVolume(0.5)).toBe(true);
    expect(setMixer).toHaveBeenCalledWith(
      expect.objectContaining({ track_volume: 0.5 }),
    );
  });

  it('applies the startup default track volume only while the active track has no saved level', async () => {
    const muteGate = deferred<void>();
    const payloads: MixerSettings[] = [];
    const store = createAudioSettingsStore(
      createFakeApi({
        setMixer: async (mixer) => {
          payloads.push(mixer);
          if (payloads.length === 1) {
            await muteGate.promise;
          }
        },
      }),
    );

    let trackHasNoOverride = true;
    const muteOp = store.updateMixer({ track_muted: true });
    const startupApply = store.applyHydratedDefaultVolumes(0.7, 0.35, {
      applyTrack: () => trackHasNoOverride,
      applyCue: true,
    });
    // Track with an override becomes active before the queued startup apply runs.
    trackHasNoOverride = false;

    muteGate.resolve();
    const [applied] = await Promise.all([startupApply, muteOp]);

    expect(applied).toBe(true);
    expect(payloads[1]).toEqual<MixerSettings>({
      track_volume: DEFAULT_MIXER_SETTINGS.track_volume,
      cue_volume: 0.35,
      track_muted: true,
      cue_muted: false,
    });
  });

  it('updates active output and refreshes device list immediately on output-changed notification without reopening redundantly', async () => {
    const selectMock = vi.fn<AudioSettingsApi['selectAudioOutputDevice']>();
    const listMock = vi
      .fn<AudioSettingsApi['listAudioOutputDevices']>()
      .mockResolvedValue([
        { name: 'Built-in Output', is_default: false },
        { name: 'AirPods Pro', is_default: true },
      ]);
    const store = createAudioSettingsStore(
      createFakeApi({
        listAudioOutputDevices: listMock,
        selectAudioOutputDevice: selectMock,
      }),
    );

    await store.handleOutputChanged({
      device_name: 'AirPods Pro',
      sample_rate: 44_100,
      channels: 2,
    });

    expect(store.activeOutput).toEqual({
      device_name: 'AirPods Pro',
      sample_rate: 44_100,
      channels: 2,
    });
    expect(store.defaultOutputDevice?.name).toBe('AirPods Pro');
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('does not let an output-changed notification clobber an in-flight explicit device selection', async () => {
    const explicitGate = deferred<{
      device_name: string;
      sample_rate: number;
      channels: number;
    }>();
    const selectMock = vi
      .fn<AudioSettingsApi['selectAudioOutputDevice']>()
      .mockImplementation(() => explicitGate.promise);
    const listMock = vi
      .fn<AudioSettingsApi['listAudioOutputDevices']>()
      .mockResolvedValue([
        { name: 'Scarlett 2i2', is_default: false },
        { name: 'AirPods Pro', is_default: true },
      ]);

    const store = createAudioSettingsStore(
      createFakeApi({
        selectAudioOutputDevice: selectMock,
        listAudioOutputDevices: listMock,
      }),
    );

    const selecting = store.selectOutputDevice('Scarlett 2i2');
    const notifying = store.handleOutputChanged({
      device_name: 'AirPods Pro',
      sample_rate: 44_100,
      channels: 2,
    });
    await notifying;

    // While the explicit selection is still pending, stale notification info must not overwrite activeOutput.
    expect(store.activeOutput).toBeNull();
    expect(store.defaultOutputDevice?.name).toBe('AirPods Pro');

    explicitGate.resolve({
      device_name: 'Scarlett 2i2',
      sample_rate: 96_000,
      channels: 2,
    });
    await selecting;

    expect(store.preferredDevice).toBe('Scarlett 2i2');
    expect(store.activeOutput).toEqual({
      device_name: 'Scarlett 2i2',
      sample_rate: 96_000,
      channels: 2,
    });
    expect(selectMock).toHaveBeenCalledTimes(1);
  });

  it('reconciles to the new OS default when an output-changed notification still carries the previous default stream', async () => {
    const selectMock = vi
      .fn<AudioSettingsApi['selectAudioOutputDevice']>()
      .mockResolvedValue({
        device_name: 'AirPods Pro',
        sample_rate: 48_000,
        channels: 2,
      });
    const listMock = vi
      .fn<AudioSettingsApi['listAudioOutputDevices']>()
      .mockResolvedValue([
        { name: 'Built-in Output', is_default: false },
        { name: 'AirPods Pro', is_default: true },
      ]);
    const store = createAudioSettingsStore(
      createFakeApi({
        listAudioOutputDevices: listMock,
        selectAudioOutputDevice: selectMock,
      }),
    );

    await store.handleOutputChanged({
      device_name: 'Built-in Output',
      sample_rate: 48_000,
      channels: 2,
    });

    expect(listMock).toHaveBeenCalledTimes(1);
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(selectMock).toHaveBeenCalledWith(null);
    expect(store.activeOutput).toEqual({
      device_name: 'AirPods Pro',
      sample_rate: 48_000,
      channels: 2,
    });
    expect(store.preferredDevice).toBeNull();
  });
});
