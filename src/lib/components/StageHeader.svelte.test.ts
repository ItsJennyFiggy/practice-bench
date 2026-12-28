import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song, Track } from '../api';
import StageHeader from './StageHeader.svelte';

function makeSong(id = 's1', title = 'Alicia'): Song {
  return {
    id,
    title,
    active_track_id: 't2',
    created_at: 100,
    updated_at: 100,
  };
}

function makeTrack(
  id: string,
  label: string,
  filePath: string,
  defaultBpm: number | null = null,
  sortOrder = 0,
): Track {
  return {
    id,
    song_id: 's1',
    label,
    file_path: filePath,
    file_size: 1024,
    fingerprint: `fp-${id}`,
    default_bpm: defaultBpm,
    volume_override: null,
    tempo_ratio: null,
    pitch_semitones: null,
    fine_tune_cents: null,
    loop_start_ms: null,
    loop_end_ms: null,
    loop_repeat_mode: null,
    loop_gap_ms: null,
    loop_count_in_beats: null,
    ramp_start_ratio: null,
    ramp_target_ratio: null,
    ramp_step_ratio: null,
    ramp_repeats_per_step: null,
    ramp_bump_mode: null,
    ramp_completion_mode: null,
    sort_order: sortOrder,
    created_at: 100,
    updated_at: 100,
  };
}

