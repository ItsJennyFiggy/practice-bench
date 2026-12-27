import { describe, expect, it, vi } from 'vitest';
import type { MidiBindingRecord, PracticeAction } from '../api';
import {
  PRACTICE_ACTIONS,
  createMidiBindingsStore,
  type MidiBindingsApi,
} from './midi-bindings.svelte';

/**
 * Runtime pin of the canonical PascalCase wire format, cross-checked against
 * the `PracticeAction` union in `../api` at compile time: `satisfies` rejects
 * any string outside the union, and `UncoveredAction` fails `npm run check`
 * if the union ever gains a member missing from this list.
 */
const CANONICAL_PRACTICE_ACTIONS = [
  'PlayPause',
  'PreviousTrack',
  'NextTrack',
  'LoopToggle',
  'PrevCheckpoint',
  'RestartCheckpoint',
  'NextCheckpoint',
  'MetronomeToggle',
] as const satisfies readonly PracticeAction[];

type UncoveredAction = Exclude<
  PracticeAction,
  (typeof CANONICAL_PRACTICE_ACTIONS)[number]
>;
const allUnionMembersCovered: UncoveredAction extends never ? true : never =
  true;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function unexpected<K extends keyof MidiBindingsApi>(
  name: K,
): MidiBindingsApi[K] {
  return vi.fn(async () => {
    throw new Error(`Unexpected ${name} call`);
  }) as unknown as MidiBindingsApi[K];
}

function createFakeApi(
  overrides: Partial<MidiBindingsApi> = {},
): MidiBindingsApi {
  return {
    listMidiBindings: unexpected('listMidiBindings'),
    upsertGlobalMidiBinding: unexpected('upsertGlobalMidiBinding'),
    deleteGlobalMidiBinding: unexpected('deleteGlobalMidiBinding'),
    upsertSongMidiOverride: unexpected('upsertSongMidiOverride'),
    resetSongMidiOverride: unexpected('resetSongMidiOverride'),
    syncMidiBindings: unexpected('syncMidiBindings'),
    ...overrides,
  };
}

function makeRecord(
  id: string,
  action: PracticeAction,
  triggerSpec: string | null,
  songId: string | null = null,
  disabled = false,
): MidiBindingRecord {
  return { id, song_id: songId, action, trigger_spec: triggerSpec, disabled };
}

