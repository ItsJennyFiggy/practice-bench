import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App, { type AppDragDropEvent } from './App.svelte';
import type { Checkpoint, Song, Track } from './lib/api';
import { createAudioSettingsStore } from './lib/stores/audio-settings.svelte';
import { createLibraryStore } from './lib/stores/library.svelte';
import { createTransportStore } from './lib/stores/transport.svelte';
import { THEME_STORAGE_KEY } from './lib/theme';

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: 'Autumn Leaves',
    active_track_id: 'track-1',
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    song_id: 'song-1',
    label: 'Band mix',
    file_path: '/audio/autumn.flac',
    file_size: 2048,
    fingerprint: 'fp-1',
    default_bpm: 120,
    sort_order: 0,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function makeCheckpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  return {
    id: 'cp-1',
    track_id: 'track-1',
    name: 'Head',
    timestamp_ms: 0,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
    ...overrides,
  };
}

function createFakeStores(
  options: { songs?: Song[]; tracks?: Track[]; offlineTracks?: Track[] } = {},
) {
  const songs = options.songs ?? [makeSong()];
  const tracks = options.tracks ?? [makeTrack()];
  let offlineTracks = options.offlineTracks ?? [];
  let checkpoints: Checkpoint[] = [makeCheckpoint()];
  let playing = false;

  const libraryApi = {
    listSongs: vi.fn(async () => songs),
    listTracks: vi.fn(async () => tracks),
    listCheckpoints: vi.fn(async () => checkpoints),
    listOfflineTracks: vi.fn(async () => offlineTracks),
    importTrackAsSong: vi.fn(async ({ path }: { path: string }) => {
      const s = makeSong({ id: 'song-new', title: path });
      const t = makeTrack({ id: 'track-new', song_id: s.id, file_path: path });
      songs.push(s);
      tracks.push(t);
      return [s, t] as [Song, Track];
    }),
    addVersion: vi.fn(
      async ({ songId, path }: { songId: string; path: string }) => {
        const t = makeTrack({
          id: 'track-added',
          song_id: songId,
          file_path: path,
        });
        tracks.push(t);
        return t;
      },
    ),
    renameSong: vi.fn(async () => songs[0]),
    renameTrack: vi.fn(async (trackId: string, newLabel: string) => ({
      ...tracks.find((t) => t.id === trackId)!,
      label: newLabel,
    })),
    setTrackDefaultBpm: vi.fn(async (_id: string, bpm: number | null) => ({
      ...tracks[0],
      default_bpm: bpm,
    })),
    setActiveTrack: vi.fn(async () => songs[0]),
    moveTrack: vi.fn(async () => tracks[0]),
    deleteTrack: vi.fn(async (_id: string, confirmEmptySong?: boolean) => {
      if (!confirmEmptySong) {
        throw {
          code: 'last_track_guard',
          message: 'Deleting last version removes song',
        };
      }
      songs.length = 0;
      tracks.length = 0;
      return makeSong();
    }),
    deleteSong: vi.fn(async () => {}),
    addCheckpoint: vi.fn(async (params) => {
      const cp = makeCheckpoint({
        id: 'cp-new',
        name: params.name,
        timestamp_ms: params.timestampMs,
      });
      checkpoints = [...checkpoints, cp];
      return cp;
    }),
    updateCheckpoint: vi.fn(async () => checkpoints[0]),
    deleteCheckpoint: vi.fn(async () => {}),
    relinkTrack: vi.fn(
      async ({ trackId, newPath }: { trackId: string; newPath: string }) => {
        offlineTracks = offlineTracks.filter((t) => t.id !== trackId);
        const updated = { ...tracks[0], id: trackId, file_path: newPath };
        tracks[0] = updated;
        return updated;
      },
    ),
    discoverSiblingRelinks: vi.fn(async () => []),
    exportLibraryToFile: vi.fn(async () => {}),
    importLibraryFromFile: vi.fn(async () => ({
      songs_imported: 1,
      songs_skipped: 0,
    })),
  };

  const transportApi = {
    loadTrackAudio: vi.fn(async (trackId: string) => ({
      track_id: trackId,
      duration_ms: 120_000,
      waveform: {
        duration_ms: 120_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.5],
        rms: [0.3],
      },
      snapshot: {
        track_id: trackId,
        is_playing: false,
        position_ms: 0,
        duration_ms: 120_000,
        active_count_in: [],
      },
    })),
    unloadTrackAudio: vi.fn(async () => ({
      track_id: null,
      is_playing: false,
      position_ms: 0,
      duration_ms: 0,
      active_count_in: [],
    })),
    syncActiveTrackMarkers: vi.fn(async (trackId: string) => ({
      track_id: trackId,
      is_playing: playing,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
    })),
    setPlaying: vi.fn(async (next: boolean) => {
      playing = next;
      return {
        track_id: 'track-1',
        is_playing: playing,
        position_ms: 0,
        duration_ms: 120_000,
        active_count_in: [],
      };
    }),
    seekMs: vi.fn(async () => ({
      track_id: 'track-1',
      is_playing: false,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
    })),
    jumpToCheckpoint: vi.fn(async () => ({
      track_id: 'track-1',
      is_playing: false,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
    })),
    restartCheckpoint: vi.fn(async () => ({
      track_id: 'track-1',
      is_playing: false,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
    })),
    previousCheckpoint: vi.fn(async () => ({
      track_id: 'track-1',
      is_playing: false,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
    })),
    nextCheckpoint: vi.fn(async () => ({
      track_id: 'track-1',
      is_playing: false,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
    })),
    getTransportSnapshot: vi.fn(async () => ({
      track_id: 'track-1',
      is_playing: playing,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
    })),
  };

  const audioSettingsApi = {
    setMixer: vi.fn(async () => {}),
    setClickSound: vi.fn(async () => {}),
    listAudioOutputDevices: vi.fn(async () => [
      { name: 'Built-in Output', is_default: true },
    ]),
    selectAudioOutputDevice: vi.fn(async (name?: string | null) => ({
      device_name: name ?? 'Built-in Output',
      sample_rate: 48_000,
      channels: 2,
    })),
  };

  return {
    libraryStore: createLibraryStore(libraryApi),
    transportStore: createTransportStore(transportApi),
    audioSettingsStore: createAudioSettingsStore(audioSettingsApi),
    libraryApi,
    transportApi,
    audioSettingsApi,
  };
}

