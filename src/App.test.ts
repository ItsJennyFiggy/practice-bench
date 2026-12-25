import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, MidiBindingRecord, Song, Track } from './lib/api';
import { THEME_STORAGE_KEY } from './lib/theme';
import * as waveformMath from './lib/waveform-math';

const apiMocks = vi.hoisted(
  () =>
    ({
      listSongs: vi.fn<() => Promise<Song[]>>(),
      listTracks: vi.fn<(songId: string) => Promise<Track[]>>(),
      listCheckpoints: vi.fn<(trackId: string) => Promise<Checkpoint[]>>(),
      listOfflineTracks: vi.fn<() => Promise<Track[]>>(),
      importTrackAsSong: vi.fn(),
      renameTrack: vi.fn(),
      deleteTrack: vi.fn(),
      moveTrack: vi.fn(),
      setActiveTrack: vi.fn(),
      pickAudioFiles: vi.fn(),
      pickJsonSavePath: vi.fn(),
      pickJsonOpenPath: vi.fn(),
      exportLibraryToFile: vi.fn(),
      importLibraryFromFile: vi.fn(),
      relinkTrack: vi.fn(),
      discoverSiblingRelinks: vi.fn(),
      revealInFinder: vi.fn(),
      getSetting: vi.fn(),
      listSettings: vi.fn(),
      setSetting: vi.fn(),
      deleteSetting: vi.fn(),
      listAudioOutputDevices: vi.fn(),
      selectAudioOutputDevice: vi.fn(),
      setMixer: vi.fn(),
      setClickSound: vi.fn(),
      loadTrackAudio: vi.fn(),
      unloadTrackAudio: vi.fn(),
      addCheckpoint: vi.fn(),
      syncActiveTrackMarkers: vi.fn(),
      setPlaying: vi.fn(),
      restartCheckpoint: vi.fn(),
      previousCheckpoint: vi.fn(),
      nextCheckpoint: vi.fn(),
      getTransportSnapshot: vi.fn(),
      listMidiPorts: vi.fn(),
      getMidiStatus: vi.fn(),
      selectMidiPort: vi.fn(),
      reconcileMidiPorts: vi.fn(),
      disconnectMidiPort: vi.fn(),
      setMidiChordWindow: vi.fn(),
      listenMidiInput: vi.fn(),
      pollExpiredMidiActions: vi.fn(),
      clearPendingMidiNotes: vi.fn(),
      listMidiBindings: vi.fn(),
      syncMidiBindings: vi.fn(),
      deleteGlobalMidiBinding: vi.fn(),
      upsertSongMidiOverride: vi.fn(),
      resetSongMidiOverride: vi.fn(),
      upsertGlobalMidiBinding: vi.fn(),
    }) satisfies Partial<
      Record<keyof typeof import('./lib/api'), ReturnType<typeof vi.fn>>
    >,
);

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    listSongs: apiMocks.listSongs,
    listTracks: apiMocks.listTracks,
    listCheckpoints: apiMocks.listCheckpoints,
    listOfflineTracks: apiMocks.listOfflineTracks,
    importTrackAsSong: apiMocks.importTrackAsSong,
    renameTrack: apiMocks.renameTrack,
    deleteTrack: apiMocks.deleteTrack,
    moveTrack: apiMocks.moveTrack,
    setActiveTrack: apiMocks.setActiveTrack,
    pickAudioFiles: apiMocks.pickAudioFiles,
    pickJsonSavePath: apiMocks.pickJsonSavePath,
    pickJsonOpenPath: apiMocks.pickJsonOpenPath,
    exportLibraryToFile: apiMocks.exportLibraryToFile,
    importLibraryFromFile: apiMocks.importLibraryFromFile,
    relinkTrack: apiMocks.relinkTrack,
    discoverSiblingRelinks: apiMocks.discoverSiblingRelinks,
    revealInFinder: apiMocks.revealInFinder,
    getSetting: apiMocks.getSetting,
    listSettings: apiMocks.listSettings,
    setSetting: apiMocks.setSetting,
    deleteSetting: apiMocks.deleteSetting,
    listAudioOutputDevices: apiMocks.listAudioOutputDevices,
    selectAudioOutputDevice: apiMocks.selectAudioOutputDevice,
    setMixer: apiMocks.setMixer,
    setClickSound: apiMocks.setClickSound,
    loadTrackAudio: apiMocks.loadTrackAudio,
    unloadTrackAudio: apiMocks.unloadTrackAudio,
    addCheckpoint: apiMocks.addCheckpoint,
    syncActiveTrackMarkers: apiMocks.syncActiveTrackMarkers,
    setPlaying: apiMocks.setPlaying,
    restartCheckpoint: apiMocks.restartCheckpoint,
    previousCheckpoint: apiMocks.previousCheckpoint,
    nextCheckpoint: apiMocks.nextCheckpoint,
    getTransportSnapshot: apiMocks.getTransportSnapshot,
    listMidiPorts: apiMocks.listMidiPorts,
    getMidiStatus: apiMocks.getMidiStatus,
    selectMidiPort: apiMocks.selectMidiPort,
    reconcileMidiPorts: apiMocks.reconcileMidiPorts,
    disconnectMidiPort: apiMocks.disconnectMidiPort,
    setMidiChordWindow: apiMocks.setMidiChordWindow,
    listenMidiInput: apiMocks.listenMidiInput,
    pollExpiredMidiActions: apiMocks.pollExpiredMidiActions,
    clearPendingMidiNotes: apiMocks.clearPendingMidiNotes,
    listMidiBindings: apiMocks.listMidiBindings,
    syncMidiBindings: apiMocks.syncMidiBindings,
    deleteGlobalMidiBinding: apiMocks.deleteGlobalMidiBinding,
    upsertSongMidiOverride: apiMocks.upsertSongMidiOverride,
    resetSongMidiOverride: apiMocks.resetSongMidiOverride,
    upsertGlobalMidiBinding: apiMocks.upsertGlobalMidiBinding,
  };
});

import App from './App.svelte';

function makeSong(id: string, title: string, activeTrackId: string): Song {
  return {
    id,
    title,
    active_track_id: activeTrackId,
    created_at: 100,
    updated_at: 100,
  };
}

function makeTrack(id: string, songId: string, label: string): Track {
  return {
    id,
    song_id: songId,
    label,
    file_path: `/music/${id}.flac`,
    file_size: 2048,
    fingerprint: `fp-${id}-0123456789abcdef`,
    default_bpm: 112,
    sort_order: 0,
    created_at: 100,
    updated_at: 100,
  };
}