describe('MidiBindingsStore', () => {
  it('resolves global, song override, disabled, and unbound actions when loading a song', async () => {
    const syncSpy = vi.fn(async () => undefined);
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [
          makeRecord('g1', 'PlayPause', '{"Note":60}'),
          makeRecord(
            'g2',
            'LoopToggle',
            '{"ControlChange":{"controller":64,"threshold":64}}',
          ),
          makeRecord('g3', 'NextCheckpoint', '{"Note":62}'),
          makeRecord('s1', 'LoopToggle', '{"Chord":[60,64]}', 'song-1'),
          makeRecord('s2', 'NextCheckpoint', null, 'song-1', true),
        ],
        syncMidiBindings: syncSpy,
      }),
    );

    await store.loadForSong('song-1');

    expect(syncSpy).toHaveBeenCalledWith('song-1');
    expect(store.loading).toBe(false);
    expect(store.activeSongId).toBe('song-1');

    const byAction = new Map(store.effectiveBindings.map((b) => [b.action, b]));
    expect(byAction.get('PlayPause')).toMatchObject({
      origin: 'global',
      label: 'C4',
    });
    expect(byAction.get('LoopToggle')).toMatchObject({
      origin: 'override',
      label: 'C4 + E4',
      globalLabel: 'Sustain (CC64)',
    });
    expect(byAction.get('NextCheckpoint')).toMatchObject({
      origin: 'disabled',
      label: null,
      globalLabel: 'D4',
    });
    expect(byAction.get('PreviousTrack')).toMatchObject({
      origin: 'unbound',
      label: null,
    });
    expect(byAction.get('RestartCheckpoint')).toMatchObject({
      origin: 'unbound',
      label: null,
    });
  });

  it('keeps the previous song bindings when loading a song fails, then clears the error on recovery', async () => {
    const initial = [makeRecord('g1', 'PlayPause', '{"Note":60}')];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async (songId) => {
          if (songId === 'bad-song') {
            throw { code: 'not_found', message: 'song missing' };
          }
          return initial;
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    await expect(store.loadForSong('bad-song')).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(store.loading).toBe(false);
    expect(store.activeSongId).toBe('song-1');
    expect(store.records).toEqual(initial);
    expect(store.error?.code).toBe('not_found');

    await store.loadForSong('song-2');
    expect(store.activeSongId).toBe('song-2');
    expect(store.error).toBeNull();
  });

  it('keeps the newest song’s bindings when rapid song switches finish out of order', async () => {
    const listGate = deferred<MidiBindingRecord[]>();
    const syncEntered = deferred<void>();
    const syncGate = deferred<void>();
    const fastRecords = [
      makeRecord('s3', 'NextCheckpoint', '{"Note":67}', 's3'),
    ];
    const synced: (string | null | undefined)[] = [];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async (songId) => {
          if (songId === 's1') return listGate.promise;
          return songId === 's2' ? [] : fastRecords;
        },
        syncMidiBindings: async (songId) => {
          synced.push(songId);
          if (songId === 's2') {
            syncEntered.resolve();
            await syncGate.promise;
          }
        },
      }),
    );

    const load1 = store.loadForSong('s1');
    const load2 = store.loadForSong('s2');
    await syncEntered.promise;
    expect(synced).toEqual(['s2']);

    const load3 = store.loadForSong('s3');
    listGate.resolve([makeRecord('s1', 'PlayPause', '{"Note":60}', 's1')]);
    await Promise.resolve();
    expect(synced).toEqual(['s2']);

    syncGate.resolve();
    await Promise.all([load1, load2, load3]);

    expect(synced).toEqual(['s2', 's3']);
    expect(store.loading).toBe(false);
    expect(store.activeSongId).toBe('s3');
    expect(store.records).toEqual(fastRecords);
  });

  it('syncs only the newest song to the MIDI engine when song switches overlap', async () => {
    const sync1Entered = deferred<void>();
    const sync1Gate = deferred<void>();
    const list3Gate = deferred<MidiBindingRecord[]>();
    const synced: (string | null | undefined)[] = [];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async (songId) => {
          if (songId === 's3') return list3Gate.promise;
          return [
            makeRecord(
              `r-${songId}`,
              'PlayPause',
              '{"Note":60}',
              songId ?? null,
            ),
          ];
        },
        syncMidiBindings: async (songId) => {
          synced.push(songId);
          if (songId === 's1') {
            sync1Entered.resolve();
            await sync1Gate.promise;
          }
        },
      }),
    );

    const load1 = store.loadForSong('s1');
    await sync1Entered.promise;
    expect(synced).toEqual(['s1']);

    // s2 finishes listing and queues its backend sync behind s1.
    const load2 = store.loadForSong('s2');
    await Promise.resolve();
    await Promise.resolve();

    // s3 advances the load token before s1's sync releases.
    const load3 = store.loadForSong('s3');
    list3Gate.resolve([
      makeRecord('r-s3', 'NextCheckpoint', '{"Note":67}', 's3'),
    ]);

    sync1Gate.resolve();
    await Promise.all([load1, load2, load3]);

    expect(synced).toEqual(['s1', 's3']);
    expect(store.activeSongId).toBe('s3');
    expect(store.loading).toBe(false);
  });

  it('saves a global binding and refreshes backend bindings when a valid trigger is provided', async () => {
    let stored: MidiBindingRecord[] = [];
    const syncSpy = vi.fn(async () => undefined);
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertGlobalMidiBinding: async (action, triggerSpec) => {
          const rec = makeRecord('g1', action, triggerSpec);
          stored = [rec];
          return rec;
        },
        syncMidiBindings: syncSpy,
      }),
    );

    await store.saveGlobalBinding('PlayPause', { Chord: [67, 60, 67] });

    expect(stored[0].trigger_spec).toBe('{"Chord":[60,67]}');
    expect(syncSpy).toHaveBeenCalledWith(null);
    expect(
      store.effectiveBindings.find((b) => b.action === 'PlayPause')?.label,
    ).toBe('C4 + G4');
  });

  it('leaves existing bindings unchanged and surfaces invalid_input when a trigger is invalid', async () => {
    const initial = [makeRecord('g1', 'PlayPause', '{"Note":60}')];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => initial,
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    await expect(
      store.saveGlobalBinding('PlayPause', { Chord: [60] }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    expect(store.records).toEqual(initial);
    expect(store.error?.code).toBe('invalid_input');
  });

  it('applies overlapping binding edits in order and keeps accepting edits when one fails', async () => {
    const gate = deferred<void>();
    const calls: string[] = [];
    let stored: MidiBindingRecord[] = [
      makeRecord('g1', 'PlayPause', '{"Note":60}'),
    ];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertGlobalMidiBinding: async (action, spec) => {
          calls.push(`upsert:${action}`);
          if (action === 'PlayPause') await gate.promise;
          const rec = makeRecord(`id-${action}`, action, spec);
          stored = [...stored.filter((r) => r.action !== action), rec];
          return rec;
        },
        deleteGlobalMidiBinding: async (action) => {
          calls.push(`delete:${action}`);
          if (action === 'LoopToggle') {
            throw { code: 'db', message: 'busy' };
          }
          stored = stored.filter((r) => r.action !== action);
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    const first = store.saveGlobalBinding('PlayPause', { Note: 62 });
    const failing = store.removeGlobalBinding('LoopToggle');
    const later = store.removeGlobalBinding('PlayPause');
    await Promise.resolve();
    expect(calls).toEqual(['upsert:PlayPause']);

    gate.resolve();
    await first;
    await expect(failing).rejects.toMatchObject({ code: 'db' });
    await later;

    expect(calls).toEqual([
      'upsert:PlayPause',
      'delete:LoopToggle',
      'delete:PlayPause',
    ]);
    expect(store.records).toEqual([]);
    expect(store.error).toBeNull();
  });

  it('applies a song override and falls back to the global binding when reset', async () => {
    let stored: MidiBindingRecord[] = [
      makeRecord('g1', 'LoopToggle', '{"Note":64}'),
    ];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertSongMidiOverride: async ({
          songId,
          action,
          triggerSpec,
          disabled,
        }) => {
          const rec = makeRecord(
            's1',
            action,
            triggerSpec ?? null,
            songId,
            disabled,
          );
          stored = [stored[0], rec];
          return rec;
        },
        resetSongMidiOverride: async (songId, action) => {
          stored = stored.filter(
            (r) => !(r.song_id === songId && r.action === action),
          );
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    await store.saveSongOverride({
      songId: 'song-1',
      action: 'LoopToggle',
      trigger: { Note: 67 },
      disabled: false,
    });
    expect(
      store.effectiveBindings.find((b) => b.action === 'LoopToggle'),
    ).toMatchObject({ origin: 'override', label: 'G4', globalLabel: 'E4' });

    await store.resetSongOverride('song-1', 'LoopToggle');
    expect(
      store.effectiveBindings.find((b) => b.action === 'LoopToggle'),
    ).toMatchObject({ origin: 'global', label: 'E4' });
  });

  it('silences a global binding for one song when a disabled override is saved', async () => {
    let stored: MidiBindingRecord[] = [
      makeRecord('g1', 'LoopToggle', '{"Note":64}'),
    ];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertSongMidiOverride: async ({
          songId,
          action,
          triggerSpec,
          disabled,
        }) => {
          const rec = makeRecord(
            's1',
            action,
            triggerSpec ?? null,
            songId,
            disabled,
          );
          stored = [stored[0], rec];
          return rec;
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    await store.saveSongOverride({
      songId: 'song-1',
      action: 'LoopToggle',
      disabled: true,
    });

    expect(
      store.effectiveBindings.find((b) => b.action === 'LoopToggle'),
    ).toMatchObject({ origin: 'disabled', label: null, globalLabel: 'E4' });
  });

  it('when a valid MIDI trigger arrives, saves a global MIDI binding and stops listening for MIDI bindings', async () => {
    let stored: MidiBindingRecord[] = [];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertGlobalMidiBinding: async (action, triggerSpec) => {
          const rec = makeRecord('g1', action, triggerSpec);
          stored = [rec];
          return rec;
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    store.enterMapMode();
    expect(store.armGlobalAction('PlayPause')).toBe(true);

    const saved = await store.captureTrigger({ Note: 60 });

    expect(saved?.action).toBe('PlayPause');
    expect(store.armedTarget).toBeNull();
    expect(store.mapModeActive).toBe(true);
    expect(
      store.effectiveBindings.find((b) => b.action === 'PlayPause'),
    ).toMatchObject({ origin: 'global', label: 'C4' });
  });

  it('when a valid MIDI trigger arrives, saves a per-song MIDI binding and stops listening for MIDI bindings', async () => {
    let stored: MidiBindingRecord[] = [];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertSongMidiOverride: async ({
          songId,
          action,
          triggerSpec,
          disabled,
        }) => {
          const rec = makeRecord(
            's1',
            action,
            triggerSpec ?? null,
            songId,
            disabled,
          );
          stored = [rec];
          return rec;
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    store.enterMapMode();
    expect(store.armSongAction('NextTrack')).toBe(true);

    await store.captureTrigger({ Note: 69 });

    expect(store.armedTarget).toBeNull();
    expect(
      store.effectiveBindings.find((b) => b.action === 'NextTrack'),
    ).toMatchObject({ origin: 'override', label: 'A4' });
  });

  it('when a pedal-combo trigger arrives, saves the normalized combo spec and shows its pedal-plus-notes label', async () => {
    let stored: MidiBindingRecord[] = [];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertGlobalMidiBinding: async (action, triggerSpec) => {
          const rec = makeRecord('g1', action, triggerSpec);
          stored = [rec];
          return rec;
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    store.enterMapMode();
    expect(store.armGlobalAction('PlayPause')).toBe(true);

    const saved = await store.captureTrigger({
      PedalCombo: { controller: 64, threshold: 64, notes: [64, 60, 64] },
    });

    expect(saved?.trigger_spec).toBe(
      '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60,64]}}',
    );
    expect(store.armedTarget).toBeNull();
    expect(
      store.effectiveBindings.find((b) => b.action === 'PlayPause'),
    ).toMatchObject({ origin: 'global', label: 'Sustain (CC64) + C4 + E4' });
  });

  it('when no song is selected, does not listen for song-level MIDI bindings and shows an error', () => {
    const store = createMidiBindingsStore(createFakeApi());

    store.enterMapMode();
    expect(store.armSongAction('PlayPause')).toBe(false);

    expect(store.armedTarget).toBeNull();
    expect(store.error?.code).toBe('invalid_input');
  });

  it('when an invalid MIDI trigger arrives, continues listening for a new MIDI binding for the same action and shows an error', async () => {
    const initial = [makeRecord('g1', 'PlayPause', '{"Note":60}')];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => initial,
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    store.enterMapMode();
    store.armGlobalAction('PlayPause');

    await expect(store.captureTrigger({ Chord: [60] })).rejects.toMatchObject({
      code: 'invalid_input',
    });

    expect(store.armedTarget).toEqual({
      scope: 'global',
      songId: null,
      action: 'PlayPause',
    });
    expect(store.records).toEqual(initial);
    expect(store.error?.code).toBe('invalid_input');
  });

  it('stops listening for a song-level MIDI binding when switching to another song', async () => {
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [],
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    store.enterMapMode();
    store.armSongAction('PlayPause');
    expect(store.armedTarget).not.toBeNull();

    await store.loadForSong('song-2');
    expect(store.armedTarget).toBeNull();
    expect(store.mapModeActive).toBe(true);
  });

  it('ignores incoming MIDI triggers without saving anything when no action is listening for a MIDI binding', async () => {
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [],
        upsertGlobalMidiBinding: async (action, spec) =>
          makeRecord('g1', action, spec),
        syncMidiBindings: async () => undefined,
      }),
    );

    store.enterMapMode();
    expect(await store.captureTrigger({ Note: 60 })).toBeNull();

    store.exitMapMode();
    expect(await store.captureTrigger({ Note: 60 })).toBeNull();
    expect(store.error).toBeNull();

    // Positive control: with an action listening, the same trigger commits.
    store.enterMapMode();
    store.armGlobalAction('PlayPause');
    const committed = await store.captureTrigger({ Note: 60 });
    expect(committed?.action).toBe('PlayPause');
  });

  it('keeps listening for the newly selected action even if the previous MIDI binding is still saving', async () => {
    const saveGate = deferred<void>();
    let stored: MidiBindingRecord[] = [];
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [...stored],
        upsertGlobalMidiBinding: async (action, spec) => {
          await saveGate.promise;
          const rec = makeRecord('g1', action, spec);
          stored = [rec];
          return rec;
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    store.enterMapMode();
    store.armGlobalAction('PlayPause');
    const saving = store.captureTrigger({ Note: 60 });
    store.armGlobalAction('LoopToggle');

    saveGate.resolve();
    await saving;

    expect(store.armedTarget).toEqual({
      scope: 'global',
      songId: null,
      action: 'LoopToggle',
    });
    expect(
      store.effectiveBindings.find((b) => b.action === 'PlayPause'),
    ).toMatchObject({ origin: 'global', label: 'C4' });
  });

  it('when saving a mapped trigger fails, stays in MIDI Map Mode and leaves existing MIDI bindings unchanged', async () => {
    const initial = [makeRecord('g1', 'PlayPause', '{"Note":60}')];
    let shouldFail = true;
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => initial,
        upsertGlobalMidiBinding: async (action, spec) => {
          if (shouldFail) throw { code: 'db', message: 'write failed' };
          return makeRecord('g2', action, spec);
        },
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    store.enterMapMode();
    store.armGlobalAction('LoopToggle');

    await expect(store.captureTrigger({ Note: 64 })).rejects.toMatchObject({
      code: 'db',
    });

    expect(store.mapModeActive).toBe(true);
    expect(store.armedTarget).toBeNull();
    expect(store.records).toEqual(initial);
    expect(store.error?.code).toBe('db');

    shouldFail = false;
    store.armGlobalAction('LoopToggle');
    await store.captureTrigger({ Note: 65 });
    expect(store.error).toBeNull();
  });

  it('stops listening for a global MIDI binding the moment another song is selected, before the new song’s bindings finish loading', async () => {
    const song2Load = deferred<MidiBindingRecord[]>();
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: (songId) =>
          songId === 'song-2' ? song2Load.promise : Promise.resolve([]),
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    store.enterMapMode();
    store.armGlobalAction('PlayPause');
    expect(store.armedTarget).not.toBeNull();

    const pending = store.loadForSong('song-2');
    // Cancelled synchronously at selection-change time, not after the load.
    expect(store.armedTarget).toBeNull();

    song2Load.resolve([]);
    await pending;
    expect(store.armedTarget).toBeNull();
    expect(store.mapModeActive).toBe(true);

    // Positive control: map mode is still live and a fresh arm sticks.
    expect(store.armGlobalAction('LoopToggle')).toBe(true);
    expect(store.armedTarget).toEqual({
      scope: 'global',
      songId: null,
      action: 'LoopToggle',
    });
  });

  it('keeps listening for a global MIDI binding when the same song’s bindings are reloaded', async () => {
    const store = createMidiBindingsStore(
      createFakeApi({
        listMidiBindings: async () => [],
        syncMidiBindings: async () => undefined,
      }),
    );

    await store.loadForSong('song-1');
    store.enterMapMode();
    store.armGlobalAction('PlayPause');

    await store.loadForSong('song-1');

    expect(store.armedTarget).toEqual({
      scope: 'global',
      songId: null,
      action: 'PlayPause',
    });
  });

  it('lists exactly the eight canonical PascalCase practice actions of the IPC contract', () => {
    expect(allUnionMembersCovered).toBe(true);
    expect([...PRACTICE_ACTIONS]).toEqual([...CANONICAL_PRACTICE_ACTIONS]);
  });
});