describe('App studio shell behavior', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  it('applies the saved light theme when starting the app', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    mounted = mount(App, { target });
    flushSync();

    const button = target.querySelector<HTMLButtonElement>(
      'button[aria-label*="theme"]',
    )!;
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(button.getAttribute('aria-label')).toBe(
      'Switch to dark studio theme',
    );
  });

  it('switches between light and dark themes when the theme button is clicked', () => {
    mounted = mount(App, { target });
    flushSync();

    const button = target.querySelector<HTMLButtonElement>(
      'button[aria-label*="theme"]',
    )!;
    button.click();
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    button.click();
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('applies the toggled theme in the UI even when saving theme preference fails', () => {
    mounted = mount(App, { target });
    flushSync();

    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    const button = target.querySelector<HTMLButtonElement>(
      'button[aria-label*="theme"]',
    )!;
    expect(() => {
      button.click();
      flushSync();
    }).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('falls back to dark theme on startup when reading saved preference fails', () => {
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

  it('when toggling the songs rail button, hides and restores the left songs panel', () => {
    mounted = mount(App, { target });
    flushSync();

    const toggle = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle songs rail"]',
    )!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('songs-rail')).not.toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('songs-rail')).toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('songs-rail')).not.toBeNull();
  });

  it('loads the active version audio on startup when the library contains a song', async () => {
    const stores = createFakeStores();
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(stores.transportApi.loadTrackAudio).toHaveBeenCalledWith(
        'track-1',
        1024,
      );
      expect(target.textContent).toContain('Space Play/Pause');
    });
  });

  it('imports selected audio files as new songs when Import audio is clicked in the empty state', async () => {
    const stores = createFakeStores({ songs: [], tracks: [] });
    const pickFiles = vi.fn(async () => ['/music/blue-in-green.flac']);
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
        pickFiles,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(target.textContent).toContain('Import audio…');
    });

    const importBtn = Array.from(target.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Import audio…',
    )!;
    importBtn.click();

    await vi.waitFor(() => {
      expect(stores.libraryApi.importTrackAsSong).toHaveBeenCalledWith({
        path: '/music/blue-in-green.flac',
      });
    });
  });

  it('toggles playback when Spacebar is pressed outside interactive controls', async () => {
    const stores = createFakeStores();
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(stores.transportStore.hasTrack).toBe(true);
    });

    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Space', bubbles: true }),
    );
    await tick();
    expect(stores.transportApi.setPlaying).toHaveBeenCalledWith(true);
  });

  it('ignores Spacebar playback shortcuts when focus is inside a text input or numeric scrubber', async () => {
    const stores = createFakeStores();
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(stores.transportStore.hasTrack).toBe(true);
    });

    target.querySelector<HTMLElement>('summary.checkpoint-summary')!.click();
    flushSync();

    const nameInput = target.querySelector<HTMLInputElement>('#cp-name-cp-1')!;
    nameInput.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Space', bubbles: true }),
    );
    const bpmScrubber = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"][aria-label="Track BPM"]',
    )!;
    bpmScrubber.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Space', bubbles: true }),
    );
    await tick();

    expect(stores.transportApi.setPlaying).not.toHaveBeenCalled();
  });

  it('syncs active playback markers when a checkpoint is added', async () => {
    const stores = createFakeStores();
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(stores.transportStore.hasTrack).toBe(true);
    });

    const addBtn = Array.from(target.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '+ Add checkpoint',
    )!;
    addBtn.click();

    await vi.waitFor(() => {
      expect(stores.transportApi.syncActiveTrackMarkers).toHaveBeenCalledWith(
        'track-1',
      );
    });
  });

  it('relinks an offline version and loads its audio without reloading again on later track edits', async () => {
    const offlineTrack = makeTrack();
    const stores = createFakeStores({
      tracks: [offlineTrack],
      offlineTracks: [offlineTrack],
    });
    const pickFiles = vi.fn(async () => ['/recovered/autumn.flac']);

    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
        pickFiles,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(target.textContent).toContain('Relink audio file…');
    });

    const relinkBtn = Array.from(target.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Relink audio file…',
    )!;
    relinkBtn.click();

    await vi.waitFor(() => {
      flushSync();
      expect(stores.libraryApi.relinkTrack).toHaveBeenCalledWith({
        trackId: 'track-1',
        newPath: '/recovered/autumn.flac',
      });
      expect(stores.transportApi.loadTrackAudio).toHaveBeenCalledTimes(1);
    });

    await stores.libraryStore.renameTrack('track-1', 'Recovered take');
    flushSync();
    await tick();
    expect(stores.transportApi.loadTrackAudio).toHaveBeenCalledTimes(1);
  });

  it('asks for confirmation before deleting the final version of a song and deletes once confirmed', async () => {
    const stores = createFakeStores();
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(
        target.querySelector('button[aria-label="Actions for Band mix"]'),
      ).not.toBeNull();
    });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Actions for Band mix"]',
      )!
      .click();
    flushSync();
    Array.from(target.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Remove version')!
      .click();

    await vi.waitFor(() => {
      flushSync();
      expect(target.querySelector('[role="alertdialog"]')).not.toBeNull();
    });
    expect(target.querySelector('[role="alert"]')).toBeNull();

    Array.from(target.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Confirm')!
      .click();

    await vi.waitFor(() => {
      expect(stores.libraryApi.deleteTrack).toHaveBeenCalledWith(
        'track-1',
        true,
      );
    });
  });

  it('refreshes audio output devices when the window regains focus', async () => {
    const stores = createFakeStores({ songs: [], tracks: [] });
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
      },
    });

    await vi.waitFor(() => {
      expect(
        stores.audioSettingsApi.listAudioOutputDevices,
      ).toHaveBeenCalledTimes(1);
    });

    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => {
      expect(
        stores.audioSettingsApi.listAudioOutputDevices,
      ).toHaveBeenCalledTimes(2);
    });
  });

  it('imports dropped audio files into the library when external files are dropped on the window', async () => {
    const stores = createFakeStores({ songs: [], tracks: [] });
    let dropHandler: ((event: AppDragDropEvent) => void) | null = null;

    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
        subscribeFileDrop: async (handler) => {
          dropHandler = handler;
          return () => {};
        },
      },
    });

    await vi.waitFor(() => {
      expect(dropHandler).not.toBeNull();
    });

    dropHandler!({
      type: 'drop',
      paths: ['/music/all-blues.wav', '/music/notes.txt'],
      position: { x: 100, y: 100 },
    });

    await vi.waitFor(() => {
      expect(stores.libraryApi.importTrackAsSong).toHaveBeenCalledTimes(1);
      expect(stores.libraryApi.importTrackAsSong).toHaveBeenCalledWith({
        path: '/music/all-blues.wav',
      });
    });
  });

  it('seeks playback when clicking the waveform stage for a loaded version', async () => {
    const stores = createFakeStores();
    mounted = mount(App, {
      target,
      props: {
        libraryStore: stores.libraryStore,
        transportStore: stores.transportStore,
        audioSettingsStore: stores.audioSettingsStore,
      },
    });

    await vi.waitFor(() => {
      flushSync();
      expect(target.querySelector('.waveform-stage')).not.toBeNull();
    });

    target.querySelector<HTMLElement>('.waveform-stage')!.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 300,
      }),
    );

    await vi.waitFor(() => {
      expect(stores.transportApi.seekMs).toHaveBeenCalledWith(60_000);
    });
  });
});
