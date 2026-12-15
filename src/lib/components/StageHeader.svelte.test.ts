import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song, Track } from '../api';
import StageHeader from './StageHeader.svelte';

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: 'So What',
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
    label: 'Album take',
    file_path: '/audio/so-what.flac',
    file_size: 2048,
    fingerprint: 'fp-1',
    default_bpm: 136,
    sort_order: 0,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  };
}

describe('StageHeader', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function renderHeader(
    overrides: Partial<ComponentProps<typeof StageHeader>> = {},
  ): void {
    const tracks = overrides.tracks ?? [makeTrack()];
    const activeTrack =
      overrides.activeTrack !== undefined
        ? overrides.activeTrack
        : (tracks[0] ?? null);
    mounted = mount(StageHeader, {
      target,
      props: {
        song: makeSong(),
        tracks,
        activeTrack,
        offlineTrackIds: new Set<string>(),
        onRenameSong: vi.fn(),
        onSelectTrack: vi.fn(),
        onAddVersion: vi.fn(),
        onSetTrackBpm: vi.fn(),
        ...overrides,
      },
    });
    flushSync();
  }

  function findButtonByText(text: string): HTMLButtonElement {
    const match = Array.from(target.querySelectorAll('button')).find(
      (btn) =>
        (btn.querySelector('.pill-label, .menu-label')?.textContent?.trim() ??
          btn.textContent?.trim()) === text,
    );
    if (!match) {
      throw new Error(`Expected button with text "${text}"`);
    }
    return match;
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

  it('saves an edited song title when Enter is pressed outside an active composition', async () => {
    const onRenameSong = vi.fn();
    renderHeader({ onRenameSong });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Rename song So What"]',
      )!
      .click();
    await tick();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Song title"]',
    )!;
    input.value = '  Freddie Freeloader  ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();
    flushSync();

    expect(onRenameSong).toHaveBeenCalledWith('song-1', 'Freddie Freeloader');
  });

  it('cancels a title edit without saving when Escape is pressed', async () => {
    const onRenameSong = vi.fn();
    renderHeader({ onRenameSong });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Rename song So What"]',
      )!
      .click();
    await tick();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Song title"]',
    )!;
    input.value = 'Discarded';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await tick();
    flushSync();

    expect(onRenameSong).not.toHaveBeenCalled();
    expect(target.querySelector('input[aria-label="Song title"]')).toBeNull();
  });

  it('switches versions when a version pill is clicked', () => {
    const onSelectTrack = vi.fn();
    const tracks = [
      makeTrack({ id: 'track-1', label: 'Album take' }),
      makeTrack({ id: 'track-2', label: 'Half speed' }),
    ];
    renderHeader({ tracks, activeTrack: tracks[0], onSelectTrack });

    findButtonByText('Half speed').click();
    flushSync();

    expect(onSelectTrack).toHaveBeenCalledWith('track-2');
  });

  it('collapses extra versions into an overflow menu before Add version when more than three exist', async () => {
    const onSelectTrack = vi.fn();
    const tracks = [
      makeTrack({ id: 't1', label: 'Take 1' }),
      makeTrack({ id: 't2', label: 'Take 2' }),
      makeTrack({ id: 't3', label: 'Take 3' }),
      makeTrack({ id: 't4', label: 'Take 4' }),
      makeTrack({ id: 't5', label: 'Take 5' }),
    ];
    renderHeader({ tracks, activeTrack: tracks[0], onSelectTrack });

    const groupButtons = Array.from(
      target.querySelectorAll<HTMLButtonElement>(
        '[aria-label="Song versions"] button',
      ),
    ).map((btn) => btn.textContent?.trim());
    expect(groupButtons).toEqual([
      'Take 1',
      'Take 2',
      'Take 3',
      '+2 ▾',
      '+ Version',
    ]);

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="More versions (2)"]',
      )!
      .click();
    await tick();
    flushSync();

    findButtonByText('Take 5').click();
    flushSync();
    expect(onSelectTrack).toHaveBeenCalledWith('t5');
  });

  it('keeps the active version visible in the strip even when it sits beyond the third version', () => {
    const tracks = [
      makeTrack({ id: 't1', label: 'Take 1' }),
      makeTrack({ id: 't2', label: 'Take 2' }),
      makeTrack({ id: 't3', label: 'Take 3' }),
      makeTrack({ id: 't4', label: 'Take 4' }),
    ];
    renderHeader({ tracks, activeTrack: tracks[3] });

    const pills = Array.from(
      target.querySelectorAll<HTMLButtonElement>(
        '.version-pill:not(.overflow-trigger)',
      ),
    ).map((btn) => btn.textContent?.trim());
    expect(pills).toEqual(['Take 1', 'Take 2', 'Take 4']);
  });

  it('updates the active track BPM when edited via the BPM control', async () => {
    const onSetTrackBpm = vi.fn();
    renderHeader({ onSetTrackBpm });

    const bpmButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"][aria-label="Track BPM"]',
    )!;
    bpmButton.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    await Promise.resolve();
    flushSync();

    expect(onSetTrackBpm).toHaveBeenCalledWith('track-1', 137);
  });

  it('clears the active track BPM back to unset when double-clicked', () => {
    const onSetTrackBpm = vi.fn();
    renderHeader({ onSetTrackBpm });

    const bpmButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"][aria-label="Track BPM"]',
    )!;
    bpmButton.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    flushSync();

    expect(onSetTrackBpm).toHaveBeenCalledWith('track-1', null);
  });

  it('ignores Enter during active input-method composition so unfinished song titles are not saved', async () => {
    const onRenameSong = vi.fn();
    renderHeader({ onRenameSong });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Rename song So What"]',
      )!
      .click();
    await tick();
    flushSync();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Song title"]',
    )!;
    input.value = '枯葉';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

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

  it('when Escape is pressed in the version overflow menu, closes the menu and restores focus to its trigger', async () => {
    const tracks = [
      makeTrack({ id: 't1', label: 'Take 1' }),
      makeTrack({ id: 't2', label: 'Take 2' }),
      makeTrack({ id: 't3', label: 'Take 3' }),
      makeTrack({ id: 't4', label: 'Take 4' }),
    ];
    renderHeader({ tracks, activeTrack: tracks[0] });

    const trigger = target.querySelector<HTMLButtonElement>(
      'button[aria-label="More versions (1)"]',
    )!;
    trigger.click();
    await tick();
    flushSync();

    const menu = target.querySelector<HTMLElement>('[data-version-menu]')!;
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await tick();
    flushSync();

    expect(target.querySelector('[data-version-menu]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('triggers version import when Add version is clicked', () => {
    const onAddVersion = vi.fn();
    renderHeader({ onAddVersion });

    findButtonByText('+ Version').click();
    expect(onAddVersion).toHaveBeenCalledWith('song-1');
  });

  it('calculates the active track BPM when Tap is clicked repeatedly', () => {
    const onSetTrackBpm = vi.fn();
    let clock = 1_000;
    renderHeader({ onSetTrackBpm, nowMs: () => clock });

    const tapBtn = findButtonByText('Tap');
    tapBtn.click();
    expect(onSetTrackBpm).not.toHaveBeenCalled();

    clock = 1_500;
    tapBtn.click();
    expect(onSetTrackBpm).toHaveBeenCalledTimes(1);
    expect(onSetTrackBpm).toHaveBeenCalledWith('track-1', 120);
  });

  it('ignores earlier Tap clicks from the previous version when switching to another version', () => {
    const onSetTrackBpm = vi.fn();
    let clock = 1_000;
    const tracks = [
      makeTrack({ id: 't1', label: 'Take 1', default_bpm: 100 }),
      makeTrack({ id: 't2', label: 'Take 2', default_bpm: 100 }),
    ];

    let activeTrack = $state(tracks[0]);
    mounted = mount(StageHeader, {
      target,
      props: {
        song: makeSong(),
        tracks,
        get activeTrack() {
          return activeTrack;
        },
        offlineTrackIds: new Set<string>(),
        onRenameSong: vi.fn(),
        onSelectTrack: vi.fn(),
        onAddVersion: vi.fn(),
        onSetTrackBpm,
        nowMs: () => clock,
      },
    });
    flushSync();

    const tapBtn = findButtonByText('Tap');
    tapBtn.click();

    activeTrack = tracks[1];
    flushSync();

    clock = 1_500;
    tapBtn.click();
    expect(onSetTrackBpm).not.toHaveBeenCalled();

    clock = 2_100;
    tapBtn.click();
    expect(onSetTrackBpm).toHaveBeenCalledWith('t2', 100);
  });

  it('disables track tempo controls when no active version is selected', () => {
    renderHeader({ tracks: [], activeTrack: null });

    const bpmButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"][aria-label="Track BPM"]',
    )!;
    const tapBtn = findButtonByText('Tap');

    expect(bpmButton.disabled).toBe(true);
    expect(tapBtn.disabled).toBe(true);
  });
});
