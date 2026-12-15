import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song, Track } from '../api';
import SongsRail from './SongsRail.svelte';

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
    file_path: '/audio/autumn-band.flac',
    file_size: 1024,
    fingerprint: 'fp-1',
    default_bpm: 120,
    sort_order: 0,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

function makeProps(
  overrides: Partial<ComponentProps<typeof SongsRail>> = {},
): ComponentProps<typeof SongsRail> {
  return {
    songs: [makeSong()],
    activeSongId: 'song-1',
    tracks: [makeTrack()],
    activeTrackId: 'track-1',
    offlineSongIds: new Set<string>(),
    offlineTrackIds: new Set<string>(),
    onSelectSong: vi.fn(),
    onSelectTrack: vi.fn(),
    onRenameSong: vi.fn(),
    onRenameTrack: vi.fn(),
    onAddVersion: vi.fn(),
    onMoveTrack: vi.fn(),
    onDeleteSong: vi.fn(),
    onDeleteTrack: vi.fn(),
    onImportAudio: vi.fn(),
    ...overrides,
  };
}

describe('SongsRail', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function renderRail(
    overrides: Partial<ComponentProps<typeof SongsRail>> = {},
  ): void {
    mounted = mount(SongsRail, { target, props: makeProps(overrides) });
    flushSync();
  }

  function findRowButton(text: string): HTMLButtonElement {
    const match = Array.from(target.querySelectorAll('button')).find(
      (btn) =>
        (btn.querySelector('.row-title')?.textContent?.trim() ??
          btn.textContent?.trim()) === text,
    );
    if (!match) {
      throw new Error(`Expected button with text "${text}"`);
    }
    return match;
  }

  function setInputValue(input: HTMLInputElement, nextValue: string): void {
    input.value = nextValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  }

  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
  });

  it('shows empty library copy when there are no songs', () => {
    renderRail({
      songs: [],
      activeSongId: null,
      tracks: [],
      activeTrackId: null,
    });

    expect(target.textContent).toContain('No songs yet');
  });

  it('triggers audio import when the rail add button is clicked', () => {
    const onImportAudio = vi.fn();
    renderRail({ onImportAudio });

    target
      .querySelector<HTMLButtonElement>('button[aria-label="Import audio"]')!
      .click();
    flushSync();

    expect(onImportAudio).toHaveBeenCalledTimes(1);
  });

  it('selects a song when its row is clicked', () => {
    const onSelectSong = vi.fn();
    renderRail({
      songs: [
        makeSong({ id: 'song-1', title: 'Autumn Leaves' }),
        makeSong({ id: 'song-2', title: 'All The Things' }),
      ],
      onSelectSong,
    });

    findRowButton('All The Things').click();
    flushSync();

    expect(onSelectSong).toHaveBeenCalledWith('song-2');
  });

  it('selects a version beneath the active song when clicked', () => {
    const onSelectTrack = vi.fn();
    renderRail({
      tracks: [
        makeTrack({ id: 'track-1', label: 'Full Band' }),
        makeTrack({ id: 'track-2', label: 'No Bass' }),
      ],
      onSelectTrack,
    });

    findRowButton('No Bass').click();
    flushSync();

    expect(onSelectTrack).toHaveBeenCalledWith('track-2');
  });

  it('displays an offline warning icon on songs and versions when their audio files are missing', () => {
    renderRail({
      offlineSongIds: new Set(['song-1']),
      offlineTrackIds: new Set(['track-1']),
    });

    expect(
      target.querySelectorAll('[role="img"][aria-label="Audio file offline"]'),
    ).toHaveLength(2);
  });

  it('saves a trimmed song title and restores row focus when Enter is pressed outside an active composition', async () => {
    const onRenameSong = vi.fn();
    renderRail({ onRenameSong });

    findRowButton('Autumn Leaves').dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true }),
    );
    await Promise.resolve();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Song title"]',
    )!;
    setInputValue(input, '  Blue Bossa  ');
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();
    flushSync();

    expect(onRenameSong).toHaveBeenCalledTimes(1);
    expect(onRenameSong).toHaveBeenCalledWith('song-1', 'Blue Bossa');
    expect(document.activeElement).toBe(
      target.querySelector('[data-row-select="song:song-1"]'),
    );
  });

  it('cancels a song rename without saving when Escape is pressed', async () => {
    const onRenameSong = vi.fn();
    renderRail({ onRenameSong });

    findRowButton('Autumn Leaves').dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true }),
    );
    await Promise.resolve();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Song title"]',
    )!;
    setInputValue(input, 'Should Cancel');
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await Promise.resolve();
    flushSync();

    expect(onRenameSong).not.toHaveBeenCalled();
    expect(target.querySelector('input[aria-label="Song title"]')).toBeNull();
  });

  it('ignores Enter during active input-method composition even when keyCode 229 is reported, and saves on final Enter', async () => {
    const onRenameSong = vi.fn();
    renderRail({ onRenameSong });

    findRowButton('Autumn Leaves').dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true }),
    );
    await Promise.resolve();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Song title"]',
    )!;
    setInputValue(input, '枯葉');
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 229,
        bubbles: true,
      }),
    );
    flushSync();

    expect(onRenameSong).not.toHaveBeenCalled();
    expect(target.querySelector('input[aria-label="Song title"]')).toBeTruthy();

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();
    flushSync();
    expect(onRenameSong).toHaveBeenCalledWith('song-1', '枯葉');
  });

  it('moves a version to another song when chosen from the version menu', () => {
    const onMoveTrack = vi.fn();
    renderRail({
      songs: [
        makeSong({ id: 'song-1', title: 'Autumn Leaves' }),
        makeSong({ id: 'song-2', title: 'Solar' }),
      ],
      onMoveTrack,
    });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Actions for Band mix"]',
      )!
      .click();
    flushSync();

    findRowButton('Move to song…').click();
    flushSync();

    findRowButton('Solar').click();
    flushSync();

    expect(onMoveTrack).toHaveBeenCalledWith('track-1', 'song-2');
  });

  it('when a version is dragged over another song, retains highlight across child boundaries and moves the version on drop', () => {
    const onMoveTrack = vi.fn();
    renderRail({
      songs: [
        makeSong({ id: 'song-1', title: 'Autumn Leaves' }),
        makeSong({ id: 'song-2', title: 'Solar' }),
      ],
      onMoveTrack,
    });

    const versionBtn = findRowButton('Band mix');
    const targetRow = target.querySelector<HTMLLIElement>(
      'li[data-drop-song-id="song-2"]',
    )!;
    const targetTitleSpan = targetRow.querySelector('.row-title')!;

    versionBtn.dispatchEvent(new Event('dragstart', { bubbles: true }));
    flushSync();

    targetRow.dispatchEvent(
      new Event('dragover', { bubbles: true, cancelable: true }),
    );
    flushSync();
    expect(targetRow.classList.contains('is-drop-target')).toBe(true);

    targetRow.dispatchEvent(
      new MouseEvent('dragleave', {
        bubbles: true,
        relatedTarget: targetTitleSpan,
      }),
    );
    flushSync();
    expect(targetRow.classList.contains('is-drop-target')).toBe(true);

    targetRow.dispatchEvent(
      new Event('drop', { bubbles: true, cancelable: true }),
    );
    flushSync();
    expect(targetRow.classList.contains('is-drop-target')).toBe(false);
    expect(onMoveTrack).toHaveBeenCalledWith('track-1', 'song-2');
  });

  it('opens version import for a song when Add version is chosen from its menu', () => {
    const onAddVersion = vi.fn();
    renderRail({ onAddVersion });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Actions for Autumn Leaves"]',
      )!
      .click();
    flushSync();

    findRowButton('Add version…').click();
    flushSync();

    expect(onAddVersion).toHaveBeenCalledWith('song-1');
  });

  it('removes a song when Delete song is chosen from its menu', () => {
    const onDeleteSong = vi.fn();
    renderRail({ onDeleteSong });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Actions for Autumn Leaves"]',
      )!
      .click();
    flushSync();

    findRowButton('Delete song').click();
    flushSync();

    expect(onDeleteSong).toHaveBeenCalledWith('song-1');
  });

  it('removes a version when Remove version is chosen from its menu', () => {
    const onDeleteTrack = vi.fn();
    renderRail({ onDeleteTrack });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Actions for Band mix"]',
      )!
      .click();
    flushSync();

    findRowButton('Remove version').click();
    flushSync();

    expect(onDeleteTrack).toHaveBeenCalledWith('track-1');
  });

  it('when Escape is pressed inside an open song menu, closes the menu and restores focus to its trigger', async () => {
    renderRail();

    const trigger = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Actions for Autumn Leaves"]',
    )!;
    trigger.click();
    await Promise.resolve();
    flushSync();

    const menu = target.querySelector<HTMLElement>('[data-rail-menu]')!;
    expect(menu).toBeTruthy();

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await tick();
    flushSync();

    expect(target.querySelector('[data-rail-menu]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
