import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song, Track } from '../api';
import SongsRail from './SongsRail.svelte';

function makeSong(id: string, title: string, activeTrackId: string): Song {
  return {
    id,
    title,
    active_track_id: activeTrackId,
    created_at: 100,
    updated_at: 100,
  };
}

function makeTrack(
  id: string,
  songId: string,
  label: string,
  filePath: string,
  sortOrder = 0,
): Track {
  return {
    id,
    song_id: songId,
    label,
    file_path: filePath,
    file_size: 1024,
    fingerprint: `fp-${id}`,
    default_bpm: null,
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

function dispatchPointer(
  target: EventTarget,
  type: string,
  coords: { clientX?: number; clientY?: number; pointerId?: number } = {},
) {
  const EventCtor =
    typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  target.dispatchEvent(
    new EventCtor(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: coords.clientX ?? 0,
      clientY: coords.clientY ?? 0,
      ...(typeof PointerEvent === 'function'
        ? { pointerId: coords.pointerId ?? 1 }
        : {}),
    }),
  );
}

describe('SongsRail', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let originalElementsFromPoint: typeof document.elementsFromPoint | undefined;

  const songs: Song[] = [
    makeSong('s1', 'Alicia', 't2'),
    makeSong('s2', 'Clair de Lune', 't3'),
  ];
  const tracksBySongId: Record<string, Track[]> = {
    s1: [
      makeTrack('t1', 's1', 'Original Master', '/music/master.mp3', 0),
      makeTrack('t2', 's1', 'Piano Transcription', '/music/piano.flac', 1),
    ],
    s2: [makeTrack('t3', 's2', 'Solo Take', '/music/clair.wav', 0)],
  };

  function mountRail(props: Partial<ComponentProps<typeof SongsRail>> = {}) {
    const callbacks = {
      onSelectSong: vi.fn(),
      onSelectTrack: vi.fn(),
      onRenameSong: vi.fn(),
      onRenameTrack: vi.fn(),
      onAddVersion: vi.fn(),
      onMoveTrack: vi.fn(),
      onDeleteTrack: vi.fn(),
      onDeleteSong: vi.fn(),
      onRevealInFinder: vi.fn(),
      onImportAudio: vi.fn(),
    };
    mounted = mount(SongsRail, {
      target,
      props: {
        songs,
        tracksBySongId,
        activeSongId: 's1',
        activeTrackId: 't2',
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
    originalElementsFromPoint = document.elementsFromPoint;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    if (originalElementsFromPoint !== undefined) {
      document.elementsFromPoint = originalElementsFromPoint;
    } else {
      delete (
        document as { elementsFromPoint?: typeof document.elementsFromPoint }
      ).elementsFromPoint;
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('when no songs exist, disables song filtering and shows terse empty library guidance', () => {
    mountRail({
      songs: [],
      tracksBySongId: {},
      activeSongId: null,
      activeTrackId: null,
    });

    const input = target.querySelector<HTMLInputElement>('#song-filter-input');
    expect(input?.disabled).toBe(true);
    expect(target.textContent).toContain('No songs yet');
  });

  it('starts audio import when clicking the rail footer import button', () => {
    const { onImportAudio } = mountRail({
      songs: [],
      tracksBySongId: {},
      activeSongId: null,
      activeTrackId: null,
    });

    target.querySelector<HTMLButtonElement>('.rail-import-btn')?.click();
    expect(onImportAudio).toHaveBeenCalledTimes(1);
  });

  it('filters songs by title and version label', () => {
    mountRail();

    const input = target.querySelector<HTMLInputElement>(
      '#song-filter-input',
    ) as HTMLInputElement;
    input.value = 'clair';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    expect(target.querySelectorAll('[data-drop-song-id]')).toHaveLength(1);
    expect(
      target
        .querySelector('[data-drop-song-id]')
        ?.getAttribute('data-drop-song-id'),
    ).toBe('s2');

    input.value = 'master';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(
      target
        .querySelector('[data-drop-song-id]')
        ?.getAttribute('data-drop-song-id'),
    ).toBe('s1');
  });

  it('when no songs match the filter, shows empty-match guidance and restores the full list on clear', () => {
    mountRail();

    const input = target.querySelector<HTMLInputElement>(
      '#song-filter-input',
    ) as HTMLInputElement;
    input.value = 'nonexistent';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(target.textContent).toContain('No matching songs');

    target.querySelector<HTMLButtonElement>('.rail-clear-filter')?.click();
    flushSync();
    expect(target.querySelectorAll('[data-drop-song-id]')).toHaveLength(2);
  });

  it('highlights only the active version as current with its codec tag', () => {
    mountRail();

    const currentButtons = target.querySelectorAll('[aria-current="true"]');
    expect(currentButtons).toHaveLength(1);
    expect(currentButtons[0]?.textContent).toContain('Piano Transcription');
    expect(currentButtons[0]?.textContent).toContain('FLAC');
  });

  it('shows an offline warning indicator on a missing version', () => {
    mountRail({ offlineTrackIds: new Set(['t2']) });

    expect(
      target.querySelector(
        '[aria-current="true"] [aria-label="Audio file offline"]',
      ),
    ).not.toBeNull();
  });

  it('shows an offline warning indicator on a collapsed song with missing versions', () => {
    mountRail({ offlineTrackIds: new Set(['t3']) });

    expect(
      target.querySelector(
        '[data-drop-song-id="s2"] [aria-label="Contains offline audio"]',
      ),
    ).not.toBeNull();
  });

  it('toggles expansion without re-selecting when clicking the active song', () => {
    const { onSelectSong } = mountRail();

    const aliciaBtn = target.querySelector<HTMLButtonElement>(
      '[data-song-toggle-id="s1"]',
    );
    expect(aliciaBtn?.getAttribute('aria-expanded')).toBe('true');

    aliciaBtn?.click();
    flushSync();
    expect(aliciaBtn?.getAttribute('aria-expanded')).toBe('false');
    expect(onSelectSong).not.toHaveBeenCalled();
  });

  it('switches selection when clicking another song', () => {
    const { onSelectSong } = mountRail();

    const clairBtn = target.querySelector<HTMLButtonElement>(
      '[data-song-toggle-id="s2"]',
    );
    clairBtn?.click();
    flushSync();
    expect(onSelectSong).toHaveBeenCalledWith('s2');
  });

  it('commits a renamed song when confirmed with Enter after opening rename from the song menu', async () => {
    const { onRenameSong } = mountRail();

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Song actions for Alicia"]',
      )
      ?.click();
    await tick();

    const renameItem = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === 'Rename');
    renameItem?.click();
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename song"]',
    ) as HTMLInputElement;
    input.value = 'Alicia (Live)';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();

    expect(onRenameSong).toHaveBeenCalledWith('s1', 'Alicia (Live)');
  });

  it('opens the song action menu with Rename when right-clicking a song row', async () => {
    mountRail();

    const songRow = target
      .querySelector<HTMLButtonElement>('button[data-song-toggle-id="s1"]')
      ?.closest<HTMLElement>('.song-row') as HTMLElement;
    const contextEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    songRow.dispatchEvent(contextEvent);
    await tick();

    expect(contextEvent.defaultPrevented).toBe(true);
    const items = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    ).map((el) => el.textContent?.trim());
    expect(items).toContain('Rename');
  });

  it('keeps the inline rename input active without opening the action menu when right-clicking inside it', async () => {
    mountRail();

    target
      .querySelector<HTMLButtonElement>('button[data-song-toggle-id="s1"]')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename song"]',
    ) as HTMLInputElement;
    const renameContextEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    input.dispatchEvent(renameContextEvent);
    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLInputElement>(
          'input[aria-label="Rename song"]',
        ),
      ).not.toBeNull();
    });

    expect(renameContextEvent.defaultPrevented).toBe(false);
    expect(target.querySelector('[role="menu"]')).toBeNull();

    // Positive control: right-clicking a non-editing song row still opens the menu.
    const otherRow = target
      .querySelector<HTMLButtonElement>('button[data-song-toggle-id="s2"]')
      ?.closest<HTMLElement>('.song-row') as HTMLElement;
    const rowContextEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    otherRow.dispatchEvent(rowContextEvent);
    await tick();

    expect(rowContextEvent.defaultPrevented).toBe(true);
    expect(target.querySelector('[role="menu"]')).not.toBeNull();
  });

  it('commits a renamed version when focus leaves the inline editor', async () => {
    const { onRenameTrack } = mountRail();

    target
      .querySelector<HTMLButtonElement>('.version-select-btn')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename version"]',
    ) as HTMLInputElement;
    input.value = 'Studio Mix';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('blur'));
    await tick();

    expect(onRenameTrack).toHaveBeenCalledWith('t1', 'Studio Mix');
  });

  it('keeps editing a version name when Enter or Escape is pressed during IME composition', async () => {
    const { onRenameTrack } = mountRail();

    target
      .querySelector<HTMLButtonElement>('.version-select-btn')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename version"]',
    ) as HTMLInputElement;
    input.value = 'Draft Name';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    for (const key of ['Enter', 'Escape']) {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true }),
      );
    }
    flushSync();

    expect(
      target.querySelector('input[aria-label="Rename version"]'),
    ).not.toBeNull();
    expect(onRenameTrack).not.toHaveBeenCalled();
  });

  it('discards the draft version name and restores focus to the version row when Escape is pressed', async () => {
    const { onRenameTrack } = mountRail();

    const trackBtn = target.querySelector<HTMLButtonElement>(
      '[data-track-select-id="t1"]',
    ) as HTMLButtonElement;
    trackBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename version"]',
    ) as HTMLInputElement;
    input.value = 'Draft Name';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await tick();

    expect(
      target.querySelector('input[aria-label="Rename version"]'),
    ).toBeNull();
    expect(onRenameTrack).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      target.querySelector('[data-track-select-id="t1"]'),
    );
  });

  it('moves a version onto another song when dragged across songs', () => {
    const { onMoveTrack, onSelectTrack } = mountRail();

    const clairGroup = target.querySelector<HTMLElement>(
      '[data-drop-song-id="s2"]',
    ) as HTMLElement;
    const versionBtn = target.querySelector<HTMLButtonElement>(
      '[data-track-select-id="t1"]',
    ) as HTMLButtonElement;

    document.elementsFromPoint = vi.fn(() => [clairGroup]);

    dispatchPointer(versionBtn, 'pointerdown', { clientX: 20, clientY: 80 });
    dispatchPointer(window, 'pointermove', { clientX: 26, clientY: 80 });
    flushSync();

    expect(clairGroup.classList.contains('is-drop-target')).toBe(true);

    dispatchPointer(window, 'pointerup', { clientX: 26, clientY: 80 });
    versionBtn.click();
    flushSync();

    expect(onMoveTrack).toHaveBeenCalledWith('t1', 's2');
    expect(onSelectTrack).not.toHaveBeenCalled();
  });

  it('treats movement below the drag threshold on a version row as selecting rather than dragging', () => {
    const { onMoveTrack, onSelectTrack } = mountRail();
    const clairGroup = target.querySelector<HTMLElement>(
      '[data-drop-song-id="s2"]',
    ) as HTMLElement;
    const versionBtn = target.querySelector<HTMLButtonElement>(
      '[data-track-select-id="t1"]',
    ) as HTMLButtonElement;

    document.elementsFromPoint = vi.fn(() => [clairGroup]);

    // hypot(5, 3) ~= 5.83px < 6px activation threshold
    dispatchPointer(versionBtn, 'pointerdown', { clientX: 20, clientY: 80 });
    dispatchPointer(window, 'pointermove', { clientX: 25, clientY: 83 });
    dispatchPointer(window, 'pointerup', { clientX: 25, clientY: 83 });
    versionBtn.click();
    flushSync();

    expect(onMoveTrack).not.toHaveBeenCalled();
    expect(onSelectTrack).toHaveBeenCalledWith('t1');
  });

  it('does not move a version when a drag is released over its own song', () => {
    const { onMoveTrack } = mountRail();
    const aliciaGroup = target.querySelector<HTMLElement>(
      '[data-drop-song-id="s1"]',
    ) as HTMLElement;
    const versionBtn = target.querySelector<HTMLButtonElement>(
      '[data-track-select-id="t1"]',
    ) as HTMLButtonElement;

    document.elementsFromPoint = vi.fn(() => [aliciaGroup]);

    dispatchPointer(versionBtn, 'pointerdown', { clientX: 20, clientY: 80 });
    dispatchPointer(window, 'pointermove', { clientX: 20, clientY: 110 });
    flushSync();
    expect(aliciaGroup.classList.contains('is-drop-target')).toBe(false);

    dispatchPointer(window, 'pointerup', { clientX: 20, clientY: 110 });
    flushSync();

    expect(onMoveTrack).not.toHaveBeenCalled();
  });

  it('cancels an active version drag without moving it when Escape is pressed', () => {
    const { onMoveTrack } = mountRail();
    const clairGroup = target.querySelector<HTMLElement>(
      '[data-drop-song-id="s2"]',
    ) as HTMLElement;
    const versionBtn = target.querySelector<HTMLButtonElement>(
      '[data-track-select-id="t1"]',
    ) as HTMLButtonElement;

    document.elementsFromPoint = vi.fn(() => [clairGroup]);

    dispatchPointer(versionBtn, 'pointerdown', { clientX: 20, clientY: 80 });
    dispatchPointer(window, 'pointermove', { clientX: 24, clientY: 160 });
    flushSync();

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    dispatchPointer(window, 'pointerup', { clientX: 24, clientY: 160 });
    flushSync();

    expect(onMoveTrack).not.toHaveBeenCalled();
    expect(clairGroup.classList.contains('is-drop-target')).toBe(false);
  });

  it('cancels an active version drag without moving it when pointer capture is interrupted', () => {
    const { onMoveTrack } = mountRail();
    const clairGroup = target.querySelector<HTMLElement>(
      '[data-drop-song-id="s2"]',
    ) as HTMLElement;
    const versionBtn = target.querySelector<HTMLButtonElement>(
      '[data-track-select-id="t1"]',
    ) as HTMLButtonElement;

    document.elementsFromPoint = vi.fn(() => [clairGroup]);

    dispatchPointer(versionBtn, 'pointerdown', { clientX: 20, clientY: 80 });
    dispatchPointer(window, 'pointermove', { clientX: 24, clientY: 160 });
    flushSync();
    expect(clairGroup.classList.contains('is-drop-target')).toBe(true);

    dispatchPointer(window, 'pointercancel', { clientX: 24, clientY: 160 });
    flushSync();

    expect(onMoveTrack).not.toHaveBeenCalled();
    expect(clairGroup.classList.contains('is-drop-target')).toBe(false);
  });

  it('navigates the row menu and moves a version to a chosen destination song via keyboard', async () => {
    const { onMoveTrack } = mountRail();

    const menuBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Version actions for Original Master"]',
    ) as HTMLButtonElement;
    menuBtn.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent?.trim()).toBe('Rename');
    });

    const menu = target.querySelector('[role="menu"]') as HTMLElement;
    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement?.textContent?.trim()).toBe('Move to song…');
    (document.activeElement as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent?.trim()).toBe('‹ Back');
    });

    const targetItem = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === 'Clair de Lune');
    targetItem?.click();
    flushSync();

    expect(onMoveTrack).toHaveBeenCalledWith('t1', 's2');
  });

  it('closes an open row menu on Escape and returns focus to its trigger', async () => {
    mountRail();

    const menuBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Song actions for Alicia"]',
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

  it('marks the songs rail as a library drop zone when targeted for library drop', () => {
    mountRail({ isLibraryDropTarget: true });

    const rail = target.querySelector<HTMLElement>('aside[data-drop-library]');
    expect(rail).not.toBeNull();
    expect(rail?.classList.contains('is-library-drop-target')).toBe(true);

    unmount(mounted!);
    mounted = null;
    mountRail({ isLibraryDropTarget: false });
    expect(
      target
        .querySelector('aside[data-drop-library]')
        ?.classList.contains('is-library-drop-target'),
    ).toBe(false);
  });

  it('highlights only the song that recently received a new version', () => {
    mountRail({ recentlyUpdatedSongId: 's2' });

    const updated = target.querySelector('[data-drop-song-id="s2"]');
    const active = target.querySelector('[data-drop-song-id="s1"]');
    expect(updated?.classList.contains('is-recently-updated')).toBe(true);
    expect(active?.classList.contains('is-recently-updated')).toBe(false);
  });

  it('clamps the row action menu anchor away from the left viewport edge', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      window,
      'innerWidth',
    );
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1280,
    });
    try {
      mountRail();
      const menuBtn = target.querySelector<HTMLButtonElement>(
        'button[aria-label="Version actions for Original Master"]',
      ) as HTMLButtonElement;
      vi.spyOn(menuBtn, 'getBoundingClientRect').mockReturnValue({
        left: 96,
        top: 120,
        right: 120,
        bottom: 140,
        width: 24,
        height: 20,
        x: 96,
        y: 120,
        toJSON: () => ({}),
      });

      menuBtn.click();
      await tick();

      const menu = target.querySelector<HTMLElement>('[role="menu"]')!;
      const rightPx = Number.parseFloat(menu.style.right);
      expect(Number.isFinite(rightPx)).toBe(true);
      // With a 220px max menu width inside a 1280px viewport, right === 1052px keeps left === 8px.
      expect(rightPx).toBe(1052);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, 'innerWidth', originalDescriptor);
      }
    }
  });
});
