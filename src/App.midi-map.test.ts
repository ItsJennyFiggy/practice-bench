import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MidiBindingRecord } from './lib/api';
import {
  deferred,
  makeCheckpoint,
  makeSong,
  makeTrack,
  resetAppApiMocks,
  waitOutMidiHazardWindow,
} from './test/app-test-harness';

const apiMocks = await vi.hoisted(async () => {
  const { createAppApiMocks } = await import('./test/app-test-harness');
  return createAppApiMocks();
});

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    ...apiMocks,
  };
});

import App from './App.svelte';

describe('App MIDI Map Mode and learn capture behavior', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
    resetAppApiMocks(apiMocks);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  it('opens MIDI Map Mode from the transport dock and swaps the right inspector to MIDI mappings', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[aria-label="Checkpoints"]')).not.toBeNull();
    });

    const midiBtn =
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;
    midiBtn.click();
    flushSync();

    expect(midiBtn.getAttribute('aria-pressed')).toBe('true');
    expect(
      target.querySelector('[aria-label="MIDI Map Mode"]')?.textContent,
    ).toContain('MIDI MAP MODE');
    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).not.toBeNull();
    expect(target.querySelector('[aria-label="Checkpoints"]')).toBeNull();
  });

  it('cancels an armed MIDI action on Escape without exiting MIDI Map Mode', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[aria-label="Checkpoints"]')).not.toBeNull();
    });

    target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
    flushSync();
    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Bind Next checkpoint"]',
      )
      ?.click();
    flushSync();

    expect(
      target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
    ).toBe('Press a MIDI key, chord, or pedal to bind.');

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    expect(
      target
        .querySelector(
          '[aria-label="MIDI Mappings Inspector"] [data-midi-action="NextCheckpoint"]',
        )
        ?.classList.contains('is-armed'),
    ).toBe(false);
    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).not.toBeNull();
  });

  it('exits MIDI Map Mode on Escape and restores Checkpoints and focus to the MIDI Map button', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[aria-label="Checkpoints"]')).not.toBeNull();
    });

    const midiBtn =
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;
    midiBtn.click();
    flushSync();

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).toBeNull();
    expect(target.querySelector('[aria-label="Checkpoints"]')).not.toBeNull();
    expect(document.activeElement).toBe(midiBtn);
  });

  it('exits MIDI Map Mode when Done is clicked and restores focus to the MIDI Map button', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[aria-label="Checkpoints"]')).not.toBeNull();
    });

    const midiBtn =
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;
    midiBtn.click();
    flushSync();

    target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
    flushSync();

    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(midiBtn);
  });

  it('toggles MIDI Map Mode with Cmd/Ctrl+M', async () => {
    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('#midi-toggle-btn')).not.toBeNull();
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'm',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).not.toBeNull();

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'm',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).toBeNull();
  });

  it('when Cmd/Ctrl+M exits MIDI Map Mode with focus inside the drawer, returns focus to the MIDI Map button', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[aria-label="Checkpoints"]')).not.toBeNull();
    });

    const midiBtn =
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;
    midiBtn.click();
    flushSync();

    const bindBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Bind Next checkpoint"]',
    )!;
    bindBtn.focus();
    expect(document.activeElement).toBe(bindBtn);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'm',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(midiBtn);
  });

  it('shows the connected MIDI device in the footer while MIDI Map Mode is open', async () => {
    apiMocks.getMidiStatus.mockResolvedValue({
      status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
      preferred_port: 'Roland FP-60X (USB)',
      monitor_entries: [],
    });

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.getMidiStatus).toHaveBeenCalled();
    });

    target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('.bottom-output-name')?.textContent?.trim(),
      ).toBe('Roland FP-60X (USB)');
    });
  });

  it('shows new MIDI input in the live monitor as it arrives', async () => {
    let emitMidiInput:
      ((payload: import('./lib/api').MidiIngestResult) => void) | null = null;
    apiMocks.listenMidiInput.mockImplementation(async (handler) => {
      emitMidiInput = handler;
      return () => {
        emitMidiInput = null;
      };
    });

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(emitMidiInput).not.toBeNull();
    });

    target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
    flushSync();

    emitMidiInput!({
      event: { NoteOn: { channel: 0, note: 21, velocity: 92 } },
      monitor_entry: 'Note On · A0 · vel 92',
      triggered_actions: [],
    });
    flushSync();

    expect(target.querySelector('.monitor-text')?.textContent?.trim()).toBe(
      'Note On · A0 · vel 92',
    );
  });

  it('shows a loading state instead of stale song bindings while switching songs', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    const t1 = makeTrack('t1', 's1', 'Master');
    const t2 = makeTrack('t2', 's2', 'Studio');
    let resolveSong2Bindings!: (
      rows: import('./lib/api').MidiBindingRecord[],
    ) => void;
    const song2BindingsPromise = new Promise<
      import('./lib/api').MidiBindingRecord[]
    >((res) => {
      resolveSong2Bindings = res;
    });

    apiMocks.listSongs.mockResolvedValue([s1, s2]);
    apiMocks.listTracks.mockImplementation(async (songId: string) =>
      songId === 's1' ? [t1] : [t2],
    );
    apiMocks.listMidiBindings.mockImplementation(
      async (songId?: string | null) => {
        if (songId === 's2') {
          return song2BindingsPromise;
        }
        return [
          {
            id: 'ov-s1',
            song_id: 's1',
            action: 'PlayPause',
            trigger_spec: '{"Note":60}',
            disabled: false,
          },
        ];
      },
    );

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s1');
    });

    target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
    flushSync();
    target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-midi-action="PlayPause"] .binding-pill')
          ?.textContent,
      ).toContain('C4');
    });

    target
      .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(target.querySelector('.mapping-status')?.textContent?.trim()).toBe(
        'Loading bindings…',
      );
    });
    expect(target.querySelectorAll('.mapping-row')).toHaveLength(0);

    resolveSong2Bindings([]);
    await vi.waitFor(() => {
      expect(target.querySelectorAll('.mapping-row')).toHaveLength(4);
    });
  });

  it('when a song is switched while a song-scoped row is listening for a binding, stops listening before the new song finishes loading', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    const t1 = makeTrack('t1', 's1', 'Master');
    const t2 = makeTrack('t2', 's2', 'Studio');
    let resolveSong2Bindings!: (
      rows: import('./lib/api').MidiBindingRecord[],
    ) => void;
    const song2BindingsPromise = new Promise<
      import('./lib/api').MidiBindingRecord[]
    >((res) => {
      resolveSong2Bindings = res;
    });

    apiMocks.listSongs.mockResolvedValue([s1, s2]);
    apiMocks.listTracks.mockImplementation(async (songId: string) =>
      songId === 's1' ? [t1] : [t2],
    );
    apiMocks.listMidiBindings.mockImplementation(
      async (songId?: string | null) => {
        if (songId === 's2') {
          return song2BindingsPromise;
        }
        return [];
      },
    );

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s1');
    });

    target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
    flushSync();
    target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
    flushSync();

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Bind Play / Pause for this song"]',
      )
      ?.click();
    flushSync();

    expect(
      target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
    ).toBe('Press a MIDI key, chord, or pedal to bind.');

    target
      .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s2');
    });

    // The s2 load is still pending here: the listening state must already be
    // cleared rather than waiting for the load to complete.
    expect(target.querySelector('.mapping-status')?.textContent?.trim()).toBe(
      'Loading bindings…',
    );
    expect(
      target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
    ).toBe('Click any highlighted control or action row to bind');

    resolveSong2Bindings([]);
    await vi.waitFor(() => {
      expect(target.querySelectorAll('.mapping-row')).toHaveLength(4);
    });
  });

  it('shows an error message instead of stale song bindings when switching songs fails to load bindings', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    const t1 = makeTrack('t1', 's1', 'Master');
    const t2 = makeTrack('t2', 's2', 'Studio');

    apiMocks.listSongs.mockResolvedValue([s1, s2]);
    apiMocks.listTracks.mockImplementation(async (songId: string) =>
      songId === 's1' ? [t1] : [t2],
    );
    apiMocks.listMidiBindings.mockImplementation(
      async (songId?: string | null) => {
        if (songId === 's2') {
          throw { code: 'db', message: 'failed to read bindings' };
        }
        return [
          {
            id: 'ov-s1',
            song_id: 's1',
            action: 'PlayPause',
            trigger_spec: '{"Note":60}',
            disabled: false,
          },
        ];
      },
    );

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s1');
    });

    target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
    flushSync();
    target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
    flushSync();

    target
      .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(target.querySelector('.mapping-status')?.textContent?.trim()).toBe(
        'Unable to load bindings for this song.',
      );
    });
    expect(target.querySelectorAll('.mapping-row')).toHaveLength(0);
  });

  it('keeps the MIDI Mappings drawer visible when opening MIDI Map Mode on an empty library', async () => {
    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('.import-primary-btn')).not.toBeNull();
    });

    target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
    flushSync();

    expect(
      target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
    ).not.toBeNull();
    const songTab = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    ).find((tab) => tab.textContent?.includes('This Song'));
    expect(songTab?.disabled).toBe(true);
  });

  it('requests a reload and sync of MIDI bindings when switching to another song', async () => {
    const s1 = makeSong('s1', 'Alicia', 't1');
    const s2 = makeSong('s2', 'Clair de Lune', 't2');
    const t1 = makeTrack('t1', 's1', 'Master');
    const t2 = makeTrack('t2', 's2', 'Studio');
    apiMocks.listSongs.mockResolvedValue([s1, s2]);
    apiMocks.listTracks.mockImplementation(async (songId: string) =>
      songId === 's1' ? [t1] : [t2],
    );

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s1');
      expect(apiMocks.syncMidiBindings).toHaveBeenCalledWith('s1');
    });

    target
      .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s2');
      expect(apiMocks.syncMidiBindings).toHaveBeenCalledWith('s2');
    });
  });

  describe('live MIDI learn capture', () => {
    let emitMidiInput: (payload: import('./lib/api').MidiIngestResult) => void;

    function emit(event: import('./lib/api').MidiEvent) {
      emitMidiInput({ event, monitor_entry: null, triggered_actions: [] });
    }

    async function mountWithSong(withSecondSong = false) {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue(
        withSecondSong ? [song, makeSong('s2', 'Clair de Lune', 't2')] : [song],
      );
      apiMocks.listTracks.mockImplementation(async (songId: string) =>
        songId === 's1' ? [t1] : [makeTrack('t2', 's2', 'Studio')],
      );
      apiMocks.listenMidiInput.mockImplementation(
        async (
          handler: (payload: import('./lib/api').MidiIngestResult) => void,
        ) => {
          emitMidiInput = handler;
          return () => {};
        },
      );
      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s1');
      });
    }

    async function openMapMode() {
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });
    }

    async function armAction(label: string) {
      await vi.waitFor(() => {
        expect(
          target.querySelector(`button[aria-label="Bind ${label}"]`),
        ).not.toBeNull();
      });
      target
        .querySelector<HTMLButtonElement>(`button[aria-label="Bind ${label}"]`)
        ?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
        ).toBe('Press a MIDI key, chord, or pedal to bind.');
      });
    }

    it('when a key is pressed while an action is armed in MIDI Map Mode, requests saving the captured note binding', async () => {
      await mountWithSong();
      await openMapMode();
      await armAction('Play / Pause');

      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });

      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"Note":60}',
        );
      });
    });

    it('when a key is pressed while the settings modal is open over an armed Map Mode, saves nothing and clears the armed prompt even though re-arming after the modal closes saves the next keypress', async () => {
      await mountWithSong();
      await openMapMode();
      await armAction('Play / Pause');
      const gear = target.querySelector<HTMLButtonElement>('#settings-btn')!;
      gear.focus();
      gear.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
        ).toBe(true);
        // Opening Settings cleared the arm.
        expect(
          target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
        ).toBe('Click any highlighted control or action row to bind');
      });

      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });

      // Negative asserted outside any waitFor, only after the full hazard
      // window has elapsed, so a late commit cannot slip through.
      await waitOutMidiHazardWindow();
      expect(apiMocks.upsertGlobalMidiBinding).not.toHaveBeenCalled();

      // Positive control: re-arming after the modal closes lets the next
      // keypress save.
      target
        .querySelector<HTMLButtonElement>(
          'dialog.settings-modal .modal-close-btn',
        )!
        .click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
        ).toBe(false);
      });
      await armAction('Play / Pause');
      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });

      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"Note":60}',
        );
      });
    });

    it('when the settings modal opens with a keypress still pending, the pending notes save nothing even though re-arming after the modal closes saves only the next new note', async () => {
      vi.useFakeTimers();
      await mountWithSong();
      await openMapMode();
      await armAction('Play / Pause');

      // The first note opens the chord window; Settings opens before any
      // timer advances, so the window cannot expire before the cancellation.
      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });
      const gear = target.querySelector<HTMLButtonElement>('#settings-btn')!;
      gear.focus();
      gear.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
        ).toBe(true);
      });

      // Further notes arrive while the modal is open; Opening Settings
      // cancelled capture, so they cannot accumulate.
      emit({ NoteOn: { channel: 0, note: 64, velocity: 90 } });
      emit({ NoteOn: { channel: 0, note: 67, velocity: 90 } });

      // Advance beyond the old chord-window expiry and the hazard window;
      // the negatives stay outside any waitFor.
      await vi.advanceTimersByTimeAsync(300);
      expect(apiMocks.upsertGlobalMidiBinding).not.toHaveBeenCalled();
      expect(apiMocks.upsertSongMidiOverride).not.toHaveBeenCalled();

      // Positive control: re-arming after the modal closes captures only the
      // new note after the abandoned window expired without saving.
      target
        .querySelector<HTMLButtonElement>(
          'dialog.settings-modal .modal-close-btn',
        )!
        .click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
        ).toBe(false);
      });
      await armAction('Play / Pause');
      emit({ NoteOn: { channel: 0, note: 61, velocity: 90 } });
      await vi.advanceTimersByTimeAsync(200);
      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"Note":61}',
        );
      });
      expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledTimes(1);
    });

    it('when a chord window is saved, the learn capture uses the saved window instead of the default', async () => {
      apiMocks.listSettings.mockResolvedValue({ 'midi.chordWindowMs': '300' });
      await mountWithSong();
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(300);
      });
      await openMapMode();
      await armAction('Play / Pause');

      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });
      // Lands beyond the 80ms default window but inside the saved 300ms one,
      // so only the hydrated window can commit these two notes as a chord.
      await waitOutMidiHazardWindow(150);
      emit({ NoteOn: { channel: 0, note: 64, velocity: 90 } });

      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"Chord":[60,64]}',
        );
      });
    });

    it('when saving a captured trigger fails, shows the error and saves on the next capture after re-arming', async () => {
      await mountWithSong();
      apiMocks.upsertGlobalMidiBinding
        .mockRejectedValueOnce({ code: 'db', message: 'write failed' })
        .mockImplementation(
          async (
            action: import('./lib/api').PracticeAction,
            triggerSpec: string,
          ) => ({
            id: 'g-1',
            song_id: null,
            action,
            trigger_spec: triggerSpec,
            disabled: false,
          }),
        );
      await openMapMode();
      await armAction('Next checkpoint');

      emit({ ControlChange: { channel: 0, controller: 64, value: 127 } });
      emit({ ControlChange: { channel: 0, controller: 64, value: 0 } });
      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'write failed',
        );
      });
      expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledTimes(1);

      await armAction('Next checkpoint');
      emit({ ControlChange: { channel: 0, controller: 64, value: 127 } });
      emit({ ControlChange: { channel: 0, controller: 64, value: 0 } });

      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledTimes(2);
      });
      expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenLastCalledWith(
        'NextCheckpoint',
        '{"ControlChange":{"controller":64,"threshold":64}}',
      );
      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')).toBeNull();
      });
    });

    it('when MIDI Map Mode is inactive or no action is armed, playing keys and pedals saves nothing', async () => {
      vi.useFakeTimers();
      await mountWithSong();

      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });
      emit({ ControlChange: { channel: 0, controller: 64, value: 127 } });
      await vi.advanceTimersByTimeAsync(200);
      expect(apiMocks.upsertGlobalMidiBinding).not.toHaveBeenCalled();

      await openMapMode();
      emit({ NoteOn: { channel: 0, note: 62, velocity: 90 } });
      emit({ ControlChange: { channel: 0, controller: 64, value: 0 } });
      await vi.advanceTimersByTimeAsync(200);
      expect(apiMocks.upsertGlobalMidiBinding).not.toHaveBeenCalled();

      await armAction('Play / Pause');
      emit({ ControlChange: { channel: 0, controller: 64, value: 127 } });
      emit({ ControlChange: { channel: 0, controller: 64, value: 0 } });
      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"ControlChange":{"controller":64,"threshold":64}}',
        );
      });
    });

    it('when MIDI Map Mode is exited with a capture pending, the expired window saves nothing', async () => {
      vi.useFakeTimers();
      await mountWithSong();
      await openMapMode();
      await armAction('Play / Pause');

      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });
      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();

      await vi.advanceTimersByTimeAsync(200);
      expect(apiMocks.upsertGlobalMidiBinding).not.toHaveBeenCalled();

      await openMapMode();
      await armAction('Play / Pause');
      emit({ NoteOn: { channel: 0, note: 61, velocity: 90 } });
      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"Note":61}',
        );
      });
    });

    function holdSong2BindingsLoad() {
      const gate = deferred<readonly MidiBindingRecord[]>();
      apiMocks.listMidiBindings.mockImplementation((songId) =>
        songId === 's2' ? gate.promise : Promise.resolve([]),
      );
      return gate;
    }

    function clickSong2Toggle() {
      target
        .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
        ?.click();
      flushSync();
    }

    function bannerCopy() {
      return target.querySelector('.midi-map-banner-copy')?.textContent?.trim();
    }

    it('when a different song is selected while an action is armed, the arm is cancelled before the new song’s bindings finish loading', async () => {
      await mountWithSong(true);
      await openMapMode();
      await armAction('Play / Pause');
      const song2Load = holdSong2BindingsLoad();

      clickSong2Toggle();

      // Cancelled synchronously at selection-change time…
      expect(bannerCopy()).toBe(
        'Click any highlighted control or action row to bind',
      );

      // …while the new song’s bindings are still loading.
      await vi.waitFor(() => {
        expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s2');
      });
      expect(apiMocks.syncMidiBindings).not.toHaveBeenCalledWith('s2');
      expect(bannerCopy()).toBe(
        'Click any highlighted control or action row to bind',
      );

      // Positive control: once loading finishes, a fresh arm sticks.
      song2Load.resolve([]);
      await vi.waitFor(() => {
        expect(apiMocks.syncMidiBindings).toHaveBeenCalledWith('s2');
      });
      await armAction('Play / Pause');
    });

    it('when a different song is selected with a keypress still pending, the pending keypress saves nothing even while the new song’s bindings are loading', async () => {
      vi.useFakeTimers();
      await mountWithSong(true);
      await openMapMode();
      await armAction('Play / Pause');
      const song2Load = holdSong2BindingsLoad();

      emit({ NoteOn: { channel: 0, note: 60, velocity: 90 } });
      clickSong2Toggle();

      await vi.waitFor(() => {
        expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s2');
      });
      await vi.advanceTimersByTimeAsync(200);
      expect(apiMocks.upsertGlobalMidiBinding).not.toHaveBeenCalled();
      expect(apiMocks.upsertSongMidiOverride).not.toHaveBeenCalled();

      // Positive control: after loading finishes and a fresh arm, a keypress saves.
      song2Load.resolve([]);
      await vi.waitFor(() => {
        expect(apiMocks.syncMidiBindings).toHaveBeenCalledWith('s2');
      });
      await armAction('Play / Pause');
      emit({ NoteOn: { channel: 0, note: 61, velocity: 90 } });
      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"Note":61}',
        );
      });
    });

    it('when a key is pressed while a newly selected song’s bindings are still loading, the keypress saves nothing', async () => {
      vi.useFakeTimers();
      await mountWithSong(true);
      await openMapMode();
      await armAction('Play / Pause');
      const song2Load = holdSong2BindingsLoad();

      clickSong2Toggle();

      await vi.waitFor(() => {
        expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s2');
      });
      expect(apiMocks.syncMidiBindings).not.toHaveBeenCalledWith('s2');

      emit({ NoteOn: { channel: 0, note: 64, velocity: 90 } });
      await vi.advanceTimersByTimeAsync(200);
      expect(apiMocks.upsertGlobalMidiBinding).not.toHaveBeenCalled();
      expect(apiMocks.upsertSongMidiOverride).not.toHaveBeenCalled();

      // Positive control: after loading finishes and a fresh arm, a keypress saves.
      song2Load.resolve([]);
      await vi.waitFor(() => {
        expect(apiMocks.syncMidiBindings).toHaveBeenCalledWith('s2');
      });
      await armAction('Play / Pause');
      emit({ NoteOn: { channel: 0, note: 65, velocity: 90 } });
      await vi.waitFor(() => {
        expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledWith(
          'PlayPause',
          '{"Note":65}',
        );
      });
    });
  });

  describe('MIDI Map Mode dock mapping', () => {
    async function mountWithReadyTrack(withSecondSong = false) {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue(
        withSecondSong ? [song, makeSong('s2', 'Clair de Lune', 't2')] : [song],
      );
      apiMocks.listTracks.mockImplementation(async (songId: string) =>
        songId === 's1' ? [t1] : [makeTrack('t2', 's2', 'Studio')],
      );
      apiMocks.listCheckpoints.mockResolvedValue([
        makeCheckpoint('c1', 't1', 15_000),
        makeCheckpoint('c2', 't1', 30_000),
      ]);
      mounted = mount(App, { target });
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
          't1',
          expect.any(Number),
        );
        expect(playBtn.disabled).toBe(false);
      });
      await vi.waitFor(() => {
        expect(apiMocks.listMidiBindings).toHaveBeenCalledWith('s1');
      });
    }

    async function openMapMode() {
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });
    }

    function dockButton(action: string): HTMLButtonElement {
      const el = target.querySelector<HTMLButtonElement>(
        `.transport-cluster [data-midi-action="${action}"]`,
      );
      if (!el) {
        throw new Error(`dock button ${action} not found`);
      }
      return el;
    }

    function drawerRow(action: string): HTMLElement | null {
      return target.querySelector<HTMLElement>(
        `[aria-label="MIDI Mappings Inspector"] [data-midi-action="${action}"]`,
      );
    }

    async function mountMidiMapPreview() {
      window.history.replaceState({}, '', '/?preview=midi-map');
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });
    }

    function drawerButton(ariaLabel: string): HTMLButtonElement | null {
      return target.querySelector<HTMLButtonElement>(
        `button[aria-label="${ariaLabel}"]`,
      );
    }

    function midiPortSelect(): HTMLSelectElement {
      return target.querySelector<HTMLSelectElement>(
        'select[aria-label="MIDI input device"]',
      )!;
    }

    it('when the drawer is on the This Song tab, clicking a dock transport control in Map Mode arms that action for the song scope instead of performing it', async () => {
      await mountWithReadyTrack();
      await openMapMode();
      target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
      flushSync();

      dockButton('PlayPause').click();
      flushSync();

      await vi.waitFor(() => {
        expect(
          dockButton('PlayPause').classList.contains('is-midi-armed'),
        ).toBe(true);
      });
      // The song tab is already active, so the armed row proves song scope.
      await vi.waitFor(() => {
        expect(
          drawerRow('PlayPause')?.querySelector('.listening-pill'),
        ).not.toBeNull();
      });
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
    });

    it('when the drawer is on the Global Defaults tab, clicking a dock transport control in Map Mode arms that action globally even though a song is selected', async () => {
      await mountWithReadyTrack();
      await openMapMode();
      // The drawer opens on Global Defaults while a song is selected.
      expect(
        target
          .querySelector('#midi-scope-tab-global')
          ?.getAttribute('aria-selected'),
      ).toBe('true');

      dockButton('PlayPause').click();
      flushSync();

      await vi.waitFor(() => {
        expect(
          dockButton('PlayPause').classList.contains('is-midi-armed'),
        ).toBe(true);
      });
      // The armed row and its Cancel stay visible on the active Global
      // Defaults tab; a song-scope arm here would be hidden (no row, no
      // Cancel) while the dock ring and banner still showed it.
      await vi.waitFor(() => {
        expect(
          drawerRow('PlayPause')?.querySelector('.listening-pill'),
        ).not.toBeNull();
        expect(
          drawerRow('PlayPause')?.querySelector('.row-cancel-btn'),
        ).not.toBeNull();
      });
      expect(
        target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
      ).toBe('Press a MIDI key, chord, or pedal to bind.');
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
    });

    it('when the drawer scope tab is switched while a dock control is armed, cancels the arm without exiting Map Mode', async () => {
      await mountWithReadyTrack();
      await openMapMode();

      dockButton('PlayPause').click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          dockButton('PlayPause').classList.contains('is-midi-armed'),
        ).toBe(true);
      });

      target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
      flushSync();

      expect(dockButton('PlayPause').classList.contains('is-midi-armed')).toBe(
        false,
      );
      expect(
        drawerRow('PlayPause')?.querySelector('.listening-pill'),
      ).toBeNull();
      expect(
        target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
      ).toBe('Click any highlighted control or action row to bind');
      // Map Mode stays open; only the arm is canceled.
      expect(
        target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
      ).not.toBeNull();
    });

    it('when Map Mode is re-entered after the drawer closed on the This Song tab, clicking a dock control arms at the stored song scope', async () => {
      await mountWithReadyTrack();
      await openMapMode();
      target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
      flushSync();

      // Close and re-enter Map Mode; the stored scope survives the drawer
      // being unmounted.
      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();
      expect(
        target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
      ).toBeNull();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });
      expect(
        target
          .querySelector('#midi-scope-tab-song')
          ?.getAttribute('aria-selected'),
      ).toBe('true');

      dockButton('RestartCheckpoint').click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          dockButton('RestartCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(true);
        expect(
          drawerRow('RestartCheckpoint')?.querySelector('.listening-pill'),
        ).not.toBeNull();
      });
    });

    it('when no song is selected, Configure MIDI enters Map Mode and clicking a dock control arms the action globally', async () => {
      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(target.querySelector('.midi-secondary-btn')).not.toBeNull();
      });

      target.querySelector<HTMLButtonElement>('.midi-secondary-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      const play = dockButton('PlayPause');
      expect(play.disabled).toBe(false);
      play.click();
      flushSync();

      await vi.waitFor(() => {
        expect(play.classList.contains('is-midi-armed')).toBe(true);
      });
      // With no song the drawer is forced to global scope, so the armed row
      // proves the dock click armed globally.
      await vi.waitFor(() => {
        expect(
          drawerRow('PlayPause')?.querySelector('.listening-pill'),
        ).not.toBeNull();
      });
      expect(target.querySelector('.error-strip')).toBeNull();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
    });

    it('when the song selection changes, clears the armed dock control immediately', async () => {
      await mountWithReadyTrack(true);
      await openMapMode();
      target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
      flushSync();

      dockButton('PlayPause').click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          dockButton('PlayPause').classList.contains('is-midi-armed'),
        ).toBe(true);
      });

      target
        .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
        ?.click();
      flushSync();

      // Asserted synchronously in the same task as the click: the arm clears
      // at selection-change time, before the new song’s bindings finish
      // loading. Polling cannot prove this ordering.
      expect(dockButton('PlayPause').classList.contains('is-midi-armed')).toBe(
        false,
      );

      await vi.waitFor(() => {
        expect(drawerRow('PlayPause')).not.toBeNull();
      });
      expect(
        drawerRow('PlayPause')?.querySelector('.listening-pill'),
      ).toBeNull();
    });

    it('when the midi-map preview is requested, renders the Map Mode screen without a backend', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        mounted = mount(App, { target });
        flushSync();

        await vi.waitFor(() => {
          expect(
            target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
          ).not.toBeNull();
        });
        expect(
          target.querySelector('[aria-label="MIDI Map Mode"]')?.textContent,
        ).toContain('MIDI MAP MODE');
        expect(target.textContent).toContain('Sostenuto (CC66)');
        // The fixture arms Previous checkpoint for the song scope.
        expect(
          dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(true);
        expect(dockButton('PrevCheckpoint').getAttribute('aria-label')).toBe(
          'Previous checkpoint — armed for MIDI learn',
        );
        expect(
          drawerRow('PrevCheckpoint')?.querySelector('.listening-pill'),
        ).not.toBeNull();
        // The fixture binds Next checkpoint globally: corner dot on the nav
        // button, never on the solid amber Play/Pause.
        expect(
          dockButton('NextCheckpoint').querySelector('.midi-bound-dot'),
        ).not.toBeNull();
        expect(
          dockButton('PlayPause').querySelector('.midi-bound-dot'),
        ).toBeNull();
        // Preview mode never touches the backend.
        expect(apiMocks.listSongs).not.toHaveBeenCalled();
        expect(apiMocks.listMidiBindings).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Escape is pressed in the midi-map preview, the first press cancels the armed control and the second press exits Map Mode', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        mounted = mount(App, { target });
        flushSync();
        await vi.waitFor(() => {
          expect(
            target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
          ).not.toBeNull();
        });
        // The fixture arms Previous checkpoint.
        expect(
          dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(true);

        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
        flushSync();

        expect(
          dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(false);
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();

        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
        flushSync();

        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).toBeNull();
        expect(target.querySelector('[aria-label="MIDI Map Mode"]')).toBeNull();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Map Mode is exited and re-entered in the midi-map preview, retains the showcase bindings and clears the armed control', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        mounted = mount(App, { target });
        flushSync();
        await vi.waitFor(() => {
          expect(
            target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
          ).not.toBeNull();
        });

        target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
        flushSync();

        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).toBeNull();
        // The dock MIDI toggle stays available for mouse re-entry.
        expect(target.querySelector('#midi-toggle-btn')).not.toBeNull();

        // Re-enter with the keyboard shortcut.
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'm',
            metaKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        flushSync();
        await vi.waitFor(() => {
          expect(
            target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
          ).not.toBeNull();
        });

        // The showcase fixture bindings survive the round trip instead of
        // rebuilding an empty map, and the exit cleared the fixture arm.
        expect(target.textContent).toContain('Sostenuto (CC66)');
        expect(
          dockButton('NextCheckpoint').querySelector('.midi-bound-dot'),
        ).not.toBeNull();
        expect(
          dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(false);
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when the midi-map preview is requested, shows the fixture’s connected MIDI input in the bottom bar', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        mounted = mount(App, { target });
        flushSync();
        await vi.waitFor(() => {
          expect(
            target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
          ).not.toBeNull();
        });

        const bottomOutput = target.querySelector('.bottom-output');
        expect(bottomOutput?.textContent).toContain('Roland FP-60X (USB)');
        expect(
          bottomOutput
            ?.querySelector('.bottom-output-dot')
            ?.classList.contains('is-midi-connected'),
        ).toBe(true);
        // The port comes from the fixture, never the backend.
        expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when the song selection changes in the midi-map preview, clears the armed dock control', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        mounted = mount(App, { target });
        flushSync();
        await vi.waitFor(() => {
          expect(
            target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
          ).not.toBeNull();
        });
        expect(
          dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(true);

        target
          .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
          ?.click();
        flushSync();

        expect(
          dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(false);
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Clear is clicked in the midi-map preview, clears the fixture binding without backend calls', async () => {
      try {
        await mountMidiMapPreview();
        // The fixture opens on the This Song tab with Previous checkpoint
        // armed; switching to Global Defaults cancels the arm and reveals
        // the Clear buttons.
        target
          .querySelector<HTMLButtonElement>('#midi-scope-tab-global')
          ?.click();
        flushSync();

        drawerButton('Clear global binding for Play / Pause')?.click();
        flushSync();

        // Positive controls only, proving the click handler actually ran:
        // the fixture binding cleared, so the row falls back to "+ Bind".
        await vi.waitFor(() => {
          expect(
            drawerButton('Clear global binding for Play / Pause'),
          ).toBeNull();
          expect(
            drawerRow('PlayPause')?.querySelector('.bind-btn'),
          ).not.toBeNull();
        });

        // Zero IPC: a preview URL must never reach the backend, even inside
        // a live Tauri dev shell. These negatives are asserted only after the
        // hazard window has elapsed, outside vi.waitFor — which resolves on
        // its first passing poll — so a late side effect cannot slip through
        // undetected.
        await waitOutMidiHazardWindow();
        expect(apiMocks.deleteGlobalMidiBinding).not.toHaveBeenCalled();
        expect(apiMocks.listMidiBindings).not.toHaveBeenCalled();
        expect(apiMocks.syncMidiBindings).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Disable is clicked in the midi-map preview, disables the action for the song in the fixture without backend calls', async () => {
      try {
        await mountMidiMapPreview();
        // The fixture opens on the This Song tab, where Play/Pause inherits
        // its global binding and offers Disable.
        drawerButton('Disable Play / Pause for this song')?.click();
        flushSync();

        // Positive controls only, proving the click handler actually ran:
        // the row now shows the disabled state and a Reset button.
        await vi.waitFor(() => {
          expect(drawerButton('Disable Play / Pause for this song')).toBeNull();
          expect(
            drawerRow('PlayPause')?.querySelector('.disabled-pill')
              ?.textContent,
          ).toContain('Disabled for song');
          expect(drawerButton('Reset Play / Pause override')).not.toBeNull();
        });

        // Zero IPC in a preview URL. These negatives are asserted only after
        // the hazard window has elapsed, outside vi.waitFor — which resolves
        // on its first passing poll — so a late side effect cannot slip
        // through undetected.
        await waitOutMidiHazardWindow();
        expect(apiMocks.upsertSongMidiOverride).not.toHaveBeenCalled();
        expect(apiMocks.listMidiBindings).not.toHaveBeenCalled();
        expect(apiMocks.syncMidiBindings).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Reset is clicked in the midi-map preview, restores the inherited fixture binding without backend calls', async () => {
      try {
        await mountMidiMapPreview();
        // Setup: disable Play/Pause for the song so the Reset button appears.
        drawerButton('Disable Play / Pause for this song')?.click();
        flushSync();
        await vi.waitFor(() => {
          expect(drawerButton('Reset Play / Pause override')).not.toBeNull();
        });

        drawerButton('Reset Play / Pause override')?.click();
        flushSync();

        // Positive controls only, proving the click handler actually ran:
        // the row falls back to the inherited global binding.
        await vi.waitFor(() => {
          expect(drawerButton('Reset Play / Pause override')).toBeNull();
          expect(
            drawerButton('Disable Play / Pause for this song'),
          ).not.toBeNull();
        });

        // Zero IPC in a preview URL. These negatives are asserted only after
        // the hazard window has elapsed, outside vi.waitFor — which resolves
        // on its first passing poll — so a late side effect cannot slip
        // through undetected.
        await waitOutMidiHazardWindow();
        expect(apiMocks.resetSongMidiOverride).not.toHaveBeenCalled();
        expect(apiMocks.upsertSongMidiOverride).not.toHaveBeenCalled();
        expect(apiMocks.listMidiBindings).not.toHaveBeenCalled();
        expect(apiMocks.syncMidiBindings).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when the MIDI input device is set to Auto in the midi-map preview, disconnects the fixture connection without backend calls', async () => {
      try {
        await mountMidiMapPreview();
        // The fixture starts connected to the Roland; picking Auto (the empty
        // option) disconnects it.
        const select = midiPortSelect();
        select.value = '';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        flushSync();

        // Positive control only, proving the change handler actually ran:
        // the fixture connection dropped, so the Auto option no longer names
        // the connected port.
        await vi.waitFor(() => {
          const autoOption = midiPortSelect().querySelector('option');
          expect(autoOption?.textContent?.trim()).toBe(
            'Input: Auto / Disconnected',
          );
        });

        // Zero IPC in a preview URL. These negatives are asserted only after
        // the hazard window has elapsed, outside vi.waitFor — which resolves
        // on its first passing poll — so a late side effect cannot slip
        // through undetected.
        await waitOutMidiHazardWindow();
        expect(apiMocks.selectMidiPort).not.toHaveBeenCalled();
        expect(apiMocks.setSetting).not.toHaveBeenCalled();
        expect(apiMocks.deleteSetting).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when the MIDI input device picker is focused, refreshes the port list over IPC in production but never in the midi-map preview', async () => {
      // Positive control: in production the same focus refreshes ports.
      mounted = mount(App, { target });
      flushSync();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      // Let the startup and Map Mode entry refreshes settle before isolating
      // the focus-triggered refresh.
      await waitOutMidiHazardWindow();
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();

      midiPortSelect().focus();
      await vi.waitFor(() => {
        expect(apiMocks.listMidiPorts).toHaveBeenCalled();
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalled();
        expect(apiMocks.getMidiStatus).toHaveBeenCalled();
      });

      // Hazard: the same focus in the midi-map preview must invoke zero IPC.
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();
      try {
        await mountMidiMapPreview();
        midiPortSelect().focus();
        flushSync();
        await waitOutMidiHazardWindow();
        expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
        expect(apiMocks.reconcileMidiPorts).not.toHaveBeenCalled();
        expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Map Mode is exited in the midi-map preview, restores focus to the MIDI Map button', async () => {
      try {
        await mountMidiMapPreview();
        const midiBtn =
          target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;

        // Precondition: focus sits on another control inside the drawer, so
        // the post-condition below proves the exit moved focus to the MIDI
        // Map button rather than finding it there already.
        const portSelect = midiPortSelect();
        portSelect.focus();
        expect(document.activeElement).toBe(portSelect);
        expect(document.activeElement).not.toBe(midiBtn);

        target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
        flushSync();

        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).toBeNull();
        expect(document.activeElement).toBe(midiBtn);
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Cmd/Ctrl+M exits Map Mode in the midi-map preview, restores focus to the MIDI Map button without asking the backend to discard buffered chord input', async () => {
      try {
        await mountMidiMapPreview();
        const midiBtn =
          target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;

        // Focus inside the drawer so the exit must move focus to the MIDI
        // Map button rather than finding it there already. The keydown is
        // dispatched on window, the established wiring for these tests; the
        // editable-target guards inspect event.target, which is window here.
        const portSelect = midiPortSelect();
        portSelect.focus();
        expect(document.activeElement).toBe(portSelect);
        expect(document.activeElement).not.toBe(midiBtn);

        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'm',
            metaKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        flushSync();

        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).toBeNull();
        expect(document.activeElement).toBe(midiBtn);
        // The drawer-closed assertion above is the positive control: the exit
        // handler ran, so this negative is not vacuous. The negative itself
        // is asserted only after the standard MIDI hazard window has elapsed,
        // outside any waitFor, so a pending-note-clear fired on this path —
        // even one deferred to a microtask — has already reached the mock.
        await waitOutMidiHazardWindow();
        expect(apiMocks.clearPendingMidiNotes).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when Map Mode is exited in the midi-map preview, closes without asking the backend to discard buffered chord input', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        await mountMidiMapPreview();

        target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
        flushSync();

        // The exit itself lands (positive control), so the absence below is
        // not vacuous; the production exit's counterpart test proves the same
        // button fires the clear-pending-notes IPC outside preview.
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).toBeNull();
        expect(apiMocks.clearPendingMidiNotes).not.toHaveBeenCalled();
        expect(apiMocks.listSongs).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when the settings modal opens in the midi-map preview, clears the armed control without any backend call', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        await mountMidiMapPreview();
        // The fixture arms Previous checkpoint for the song scope.
        expect(
          dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
        ).toBe(true);
        expect(
          target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
        ).toBe('Press a MIDI key, chord, or pedal to bind.');

        const gear = target.querySelector<HTMLButtonElement>('#settings-btn')!;
        gear.focus();
        gear.click();
        flushSync();
        await vi.waitFor(() => {
          expect(
            target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
          ).toBe(true);
          // Opening Settings cleared the fixture's armed target.
          expect(
            dockButton('PrevCheckpoint').classList.contains('is-midi-armed'),
          ).toBe(false);
          expect(
            drawerRow('PrevCheckpoint')?.querySelector('.listening-pill'),
          ).toBeNull();
          expect(
            target.querySelector('.midi-map-banner-copy')?.textContent?.trim(),
          ).toBe('Click any highlighted control or action row to bind');
        });

        // The modal-open landing and the previously-armed assertions above
        // are the positive controls, so the absences below are not vacuous;
        // they are asserted after the standard MIDI hazard window, outside
        // any waitFor. Preview mode never touches the backend.
        await waitOutMidiHazardWindow();
        for (const [name, mockFn] of Object.entries(apiMocks)) {
          expect(
            mockFn.mock.calls.length,
            `${name} must stay uncalled in preview`,
          ).toBe(0);
        }
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });
  });
});
