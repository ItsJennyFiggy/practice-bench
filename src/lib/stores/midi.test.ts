import { describe, expect, it, vi } from 'vitest';
import type { MidiIngestResult, PracticeAction } from '../api';
import { createMidiStore, type MidiStoreApi } from './midi.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function unexpected<K extends keyof MidiStoreApi>(name: K): MidiStoreApi[K] {
  return vi.fn(async () => {
    throw new Error(`Unexpected ${name} call`);
  }) as unknown as MidiStoreApi[K];
}

function createFakeApi(overrides: Partial<MidiStoreApi> = {}): MidiStoreApi {
  return {
    listMidiPorts: unexpected('listMidiPorts'),
    getMidiStatus: unexpected('getMidiStatus'),
    selectMidiPort: unexpected('selectMidiPort'),
    reconcileMidiPorts: unexpected('reconcileMidiPorts'),
    disconnectMidiPort: unexpected('disconnectMidiPort'),
    setMidiChordWindow: unexpected('setMidiChordWindow'),
    pollExpiredMidiActions: unexpected('pollExpiredMidiActions'),
    clearPendingMidiNotes: unexpected('clearPendingMidiNotes'),
    listenMidiInput: unexpected('listenMidiInput'),
    ...overrides,
  };
}

describe('MidiStore', () => {
  it('loads connection status, preferred port, and monitor entries via refreshStatus', async () => {
    const store = createMidiStore(
      createFakeApi({
        getMidiStatus: async () => ({
          status: { Connected: { port_name: 'Nord Stage' } },
          preferred_port: 'Nord Stage',
          monitor_entries: ['NoteOn C4', 'CC64 127'],
        }),
      }),
    );

    await store.refreshStatus();

    expect(store.connectedPort).toBe('Nord Stage');
    expect(store.preferredPort).toBe('Nord Stage');
    expect(store.monitorEntries).toEqual(['NoteOn C4', 'CC64 127']);
  });

  it('ignores an out-of-order port list and clears loading only when the newest refresh settles', async () => {
    const first = deferred<string[]>();
    let call = 0;
    const store = createMidiStore(
      createFakeApi({
        listMidiPorts: () => {
          call += 1;
          return call === 1 ? first.promise : Promise.resolve(['IAC Driver']);
        },
      }),
    );

    const initial = store.refreshPorts();
    await store.refreshPorts();

    expect(store.loadingPorts).toBe(true);
    expect(store.ports).toEqual(['IAC Driver']);

    first.resolve(['Stale Controller']);
    await initial;

    expect(store.loadingPorts).toBe(false);
    expect(store.ports).toEqual(['IAC Driver']);
  });

  it('applies overlapping port selection and disconnect calls in order and keeps prior state when selection fails', async () => {
    const selectGate = deferred<void>();
    const calls: string[] = [];
    const store = createMidiStore(
      createFakeApi({
        selectMidiPort: async (port) => {
          calls.push(`select:${port ?? 'null'}`);
          if (calls.length === 1) {
            await selectGate.promise;
          }
          if (port === 'KeyLab 61') {
            return { Connected: { port_name: 'KeyLab 61' } };
          }
          throw { code: 'midi_port_not_found', message: 'port missing' };
        },
        disconnectMidiPort: async () => {
          calls.push('disconnect');
          return 'Disconnected';
        },
      }),
    );

    const first = store.selectPort('KeyLab 61');
    const disconnect = store.disconnectPort();
    await Promise.resolve();
    expect(calls).toEqual(['select:KeyLab 61']);

    selectGate.resolve();
    await Promise.all([first, disconnect]);
    expect(calls).toEqual(['select:KeyLab 61', 'disconnect']);
    expect(store.status).toBe('Disconnected');
    expect(store.connectedPort).toBeNull();

    await store.selectPort('KeyLab 61');
    await expect(store.selectPort('Broken')).rejects.toMatchObject({
      code: 'midi_port_not_found',
    });
    expect(store.connectedPort).toBe('KeyLab 61');
    expect(store.preferredPort).toBe('KeyLab 61');
    expect(store.error?.code).toBe('midi_port_not_found');
  });

  it('updates connection status on reconcilePorts without clearing an existing write error', async () => {
    const store = createMidiStore(
      createFakeApi({
        setMidiChordWindow: async () => {
          throw { code: 'invalid_input', message: 'bad window' };
        },
        reconcileMidiPorts: async () => ({
          Connected: { port_name: 'USB Pedal' },
        }),
      }),
    );

    await expect(store.setChordWindow(0)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    await store.reconcilePorts();

    expect(store.connectedPort).toBe('USB Pedal');
    expect(store.error?.code).toBe('invalid_input');
  });

  it('ignores an older status snapshot that resolves after a newer port selection', async () => {
    const staleStatus = deferred<{
      status: 'Disconnected';
      preferred_port: string | null;
      monitor_entries: string[];
    }>();
    const store = createMidiStore(
      createFakeApi({
        getMidiStatus: () => staleStatus.promise,
        selectMidiPort: async (port) => ({
          Connected: { port_name: port ?? 'USB Keyboard' },
        }),
      }),
    );

    const refreshing = store.refreshStatus();
    await store.selectPort('USB Keyboard');

    staleStatus.resolve({
      status: 'Disconnected',
      preferred_port: null,
      monitor_entries: ['Stale Note'],
    });
    await refreshing;

    expect(store.connectedPort).toBe('USB Keyboard');
    expect(store.preferredPort).toBe('USB Keyboard');
    expect(store.monitorEntries).toEqual([]);
  });

  it('keeps the previous chord window when changing it fails', async () => {
    const setWindow = vi
      .fn<MidiStoreApi['setMidiChordWindow']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({
        code: 'invalid_input',
        message: 'out of range',
      });
    const store = createMidiStore(
      createFakeApi({ setMidiChordWindow: setWindow }),
    );

    await store.setChordWindow(120);
    expect(store.chordWindowMs).toBe(120);

    await expect(store.setChordWindow(5000)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(store.chordWindowMs).toBe(120);
  });

  it('appends live MIDI monitor entries capped at 50 and dispatches triggered actions', async () => {
    let emit!: (result: MidiIngestResult) => void;
    const unlisten = vi.fn();
    const onInput = vi.fn();
    const onActions = vi.fn();
    const store = createMidiStore(
      createFakeApi({
        listenMidiInput: async (handler) => {
          emit = handler;
          return unlisten;
        },
      }),
    );

    await store.startListening({ onInput, onActions });
    expect(store.listening).toBe(true);

    for (let i = 1; i <= 52; i += 1) {
      emit({
        event: null,
        monitor_entry: `Entry ${i}`,
        triggered_actions: i === 52 ? ['PlayPause', 'LoopToggle'] : [],
      });
    }

    expect(store.monitorEntries).toHaveLength(50);
    expect(store.monitorEntries[0]).toBe('Entry 3');
    expect(store.monitorEntries[49]).toBe('Entry 52');
    expect(onInput).toHaveBeenCalledTimes(52);
    expect(onActions).toHaveBeenCalledTimes(1);
    expect(onActions).toHaveBeenCalledWith(['PlayPause', 'LoopToggle']);

    store.stopListening();
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(store.listening).toBe(false);
  });

  it('detaches a late-resolving listener when stopListening is called before listenMidiInput finishes', async () => {
    const gate = deferred<() => void>();
    const lateUnlisten = vi.fn();
    const store = createMidiStore(
      createFakeApi({ listenMidiInput: () => gate.promise }),
    );

    const attaching = store.startListening();
    store.stopListening();
    gate.resolve(lateUnlisten);
    await attaching;

    expect(lateUnlisten).toHaveBeenCalledTimes(1);
    expect(store.listening).toBe(false);
  });

  it('forwards expired chord actions from pollExpiredActions without clearing an existing write error', async () => {
    const actions: PracticeAction[] = ['PrevCheckpoint'];
    const onActions = vi.fn();
    const store = createMidiStore(
      createFakeApi({
        setMidiChordWindow: async () => {
          throw { code: 'invalid_input', message: 'bad window' };
        },
        pollExpiredMidiActions: async () => actions,
      }),
    );

    await expect(store.setChordWindow(0)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    const polled = await store.pollExpiredActions(onActions);

    expect(polled).toEqual(['PrevCheckpoint']);
    expect(onActions).toHaveBeenCalledWith(['PrevCheckpoint']);
    expect(store.error?.code).toBe('invalid_input');
  });

  it('when chord-expiry polling repeats the same failure, keeps the original error banner even though a different failure replaces it', async () => {
    let message = 'poll failed';
    const store = createMidiStore(
      createFakeApi({
        pollExpiredMidiActions: async () => {
          throw { code: 'internal', message };
        },
      }),
    );

    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    const firstBanner = store.error;
    expect(firstBanner?.message).toBe('poll failed');

    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.error).toBe(firstBanner);

    message = 'another failure';
    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.error?.message).toBe('another failure');
  });

  it('when a chord-expiry poll error is dismissed, the same persistent failure stays quiet even though a failure after recovery surfaces it', async () => {
    let failPolls = true;
    const store = createMidiStore(
      createFakeApi({
        pollExpiredMidiActions: async () => {
          if (failPolls) {
            throw { code: 'internal', message: 'poll failed' };
          }
          return [];
        },
      }),
    );

    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.error?.message).toBe('poll failed');

    store.clearError();
    expect(store.error).toBeNull();

    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.error).toBeNull();

    failPolls = false;
    await store.pollExpiredActions();
    failPolls = true;
    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.error?.message).toBe('poll failed');
  });

  it('when a chord-expiry poll still in flight at dismissal fails late, the same failure on the next poll still surfaces', async () => {
    const latePoll = deferred<PracticeAction[]>();
    let pollCount = 0;
    const store = createMidiStore(
      createFakeApi({
        pollExpiredMidiActions: () => {
          pollCount += 1;
          if (pollCount === 2) {
            return latePoll.promise;
          }
          return Promise.reject({
            code: 'internal',
            message: pollCount === 1 ? 'first failure' : 'poll failed',
          });
        },
      }),
    );

    // Positive control: an unblocked first failure surfaces.
    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.error?.message).toBe('first failure');

    // A second poll is in flight when the banner is dismissed; the dismissal
    // advances the epoch past that poll's sequence number.
    const inFlight = store.pollExpiredActions();
    store.clearError();
    expect(store.error).toBeNull();

    // The late rejection is correctly fenced out by the epoch...
    latePoll.reject({ code: 'internal', message: 'poll failed' });
    await expect(inFlight).rejects.toMatchObject({ code: 'internal' });
    expect(store.error).toBeNull();

    // ...and must not consume the once-per-distinct-error dedupe budget, so
    // the same failure on the next poll still surfaces.
    await expect(store.pollExpiredActions()).rejects.toMatchObject({
      code: 'internal',
    });
    expect(store.error?.message).toBe('poll failed');
  });

  it('when a saved chord window is applied at startup, requests the backend update and remembers the new value', async () => {
    const setWindow = vi
      .fn<MidiStoreApi['setMidiChordWindow']>()
      .mockResolvedValue(undefined);
    const store = createMidiStore(
      createFakeApi({ setMidiChordWindow: setWindow }),
    );

    const applied = await store.applyHydratedChordWindow(150);

    expect(applied).toBe(true);
    expect(setWindow).toHaveBeenCalledWith(150);
    expect(store.chordWindowMs).toBe(150);
  });

  it('keeps the current chord window and stays quiet when applying a saved value fails', async () => {
    const setWindow = vi
      .fn<MidiStoreApi['setMidiChordWindow']>()
      .mockRejectedValue({ code: 'invalid_input', message: 'out of range' });
    const store = createMidiStore(
      createFakeApi({ setMidiChordWindow: setWindow }),
    );

    const applied = await store.applyHydratedChordWindow(501);

    expect(applied).toBe(false);
    expect(store.chordWindowMs).toBe(80);
    expect(store.error).toBeNull();

    // Positive control: an interactive write on this same store surfaces its
    // failure, so the quiet startup apply above is not vacuous silence.
    await expect(store.setChordWindow(300)).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(store.error?.code).toBe('invalid_input');
  });

  it('keeps an early chord window change even when startup later tries to apply a saved window', async () => {
    const setWindow = vi
      .fn<MidiStoreApi['setMidiChordWindow']>()
      .mockResolvedValue(undefined);
    const store = createMidiStore(
      createFakeApi({ setMidiChordWindow: setWindow }),
    );

    await store.setChordWindow(140);
    setWindow.mockClear();

    const applied = await store.applyHydratedChordWindow(90);

    expect(applied).toBe(false);
    expect(setWindow).not.toHaveBeenCalled();
    expect(store.chordWindowMs).toBe(140);
  });

  it('when a saved preferred port is applied at startup, requests connecting it and remembers the port', async () => {
    const selectPort = vi
      .fn<MidiStoreApi['selectMidiPort']>()
      .mockResolvedValueOnce({ Connected: { port_name: 'Nord Stage' } });
    const store = createMidiStore(
      createFakeApi({ selectMidiPort: selectPort }),
    );

    expect(await store.applyHydratedPreferredPort('Nord Stage')).toBe(true);
    expect(selectPort).toHaveBeenCalledWith('Nord Stage');
    expect(store.connectedPort).toBe('Nord Stage');
    expect(store.preferredPort).toBe('Nord Stage');
  });

  it('stays quiet and leaves preferred port unset when connecting a saved port at startup fails', async () => {
    const store = createMidiStore(
      createFakeApi({
        selectMidiPort: vi.fn().mockRejectedValue({
          code: 'midi_connect',
          message: 'port unavailable',
        }),
      }),
    );

    expect(await store.applyHydratedPreferredPort('Missing Port')).toBe(false);
    expect(store.error).toBeNull();
    expect(store.preferredPort).toBeNull();
  });

  it('surfaces connection errors when the user explicitly selects an unavailable MIDI port', async () => {
    const store = createMidiStore(
      createFakeApi({
        selectMidiPort: vi.fn().mockRejectedValue({
          code: 'midi_connect',
          message: 'port unavailable',
        }),
      }),
    );

    await expect(store.selectPort('Missing Port')).rejects.toMatchObject({
      code: 'midi_connect',
    });
    expect(store.error?.code).toBe('midi_connect');
  });

  it('keeps an early MIDI port selection even when startup tries to apply the saved preferred port', async () => {
    const selectPort = vi
      .fn<MidiStoreApi['selectMidiPort']>()
      .mockResolvedValue({ Connected: { port_name: 'KeyLab 61' } });
    const store = createMidiStore(
      createFakeApi({ selectMidiPort: selectPort }),
    );

    await store.selectPort('KeyLab 61');
    selectPort.mockClear();

    const applied = await store.applyHydratedPreferredPort('Nord Stage');

    expect(applied).toBe(false);
    expect(selectPort).not.toHaveBeenCalled();
    expect(store.preferredPort).toBe('KeyLab 61');
  });

  it('keeps an early MIDI disconnect even when startup tries to apply the saved preferred port', async () => {
    const selectPort = vi
      .fn<MidiStoreApi['selectMidiPort']>()
      .mockResolvedValue({ Connected: { port_name: 'Nord Stage' } });
    const disconnectPort = vi
      .fn<MidiStoreApi['disconnectMidiPort']>()
      .mockResolvedValue('Disconnected');
    const store = createMidiStore(
      createFakeApi({
        selectMidiPort: selectPort,
        disconnectMidiPort: disconnectPort,
      }),
    );

    await store.disconnectPort();

    const applied = await store.applyHydratedPreferredPort('Nord Stage');

    expect(applied).toBe(false);
    expect(selectPort).not.toHaveBeenCalled();
    expect(store.connectedPort).toBeNull();
  });

  it('keeps a user MIDI port selection made while startup port reconnection is still in progress', async () => {
    const reconcileGate = deferred<'Disconnected'>();
    const selectedPorts: Array<string | null | undefined> = [];
    const store = createMidiStore(
      createFakeApi({
        reconcileMidiPorts: () => reconcileGate.promise,
        selectMidiPort: async (port) => {
          selectedPorts.push(port);
          return port ? { Connected: { port_name: port } } : 'Disconnected';
        },
      }),
    );

    const reconciling = store.reconcilePorts();
    const startupApply = store.applyHydratedPreferredPort('Nord Stage');
    const userSelection = store.selectPort('KeyLab 61');

    reconcileGate.resolve('Disconnected');
    const [applied] = await Promise.all([
      startupApply,
      reconciling,
      userSelection,
    ]);

    expect(applied).toBe(false);
    expect(selectedPorts).toEqual(['KeyLab 61']);
    expect(store.preferredPort).toBe('KeyLab 61');
    expect(store.connectedPort).toBe('KeyLab 61');
  });
});