function makeCheckpoint(
  id: string,
  trackId: string,
  timestampMs = 15_000,
): Checkpoint {
  return {
    id,
    track_id: trackId,
    name: 'Theme A',
    timestamp_ms: timestampMs,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Negative assertions after MIDI input must outlast the hazard window — the
// 80ms chord simultaneity window plus one 50ms chord-expiry poll tick —
// before claiming nothing was saved or dispatched. vi.waitFor is deliberately
// not used for these waits: it resolves on the first passing poll, which can
// happen before the hazard window has fully elapsed, letting a late side
// effect slip through undetected.
function waitOutMidiHazardWindow(ms = 150): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('App studio shell behavior', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let activeLoadedTrackId: string | null = null;
  let activeIsPlaying = false;

  function stubLoadTrackAudio(
    impl: (
      trackId: string,
      peakCount: number,
    ) => Promise<
      Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
    >,
  ) {
    apiMocks.loadTrackAudio.mockImplementation(
      async (trackId: string, peakCount: number) => {
        const loaded = await impl(trackId, peakCount);
        activeLoadedTrackId = loaded.track_id;
        activeIsPlaying = loaded.snapshot.is_playing;
        return loaded;
      },
    );
  }

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
    activeLoadedTrackId = null;
    activeIsPlaying = false;

    for (const mockFn of Object.values(apiMocks)) {
      mockFn.mockReset();
    }

    apiMocks.listSongs.mockResolvedValue([]);
    apiMocks.listTracks.mockResolvedValue([]);
    apiMocks.listCheckpoints.mockResolvedValue([]);
    apiMocks.listOfflineTracks.mockResolvedValue([]);
    apiMocks.pickAudioFiles.mockResolvedValue([]);
    apiMocks.pickJsonSavePath.mockResolvedValue(null);
    apiMocks.pickJsonOpenPath.mockResolvedValue(null);
    apiMocks.exportLibraryToFile.mockResolvedValue(undefined);
    apiMocks.importLibraryFromFile.mockResolvedValue({
      songs_imported: 0,
      songs_skipped: 0,
    });
    apiMocks.discoverSiblingRelinks.mockResolvedValue([]);
    apiMocks.revealInFinder.mockResolvedValue(undefined);
    apiMocks.getSetting.mockResolvedValue(null);
    apiMocks.listSettings.mockResolvedValue({});
    apiMocks.setSetting.mockResolvedValue(undefined);
    apiMocks.deleteSetting.mockResolvedValue(undefined);
    apiMocks.listAudioOutputDevices.mockResolvedValue([]);
    apiMocks.selectAudioOutputDevice.mockResolvedValue({
      device_name: 'Default',
      sample_rate: 48_000,
      channels: 2,
    });
    apiMocks.setMixer.mockResolvedValue(undefined);
    apiMocks.setClickSound.mockResolvedValue(undefined);
    apiMocks.listMidiPorts.mockResolvedValue([]);
    apiMocks.getMidiStatus.mockResolvedValue({
      status: 'Disconnected',
      preferred_port: null,
      monitor_entries: [],
    });
    apiMocks.selectMidiPort.mockResolvedValue('Disconnected');
    apiMocks.reconcileMidiPorts.mockResolvedValue('Disconnected');
    apiMocks.disconnectMidiPort.mockResolvedValue('Disconnected');
    apiMocks.setMidiChordWindow.mockResolvedValue(undefined);
    apiMocks.listenMidiInput.mockResolvedValue(() => {});
    apiMocks.pollExpiredMidiActions.mockResolvedValue([]);
    apiMocks.clearPendingMidiNotes.mockResolvedValue(undefined);
    apiMocks.listMidiBindings.mockResolvedValue([]);
    apiMocks.syncMidiBindings.mockResolvedValue(undefined);
    apiMocks.deleteGlobalMidiBinding.mockResolvedValue(undefined);
    apiMocks.upsertSongMidiOverride.mockImplementation(
      async (params: {
        songId: string;
        action: import('./lib/api').PracticeAction;
        triggerSpec?: string | null;
        disabled: boolean;
      }) => ({
        id: 'ov-1',
        song_id: params.songId,
        action: params.action,
        trigger_spec: params.triggerSpec ?? null,
        disabled: params.disabled,
      }),
    );
    apiMocks.resetSongMidiOverride.mockResolvedValue(undefined);
    apiMocks.upsertGlobalMidiBinding.mockImplementation(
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
    apiMocks.unloadTrackAudio.mockImplementation(async () => {
      activeLoadedTrackId = null;
      activeIsPlaying = false;
      return {
        track_id: null,
        is_playing: false,
        position_ms: 0,
        duration_ms: 0,
        active_count_in: [],
      };
    });
    apiMocks.setPlaying.mockImplementation(async (playing: boolean) => {
      activeIsPlaying = playing;
      return {
        track_id: activeLoadedTrackId,
        is_playing: activeIsPlaying,
        position_ms: 0,
        duration_ms: activeLoadedTrackId ? 120_000 : 0,
        active_count_in: [],
      };
    });
    apiMocks.getTransportSnapshot.mockImplementation(async () => ({
      track_id: activeLoadedTrackId,
      is_playing: activeIsPlaying,
      position_ms: 0,
      duration_ms: activeLoadedTrackId ? 120_000 : 0,
      active_count_in: [],
    }));
    apiMocks.addCheckpoint.mockImplementation(async (input) =>
      makeCheckpoint(
        'cp-new',
        input?.trackId ?? activeLoadedTrackId ?? 't1',
        input?.timestampMs ?? 0,
      ),
    );
    apiMocks.syncActiveTrackMarkers.mockImplementation(
      async (trackId?: string) => ({
        track_id: trackId ?? activeLoadedTrackId,
        is_playing: false,
        position_ms: 0,
        duration_ms: 120_000,
        active_count_in: [],
      }),
    );
    apiMocks.restartCheckpoint.mockImplementation(async () => ({
      track_id: activeLoadedTrackId ?? 't1',
      is_playing: false,
      position_ms: 15_000,
      duration_ms: 120_000,
      active_count_in: [],
    }));
    apiMocks.previousCheckpoint.mockImplementation(async () => ({
      track_id: activeLoadedTrackId ?? 't1',
      is_playing: false,
      position_ms: 5_000,
      duration_ms: 120_000,
      active_count_in: [],
    }));
    apiMocks.nextCheckpoint.mockImplementation(async () => ({
      track_id: activeLoadedTrackId ?? 't1',
      is_playing: false,
      position_ms: 25_000,
      duration_ms: 120_000,
      active_count_in: [],
    }));
    apiMocks.setActiveTrack.mockImplementation(async (songId, trackId) =>
      makeSong(songId, 'Song', trackId),
    );
    stubLoadTrackAudio(async (trackId: string) => ({
      track_id: trackId,
      duration_ms: 120_000,
      waveform: {
        duration_ms: 120_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.5, 0.8],
        rms: [0.25, 0.4],
      },
      snapshot: {
        track_id: trackId,
        is_playing: false,
        position_ms: 0,
        duration_ms: 120_000,
        active_count_in: [],
      },
    }));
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

  function openSettingsThemeOption(label: 'Dark Studio' | 'Warm Paper Light') {
    const settingsBtn =
      target.querySelector<HTMLButtonElement>('#settings-btn')!;
    const dialog = target.querySelector<HTMLDialogElement>(
      'dialog.settings-modal',
    )!;
    if (!dialog.hasAttribute('open')) {
      settingsBtn.click();
      flushSync();
    }
    [...dialog.querySelectorAll<HTMLButtonElement>('.category-btn')]
      .find((button) => button.textContent?.trim() === 'Appearance')!
      .click();
    flushSync();
    return [...dialog.querySelectorAll<HTMLButtonElement>('.segment-btn')].find(
      (button) => button.textContent?.trim() === label,
    )!;
  }

  it('applies a saved light theme on startup', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    mounted = mount(App, { target });
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(target.querySelector('#theme-toggle-btn')).toBeNull();
    expect(
      openSettingsThemeOption('Warm Paper Light').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('switches between dark and light themes from Settings', () => {
    mounted = mount(App, { target });
    flushSync();

    openSettingsThemeOption('Warm Paper Light').click();
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(
      openSettingsThemeOption('Warm Paper Light').getAttribute('aria-pressed'),
    ).toBe('true');

    openSettingsThemeOption('Dark Studio').click();
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      openSettingsThemeOption('Dark Studio').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('still switches the active theme when browser storage cannot persist preferences', () => {
    mounted = mount(App, { target });
    flushSync();

    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    const lightButton = openSettingsThemeOption('Warm Paper Light');
    expect(() => {
      lightButton.click();
      flushSync();
    }).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('falls back to dark theme on startup when browser storage cannot be read', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {},
    });

    expect(() => {
      mounted = mount(App, { target });
      flushSync();
    }).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('toggles the left songs rail open and closed', () => {
    mounted = mount(App, { target });
    flushSync();

    const toggle = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle sidebar"]',
    )!;
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('songs-rail')).not.toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(document.getElementById('songs-rail')).toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('songs-rail')).not.toBeNull();
  });

  it('surfaces import errors in the empty workspace before any song exists', async () => {
    apiMocks.pickAudioFiles.mockResolvedValue(['/music/broken.mp3']);
    apiMocks.importTrackAsSong.mockRejectedValue({
      code: 'audio_decode',
      message: 'Unsupported corrupt audio stream',
    });

    mounted = mount(App, { target });
    flushSync();
    await vi.waitFor(() => {
      expect(target.querySelector('.import-primary-btn')).not.toBeNull();
    });

    target.querySelector<HTMLButtonElement>('.import-primary-btn')?.click();
    await vi.waitFor(() => {
      expect(target.querySelector('.error-strip')?.textContent).toContain(
        'Unsupported corrupt audio stream',
      );
    });
  });

  it('when removing a song’s final version fails the guard, prompts for confirmation without showing an error banner and deletes the song on confirm', async () => {
    const song = makeSong('s1', 'Solo Piece', 't1');
    const track = makeTrack('t1', 's1', 'Master');
    apiMocks.listSongs.mockResolvedValueOnce([song]).mockResolvedValueOnce([]);
    apiMocks.listTracks.mockResolvedValue([track]);
    apiMocks.deleteTrack
      .mockRejectedValueOnce({ code: 'last_track_guard', message: 'last' })
      .mockResolvedValueOnce(null);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('.version-menu-btn')).not.toBeNull();
    });

    target.querySelector<HTMLButtonElement>('.version-menu-btn')?.click();
    await tick();

    const removeItem = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === 'Remove version');
    removeItem?.click();

    await vi.waitFor(() => {
      expect(target.querySelector('.confirm-dialog')?.textContent).toContain(
        'delete "Solo Piece"',
      );
    });
    expect(target.querySelector('.error-strip')).toBeNull();

    target.querySelector<HTMLButtonElement>('.dialog-confirm-btn')?.click();
    await vi.waitFor(() => {
      expect(target.textContent).toContain('Drop audio files to start');
    });

    expect(apiMocks.deleteTrack).toHaveBeenLastCalledWith('t1', true);
  });

  it('when dragging a song’s final version onto another song, confirms before emptying and deletes the source song', async () => {
    const s1 = makeSong('s1', 'Source Song', 't1');
    const s2 = makeSong('s2', 'Target Song', 't2');
    const t1 = makeTrack('t1', 's1', 'Solo Demo');
    const t2 = makeTrack('t2', 's2', 'Existing Cut');

    apiMocks.listSongs
      .mockResolvedValueOnce([s1, s2])
      .mockResolvedValueOnce([s2]);
    apiMocks.listTracks
      .mockResolvedValueOnce([t1])
      .mockResolvedValueOnce([t2])
      .mockResolvedValueOnce([t2, { ...t1, song_id: 's2' }]);
    apiMocks.moveTrack
      .mockRejectedValueOnce({ code: 'last_track_guard', message: 'last' })
      .mockResolvedValueOnce({ ...t1, song_id: 's2' });

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(
        target.querySelector('[data-track-select-id="t1"]'),
      ).not.toBeNull();
    });

    const versionRow = target.querySelector<HTMLButtonElement>(
      '[data-track-select-id="t1"]',
    )!;
    const targetSongEl = target.querySelector<HTMLElement>(
      '[data-drop-song-id="s2"]',
    )!;
    const origElementsFromPoint = document.elementsFromPoint;
    document.elementsFromPoint = vi.fn(() => [targetSongEl]);
    try {
      versionRow.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: 40,
          clientY: 80,
        }),
      );
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 1,
          clientX: 60,
          clientY: 160,
        }),
      );
      window.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 1,
          clientX: 60,
          clientY: 160,
        }),
      );
    } finally {
      if (origElementsFromPoint !== undefined) {
        document.elementsFromPoint = origElementsFromPoint;
      } else {
        delete (
          document as { elementsFromPoint?: typeof document.elementsFromPoint }
        ).elementsFromPoint;
      }
    }

    await vi.waitFor(() => {
      expect(target.querySelector('.confirm-dialog')?.textContent).toContain(
        'Target Song',
      );
    });

    target.querySelector<HTMLButtonElement>('.dialog-confirm-btn')?.click();
    await vi.waitFor(() => {
      expect(target.querySelector('[data-drop-song-id="s1"]')).toBeNull();
    });

    expect(apiMocks.moveTrack).toHaveBeenLastCalledWith({
      trackId: 't1',
      targetSongId: 's2',
      confirmEmptySource: true,
    });
  });

  it('shows the offline alert without attempting to load audio when the active track is missing', async () => {
    const song = makeSong('s1', 'Alicia', 't2');
    const t2 = makeTrack('t2', 's1', 'Piano Transcription');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t2]);
    apiMocks.listOfflineTracks.mockResolvedValue([t2]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[role="alert"]')).not.toBeNull();
    });

    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      'Audio file offline:',
    );
    expect(apiMocks.loadTrackAudio).not.toHaveBeenCalled();
  });

  it('switches to an online sibling version when clicked from the offline banner', async () => {
    const song = makeSong('s1', 'Alicia', 't2');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    const t2 = makeTrack('t2', 's1', 'Piano Transcription');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1, t2]);
    apiMocks.listOfflineTracks.mockResolvedValue([t2]);
    apiMocks.setActiveTrack.mockResolvedValue(makeSong('s1', 'Alicia', 't1'));

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('.offline-switch-link')).not.toBeNull();
    });

    target.querySelector<HTMLButtonElement>('.offline-switch-link')?.click();
    await vi.waitFor(() => {
      expect(apiMocks.setActiveTrack).toHaveBeenCalledWith('s1', 't1');
      expect(target.querySelector('[role="alert"]')).toBeNull();
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });
  });

  it('ignores Space when a button is focused via keyboard navigation', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(playBtn.disabled).toBe(false);
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();

    playBtn.blur();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await vi.waitFor(() => {
      expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
    });
  });

  it('restarts the active checkpoint when R is pressed even when a button is keyboard-focused', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    apiMocks.listCheckpoints.mockResolvedValue([makeCheckpoint('c1', 't1')]);

    mounted = mount(App, { target });
    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(playBtn.disabled).toBe(false);
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'r',
        bubbles: true,
        cancelable: true,
      }),
    );
    await vi.waitFor(() => {
      expect(apiMocks.restartCheckpoint).toHaveBeenCalledTimes(1);
    });
  });

  it('toggles playback when Space is pressed even after clicking a button', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(playBtn.disabled).toBe(false);
    });

    // Enter keyboard navigation modality first to verify pointerdown resets it.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();

    playBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    playBtn.focus();
    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );

    await vi.waitFor(() => {
      expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
    });
  });

  it('adds a checkpoint at the current non-zero playhead position when M is pressed', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    stubLoadTrackAudio(async () => ({
      track_id: 't1',
      duration_ms: 120_000,
      waveform: {
        duration_ms: 120_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.5, 0.8],
        rms: [0.25, 0.4],
      },
      snapshot: {
        track_id: 't1',
        is_playing: false,
        position_ms: 24_500,
        duration_ms: 120_000,
        active_count_in: [],
      },
    }));

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'm',
        bubbles: true,
        cancelable: true,
      }),
    );

    await vi.waitFor(() => {
      expect(apiMocks.addCheckpoint).toHaveBeenCalledWith({
        trackId: 't1',
        name: 'Checkpoint 1',
        timestampMs: 24_500,
        bpmOverride: null,
        countInBeats: 4,
        cueDuringPlayback: false,
      });
      expect(apiMocks.syncActiveTrackMarkers).toHaveBeenCalledWith('t1');
    });
  });

  it('ignores playback and checkpoint shortcuts when the active track is offline', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    apiMocks.listCheckpoints.mockResolvedValue([makeCheckpoint('c1', 't1')]);
    apiMocks.listOfflineTracks.mockResolvedValue([t1]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('[role="alert"]')).not.toBeNull();
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'r',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();

    expect(apiMocks.setPlaying).not.toHaveBeenCalled();
    expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
  });

  it('when relocating to a mismatched file, confirms the relink and offers batch relinking for sibling files', async () => {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Piano Transcription');
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    apiMocks.listOfflineTracks
      .mockResolvedValueOnce([t1])
      .mockResolvedValueOnce([]);
    apiMocks.pickAudioFiles.mockResolvedValue(['/moved/Piano.flac']);
    apiMocks.relinkTrack
      .mockRejectedValueOnce({
        code: 'fingerprint_mismatch',
        message: 'different hash',
      })
      .mockResolvedValue({ ...t1, file_path: '/moved/Piano.flac' });
    apiMocks.discoverSiblingRelinks.mockResolvedValue([
      {
        track_id: 't2',
        song_id: 's2',
        label: 'Clair de Lune',
        old_path: '/old/Clair.flac',
        matched_path: '/moved/Clair.flac',
      },
    ]);

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(target.querySelector('.offline-relocate-btn')).not.toBeNull();
    });

    target.querySelector<HTMLButtonElement>('.offline-relocate-btn')?.click();
    await vi.waitFor(() => {
      expect(target.querySelector('.confirm-dialog')?.textContent).toContain(
        'Relink with a different audio file?',
      );
    });

    target.querySelector<HTMLButtonElement>('.dialog-confirm-btn')?.click();
    await vi.waitFor(() => {
      const toastText = target
        .querySelector('.relink-toast')
        ?.textContent?.replace(/\s+/g, ' ');
      expect(toastText).toContain('Found 1 other missing file in this folder.');
    });

    expect(apiMocks.relinkTrack).toHaveBeenNthCalledWith(2, {
      trackId: 't1',
      newPath: '/moved/Piano.flac',
      allowFingerprintMismatch: true,
    });

    target.querySelector<HTMLButtonElement>('.relink-all-btn')?.click();
    await vi.waitFor(() => {
      expect(target.querySelector('.relink-toast')).toBeNull();
    });
    expect(apiMocks.relinkTrack).toHaveBeenLastCalledWith({
      trackId: 't2',
      newPath: '/moved/Clair.flac',
      allowFingerprintMismatch: false,
    });
  });

  it('disables playback controls while switching to another track', async () => {
    const t1 = makeTrack('t1', 's1', 'Original Master');
    const t2 = makeTrack('t2', 's1', 'Piano Transcription');
    let resolveSecondLoad!: (
      value: Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>,
    ) => void;
    const secondLoadPromise = new Promise<
      Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
    >((res) => {
      resolveSecondLoad = res;
    });

    apiMocks.listSongs.mockResolvedValue([makeSong('s1', 'Alicia', 't1')]);
    apiMocks.listTracks.mockResolvedValue([t1, t2]);
    apiMocks.listCheckpoints.mockResolvedValue([makeCheckpoint('c1', 't1')]);
    apiMocks.setActiveTrack.mockResolvedValue(makeSong('s1', 'Alicia', 't2'));
    stubLoadTrackAudio(async (trackId: string) => {
      if (trackId === 't1') {
        return {
          track_id: 't1',
          duration_ms: 120_000,
          waveform: {
            duration_ms: 120_000,
            sample_rate: 48_000,
            channels: 2,
            peaks: [0.5, 0.8],
            rms: [0.25, 0.4],
          },
          snapshot: {
            track_id: 't1',
            is_playing: false,
            position_ms: 0,
            duration_ms: 120_000,
            active_count_in: [],
          },
        };
      }
      return secondLoadPromise;
    });

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });

    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    const prevBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Previous checkpoint"]',
    )!;
    const restartBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Restart checkpoint"]',
    )!;
    const nextBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Next checkpoint"]',
    )!;
    expect(playBtn.disabled).toBe(false);
    expect(prevBtn.disabled).toBe(false);

    target
      .querySelector<HTMLButtonElement>('[data-track-select-id="t2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't2',
        expect.any(Number),
      );
    });

    expect(playBtn.disabled).toBe(true);
    expect(prevBtn.disabled).toBe(true);
    expect(restartBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(true);
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();

    resolveSecondLoad({
      track_id: 't2',
      duration_ms: 90_000,
      waveform: {
        duration_ms: 90_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.4, 0.9],
        rms: [0.2, 0.45],
      },
      snapshot: {
        track_id: 't2',
        is_playing: false,
        position_ms: 0,
        duration_ms: 90_000,
        active_count_in: [],
      },
    });
    await vi.waitFor(() => {
      expect(playBtn.disabled).toBe(false);
    });
  });

  it('renders the new track waveform peaks after switching tracks mid-play', async () => {
    const paintSpy = vi.spyOn(waveformMath, 'paintWaveformCanvas');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    const t2 = makeTrack('t2', 's1', 'Piano Transcription');
    let resolveSecondLoad!: (
      value: Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>,
    ) => void;
    const secondLoadPromise = new Promise<
      Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
    >((res) => {
      resolveSecondLoad = res;
    });

    apiMocks.listSongs.mockResolvedValue([makeSong('s1', 'Alicia', 't1')]);
    apiMocks.listTracks.mockResolvedValue([t1, t2]);
    apiMocks.setActiveTrack.mockResolvedValue(makeSong('s1', 'Alicia', 't2'));
    stubLoadTrackAudio(async (trackId: string) => {
      if (trackId === 't1') {
        return {
          track_id: 't1',
          duration_ms: 120_000,
          waveform: {
            duration_ms: 120_000,
            sample_rate: 48_000,
            channels: 2,
            peaks: [0.5, 0.8],
            rms: [0.25, 0.4],
          },
          snapshot: {
            track_id: 't1',
            is_playing: false,
            position_ms: 0,
            duration_ms: 120_000,
            active_count_in: [],
          },
        };
      }
      return secondLoadPromise;
    });

    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });

    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
    playBtn.click();
    await vi.waitFor(() => {
      expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      expect(playBtn.getAttribute('aria-label')).toBe('Pause playback');
    });
    // Before switching, t1 peaks must still be painted while playing.
    expect(paintSpy).toHaveBeenLastCalledWith(
      expect.any(HTMLCanvasElement),
      expect.any(HTMLElement),
      expect.objectContaining({ peaks: [0.5, 0.8], rms: [0.25, 0.4] }),
    );
    paintSpy.mockClear();

    target
      .querySelector<HTMLButtonElement>('[data-track-select-id="t2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't2',
        expect.any(Number),
      );
    });

    // Mid-switch: controls stay disabled and switching clears stale t1 peaks.
    expect(playBtn.disabled).toBe(true);
    expect(paintSpy).toHaveBeenLastCalledWith(
      expect.any(HTMLCanvasElement),
      expect.any(HTMLElement),
      expect.objectContaining({ peaks: [], rms: [] }),
    );

    paintSpy.mockClear();
    resolveSecondLoad({
      track_id: 't2',
      duration_ms: 90_000,
      waveform: {
        duration_ms: 90_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.4, 0.9],
        rms: [0.2, 0.45],
      },
      snapshot: {
        track_id: 't2',
        is_playing: false,
        position_ms: 0,
        duration_ms: 90_000,
        active_count_in: [],
      },
    });

    await vi.waitFor(() => {
      expect(playBtn.disabled).toBe(false);
      expect(paintSpy).toHaveBeenCalledWith(
        expect.any(HTMLCanvasElement),
        expect.any(HTMLElement),
        expect.objectContaining({ peaks: [0.4, 0.9], rms: [0.2, 0.45] }),
      );
    });
    expect(target.querySelector('.ruler-tick:last-child')?.textContent).toBe(
      '01:30.0',
    );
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
      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'write failed',
        );
      });
      expect(apiMocks.upsertGlobalMidiBinding).toHaveBeenCalledTimes(1);

      await armAction('Next checkpoint');
      emit({ ControlChange: { channel: 0, controller: 64, value: 0 } });
      emit({ ControlChange: { channel: 0, controller: 64, value: 127 } });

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

  describe('normal-mode MIDI action dispatch', () => {
    let emitMidiInput: (payload: import('./lib/api').MidiIngestResult) => void;

    function emitActions(actions: import('./lib/api').PracticeAction[]) {
      emitMidiInput({
        event: null,
        monitor_entry: null,
        triggered_actions: actions,
      });
    }

    function captureMidiInput() {
      apiMocks.listenMidiInput.mockImplementation(
        async (
          handler: (payload: import('./lib/api').MidiIngestResult) => void,
        ) => {
          emitMidiInput = handler;
          return () => {};
        },
      );
    }

    async function mountWithReadyTrack() {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      apiMocks.listCheckpoints.mockResolvedValue([
        makeCheckpoint('c1', 't1', 15_000),
        makeCheckpoint('c2', 't1', 30_000),
      ]);
      captureMidiInput();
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
      // The expiry poller starts only once the listener is live, so this also
      // proves MIDI input is being processed.
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });
    }

    function timecodeText(): string {
      return target.querySelector('#main-timecode')?.textContent?.trim() ?? '';
    }

    it('when a Play/Pause trigger fires in normal mode, requests toggling playback', async () => {
      await mountWithReadyTrack();

      emitActions(['PlayPause']);

      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when previous, restart, and next checkpoint triggers fire in normal mode, requests each matching checkpoint navigation', async () => {
      await mountWithReadyTrack();

      emitActions(['PrevCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.previousCheckpoint).toHaveBeenCalledTimes(1);
      });
      emitActions(['RestartCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.restartCheckpoint).toHaveBeenCalledTimes(1);
      });
      emitActions(['NextCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.nextCheckpoint).toHaveBeenCalledTimes(1);
      });
    });

    it('when track-switch, loop, or metronome triggers fire, dispatches nothing even though a Play/Pause trigger still toggles playback', async () => {
      await mountWithReadyTrack();

      emitActions([
        'PreviousTrack',
        'NextTrack',
        'LoopToggle',
        'MetronomeToggle',
      ]);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      expect(apiMocks.previousCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.nextCheckpoint).not.toHaveBeenCalled();

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a trigger fires while MIDI Map Mode is active, dispatches nothing even though the same trigger toggles playback after Map Mode closes', async () => {
      await mountWithReadyTrack();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      emitActions([
        'PlayPause',
        'PrevCheckpoint',
        'RestartCheckpoint',
        'NextCheckpoint',
      ]);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      expect(apiMocks.previousCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.nextCheckpoint).not.toHaveBeenCalled();

      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();
      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a Play/Pause trigger fires while the track is still loading, dispatches nothing and toggles playback once loading finishes', async () => {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      const loadGate =
        deferred<
          Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
        >();
      stubLoadTrackAudio(() => loadGate.promise);
      captureMidiInput();
      mounted = mount(App, { target });

      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });
      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      loadGate.resolve({
        track_id: 't1',
        duration_ms: 120_000,
        waveform: {
          duration_ms: 120_000,
          sample_rate: 48_000,
          channels: 2,
          peaks: [0.5, 0.8],
          rms: [0.25, 0.4],
        },
        snapshot: {
          track_id: 't1',
          is_playing: false,
          position_ms: 0,
          duration_ms: 120_000,
          active_count_in: [],
        },
      });
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(playBtn.disabled).toBe(false);
      });
      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a trigger fires while the active track is offline, dispatches nothing even though MIDI input is still being processed', async () => {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      apiMocks.listOfflineTracks.mockResolvedValue([t1]);
      captureMidiInput();
      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(target.querySelector('[role="alert"]')).not.toBeNull();
      });
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });

      emitActions([
        'PlayPause',
        'PrevCheckpoint',
        'RestartCheckpoint',
        'NextCheckpoint',
      ]);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      expect(apiMocks.previousCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.nextCheckpoint).not.toHaveBeenCalled();
    });

    it('when a trigger fires while a confirmation dialog is open, dispatches nothing even though the same trigger requests playback after the dialog closes', async () => {
      await mountWithReadyTrack();
      apiMocks.deleteTrack.mockRejectedValueOnce({
        code: 'last_track_guard',
        message: 'last',
      });

      target.querySelector<HTMLButtonElement>('.version-menu-btn')?.click();
      await tick();
      const removeItem = Array.from(
        target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
      ).find((el) => el.textContent?.trim() === 'Remove version');
      removeItem?.click();

      await vi.waitFor(() => {
        expect(target.querySelector('#confirm-dialog-title')).not.toBeNull();
      });

      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      target.querySelector<HTMLButtonElement>('.dialog-cancel-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(target.querySelector('#confirm-dialog-title')).toBeNull();
      });

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a trigger fires with no active track at all, dispatches nothing even though the same trigger requests playback once a track is ready', async () => {
      const s1 = makeSong('s1', 'Alicia', 't1');
      const s2 = makeSong('s2', 'Clair de Lune', 't2');
      const t2 = makeTrack('t2', 's2', 'Studio');
      apiMocks.listSongs.mockResolvedValue([s1, s2]);
      apiMocks.listTracks.mockImplementation(async (songId: string) =>
        songId === 's1' ? [] : [t2],
      );
      apiMocks.listCheckpoints.mockResolvedValue([
        makeCheckpoint('c1', 't2', 15_000),
      ]);
      captureMidiInput();
      mounted = mount(App, { target });

      // s1 is the active song but has no tracks, so no track is active.
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });

      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      target
        .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
        ?.click();
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(playBtn.disabled).toBe(false);
      });

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when the window is closed, late triggers and late chord-expiry results dispatch nothing', async () => {
      const latePoll = deferred<import('./lib/api').PracticeAction[]>();
      apiMocks.pollExpiredMidiActions.mockImplementation(
        () => latePoll.promise,
      );
      await mountWithReadyTrack();

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
      });

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      emitActions(['PlayPause']);
      latePoll.resolve(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
    });

    it('when a pending note’s chord window expires, dispatches the action exactly once even across later polls', async () => {
      apiMocks.pollExpiredMidiActions
        .mockResolvedValueOnce(['PlayPause'])
        .mockResolvedValue([]);
      await mountWithReadyTrack();

      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
      });
      await waitOutMidiHazardWindow(200);
      expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
    });

    it('when one trigger yields several actions, dispatches them in arrival order', async () => {
      await mountWithReadyTrack();

      emitActions(['NextCheckpoint', 'PlayPause', 'PrevCheckpoint']);

      await vi.waitFor(() => {
        expect(apiMocks.nextCheckpoint).toHaveBeenCalledTimes(1);
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
        expect(apiMocks.previousCheckpoint).toHaveBeenCalledTimes(1);
      });
      const callOrder = [
        apiMocks.nextCheckpoint.mock.invocationCallOrder[0],
        apiMocks.setPlaying.mock.invocationCallOrder[0],
        apiMocks.previousCheckpoint.mock.invocationCallOrder[0],
      ];
      expect(callOrder).toEqual([...callOrder].sort((a, b) => a - b));
    });

    it('when a chord-expiry poll overlaps the next tick, dispatches a flushed action exactly once', async () => {
      const firstPoll = deferred<import('./lib/api').PracticeAction[]>();
      let firstSettled = false;
      let pollCalls = 0;
      apiMocks.pollExpiredMidiActions.mockImplementation(async () => {
        pollCalls += 1;
        if (firstSettled) {
          return [];
        }
        if (pollCalls === 1) {
          const actions = await firstPoll.promise;
          firstSettled = true;
          return actions;
        }
        // Worst case: an overlapping poll still observes the pending note.
        return ['PlayPause'];
      });
      await mountWithReadyTrack();

      await waitOutMidiHazardWindow();
      expect(pollCalls).toBe(1);
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      firstPoll.resolve(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
      });
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
    });

    it('when the window is closed, stops requesting chord-expiry polls', async () => {
      await mountWithReadyTrack();
      await vi.waitFor(() => {
        expect(
          apiMocks.pollExpiredMidiActions.mock.calls.length,
        ).toBeGreaterThanOrEqual(2);
      });
      const callsBeforeClose =
        apiMocks.pollExpiredMidiActions.mock.calls.length;

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      await waitOutMidiHazardWindow();
      expect(apiMocks.pollExpiredMidiActions.mock.calls.length).toBe(
        callsBeforeClose,
      );
    });

    it('when the window is closed while a chord-expiry poll is in flight, schedules no further polls once it settles', async () => {
      const inFlightPoll = deferred<import('./lib/api').PracticeAction[]>();
      apiMocks.pollExpiredMidiActions.mockImplementation(
        () => inFlightPoll.promise,
      );
      mounted = mount(App, { target });
      flushSync();

      // The first poll hangs in flight; at most one poll is ever in flight,
      // so no second request can start while it runs.
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalledTimes(1);
      });

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // The in-flight poll fails after teardown (the backoff path); the
      // reschedule guard must keep the cadence dead once it settles.
      inFlightPoll.reject({ code: 'internal', message: 'poll failed' });
      await waitOutMidiHazardWindow(400);
      expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalledTimes(1);
    });

    it('when chord-expiry polling keeps failing, backs off the retry cadence even though a successful poll restores the fast tick', async () => {
      vi.useFakeTimers();
      const pollTimes: number[] = [];
      let failPolls = true;
      apiMocks.pollExpiredMidiActions.mockImplementation(async () => {
        pollTimes.push(Date.now());
        if (failPolls) {
          throw { code: 'internal', message: 'poll failed' };
        }
        return [];
      });
      mounted = mount(App, { target });

      await vi.waitFor(
        () => {
          expect(pollTimes.length).toBeGreaterThanOrEqual(4);
        },
        { timeout: 5000 },
      );
      const gaps = pollTimes
        .slice(1)
        .map((time, index) => time - pollTimes[index]);
      expect(gaps[1]).toBeGreaterThan(gaps[0]);
      expect(gaps[2]).toBeGreaterThan(gaps[1]);

      // Positive control: once a poll succeeds, the cadence returns to the
      // fast tick instead of staying backed off.
      failPolls = false;
      const recoveredFrom = pollTimes.length;
      await vi.waitFor(
        () => {
          expect(pollTimes.length).toBeGreaterThanOrEqual(recoveredFrom + 2);
        },
        { timeout: 5000 },
      );
      const recoveryGaps = pollTimes
        .slice(recoveredFrom + 1)
        .map((time, index) => time - pollTimes[recoveredFrom + index]);
      expect(recoveryGaps[0]).toBe(50);
    });

    it('when a trigger fires while the settings modal is open, dispatches nothing even though the same trigger toggles playback after the modal closes', async () => {
      await mountWithReadyTrack();
      const gear = target.querySelector<HTMLButtonElement>('#settings-btn')!;
      gear.focus();
      gear.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
        ).toBe(true);
      });

      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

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

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when the user exits MIDI Map Mode, asks the backend to discard buffered chord input even though fresh triggers still dispatch after exit', async () => {
      await mountWithReadyTrack();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.clearPendingMidiNotes).toHaveBeenCalledTimes(1);
      });

      // Positive control: fresh post-exit input still dispatches.
      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when checkpoint triggers overlap in flight, keeps the later navigation’s result even when the earlier one resolves last', async () => {
      await mountWithReadyTrack();
      const firstNav = deferred<import('./lib/api').TransportSnapshot>();
      const secondNav = deferred<import('./lib/api').TransportSnapshot>();
      apiMocks.previousCheckpoint.mockImplementation(() => firstNav.promise);
      apiMocks.nextCheckpoint.mockImplementation(() => secondNav.promise);

      emitActions(['PrevCheckpoint']);
      emitActions(['NextCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.previousCheckpoint).toHaveBeenCalledTimes(1);
        expect(apiMocks.nextCheckpoint).toHaveBeenCalledTimes(1);
      });

      secondNav.resolve({
        track_id: 't1',
        is_playing: false,
        position_ms: 25_000,
        duration_ms: 120_000,
        active_count_in: [],
      });
      await vi.waitFor(() => {
        expect(timecodeText()).toBe('00:25.0');
      });

      firstNav.resolve({
        track_id: 't1',
        is_playing: false,
        position_ms: 5_000,
        duration_ms: 120_000,
        active_count_in: [],
      });
      await waitOutMidiHazardWindow();
      expect(timecodeText()).toBe('00:25.0');
    });
  });

  describe('active MIDI trigger feedback', () => {
    let emitMidiInput: (payload: import('./lib/api').MidiIngestResult) => void;

    function emitActions(actions: import('./lib/api').PracticeAction[]) {
      emitMidiInput({
        event: null,
        monitor_entry: null,
        triggered_actions: actions,
      });
    }

    function captureMidiInput() {
      apiMocks.listenMidiInput.mockImplementation(
        async (
          handler: (payload: import('./lib/api').MidiIngestResult) => void,
        ) => {
          emitMidiInput = handler;
          return () => {};
        },
      );
    }

    function stubConnectedMidiWithPlayPauseBinding() {
      const connected = {
        Connected: { port_name: 'Roland FP-60X (USB)' },
      } as const;
      apiMocks.getMidiStatus.mockResolvedValue({
        status: connected,
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      apiMocks.reconcileMidiPorts.mockResolvedValue(connected);
      apiMocks.listMidiBindings.mockResolvedValue([
        {
          id: 'g-1',
          song_id: null,
          action: 'PlayPause',
          trigger_spec: '{"ControlChange":{"controller":66,"threshold":64}}',
          disabled: false,
        },
      ]);
    }

    async function mountWithReadyTrackAndMidi(checkpointCount = 2) {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      apiMocks.listCheckpoints.mockResolvedValue(
        Array.from({ length: checkpointCount }, (_, i) =>
          makeCheckpoint(`c${i + 1}`, 't1', 15_000 * (i + 1)),
        ),
      );
      stubConnectedMidiWithPlayPauseBinding();
      captureMidiInput();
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
      // Bindings and connection status must be loaded before emitting so the
      // echo label and the status block are live.
      await vi.waitFor(() => {
        expect(apiMocks.listMidiBindings).toHaveBeenCalled();
        expect(apiMocks.syncMidiBindings).toHaveBeenCalled();
        expect(target.querySelector('.bottom-midi-status')).not.toBeNull();
      });
      flushSync();
    }

    function pulseOverlay(action: string): Element | null {
      return target.querySelector(
        `[data-midi-action="${action}"] .midi-dispatch-pulse`,
      );
    }

    function pressPreviewKey(key: string) {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      flushSync();
    }

    it('when a bound trigger fires in normal mode, pulses the invoked control and flashes the bottom MIDI status dot', async () => {
      await mountWithReadyTrackAndMidi();

      emitActions(['PlayPause']);
      flushSync();

      expect(pulseOverlay('PlayPause')).not.toBeNull();
      expect(pulseOverlay('PrevCheckpoint')).toBeNull();
      expect(pulseOverlay('RestartCheckpoint')).toBeNull();
      expect(pulseOverlay('NextCheckpoint')).toBeNull();
      expect(
        target.querySelector(
          '.bottom-midi-status .bottom-output-dot.is-dispatch-pulsing',
        ),
      ).not.toBeNull();
    });

    it('when a bound trigger fires in normal mode, echoes the trigger and action in the action bar', async () => {
      await mountWithReadyTrackAndMidi();

      emitActions(['PlayPause']);
      flushSync();

      expect(
        target
          .querySelector('.bottom-left .cursor-readout')
          ?.textContent?.trim(),
      ).toBe('Sostenuto (CC66) → Play / Pause');
      // The echo occupies the cursor readout's slot for the pulse window.
      expect(target.querySelector('#bottom-cursor-readout')).toBeNull();
    });

    it('when the same trigger retriggers within the pulse window, re-fires the pulse instead of letting the earlier decay clear it', async () => {
      await mountWithReadyTrackAndMidi();
      vi.useFakeTimers();
      try {
        emitActions(['PlayPause']);
        flushSync();
        const first = pulseOverlay('PlayPause');
        expect(first).not.toBeNull();
        const firstDot = target.querySelector(
          '.bottom-midi-status .bottom-output-dot',
        );
        expect(firstDot).not.toBeNull();

        vi.advanceTimersByTime(100);
        emitActions(['PlayPause']);
        flushSync();
        const second = pulseOverlay('PlayPause');
        expect(second).not.toBeNull();
        // The overlay is recreated so the animation restarts.
        expect(second).not.toBe(first);
        // The keyed status dot is recreated as well, so its flash re-fires.
        const secondDot = target.querySelector(
          '.bottom-midi-status .bottom-output-dot',
        );
        expect(secondDot).not.toBeNull();
        expect(secondDot).not.toBe(firstDot);

        // The first fire's decay must not clear the retriggered pulse.
        vi.advanceTimersByTime(80);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();

        vi.advanceTimersByTime(100);
        flushSync();
        expect(pulseOverlay('PlayPause')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('when the window is closed mid-pulse, clears the pending feedback decay so nothing fires after teardown', async () => {
      vi.useFakeTimers();
      try {
        await mountWithReadyTrackAndMidi();
        // PrevCheckpoint pulses without starting playback, so no animation
        // frame loop joins the timer landscape under test.
        emitActions(['PrevCheckpoint']);
        flushSync();
        expect(pulseOverlay('PrevCheckpoint')).not.toBeNull();
        expect(vi.getTimerCount()).toBeGreaterThan(0);

        if (mounted) {
          unmount(mounted);
          mounted = null;
        }

        // Teardown disposes the feedback store and clears the poll timer.
        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(1000);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('when the pulse window elapses, clears the feedback and restores the cursor readout', async () => {
      await mountWithReadyTrackAndMidi();
      vi.useFakeTimers();
      try {
        emitActions(['PlayPause']);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();
        expect(
          target.querySelector(
            '.bottom-midi-status .bottom-output-dot.is-dispatch-pulsing',
          ),
        ).not.toBeNull();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        vi.advanceTimersByTime(180);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(
          target.querySelector('.bottom-output-dot.is-dispatch-pulsing'),
        ).toBeNull();
        const readout = target.querySelector('#bottom-cursor-readout');
        expect(readout).not.toBeNull();
        expect(readout?.textContent).toContain('Cursor');
      } finally {
        vi.useRealTimers();
      }
    });

    it('when a trigger fires while MIDI Map Mode is active, shows no feedback even though the same trigger pulses after Map Mode closes', async () => {
      await mountWithReadyTrackAndMidi();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      vi.useFakeTimers();
      try {
        emitActions([
          'PlayPause',
          'PrevCheckpoint',
          'RestartCheckpoint',
          'NextCheckpoint',
        ]);
        flushSync();
        // The gate is synchronous, so absence is asserted immediately and
        // again after the window so no late path can fire feedback either.
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(
          target.querySelector('.bottom-output-dot.is-dispatch-pulsing'),
        ).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(
          target.querySelector('.bottom-output-dot.is-dispatch-pulsing'),
        ).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }

      // Positive control: the same trigger pulses once Map Mode closes.
      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();
      emitActions(['PlayPause']);
      flushSync();
      expect(pulseOverlay('PlayPause')).not.toBeNull();
    });

    it('when a trigger fires while the track is still loading, shows no feedback even though the same trigger pulses once the track is ready', async () => {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      const loadGate =
        deferred<
          Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
        >();
      stubLoadTrackAudio(() => loadGate.promise);
      stubConnectedMidiWithPlayPauseBinding();
      captureMidiInput();
      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });

      vi.useFakeTimers();
      try {
        emitActions(['PlayPause']);
        flushSync();
        // The availability gate is synchronous, so absence is asserted
        // immediately and again after the window.
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }

      loadGate.resolve({
        track_id: 't1',
        duration_ms: 120_000,
        waveform: {
          duration_ms: 120_000,
          sample_rate: 48_000,
          channels: 2,
          peaks: [0.5, 0.8],
          rms: [0.25, 0.4],
        },
        snapshot: {
          track_id: 't1',
          is_playing: false,
          position_ms: 0,
          duration_ms: 120_000,
          active_count_in: [],
        },
      });
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(playBtn.disabled).toBe(false);
      });

      // Positive control: the same trigger pulses once the track is ready.
      emitActions(['PlayPause']);
      flushSync();
      expect(pulseOverlay('PlayPause')).not.toBeNull();
    });

    it('when a checkpoint trigger fires with no checkpoints, shows no navigation feedback even though a Play/Pause trigger pulses', async () => {
      await mountWithReadyTrackAndMidi(0);
      vi.useFakeTimers();
      try {
        emitActions(['PrevCheckpoint']);
        flushSync();
        // The availability gate is synchronous, so absence is asserted
        // immediately and again after the window.
        expect(pulseOverlay('PrevCheckpoint')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(pulseOverlay('PrevCheckpoint')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );

        // Positive control: Play/Pause needs only a ready track.
        emitActions(['PlayPause']);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('when a trigger fires while a control has keyboard focus, keeps focus on that control through the pulse and its decay', async () => {
      await mountWithReadyTrackAndMidi();
      vi.useFakeTimers();
      try {
        const playBtn =
          target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
        playBtn.focus();
        expect(document.activeElement).toBe(playBtn);

        emitActions(['PlayPause']);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();
        expect(document.activeElement).toBe(playBtn);

        vi.advanceTimersByTime(180);
        flushSync();
        expect(document.activeElement).toBe(playBtn);

        // Focus elsewhere is not stolen either.
        const midiBtn =
          target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;
        midiBtn.focus();
        emitActions(['NextCheckpoint']);
        flushSync();
        expect(pulseOverlay('NextCheckpoint')).not.toBeNull();
        expect(document.activeElement).toBe(midiBtn);
      } finally {
        vi.useRealTimers();
      }
    });

    it('when a dispatch key is pressed in the workstation preview, fires the full feedback through the real dispatch path with zero backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=workstation');
      try {
        vi.useFakeTimers();
        mounted = mount(App, { target });
        flushSync();
        await tick();
        flushSync();

        expect(
          target.querySelector('.bottom-midi-status')?.textContent,
        ).toContain('Roland FP-60X (USB)');

        pressPreviewKey('1');
        expect(pulseOverlay('PlayPause')).not.toBeNull();
        expect(
          target.querySelector(
            '.bottom-midi-status .bottom-output-dot.is-dispatch-pulsing',
          ),
        ).not.toBeNull();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        // The whole path is backend-free in preview.
        expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();
        expect(apiMocks.listMidiBindings).not.toHaveBeenCalled();
        expect(apiMocks.loadTrackAudio).not.toHaveBeenCalled();
        expect(apiMocks.setPlaying).not.toHaveBeenCalled();

        vi.advanceTimersByTime(180);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
      } finally {
        vi.useRealTimers();
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a dispatch key is pressed while Map Mode is open in the midi-map preview, shows no feedback even though the same key pulses after Map Mode closes', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        vi.useFakeTimers();
        mounted = mount(App, { target });
        flushSync();
        await tick();
        flushSync();
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();

        pressPreviewKey('1');
        // The gate is synchronous, so absence is asserted immediately and
        // again after the window.
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();

        // Positive control: the same key pulses after Map Mode closes.
        target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
        flushSync();
        pressPreviewKey('1');
        expect(pulseOverlay('PlayPause')).not.toBeNull();
      } finally {
        vi.useRealTimers();
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a track is renamed in the workstation preview, updates the label in both the song list and stage header with zero backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=workstation');
      try {
        mounted = mount(App, { target });
        flushSync();
        await tick();
        flushSync();

        const actionsBtn = target.querySelector<HTMLButtonElement>(
          '#songs-rail button[aria-label="Version actions for Piano Transcription"]',
        );
        expect(actionsBtn).not.toBeNull();
        actionsBtn!.click();
        await tick();
        flushSync();

        const renameItem = Array.from(
          target.querySelectorAll<HTMLButtonElement>(
            '#songs-rail button[role="menuitem"]',
          ),
        ).find((el) => el.textContent?.trim() === 'Rename');
        expect(renameItem).not.toBeUndefined();
        renameItem!.click();
        await tick();
        flushSync();

        const input = target.querySelector<HTMLInputElement>(
          '#songs-rail input[aria-label="Rename version"]',
        );
        expect(input).not.toBeNull();
        input!.value = 'Concert Take';
        input!.dispatchEvent(new Event('input', { bubbles: true }));
        input!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            bubbles: true,
            cancelable: true,
          }),
        );

        await vi.waitFor(() => {
          expect(target.querySelector('#songs-rail')?.textContent).toContain(
            'Concert Take',
          );
          expect(
            target.querySelector('header.stage-header')?.textContent,
          ).toContain('Concert Take');
        });
        expect(apiMocks.renameTrack).not.toHaveBeenCalled();
        expect(apiMocks.listTracks).not.toHaveBeenCalled();
        expect(apiMocks.listSongs).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });
  });

  describe('persisted settings and MIDI connection startup', () => {
    it('when a preferred MIDI port is saved, requests connecting it on startup', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.preferredPort': 'Nord Stage',
      });
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage']);
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('Nord Stage');
      });
    });

    it('when Map Mode opens, requests reconciling the port list again', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.preferredPort': 'Nord Stage',
      });
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage']);
      mounted = mount(App, { target });
      flushSync();

      // Let startup finish connecting before counting reconciles, so the
      // increase below can only come from opening Map Mode.
      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('Nord Stage');
      });
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalled();
      });
      const reconcilesAfterStartup =
        apiMocks.reconcileMidiPorts.mock.calls.length;

      // Opening Map Mode refreshes the port list, which must re-reconcile.
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts.mock.calls.length).toBeGreaterThan(
          reconcilesAfterStartup,
        );
      });
    });

    it('when the saved chord window is corrupt, falls back to the default window without showing an error', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.chordWindowMs': 'not-a-number',
      });
      mounted = mount(App, { target });
      flushSync();

      // The default-window request proves the startup settings path ran; the
      // absence assertion rides inside the same waitFor so it is only
      // evaluated once hydration has completed.
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(80);
        expect(target.querySelector('.error-strip')).toBeNull();
      });

      // Positive control: the same mounted app renders the error strip when a
      // real failure occurs, so the absence above is not vacuous.
      apiMocks.pickAudioFiles.mockResolvedValue(['/music/broken.mp3']);
      apiMocks.importTrackAsSong.mockRejectedValue({
        code: 'audio_decode',
        message: 'Unsupported corrupt audio stream',
      });
      await vi.waitFor(() => {
        expect(target.querySelector('.import-primary-btn')).not.toBeNull();
      });
      target.querySelector<HTMLButtonElement>('.import-primary-btn')?.click();
      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'Unsupported corrupt audio stream',
        );
      });
    });

    it('when saved default volumes exist, applies them to the mixer at startup', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'practice.defaultTrackVolume': '0.4',
        'practice.defaultCueVolume': '0.25',
      });
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 0.4, cue_volume: 0.25 }),
        );
      });
    });

    it('when a saved default volume is corrupt, applies the factory default to the mixer at startup', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'practice.defaultTrackVolume': 'not-a-number',
      });
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 1, cue_volume: 0.8 }),
        );
      });
    });

    it('when loading the saved settings hangs past the startup wait, still starts listening on the default window', async () => {
      vi.useFakeTimers();
      const settingsRead = deferred<Record<string, string>>();
      apiMocks.listSettings.mockImplementation(() => settingsRead.promise);
      mounted = mount(App, { target });
      flushSync();

      // Advance well past the startup hydration bound
      // (SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS in App.svelte): the listener
      // must start even though the settings read never resolves.
      await vi.advanceTimersByTimeAsync(15_000);
      expect(apiMocks.listenMidiInput).toHaveBeenCalled();
      expect(apiMocks.setMidiChordWindow).not.toHaveBeenCalled();

      // Positive control: with a read that completes, the same startup path
      // applies the saved window, so the absence above is not vacuous.
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }
      apiMocks.listSettings.mockResolvedValue({ 'midi.chordWindowMs': '300' });
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(300);
      });
    });

    it('when the window is closed while the saved chord window is still being applied, does not request connecting the saved port afterward', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.chordWindowMs': '150',
        'midi.preferredPort': 'Nord Stage',
      });

      // Positive control: while mounted, the same startup flow requests the
      // saved port as soon as the window apply resolves.
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('Nord Stage');
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Hazard: close the window while the apply is still in flight; the port
      // request must not fire after teardown.
      apiMocks.selectMidiPort.mockClear();
      apiMocks.setMidiChordWindow.mockClear();
      const applyGate = deferred<void>();
      apiMocks.setMidiChordWindow.mockImplementation(() => applyGate.promise);
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(150);
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      applyGate.resolve();
      await waitOutMidiHazardWindow();
      expect(apiMocks.selectMidiPort).not.toHaveBeenCalled();
    });

    it('when the window is closed while the MIDI listener is still starting, requests no chord-expiry polls afterward', async () => {
      // Positive control: while mounted, a resolved listen starts the polls.
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Hazard: close the window while the listen start is still in flight;
      // the listen mock is cleared so the wait below needs this mount's call.
      apiMocks.pollExpiredMidiActions.mockClear();
      apiMocks.listenMidiInput.mockClear();
      const listenGate = deferred<() => void>();
      apiMocks.listenMidiInput.mockImplementation(() => listenGate.promise);
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.listenMidiInput).toHaveBeenCalled();
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      listenGate.resolve(() => {});
      await waitOutMidiHazardWindow();
      expect(apiMocks.pollExpiredMidiActions).not.toHaveBeenCalled();
    });

    it('when the MIDI input selection changes in Map Mode, requests saving the picked port and clearing the saved preference when Auto is picked', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage']);
      mounted = mount(App, { target });
      flushSync();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        const select = target.querySelector<HTMLSelectElement>(
          'select[aria-label="MIDI input device"]',
        );
        expect(
          select !== null &&
            [...select.options].some((option) => option.value === 'Nord Stage'),
        ).toBe(true);
      });

      const select = target.querySelector<HTMLSelectElement>(
        'select[aria-label="MIDI input device"]',
      )!;
      select.value = 'Nord Stage';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
          'Nord Stage',
        );
      });

      select.value = '';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => {
        expect(apiMocks.deleteSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
        );
      });
    });
  });

  describe('background MIDI hot-plug polling', () => {
    async function mountAndSettleStartup() {
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });
      await vi.advanceTimersByTimeAsync(0);
    }

    it('when a MIDI controller is connected after startup, updates the port list without manual refresh while skipping port-list refreshes on idle ticks', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.listMidiPorts.mockClear();

      // Idle tick: connection stays Disconnected, so reconcile runs without
      // polling listMidiPorts.
      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();

      // Controller appears on the next tick: port list refreshes with both
      // the connected port and a second available port that only comes from
      // listMidiPorts.
      apiMocks.reconcileMidiPorts.mockResolvedValue({
        Connected: { port_name: 'Nord Stage' },
      });
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage', 'KeyLab 61']);
      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(2);
      expect(apiMocks.listMidiPorts).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => {
        expect(target.textContent).toContain('Nord Stage');
      });

      target.querySelector<HTMLButtonElement>('#settings-btn')?.click();
      flushSync();
      [...target.querySelectorAll<HTMLButtonElement>('.category-btn')]
        .find((button) => button.textContent?.trim() === 'MIDI controller')!
        .click();
      flushSync();
      const optionLabels = [
        ...target.querySelectorAll<HTMLOptionElement>(
          '#settings-midi-port-select option',
        ),
      ].map((option) => option.value);
      expect(optionLabels).toContain('KeyLab 61');
    });

    it('when a previous hot-plug check is still in flight, does not start another check until it finishes', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pendingCheck = deferred<import('./lib/api').MidiConnectionState>();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockImplementation(
        () => pendingCheck.promise,
      );

      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      // Positive control: once the in-flight check settles, the next scheduled
      // check runs on the normal interval.
      pendingCheck.resolve('Disconnected');
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(2);
    });

    it('when background hot-plug checks keep failing, waits longer between retries without reopening a dismissed error banner and restores the normal interval after recovery', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pollTimes: number[] = [];
      let failChecks = true;
      apiMocks.reconcileMidiPorts.mockImplementation(async () => {
        pollTimes.push(Date.now());
        if (failChecks) {
          throw { code: 'internal', message: 'midi busy' };
        }
        return 'Disconnected';
      });

      // Poll 1 fails after the initial 2500ms interval -> backoff 5000, and
      // surfaces the error banner once.
      await vi.advanceTimersByTimeAsync(2500);
      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'midi busy',
        );
      });
      target.querySelector<HTMLButtonElement>('.relink-dismiss-btn')?.click();
      flushSync();
      expect(target.querySelector('.error-strip')).toBeNull();

      // Poll 2 fails at +5000 -> backoff 10000; banner stays dismissed.
      await vi.advanceTimersByTimeAsync(5000);
      expect(target.querySelector('.error-strip')).toBeNull();
      // Poll 3 fails at +10000 -> backoff 20000; banner stays dismissed.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(target.querySelector('.error-strip')).toBeNull();
      // Poll 4 fails at +20000 -> backoff capped at 30000.
      await vi.advanceTimersByTimeAsync(20_000);
      expect(target.querySelector('.error-strip')).toBeNull();

      expect(pollTimes).toHaveLength(4);
      const gaps = pollTimes
        .slice(1)
        .map((time, index) => time - pollTimes[index]);
      expect(gaps).toEqual([5000, 10_000, 20_000]);

      // Positive control: poll 5 fires at the 30000ms cap, succeeds, and
      // restores the normal 2500ms interval.
      failChecks = false;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(pollTimes).toHaveLength(5);
      expect(pollTimes[4] - pollTimes[3]).toBe(30_000);
      await vi.advanceTimersByTimeAsync(2500);
      expect(pollTimes).toHaveLength(6);
      expect(pollTimes[5] - pollTimes[4]).toBe(2500);
    });

    it('when the window closes between hot-plug checks, stops polling for controllers', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();
      apiMocks.reconcileMidiPorts.mockClear();

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      await vi.advanceTimersByTimeAsync(10_000);
      expect(apiMocks.reconcileMidiPorts).not.toHaveBeenCalled();
    });

    it('when the window closes while a hot-plug check is in flight, refreshes no port list and schedules no further checks once it connects', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pendingCheck = deferred<import('./lib/api').MidiConnectionState>();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockImplementation(
        () => pendingCheck.promise,
      );

      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Resolving with a newly connected port after teardown must not refresh
      // the port list or schedule another poll.
      pendingCheck.resolve({ Connected: { port_name: 'Nord Stage' } });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
    });

    it('when the window closes while a hot-plug check is in flight, schedules no further checks once it settles', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pendingCheck = deferred<import('./lib/api').MidiConnectionState>();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockImplementation(
        () => pendingCheck.promise,
      );

      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Rejecting after teardown exercises the backoff reschedule path; no
      // follow-up check or port-list refresh may fire.
      pendingCheck.reject({ code: 'internal', message: 'midi busy' });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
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

  describe('settings modal', () => {
    function settingsGear(): HTMLButtonElement {
      return target.querySelector<HTMLButtonElement>('#settings-btn')!;
    }

    function settingsDialog(): HTMLDialogElement {
      return target.querySelector<HTMLDialogElement>('dialog.settings-modal')!;
    }

    function openSettingsModal(): void {
      const gear = settingsGear();
      // happy-dom does not move focus on .click() the way a real browser
      // does, so focus the trigger explicitly before activating it.
      gear.focus();
      gear.click();
      flushSync();
    }

    it('when the settings gear is clicked, opens the settings modal and moves focus into it', () => {
      mounted = mount(App, { target });
      flushSync();

      openSettingsModal();

      const dialog = settingsDialog();
      expect(dialog.hasAttribute('open')).toBe(true);
      expect(settingsGear().getAttribute('aria-expanded')).toBe('true');
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it('when Escape is pressed inside the settings modal, closes it and returns focus to the settings gear', () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const dialog = settingsDialog();
      dialog
        .querySelector<HTMLButtonElement>('.modal-close-btn')!
        .dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
      flushSync();

      expect(dialog.hasAttribute('open')).toBe(false);
      expect(document.activeElement).toBe(settingsGear());
      expect(settingsGear().getAttribute('aria-expanded')).toBe('false');
    });

    it('when the settings preview is requested, renders the modal open with the fixture audio state', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });
        expect(dialog.textContent).toContain('Audio & output');
        const select = dialog.querySelector<HTMLSelectElement>(
          '#settings-output-select',
        )!;
        expect(select.value).toBe('Roland FP-60X (USB)');
        expect(dialog.textContent).toContain('48,000 Hz');
        const selectedPill = [
          ...dialog.querySelectorAll<HTMLButtonElement>('.segment-btn'),
        ].find((pill) => pill.getAttribute('aria-pressed') === 'true');
        expect(selectedPill?.textContent?.trim()).toBe('Woodblock');
        expect(target.querySelector('.error-strip')).toBeNull();
        // Preview mode never touches the backend.
        expect(apiMocks.listAudioOutputDevices).not.toHaveBeenCalled();
        expect(apiMocks.setClickSound).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a click sound is chosen in the settings modal, requests the click-sound update', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const digital = [
        ...settingsDialog().querySelectorAll<HTMLButtonElement>('.segment-btn'),
      ].find((pill) => pill.textContent?.trim() === 'Digital')!;
      digital.click();

      await vi.waitFor(() => {
        expect(apiMocks.setClickSound).toHaveBeenCalledWith('Digital');
      });
    });

    it('when the default track volume slider moves in the settings modal, persists the default before applying it to the mixer', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('Practice defaults');

      // Let the startup hydration apply land, then ignore it: only the
      // interactive write's ordering is under test.
      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalled();
      });
      apiMocks.setMixer.mockClear();
      apiMocks.setSetting.mockClear();

      const slider = settingsDialog().querySelector<HTMLInputElement>(
        '#settings-track-volume',
      )!;
      slider.value = '0.5';
      slider.dispatchEvent(new Event('input', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'practice.defaultTrackVolume',
          '0.5',
        );
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 0.5 }),
        );
      });
      const persistOrder = apiMocks.setSetting.mock.invocationCallOrder[0];
      const applyOrder = apiMocks.setMixer.mock.invocationCallOrder[0];
      expect(persistOrder).toBeLessThan(applyOrder);
    });

    it('when the track mute control is clicked in the settings modal, requests the muted mixer update', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('Practice defaults');

      const mute = [
        ...settingsDialog().querySelectorAll<HTMLButtonElement>('.mute-btn'),
      ].find((button) => button.textContent?.trim() === 'Mute track')!;
      mute.click();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_muted: true }),
        );
      });
    });

    it('when an output device is chosen in the settings modal, requests that device selection', async () => {
      apiMocks.listAudioOutputDevices.mockResolvedValue([
        { name: 'Roland FP-60X (USB)', is_default: true },
        { name: 'MacBook Pro Speakers', is_default: false },
      ]);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-output-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'MacBook Pro Speakers';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.selectAudioOutputDevice).toHaveBeenCalledWith(
          'MacBook Pro Speakers',
        );
      });
    });

    it('when startup default output synchronization fails, shows no error banner while still surfacing explicit device selection failures', async () => {
      apiMocks.listAudioOutputDevices.mockResolvedValue([
        { name: 'Roland FP-60X (USB)', is_default: true },
        { name: 'MacBook Pro Speakers', is_default: false },
      ]);
      apiMocks.selectAudioOutputDevice.mockRejectedValue(
        new Error('Device busy'),
      );
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.selectAudioOutputDevice).toHaveBeenCalledWith(null);
      });
      await vi.waitFor(() => {
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
      });
      expect(target.querySelector('.error-strip')).toBeNull();

      openSettingsModal();
      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-output-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'MacBook Pro Speakers';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'Device busy',
        );
      });
    });

    it('when the refresh control is clicked in the settings modal, requests a fresh device list', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const refresh = settingsDialog().querySelector<HTMLButtonElement>(
        'button[aria-label="Refresh output devices"]',
      )!;
      // The control disables while the startup device load is in flight.
      await vi.waitFor(() => {
        expect(refresh.disabled).toBe(false);
      });
      apiMocks.listAudioOutputDevices.mockClear();

      refresh.click();

      await vi.waitFor(() => {
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
      });
    });

    it('when a MIDI port is chosen in the settings modal, requests the port connection and persists the preference', async () => {
      apiMocks.listMidiPorts.mockResolvedValue([
        'Roland FP-60X (USB)',
        'KeyLab 61',
      ]);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-midi-port-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'KeyLab 61';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('KeyLab 61');
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
          'KeyLab 61',
        );
      });
    });

    it('when MIDI input arrives while the settings modal is open over Map Mode, still appends the live monitor entry', async () => {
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
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      openSettingsModal();
      await vi.waitFor(() => {
        expect(settingsDialog().hasAttribute('open')).toBe(true);
      });

      emitMidiInput!({
        event: { NoteOn: { channel: 0, note: 21, velocity: 92 } },
        monitor_entry: 'Note On · A0 · vel 92',
        triggered_actions: [],
      });
      flushSync();

      // Raw input stays live while the modal gates transport dispatch.
      expect(target.querySelector('.monitor-text')?.textContent?.trim()).toBe(
        'Note On · A0 · vel 92',
      );
    });

    it('when the disconnect control is clicked in the settings modal, requests disconnection and clears the saved preference', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();

      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
        expect(apiMocks.deleteSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
        );
      });
      // The runtime disconnect must be requested before the saved preference
      // clears; invocationCallOrder proves request order, not settlement
      // order.
      expect(
        apiMocks.disconnectMidiPort.mock.invocationCallOrder[0],
      ).toBeLessThan(apiMocks.deleteSetting.mock.invocationCallOrder[0]);
    });

    it('when the disconnect request fails, leaves the saved preference untouched and surfaces the error', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      apiMocks.disconnectMidiPort.mockRejectedValue({
        code: 'midi_connect',
        message: 'device busy',
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();

      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'device busy',
        );
      });
      // Quiescent: the failed runtime call never reached the persist step.
      expect(apiMocks.deleteSetting).not.toHaveBeenCalled();
      expect(apiMocks.setSetting).not.toHaveBeenCalled();
    });

    it('when the user disconnects, resets the port select to Auto so reselecting the same port requests reconnection', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();
      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
      });

      // The cleared pin resets the select to Auto, so reselecting the same
      // port changes the value and fires a change event.
      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-midi-port-select',
      )!;
      await vi.waitFor(() => {
        expect(select.value).toBe('');
      });

      select.value = 'Roland FP-60X (USB)';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith(
          'Roland FP-60X (USB)',
        );
      });
    });

    it('when the user disconnects and then refreshes the MIDI ports, stays disconnected without re-selecting a port', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();
      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
      });

      // The latched backend answers the refresh reconcile with a stayed
      // disconnect, and the explicit disconnect cleared the runtime pin, so
      // the status snapshot reports no preferred port.
      apiMocks.reconcileMidiPorts.mockResolvedValue('Disconnected');
      apiMocks.getMidiStatus.mockResolvedValue({
        status: 'Disconnected',
        preferred_port: null,
        monitor_entries: [],
      });
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();
      apiMocks.selectMidiPort.mockClear();

      const refresh = settingsDialog().querySelector<HTMLButtonElement>(
        'button[aria-label="Refresh MIDI ports"]',
      )!;
      await vi.waitFor(() => {
        expect(refresh.disabled).toBe(false);
      });
      refresh.click();

      // Positive controls: the whole refresh flow (ports → reconcile →
      // status) has run.
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalled();
      });

      // The negative assertion waits out the standard MIDI hazard window
      // (the 80ms chord simultaneity window plus one 50ms chord-expiry poll
      // tick) and sits outside vi.waitFor, which resolves on its first
      // passing poll. What this proves: no selectMidiPort invocation during
      // the refresh flow — ports, reconcile, and status are sequentially
      // awaited store calls, and the path contains no timers (the only
      // timers in App.svelte are the onMount expiry-poll, hotplug-poll, and
      // hydration startup timers; the stores define none) — and none within the hazard
      // window. Residual: a hypothetical future call delayed by a timer
      // beyond the window would not be caught by this assertion; no such
      // timer exists in the current production path.
      await waitOutMidiHazardWindow();
      expect(apiMocks.selectMidiPort).not.toHaveBeenCalled();

      await vi.waitFor(() => {
        const connectionRow = [
          ...settingsDialog().querySelectorAll<HTMLElement>('.row'),
        ].find((row) => row.textContent?.includes('Connection'))!;
        expect(connectionRow.textContent).toContain('Disconnected');
      });

      // The refresh must not resurrect the cleared pin: the select stays on Auto.
      await vi.waitFor(() => {
        const select = settingsDialog().querySelector<HTMLSelectElement>(
          '#settings-midi-port-select',
        )!;
        expect(select.value).toBe('');
      });
    });

    it('when a port is chosen after a user disconnect, requests the explicit connection and persists the preference', async () => {
      apiMocks.listMidiPorts.mockResolvedValue([
        'Roland FP-60X (USB)',
        'KeyLab 61',
      ]);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();
      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
      });

      // Explicit re-selection is the latch-clearing path: the runtime must
      // be asked to connect and the new pin persisted.
      apiMocks.selectMidiPort.mockResolvedValue({
        Connected: { port_name: 'KeyLab 61' },
      });
      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-midi-port-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'KeyLab 61';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('KeyLab 61');
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
          'KeyLab 61',
        );
      });
    });

    it('when the chord window stepper is clicked in the settings modal, persists the new window before applying it to the runtime', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      // Let the startup hydration apply land, then ignore it: only the
      // interactive write's ordering is under test.
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalled();
      });
      apiMocks.setMidiChordWindow.mockClear();
      apiMocks.setSetting.mockClear();

      settingsDialog()
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Increase chord window"]',
        )!
        .click();

      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.chordWindowMs',
          '90',
        );
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(90);
      });
      const persistOrder = apiMocks.setSetting.mock.invocationCallOrder[0];
      const applyOrder =
        apiMocks.setMidiChordWindow.mock.invocationCallOrder[0];
      expect(persistOrder).toBeLessThan(applyOrder);
    });

    it('when a theme is chosen in the settings modal, applies and persists it', () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('Appearance');

      const light = [
        ...settingsDialog().querySelectorAll<HTMLButtonElement>('.segment-btn'),
      ].find((button) => button.textContent?.trim() === 'Warm Paper Light')!;
      light.click();
      flushSync();

      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    });

    it('when the settings preview is requested, renders the MIDI controller, practice defaults, and appearance sections from the fixture without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        selectSettingsCategory('MIDI controller');
        const portSelect = dialog.querySelector<HTMLSelectElement>(
          '#settings-midi-port-select',
        )!;
        expect(portSelect.value).toBe('Roland FP-60X (USB)');
        expect(dialog.textContent).toContain('KeyLab 61');
        expect(dialog.textContent).toContain('Disconnect');

        const scrubber = dialog.querySelector<HTMLElement>(
          '[role="spinbutton"]',
        )!;
        expect(scrubber.textContent?.trim()).toBe('80 ms');

        selectSettingsCategory('Practice defaults');
        const practiceSection = dialog.querySelector<HTMLElement>(
          '[data-section="practice"]',
        )!;
        expect(practiceSection.textContent).toContain('Default track volume');
        const pcts = [
          ...practiceSection.querySelectorAll<HTMLElement>('.pct'),
        ].map((pct) => pct.textContent?.trim());
        expect(pcts).toEqual(['82%', '65%']);

        selectSettingsCategory('Appearance');
        const segmentLabels = [
          ...dialog.querySelectorAll<HTMLButtonElement>('.segment-btn'),
        ].map((button) => button.textContent?.trim());
        expect(segmentLabels).toContain('Dark Studio');
        expect(segmentLabels).toContain('Warm Paper Light');

        // Preview mode never touches the backend, including the new MIDI,
        // chord-window, and default-volume IPCs.
        expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
        expect(apiMocks.selectMidiPort).not.toHaveBeenCalled();
        expect(apiMocks.disconnectMidiPort).not.toHaveBeenCalled();
        expect(apiMocks.setMidiChordWindow).not.toHaveBeenCalled();
        expect(apiMocks.setSetting).not.toHaveBeenCalled();
        expect(apiMocks.setMixer).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a default volume slider moves in the settings preview, updates the fixture without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        selectSettingsCategory('Practice defaults');
        const slider = dialog.querySelector<HTMLInputElement>(
          '#settings-track-volume',
        )!;
        slider.value = '0.5';
        slider.dispatchEvent(new Event('input', { bubbles: true }));

        const practiceSection = dialog.querySelector<HTMLElement>(
          '[data-section="practice"]',
        )!;
        // The absence assertions ride inside the same waitFor so they are
        // only evaluated once the fixture update has landed.
        await vi.waitFor(() => {
          expect(
            practiceSection.querySelector('.pct')?.textContent?.trim(),
          ).toBe('50%');
          expect(apiMocks.setSetting).not.toHaveBeenCalled();
          expect(apiMocks.setMixer).not.toHaveBeenCalled();
        });
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    function selectSettingsCategory(label: string): void {
      [...settingsDialog().querySelectorAll<HTMLButtonElement>('.category-btn')]
        .find((button) => button.textContent?.trim() === label)!
        .click();
      flushSync();
    }

    function libraryButton(label: string): HTMLButtonElement {
      if (!settingsDialog().querySelector('[data-section="library"]')) {
        selectSettingsCategory('Library & backups');
      }
      return [
        ...settingsDialog().querySelectorAll<HTMLButtonElement>(
          '[data-section="library"] button',
        ),
      ].find((button) => button.textContent?.trim() === label)!;
    }

    it('when an export is chosen in the settings modal, exports the library to the picked JSON path and confirms the file name', async () => {
      apiMocks.pickJsonSavePath.mockResolvedValue('/tmp/backup.json');
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      libraryButton('Export library JSON…').click();

      await vi.waitFor(() => {
        expect(apiMocks.exportLibraryToFile).toHaveBeenCalledWith(
          '/tmp/backup.json',
        );
        const status = settingsDialog().querySelector(
          '[data-section="library"] [role="status"]',
        );
        expect(status?.textContent?.trim()).toBe('Exported to backup.json');
      });
      expect(apiMocks.pickJsonSavePath).toHaveBeenCalledTimes(1);
    });

    it('when the export picker is dismissed, skips the export IPC without an error surface', async () => {
      const gate = deferred<string | null>();
      apiMocks.pickJsonSavePath.mockReturnValue(gate.promise);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      libraryButton('Export library JSON…').click();
      flushSync();
      expect(apiMocks.pickJsonSavePath).toHaveBeenCalledTimes(1);
      expect(libraryButton('Export library JSON…').disabled).toBe(true);

      // Dismiss the picker; the re-enabled controls signal the flow has
      // fully settled, so the absence assertions below are quiescent.
      gate.resolve(null);
      await vi.waitFor(() => {
        expect(libraryButton('Export library JSON…').disabled).toBe(false);
      });
      expect(apiMocks.exportLibraryToFile).not.toHaveBeenCalled();
      expect(
        settingsDialog().querySelector(
          '[data-section="library"] .backup-status',
        ),
      ).toBeNull();
      expect(target.querySelector('.error-strip')).toBeNull();
    });

    it('when an import is chosen in the settings modal, imports from the picked JSON path, shows the summary, and refreshes the library', async () => {
      apiMocks.pickJsonOpenPath.mockResolvedValue('/tmp/backup.json');
      apiMocks.importLibraryFromFile.mockResolvedValue({
        songs_imported: 2,
        songs_skipped: 1,
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      // Let startup hydration settle, then track only the post-import
      // refreshes.
      await vi.waitFor(() => {
        expect(apiMocks.listSongs).toHaveBeenCalled();
      });
      apiMocks.listSongs.mockClear();
      apiMocks.listOfflineTracks.mockClear();

      libraryButton('Import…').click();

      await vi.waitFor(() => {
        expect(apiMocks.importLibraryFromFile).toHaveBeenCalledWith(
          '/tmp/backup.json',
        );
        const status = settingsDialog().querySelector(
          '[data-section="library"] [role="status"]',
        );
        expect(status?.textContent?.trim()).toBe(
          'Imported 2 songs · skipped 1 already in library',
        );
        // Post-import refreshes: the store re-syncs songs/offline tracks
        // and the app-level offline refresh runs again.
        expect(apiMocks.listSongs).toHaveBeenCalled();
        expect(apiMocks.listOfflineTracks).toHaveBeenCalled();
      });
    });

    it('when an import completes in the settings modal, re-requests the track lists of the non-active songs', async () => {
      const s1 = makeSong('s1', 'Alicia', 't1');
      const s2 = makeSong('s2', 'Clair de Lune', 't2');
      const t1 = makeTrack('t1', 's1', 'Master');
      const t2 = makeTrack('t2', 's2', 'Studio');
      apiMocks.listSongs.mockResolvedValue([s1, s2]);
      apiMocks.listTracks.mockImplementation(async (songId: string) =>
        songId === 's1' ? [t1] : [t2],
      );
      apiMocks.pickJsonOpenPath.mockResolvedValue('/tmp/backup.json');
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      // Let startup settle, then track only the post-import refreshes.
      await vi.waitFor(() => {
        expect(apiMocks.listTracks).toHaveBeenCalledWith('s2');
      });
      apiMocks.listTracks.mockClear();

      libraryButton('Import…').click();

      // The store's own post-import sync re-reads only the active song's
      // tracks; the app-level refresh must re-fire the read for the others.
      await vi.waitFor(() => {
        expect(apiMocks.importLibraryFromFile).toHaveBeenCalledWith(
          '/tmp/backup.json',
        );
        expect(apiMocks.listTracks).toHaveBeenCalledWith('s2');
      });
    });

    it('when the import picker is dismissed, skips the import IPC without an error surface', async () => {
      const gate = deferred<string | null>();
      apiMocks.pickJsonOpenPath.mockReturnValue(gate.promise);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      libraryButton('Import…').click();
      flushSync();
      expect(apiMocks.pickJsonOpenPath).toHaveBeenCalledTimes(1);
      expect(libraryButton('Import…').disabled).toBe(true);

      gate.resolve(null);
      await vi.waitFor(() => {
        expect(libraryButton('Import…').disabled).toBe(false);
      });
      expect(apiMocks.importLibraryFromFile).not.toHaveBeenCalled();
      expect(
        settingsDialog().querySelector(
          '[data-section="library"] .backup-status',
        ),
      ).toBeNull();
      expect(target.querySelector('.error-strip')).toBeNull();
    });

    it('when an export is chosen in the settings preview, shows the fixture confirmation without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        libraryButton('Export library JSON…').click();

        await vi.waitFor(() => {
          const status = dialog.querySelector(
            '[data-section="library"] [role="status"]',
          );
          expect(status?.textContent?.trim()).toBe(
            'Exported to practice-bench-library.json',
          );
          expect(apiMocks.pickJsonSavePath).not.toHaveBeenCalled();
          expect(apiMocks.exportLibraryToFile).not.toHaveBeenCalled();
        });
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when an import is chosen in the settings preview, shows the fixture summary without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        libraryButton('Import…').click();

        await vi.waitFor(() => {
          const status = dialog.querySelector(
            '[data-section="library"] [role="status"]',
          );
          expect(status?.textContent?.trim()).toBe(
            'Imported 2 songs · skipped 1 already in library',
          );
          expect(apiMocks.pickJsonOpenPath).not.toHaveBeenCalled();
          expect(apiMocks.importLibraryFromFile).not.toHaveBeenCalled();
          expect(apiMocks.listSongs).not.toHaveBeenCalled();
        });
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });
  });

  describe('reveal in Finder', () => {
    it('when Reveal in Finder is clicked from the version menu, requests revealing the track file path', async () => {
      const song = makeSong('s1', 'Nocturne', 't1');
      const track = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([track]);

      mounted = mount(App, { target });
      flushSync();

      const menuBtn = await vi.waitFor(() => {
        const el = target.querySelector<HTMLButtonElement>(
          'button[aria-label="Version actions for Original Master"]',
        );
        expect(el).not.toBeNull();
        return el!;
      });
      menuBtn.click();
      await tick();

      const revealBtn = Array.from(
        target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ).find((el) => el.textContent?.trim() === 'Reveal in Finder');
      expect(revealBtn).toBeDefined();
      revealBtn!.click();

      await vi.waitFor(() => {
        expect(apiMocks.revealInFinder).toHaveBeenCalledWith(track.file_path);
      });
    });

    it('when Reveal in Finder fails while another error is displayed, shows the reveal error instead of the stale error', async () => {
      const song = makeSong('s1', 'Nocturne', 't1');
      const track = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([track]);
      apiMocks.pickAudioFiles.mockResolvedValue(['/music/broken.wav']);
      apiMocks.importTrackAsSong.mockRejectedValueOnce({
        code: 'audio_decode',
        message: 'Previous import error',
      });
      apiMocks.revealInFinder.mockRejectedValueOnce({
        code: 'not_found',
        message: 'File missing on disk',
      });

      mounted = mount(App, { target });
      flushSync();

      const menuBtn = await vi.waitFor(() => {
        const el = target.querySelector<HTMLButtonElement>(
          'button[aria-label="Version actions for Original Master"]',
        );
        expect(el).not.toBeNull();
        return el!;
      });

      const importBtn =
        target.querySelector<HTMLButtonElement>('.rail-import-btn')!;
      importBtn.click();

      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'Previous import error',
        );
      });

      menuBtn.click();
      await tick();

      const revealBtn = Array.from(
        target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ).find((el) => el.textContent?.trim() === 'Reveal in Finder');
      expect(revealBtn).toBeDefined();
      revealBtn!.click();

      await vi.waitFor(() => {
        const stripText = target.querySelector('.error-strip')?.textContent;
        expect(stripText).toContain('File missing on disk');
        expect(stripText).not.toContain('Previous import error');
      });
    });
  });
});