describe('StageHeader', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  const baseTracks: Track[] = [
    makeTrack('t1', 'Original Master', '/music/master.mp3', 112, 0),
    makeTrack('t2', 'Piano Transcription', '/music/piano.flac', 112, 1),
  ];

  function mountHeader(
    props: Partial<ComponentProps<typeof StageHeader>> = {},
  ) {
    const callbacks = {
      onSelectTrack: vi.fn(),
      onRenameTrack: vi.fn(),
      onAddVersion: vi.fn(),
      onDeleteTrack: vi.fn(),
      onRevealInFinder: vi.fn(),
      onChangeTrackBpm: vi.fn(),
    };
    const tracks = props.tracks ?? baseTracks;
    const activeTrack =
      props.activeTrack !== undefined ? props.activeTrack : (tracks[1] ?? null);

    mounted = mount(StageHeader, {
      target,
      props: {
        song: makeSong(),
        tracks,
        activeTrack,
        ...callbacks,
        ...props,
      },
    });
    flushSync();
    return callbacks;
  }

  beforeEach(() => {
    target = document.createElement('div');
    document.body.appendChild(target);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('displays the song title as plain non-editable text', () => {
    mountHeader();

    const title = target.querySelector('.stage-song-title');
    expect(title?.textContent).toBe('Alicia');
    expect(title?.closest('button')).toBeNull();
    expect(target.querySelector('input[aria-label*="song" i]')).toBeNull();
  });

  it('switches versions when clicking an inactive version tab', () => {
    const { onSelectTrack } = mountHeader();

    const inactiveTab = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    ).find((tab) => tab.getAttribute('aria-selected') === 'false');
    inactiveTab?.click();

    expect(onSelectTrack).toHaveBeenCalledWith('t1');
  });

  it('moves focus across version tabs with Left, Right, Home, and End keys', () => {
    mountHeader();

    const tabs = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    );
    tabs[1]?.focus();

    tabs[1]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    expect(document.activeElement).toBe(tabs[0]);

    tabs[0]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(document.activeElement).toBe(tabs[1]);

    tabs[1]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(tabs[0]);

    tabs[0]?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    expect(document.activeElement).toBe(tabs[1]);
  });

  it('when more than three versions exist, keeps the active version visible and switches to overflowed versions from the menu', async () => {
    const manyTracks = [
      makeTrack('t1', 'Master', '/a.mp3', 100, 0),
      makeTrack('t2', 'Instrumental', '/b.mp3', 100, 1),
      makeTrack('t3', 'Live Take', '/c.wav', 100, 2),
      makeTrack('t4', 'Slow Cover', '/d.flac', 90, 3),
    ];
    const { onSelectTrack } = mountHeader({
      tracks: manyTracks,
      activeTrack: manyTracks[3],
      offlineTrackIds: new Set(['t3']),
    });

    const visibleTabs = target.querySelectorAll('button[role="tab"]');
    expect(visibleTabs).toHaveLength(3);
    expect(
      Array.from(visibleTabs).some((tab) =>
        tab.textContent?.includes('Slow Cover · FLAC'),
      ),
    ).toBe(true);

    const overflowBtn = target.querySelector<HTMLButtonElement>(
      '.version-overflow-btn',
    );
    expect(overflowBtn?.textContent?.trim()).toBe('+1 ▾');
    overflowBtn?.click();
    await tick();

    const menuItem = target.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]',
    );
    expect(menuItem?.textContent).toContain('Live Take · WAV');
    expect(
      menuItem?.querySelector('[aria-label="Audio file offline"]'),
    ).not.toBeNull();
    menuItem?.click();

    expect(onSelectTrack).toHaveBeenCalledWith('t3');
  });

  it('navigates the active version menu with arrow keys and invokes the selected action', async () => {
    const { onRevealInFinder } = mountHeader();

    const menuBtn = target.querySelector<HTMLButtonElement>(
      '.version-menu-btn',
    ) as HTMLButtonElement;
    menuBtn.click();
    await tick();

    const menu = target.querySelector('[role="menu"]') as HTMLElement;
    expect(document.activeElement?.textContent?.trim()).toBe('Rename version');

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement?.textContent?.trim()).toBe(
      'Reveal in Finder',
    );
    (document.activeElement as HTMLButtonElement).click();
    flushSync();

    expect(onRevealInFinder).toHaveBeenCalledWith('/music/piano.flac');
  });

  it('when Escape is pressed in the active version menu, closes the menu and returns focus to its trigger', async () => {
    mountHeader();

    const menuBtn = target.querySelector<HTMLButtonElement>(
      '.version-menu-btn',
    ) as HTMLButtonElement;
    menuBtn.click();
    await tick();

    const menu = target.querySelector('[role="menu"]') as HTMLElement;
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    flushSync();

    expect(target.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(menuBtn);
  });

  it('dismisses the version menu on outside click without invoking actions', async () => {
    const { onDeleteTrack, onRenameTrack, onRevealInFinder } = mountHeader();

    target.querySelector<HTMLButtonElement>('.version-menu-btn')?.click();
    await tick();
    expect(target.querySelector('[role="menu"]')).not.toBeNull();

    const outsideTarget = target.querySelector(
      '.stage-song-title',
    ) as HTMLElement;
    outsideTarget.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true }),
    );
    flushSync();

    expect(target.querySelector('[role="menu"]')).toBeNull();
    expect(onDeleteTrack).not.toHaveBeenCalled();
    expect(onRenameTrack).not.toHaveBeenCalled();
    expect(onRevealInFinder).not.toHaveBeenCalled();
  });

  it('keeps the version menu open even when pressing inside the menu or on its trigger', async () => {
    mountHeader();

    const trigger = target.querySelector<HTMLButtonElement>(
      '.version-menu-btn',
    ) as HTMLButtonElement;
    trigger.click();
    await tick();

    const menu = target.querySelector('[role="menu"]') as HTMLElement;
    menu.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    flushSync();
    expect(target.querySelector('[role="menu"]')).not.toBeNull();

    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    flushSync();
    expect(target.querySelector('[role="menu"]')).not.toBeNull();
  });

  it('opens the active version menu to rename the active version inline', async () => {
    const { onRenameTrack } = mountHeader();

    target.querySelector<HTMLButtonElement>('.version-menu-btn')?.click();
    await tick();

    const renameItem = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === 'Rename version');
    renameItem?.click();
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename active version"]',
    ) as HTMLInputElement;
    input.value = 'Piano V2';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();

    expect(onRenameTrack).toHaveBeenCalledWith('t2', 'Piano V2');
  });

  it('keeps editing the active version name when Enter is pressed during IME composition', async () => {
    const { onRenameTrack } = mountHeader();

    target.querySelector<HTMLButtonElement>('.version-menu-btn')?.click();
    await tick();
    const renameItem = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === 'Rename version');
    renameItem?.click();
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename active version"]',
    ) as HTMLInputElement;
    input.value = 'Temp Draft';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
      }),
    );
    flushSync();

    expect(
      target.querySelector('input[aria-label="Rename active version"]'),
    ).not.toBeNull();
    expect(onRenameTrack).not.toHaveBeenCalled();
  });

  it('discards the draft version name and restores tab focus when Escape is pressed', async () => {
    const { onRenameTrack } = mountHeader();

    target.querySelector<HTMLButtonElement>('.version-menu-btn')?.click();
    await tick();
    const renameItem = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === 'Rename version');
    renameItem?.click();
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename active version"]',
    ) as HTMLInputElement;
    input.value = 'Abandoned Name';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await tick();

    expect(
      target.querySelector('input[aria-label="Rename active version"]'),
    ).toBeNull();
    expect(onRenameTrack).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      target.querySelector('button[role="tab"][aria-selected="true"]'),
    );
  });

  it('triggers adding a version to the open song when clicking + Version', () => {
    const { onAddVersion } = mountHeader();

    target.querySelector<HTMLButtonElement>('.add-version-btn')?.click();
    expect(onAddVersion).toHaveBeenCalledWith('s1');
  });

  it('updates Track BPM when tapping repeated beats', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { onChangeTrackBpm } = mountHeader();

    const tapBtn = target.querySelector<HTMLButtonElement>(
      '.tap-tempo-btn',
    ) as HTMLButtonElement;
    tapBtn.click();
    expect(onChangeTrackBpm).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    tapBtn.click();
    expect(onChangeTrackBpm).toHaveBeenCalledWith('t2', 120);
  });

  it('does not average beats across versions when switching active versions', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const callbacks = {
      onSelectTrack: vi.fn(),
      onRenameTrack: vi.fn(),
      onAddVersion: vi.fn(),
      onDeleteTrack: vi.fn(),
      onRevealInFinder: vi.fn(),
      onChangeTrackBpm: vi.fn(),
    };
    const reactiveProps = $state({
      song: makeSong(),
      tracks: baseTracks,
      activeTrack: baseTracks[1],
      ...callbacks,
    });
    mounted = mount(StageHeader, { target, props: reactiveProps });
    flushSync();

    target.querySelector<HTMLButtonElement>('.tap-tempo-btn')?.click();
    expect(callbacks.onChangeTrackBpm).not.toHaveBeenCalled();

    reactiveProps.activeTrack = baseTracks[0];
    flushSync();

    vi.advanceTimersByTime(500);
    target.querySelector<HTMLButtonElement>('.tap-tempo-btn')?.click();
    expect(callbacks.onChangeTrackBpm).not.toHaveBeenCalled();
  });

  it('commits a valid Track BPM edit when confirmed with Enter', async () => {
    const { onChangeTrackBpm } = mountHeader();

    const scrubberBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Track BPM"]',
    ) as HTMLButtonElement;
    scrubberBtn.click();
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Track BPM"]',
    ) as HTMLInputElement;
    input.value = '128';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();
    expect(onChangeTrackBpm).toHaveBeenCalledWith('t2', 128);
  });

  it('clears Track BPM when an existing BPM is emptied and confirmed', async () => {
    const { onChangeTrackBpm } = mountHeader();

    const scrubberBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Track BPM"]',
    ) as HTMLButtonElement;
    scrubberBtn.click();
    await tick();

    const clearInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Track BPM"]',
    ) as HTMLInputElement;
    clearInput.value = '';
    clearInput.dispatchEvent(new Event('input', { bubbles: true }));
    clearInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();
    expect(onChangeTrackBpm).toHaveBeenCalledWith('t2', null);
  });

  it('does not emit a Track BPM update when an unset BPM is confirmed empty', async () => {
    const unsetTrack = makeTrack(
      't2',
      'Piano Transcription',
      '/music/piano.flac',
      null,
      1,
    );
    const { onChangeTrackBpm } = mountHeader({
      tracks: [baseTracks[0], unsetTrack],
      activeTrack: unsetTrack,
    });

    const scrubberBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Track BPM"]',
    ) as HTMLButtonElement;
    scrubberBtn.click();
    await tick();

    const clearInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Track BPM"]',
    ) as HTMLInputElement;
    clearInput.value = '';
    clearInput.dispatchEvent(new Event('input', { bubbles: true }));
    clearInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();
    expect(onChangeTrackBpm).not.toHaveBeenCalled();
  });

  it('disables Track BPM and Tap controls when no active version is selected or matched', () => {
    mountHeader({ activeTrack: null });

    expect(
      target.querySelector<HTMLButtonElement>(
        'button[role="spinbutton"][aria-label="Track BPM"]',
      )?.disabled,
    ).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>('.tap-tempo-btn')?.disabled,
    ).toBe(true);

    unmount(mounted!);
    mounted = null;
    mountHeader({
      activeTrack: makeTrack('t-missing', 'Detached', '/music/other.flac'),
    });

    expect(
      target.querySelector<HTMLButtonElement>(
        'button[role="spinbutton"][aria-label="Track BPM"]',
      )?.disabled,
    ).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>('.tap-tempo-btn')?.disabled,
    ).toBe(true);
  });

  it('marks offline active versions in the version tab', () => {
    mountHeader({ offlineTrackIds: new Set(['t2']) });

    expect(
      target.querySelector(
        '.version-pill.is-active [aria-label="Audio file offline"]',
      ),
    ).not.toBeNull();
  });
});
