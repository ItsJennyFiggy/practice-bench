import { describe, expect, it, vi } from 'vitest';
import { createSettingsStore, type SettingsStoreApi } from './settings.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Flushes every pending microtask so immediately-issued writes have landed. */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function unexpected<K extends keyof SettingsStoreApi>(
  name: K,
): SettingsStoreApi[K] {
  return vi.fn(async () => {
    throw new Error(`Unexpected ${name} call`);
  }) as unknown as SettingsStoreApi[K];
}

function createFakeApi(
  overrides: Partial<SettingsStoreApi> = {},
): SettingsStoreApi {
  return {
    listSettings: unexpected('listSettings'),
    setSetting: unexpected('setSetting'),
    deleteSetting: unexpected('deleteSetting'),
    ...overrides,
  };
}

describe('SettingsStore', () => {
  interface SavedRow {
    saved: Record<string, string>;
    chord: number;
    port: string | null;
  }

  interface SavedVolumeRow {
    saved: Record<string, string>;
    track: number;
    cue: number;
  }

  it.each<SavedRow>([
    { saved: {}, chord: 80, port: null },
    { saved: { 'midi.chordWindowMs': 'abc' }, chord: 80, port: null },
    { saved: { 'midi.chordWindowMs': '80.5' }, chord: 80, port: null },
    // The padded value deliberately differs from the default: strict
    // rejection falls back to 80, while a parser that trimmed whitespace
    // would apply 150 and fail this row.
    { saved: { 'midi.chordWindowMs': ' 150 ' }, chord: 80, port: null },
    { saved: { 'midi.chordWindowMs': '-5' }, chord: 80, port: null },
    { saved: { 'midi.chordWindowMs': '501' }, chord: 80, port: null },
    {
      saved: { 'midi.chordWindowMs': '99999999999999999999' },
      chord: 80,
      port: null,
    },
    { saved: { 'midi.chordWindowMs': '' }, chord: 80, port: null },
    { saved: { 'midi.preferredPort': '   ' }, chord: 80, port: null },
  ])(
    'falls back to defaults on startup when a saved value is missing, corrupt, or out of range (%#)',
    async ({ saved, chord, port }) => {
      const store = createSettingsStore(
        createFakeApi({ listSettings: async () => saved }),
      );

      await store.hydrate();

      expect(store.chordWindowMs).toBe(chord);
      expect(store.preferredPort).toBe(port);
      expect(store.error).toBeNull();

      // Positive control: this same store surfaces write failures, so the
      // quiet hydration above is not vacuous silence.
      await expect(store.setPreferredPort('Port A')).rejects.toMatchObject({
        code: 'internal',
      });
      expect(store.error?.code).toBe('internal');
    },
  );

  it.each<SavedRow>([
    {
      saved: {
        'midi.chordWindowMs': '150',
        'midi.preferredPort': 'Nord Stage',
      },
      chord: 150,
      port: 'Nord Stage',
    },
    {
      saved: { 'midi.preferredPort': '  Nord Stage  ' },
      chord: 80,
      port: 'Nord Stage',
    },
    { saved: { 'midi.chordWindowMs': '0' }, chord: 0, port: null },
    { saved: { 'midi.chordWindowMs': '500' }, chord: 500, port: null },
  ])(
    'uses saved values on startup when they are valid (%#)',
    async ({ saved, chord, port }) => {
      const store = createSettingsStore(
        createFakeApi({ listSettings: async () => saved }),
      );

      await store.hydrate();

      expect(store.chordWindowMs).toBe(chord);
      expect(store.preferredPort).toBe(port);
    },
  );

  it('keeps defaults and stays quiet when saved settings cannot be read', async () => {
    const store = createSettingsStore(
      createFakeApi({
        listSettings: async () => {
          throw { code: 'db', message: 'db unavailable' };
        },
      }),
    );

    await store.hydrate();

    expect(store.chordWindowMs).toBe(80);
    expect(store.preferredPort).toBeNull();
    expect(store.error).toBeNull();
  });

  it('when saving a preferred port fails, shows the error and keeps the last saved value', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'db', message: 'write failed' });
    const store = createSettingsStore(createFakeApi({ setSetting }));
    await store.setPreferredPort('Port A');
    expect(store.preferredPort).toBe('Port A');

    await expect(store.setPreferredPort('Port B')).rejects.toMatchObject({
      code: 'db',
    });

    expect(store.error?.code).toBe('db');
    expect(store.error?.message).toBe('write failed');
    expect(store.preferredPort).toBe('Port A');
  });

  it('when a save fails, the next save for the same setting still persists', async () => {
    const firstWrite = deferred<void>();
    const persisted: Array<[string, string]> = [];
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockImplementationOnce(() => firstWrite.promise)
      .mockImplementation(async (key, value) => {
        persisted.push([key, value]);
      });
    const store = createSettingsStore(createFakeApi({ setSetting }));

    const failed = store.setPreferredPort('Port A');
    const next = store.setPreferredPort('Port B');
    await flushMicrotasks();

    // The second save waits for the first to settle (per-key serialization).
    expect(setSetting).toHaveBeenCalledTimes(1);

    firstWrite.reject({ code: 'db', message: 'write failed' });
    await expect(failed).rejects.toMatchObject({ code: 'db' });

    // The failed save must not block the queued one: it still reaches the
    // backend and persists.
    await next;
    expect(setSetting).toHaveBeenCalledTimes(2);
    expect(setSetting).toHaveBeenNthCalledWith(
      2,
      'midi.preferredPort',
      'Port B',
    );
    expect(persisted).toEqual([['midi.preferredPort', 'Port B']]);
    expect(store.preferredPort).toBe('Port B');
  });

  it('when a second port is saved while the first save is still pending, the persisted preference ends as the second port', async () => {
    const gates: Array<ReturnType<typeof deferred<void>>> = [];
    const persisted = new Map<string, string>();
    const setSetting = vi.fn<SettingsStoreApi['setSetting']>((key, value) => {
      const gate = deferred<void>();
      gates.push(gate);
      // The mock backend records the value when the write resolves, so
      // resolution order — not call order — decides the persisted value.
      return gate.promise.then(() => {
        persisted.set(key, value);
      });
    });
    const store = createSettingsStore(createFakeApi({ setSetting }));

    const first = store.setPreferredPort('Port A');
    const second = store.setPreferredPort('Port B');
    await flushMicrotasks();

    // The second write must not reach the backend until the first settles.
    expect(setSetting).toHaveBeenCalledTimes(1);
    expect(setSetting).toHaveBeenNthCalledWith(
      1,
      'midi.preferredPort',
      'Port A',
    );

    gates[0].resolve();
    await first;
    await flushMicrotasks();
    expect(setSetting).toHaveBeenCalledTimes(2);
    expect(setSetting).toHaveBeenNthCalledWith(
      2,
      'midi.preferredPort',
      'Port B',
    );

    gates[1].resolve();
    await second;
    expect(persisted.get('midi.preferredPort')).toBe('Port B');
    expect(store.preferredPort).toBe('Port B');
  });

  it('keeps an interactive write that lands while the startup read is still pending', async () => {
    const read = deferred<Record<string, string>>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => read.promise, setSetting }),
    );

    // The startup read hangs past the caller's bound; the session proceeds
    // and the user saves a port before the read ever resolves.
    const hydration = store.hydrate();
    await store.setPreferredPort('Port B');
    expect(store.preferredPort).toBe('Port B');

    // The hung read finally resolves with the pre-write persisted value; the
    // late overwrite must not clobber the interactive choice.
    read.resolve({ 'midi.preferredPort': 'Port A' });
    await hydration;

    expect(store.preferredPort).toBe('Port B');
  });

  it('when the port preference is cleared, requests deleting the saved value', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const deleteSetting = vi
      .fn<SettingsStoreApi['deleteSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(
      createFakeApi({ setSetting, deleteSetting }),
    );
    await store.setPreferredPort('Port A');
    expect(setSetting).toHaveBeenCalledTimes(1);

    await store.setPreferredPort(null);

    expect(deleteSetting).toHaveBeenCalledWith('midi.preferredPort');
    expect(setSetting).toHaveBeenCalledTimes(1);
    expect(store.preferredPort).toBeNull();
  });

  it.each([0, 150, 500])(
    'when the chord window save is in range, persists it and updates the current window (%#)',
    async (input) => {
      const setSetting = vi
        .fn<SettingsStoreApi['setSetting']>()
        .mockResolvedValue(undefined);
      const store = createSettingsStore(createFakeApi({ setSetting }));

      await store.setChordWindowMs(input);

      expect(setSetting).toHaveBeenCalledWith(
        'midi.chordWindowMs',
        String(input),
      );
      expect(store.chordWindowMs).toBe(input);
      expect(store.error).toBeNull();
    },
  );

  it.each([-1, 501, 80.5])(
    'when the chord window save is out of range or not a whole number, rejects it without persisting (%#)',
    async (input) => {
      const setSetting = vi
        .fn<SettingsStoreApi['setSetting']>()
        .mockResolvedValue(undefined);
      const store = createSettingsStore(createFakeApi({ setSetting }));

      await expect(store.setChordWindowMs(input)).rejects.toMatchObject({
        code: 'invalid_input',
      });

      expect(setSetting).not.toHaveBeenCalled();
      expect(store.chordWindowMs).toBe(80);
      expect(store.error?.code).toBe('invalid_input');
    },
  );

  it('when saving a chord window fails, shows the error and keeps the last saved value', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'db', message: 'write failed' });
    const store = createSettingsStore(createFakeApi({ setSetting }));
    await store.setChordWindowMs(150);
    expect(store.chordWindowMs).toBe(150);

    await expect(store.setChordWindowMs(200)).rejects.toMatchObject({
      code: 'db',
    });

    expect(store.error?.code).toBe('db');
    expect(store.error?.message).toBe('write failed');
    expect(store.chordWindowMs).toBe(150);
  });

  it('keeps an interactive chord window change that lands while the startup read is still pending', async () => {
    const read = deferred<Record<string, string>>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => read.promise, setSetting }),
    );

    // The startup read hangs past the caller's bound; the session proceeds
    // and the user changes the chord window before the read ever resolves.
    const hydration = store.hydrate();
    await store.setChordWindowMs(200);
    expect(store.chordWindowMs).toBe(200);

    // The hung read finally resolves with the pre-write persisted value; the
    // late overwrite must not clobber the interactive choice.
    read.resolve({ 'midi.chordWindowMs': '90' });
    await hydration;

    expect(store.chordWindowMs).toBe(200);
  });

  it.each<SavedVolumeRow>([
    { saved: {}, track: 1, cue: 0.8 },
    { saved: { 'practice.defaultTrackVolume': 'abc' }, track: 1, cue: 0.8 },
    { saved: { 'practice.defaultTrackVolume': '1.5' }, track: 1, cue: 0.8 },
    { saved: { 'practice.defaultTrackVolume': '-0.2' }, track: 1, cue: 0.8 },
    { saved: { 'practice.defaultCueVolume': '' }, track: 1, cue: 0.8 },
    { saved: { 'practice.defaultCueVolume': '2' }, track: 1, cue: 0.8 },
  ])(
    'falls back to the factory default volumes on startup when a saved volume is missing, corrupt, or out of range (%#)',
    async ({ saved, track, cue }) => {
      const store = createSettingsStore(
        createFakeApi({ listSettings: async () => saved }),
      );

      await store.hydrate();

      expect(store.defaultTrackVolume).toBe(track);
      expect(store.defaultCueVolume).toBe(cue);
      expect(store.error).toBeNull();
    },
  );

  it.each<SavedVolumeRow>([
    {
      saved: {
        'practice.defaultTrackVolume': '0.42',
        'practice.defaultCueVolume': '0',
      },
      track: 0.42,
      cue: 0,
    },
    {
      saved: {
        'practice.defaultTrackVolume': '1',
        'practice.defaultCueVolume': '1',
      },
      track: 1,
      cue: 1,
    },
  ])(
    'uses saved default volumes on startup when they are valid (%#)',
    async ({ saved, track, cue }) => {
      const store = createSettingsStore(
        createFakeApi({ listSettings: async () => saved }),
      );

      await store.hydrate();

      expect(store.defaultTrackVolume).toBe(track);
      expect(store.defaultCueVolume).toBe(cue);
    },
  );

  it.each([0, 0.42, 1])(
    'when the default track volume save is in range, persists it and updates the current default (%#)',
    async (input) => {
      const setSetting = vi
        .fn<SettingsStoreApi['setSetting']>()
        .mockResolvedValue(undefined);
      const store = createSettingsStore(createFakeApi({ setSetting }));

      await store.setDefaultTrackVolume(input);

      expect(setSetting).toHaveBeenCalledWith(
        'practice.defaultTrackVolume',
        String(input),
      );
      expect(store.defaultTrackVolume).toBe(input);
      expect(store.error).toBeNull();
    },
  );

  it.each([-0.1, 1.5, Number.NaN])(
    'when the default track volume save is out of range or not a number, rejects it without persisting (%#)',
    async (input) => {
      const setSetting = vi
        .fn<SettingsStoreApi['setSetting']>()
        .mockResolvedValue(undefined);
      const store = createSettingsStore(createFakeApi({ setSetting }));

      await expect(store.setDefaultTrackVolume(input)).rejects.toMatchObject({
        code: 'invalid_input',
      });

      expect(setSetting).not.toHaveBeenCalled();
      expect(store.defaultTrackVolume).toBe(1);
      expect(store.error?.code).toBe('invalid_input');
    },
  );

  it('when the default cue volume save is in range, persists it and updates the current default', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(createFakeApi({ setSetting }));

    await store.setDefaultCueVolume(0.35);

    expect(setSetting).toHaveBeenCalledWith(
      'practice.defaultCueVolume',
      '0.35',
    );
    expect(store.defaultCueVolume).toBe(0.35);
  });

  it('when the default cue volume save is out of range, rejects it without persisting', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(createFakeApi({ setSetting }));

    await expect(store.setDefaultCueVolume(1.5)).rejects.toMatchObject({
      code: 'invalid_input',
    });

    expect(setSetting).not.toHaveBeenCalled();
    expect(store.defaultCueVolume).toBe(0.8);
  });

  it('when saving a default volume fails, shows the error and keeps the last saved value', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'db', message: 'write failed' });
    const store = createSettingsStore(createFakeApi({ setSetting }));
    await store.setDefaultTrackVolume(0.5);
    expect(store.defaultTrackVolume).toBe(0.5);

    await expect(store.setDefaultTrackVolume(0.7)).rejects.toMatchObject({
      code: 'db',
    });

    expect(store.error?.code).toBe('db');
    expect(store.error?.message).toBe('write failed');
    expect(store.defaultTrackVolume).toBe(0.5);
  });

  it('keeps an interactive default volume change that lands while the startup read is still pending', async () => {
    const read = deferred<Record<string, string>>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => read.promise, setSetting }),
    );

    // The startup read hangs past the caller's bound; the session proceeds
    // and the user changes the default volume before the read ever resolves.
    const hydration = store.hydrate();
    await store.setDefaultTrackVolume(0.3);
    expect(store.defaultTrackVolume).toBe(0.3);

    // The hung read finally resolves with the pre-write persisted value; the
    // late overwrite must not clobber the interactive choice.
    read.resolve({ 'practice.defaultTrackVolume': '0.9' });
    await hydration;

    expect(store.defaultTrackVolume).toBe(0.3);
  });

  it('keeps an interactive default cue volume change that lands while the startup read is still pending', async () => {
    const read = deferred<Record<string, string>>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => read.promise, setSetting }),
    );

    // The startup read hangs past the caller's bound; the session proceeds
    // and the user changes the default cue volume before the read resolves.
    const hydration = store.hydrate();
    await store.setDefaultCueVolume(0.35);
    expect(store.defaultCueVolume).toBe(0.35);

    // The hung read finally resolves with the pre-write persisted value; the
    // late overwrite must not clobber the interactive choice.
    read.resolve({ 'practice.defaultCueVolume': '0.9' });
    await hydration;

    expect(store.defaultCueVolume).toBe(0.35);
  });

  it('keeps an early edit to one setting while still applying saved values for untouched settings', async () => {
    const read = deferred<Record<string, string>>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => read.promise, setSetting }),
    );

    const startup = store.hydrate();
    await store.setPreferredPort('KeyLab 61');

    read.resolve({
      'midi.preferredPort': 'Nord Stage',
      'midi.chordWindowMs': '140',
      'practice.defaultTrackVolume': '0.6',
      'practice.defaultCueVolume': '0.35',
    });
    const applied = await startup;

    expect(applied).toEqual({
      preferredPort: false,
      chordWindowMs: true,
      defaultTrackVolume: true,
      defaultCueVolume: true,
      waveformBeatGridVisible: true,
      waveformWheelMode: true,
    });
    expect(store.preferredPort).toBe('KeyLab 61');
    expect(store.chordWindowMs).toBe(140);
    expect(store.defaultTrackVolume).toBe(0.6);
    expect(store.defaultCueVolume).toBe(0.35);
  });

  it('clears loading for an edited setting immediately while keeping untouched settings loading until initial settings finish loading', async () => {
    const read = deferred<Record<string, string>>();
    const save = deferred<void>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockReturnValue(save.promise);
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => read.promise, setSetting }),
    );

    const startup = store.hydrate();
    expect(store.loading).toEqual({
      chordWindowMs: true,
      preferredPort: true,
      defaultTrackVolume: true,
      defaultCueVolume: true,
      waveformBeatGridVisible: true,
      waveformWheelMode: true,
    });

    const edit = store.setChordWindowMs(150);
    // Loading clears synchronously for the edited field before persistence finishes.
    expect(store.loading).toEqual({
      chordWindowMs: false,
      preferredPort: true,
      defaultTrackVolume: true,
      defaultCueVolume: true,
      waveformBeatGridVisible: true,
      waveformWheelMode: true,
    });

    read.resolve({
      'midi.chordWindowMs': '220',
      'midi.preferredPort': 'Nord Stage',
    });
    await startup;

    expect(store.loading).toEqual({
      chordWindowMs: false,
      preferredPort: false,
      defaultTrackVolume: false,
      defaultCueVolume: false,
      waveformBeatGridVisible: false,
      waveformWheelMode: false,
    });
    expect(store.preferredPort).toBe('Nord Stage');
    expect(store.chordWindowMs).toBe(80);

    save.resolve();
    await edit;
    expect(store.chordWindowMs).toBe(150);
  });

  it('when overlapping initial settings loads finish in order, keeps settings loading until the latest load settles and ignores the older load', async () => {
    const firstRead = deferred<Record<string, string>>();
    const secondRead = deferred<Record<string, string>>();
    let calls = 0;
    const store = createSettingsStore(
      createFakeApi({
        listSettings: () => {
          calls += 1;
          return calls === 1 ? firstRead.promise : secondRead.promise;
        },
      }),
    );

    const first = store.hydrate();
    const second = store.hydrate();

    firstRead.resolve({
      'midi.chordWindowMs': '120',
      'midi.preferredPort': 'Old Port',
    });
    const firstApplied = await first;

    expect(firstApplied).toEqual({
      chordWindowMs: false,
      preferredPort: false,
      defaultTrackVolume: false,
      defaultCueVolume: false,
      waveformBeatGridVisible: false,
      waveformWheelMode: false,
    });
    expect(store.loading).toEqual({
      chordWindowMs: true,
      preferredPort: true,
      defaultTrackVolume: true,
      defaultCueVolume: true,
      waveformBeatGridVisible: true,
      waveformWheelMode: true,
    });
    expect(store.chordWindowMs).toBe(80);
    expect(store.preferredPort).toBeNull();

    secondRead.resolve({
      'midi.chordWindowMs': '190',
      'midi.preferredPort': 'New Port',
    });
    const secondApplied = await second;

    expect(secondApplied).toEqual({
      chordWindowMs: true,
      preferredPort: true,
      defaultTrackVolume: true,
      defaultCueVolume: true,
      waveformBeatGridVisible: true,
      waveformWheelMode: true,
    });
    expect(store.loading).toEqual({
      chordWindowMs: false,
      preferredPort: false,
      defaultTrackVolume: false,
      defaultCueVolume: false,
      waveformBeatGridVisible: false,
      waveformWheelMode: false,
    });
    expect(store.chordWindowMs).toBe(190);
    expect(store.preferredPort).toBe('New Port');
  });

  it('when an older initial settings load finishes after a newer load, ignores the older values', async () => {
    const firstRead = deferred<Record<string, string>>();
    const secondRead = deferred<Record<string, string>>();
    let calls = 0;
    const store = createSettingsStore(
      createFakeApi({
        listSettings: () => {
          calls += 1;
          return calls === 1 ? firstRead.promise : secondRead.promise;
        },
      }),
    );

    const first = store.hydrate();
    const second = store.hydrate();

    secondRead.resolve({
      'midi.chordWindowMs': '190',
      'practice.defaultTrackVolume': '0.5',
    });
    await second;
    expect(store.chordWindowMs).toBe(190);
    expect(store.defaultTrackVolume).toBe(0.5);

    firstRead.resolve({
      'midi.chordWindowMs': '110',
      'practice.defaultTrackVolume': '0.9',
    });
    const firstApplied = await first;

    expect(firstApplied.chordWindowMs).toBe(false);
    expect(firstApplied.defaultTrackVolume).toBe(false);
    expect(store.chordWindowMs).toBe(190);
    expect(store.defaultTrackVolume).toBe(0.5);
  });

  it('still applies saved values when an invalid edit is rejected while initial settings are loading', async () => {
    const read = deferred<Record<string, string>>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => read.promise, setSetting }),
    );

    const startup = store.hydrate();

    await expect(store.setChordWindowMs(999)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    await expect(store.setDefaultTrackVolume(2)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    await expect(store.setDefaultCueVolume(-0.5)).rejects.toMatchObject({
      code: 'invalid_input',
    });

    // Invalid inputs must not suppress loading for those fields.
    expect(store.loading).toEqual({
      chordWindowMs: true,
      preferredPort: true,
      defaultTrackVolume: true,
      defaultCueVolume: true,
      waveformBeatGridVisible: true,
      waveformWheelMode: true,
    });

    read.resolve({
      'midi.chordWindowMs': '160',
      'practice.defaultTrackVolume': '0.55',
      'practice.defaultCueVolume': '0.4',
    });
    const applied = await startup;

    expect(applied.chordWindowMs).toBe(true);
    expect(applied.defaultTrackVolume).toBe(true);
    expect(applied.defaultCueVolume).toBe(true);
    expect(store.chordWindowMs).toBe(160);
    expect(store.defaultTrackVolume).toBe(0.55);
    expect(store.defaultCueVolume).toBe(0.4);
    expect(setSetting).not.toHaveBeenCalled();
  });

  it('when an early edit fails to save, still applies the saved value when initial settings finish loading', async () => {
    const load = deferred<Record<string, string>>();
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockRejectedValueOnce({ code: 'db', message: 'disk full' });
    const store = createSettingsStore(
      createFakeApi({ listSettings: () => load.promise, setSetting }),
    );

    const startup = store.hydrate();
    await expect(store.setChordWindowMs(150)).rejects.toMatchObject({
      code: 'db',
    });

    load.resolve({
      'midi.chordWindowMs': '160',
    });
    const applied = await startup;

    expect(applied.chordWindowMs).toBe(true);
    expect(store.chordWindowMs).toBe(160);
  });

  it('keeps an earlier saved edit when initial settings load again', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const secondLoad = deferred<Record<string, string>>();
    const store = createSettingsStore(
      createFakeApi({
        setSetting,
        listSettings: () => secondLoad.promise,
      }),
    );

    await store.setPreferredPort('KeyLab 61');
    expect(store.preferredPort).toBe('KeyLab 61');

    const reload = store.hydrate();
    // Already-saved field must not re-enter loading, while untouched fields do.
    expect(store.loading.preferredPort).toBe(false);
    expect(store.loading.chordWindowMs).toBe(true);

    secondLoad.resolve({
      'midi.preferredPort': 'Nord Stage',
      'midi.chordWindowMs': '130',
    });
    const applied = await reload;

    expect(applied.preferredPort).toBe(false);
    expect(applied.chordWindowMs).toBe(true);
    expect(store.preferredPort).toBe('KeyLab 61');
    expect(store.chordWindowMs).toBe(130);
    expect(store.loading.preferredPort).toBe(false);
    expect(store.loading.chordWindowMs).toBe(false);
  });

  it.each<{ saved: Record<string, string>; label: string }>([
    { saved: {}, label: 'missing' },
    { saved: { 'waveform.beatGridVisible': 'yes' }, label: 'corrupt' },
    { saved: { 'waveform.beatGridVisible': 'TRUE' }, label: 'wrongly cased' },
    { saved: { 'waveform.beatGridVisible': '1' }, label: 'non-boolean' },
  ])(
    'keeps the beat grid overlay hidden on startup when the saved value is $label',
    async ({ saved }) => {
      const store = createSettingsStore(
        createFakeApi({ listSettings: async () => saved }),
      );

      await store.hydrate();

      expect(store.waveformBeatGridVisible).toBe(false);
      expect(store.error).toBeNull();
    },
  );

  it.each<{ saved: Record<string, string>; expected: boolean }>([
    { saved: { 'waveform.beatGridVisible': 'true' }, expected: true },
    { saved: { 'waveform.beatGridVisible': 'false' }, expected: false },
  ])(
    'loads a saved beat grid overlay value of $expected on startup',
    async ({ saved, expected }) => {
      const store = createSettingsStore(
        createFakeApi({ listSettings: async () => saved }),
      );

      await store.hydrate();

      expect(store.waveformBeatGridVisible).toBe(expected);
    },
  );

  it('persists beat grid overlay changes as boolean strings and updates the current value', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValue(undefined);
    const store = createSettingsStore(createFakeApi({ setSetting }));

    await store.setWaveformBeatGridVisible(true);
    expect(setSetting).toHaveBeenCalledWith('waveform.beatGridVisible', 'true');
    expect(store.waveformBeatGridVisible).toBe(true);

    await store.setWaveformBeatGridVisible(false);
    expect(setSetting).toHaveBeenCalledWith(
      'waveform.beatGridVisible',
      'false',
    );
    expect(store.waveformBeatGridVisible).toBe(false);
    expect(store.error).toBeNull();
  });

  it('round-trips the beat grid overlay value through persistence into a fresh store', async () => {
    const saved: Record<string, string> = {};
    const store = createSettingsStore(
      createFakeApi({
        listSettings: async () => ({ ...saved }),
        setSetting: async (key, value) => {
          saved[key] = value;
        },
      }),
    );

    await store.setWaveformBeatGridVisible(true);

    const reloaded = createSettingsStore(
      createFakeApi({ listSettings: async () => ({ ...saved }) }),
    );
    await reloaded.hydrate();

    expect(reloaded.waveformBeatGridVisible).toBe(true);
  });

  it('when saving the beat grid overlay fails, shows the error and keeps the last saved value', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'db', message: 'write failed' });
    const store = createSettingsStore(createFakeApi({ setSetting }));
    await store.setWaveformBeatGridVisible(true);
    expect(store.waveformBeatGridVisible).toBe(true);

    await expect(store.setWaveformBeatGridVisible(false)).rejects.toMatchObject(
      { code: 'db' },
    );

    expect(store.error?.code).toBe('db');
    expect(store.waveformBeatGridVisible).toBe(true);
  });

  it.each<{ saved: Record<string, string>; label: string }>([
    { saved: {}, label: 'missing' },
    { saved: { 'waveform.wheelMode': 'scroll' }, label: 'unknown' },
    { saved: { 'waveform.wheelMode': 'PAN' }, label: 'wrongly cased' },
    { saved: { 'waveform.wheelMode': ' pan ' }, label: 'padded' },
  ])(
    'falls back to zoom mode on startup when the saved waveform wheel mode is $label',
    async ({ saved }) => {
      const store = createSettingsStore(
        createFakeApi({ listSettings: async () => saved }),
      );

      await store.hydrate();

      expect(store.waveformWheelMode).toBe('zoom');
      expect(store.error).toBeNull();
    },
  );

  it('round-trips waveform wheel mode changes through persistence into a fresh store', async () => {
    const saved: Record<string, string> = {};
    const store = createSettingsStore(
      createFakeApi({
        listSettings: async () => ({ ...saved }),
        setSetting: async (key, value) => {
          saved[key] = value;
        },
      }),
    );

    await store.setWaveformWheelMode('pan');
    expect(saved['waveform.wheelMode']).toBe('pan');
    expect(store.waveformWheelMode).toBe('pan');

    const reloaded = createSettingsStore(
      createFakeApi({ listSettings: async () => ({ ...saved }) }),
    );
    await reloaded.hydrate();

    expect(reloaded.waveformWheelMode).toBe('pan');
  });

  it('keeps the last saved waveform wheel mode and surfaces the error when saving fails', async () => {
    const setSetting = vi
      .fn<SettingsStoreApi['setSetting']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ code: 'db', message: 'write failed' });
    const store = createSettingsStore(createFakeApi({ setSetting }));
    await store.setWaveformWheelMode('pan');
    expect(store.waveformWheelMode).toBe('pan');

    await expect(store.setWaveformWheelMode('zoom')).rejects.toMatchObject({
      code: 'db',
    });

    expect(store.error?.code).toBe('db');
    expect(store.waveformWheelMode).toBe('pan');
  });
});
