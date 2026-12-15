import { describe, expect, it, vi } from 'vitest';
import type { MidiBindingRecord, PracticeAction } from '../api';
import {
  createMidiBindingsStore,
  type MidiBindingsApi,
} from './midi-bindings.svelte';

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

  it('ignores out-of-order binding loads and keeps backend sync ordered when switching songs rapidly', async () => {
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
});
