import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSong, makeTrack, resetAppApiMocks } from './test/app-test-harness';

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

describe('App workspace, offline relink, and confirmation behavior', () => {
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
});
