import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, Track } from '../api';
import CheckpointsPanel from './CheckpointsPanel.svelte';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    song_id: 'song-1',
    label: 'Full band',
    file_path: '/audio/tune.flac',
    file_size: 2048,
    fingerprint: 'fp-1',
    default_bpm: 112,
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
    name: 'Bridge',
    timestamp_ms: 42_500,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
    ...overrides,
  };
}

describe('CheckpointsPanel', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function renderPanel(
    overrides: Partial<ComponentProps<typeof CheckpointsPanel>> = {},
  ): void {
    mounted = mount(CheckpointsPanel, {
      target,
      props: {
        checkpoints: [makeCheckpoint()],
        activeTrack: makeTrack(),
        currentPositionMs: 12_340,
        durationMs: 180_000,
        onAddCheckpoint: vi.fn(),
        onUpdateCheckpoint: vi.fn(),
        onDeleteCheckpoint: vi.fn(),
        onJumpToCheckpoint: vi.fn(),
        ...overrides,
      },
    });
    flushSync();
  }

  function expandFirstDrawer(): void {
    target.querySelector<HTMLElement>('summary.checkpoint-summary')!.click();
    flushSync();
  }

  function findButtonByText(text: string): HTMLButtonElement {
    const match = Array.from(target.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === text,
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

  it('shows empty copy when the active version has no checkpoints', () => {
    renderPanel({ checkpoints: [] });

    expect(target.textContent).toContain('No checkpoints yet');
  });

  it('disables adding checkpoints when no active version is selected', () => {
    renderPanel({ activeTrack: null, checkpoints: [] });

    expect(target.textContent).toContain('Select a version');
    expect(findButtonByText('+ Add checkpoint').disabled).toBe(true);
  });

  it('adds a checkpoint at the current playhead timestamp when Add checkpoint is clicked', () => {
    const onAddCheckpoint = vi.fn();
    renderPanel({
      checkpoints: [],
      currentPositionMs: 15_400,
      onAddCheckpoint,
    });

    findButtonByText('+ Add checkpoint').click();

    expect(onAddCheckpoint).toHaveBeenCalledWith({
      name: 'Checkpoint 1',
      timestampMs: 15_400,
      bpmOverride: null,
      countInBeats: 4,
      cueDuringPlayback: false,
    });
  });

  it('jumps to a checkpoint without opening its drawer when Jump is clicked', () => {
    const onJumpToCheckpoint = vi.fn();
    renderPanel({ onJumpToCheckpoint });

    const details = target.querySelector<HTMLDetailsElement>(
      'details.checkpoint-details',
    )!;
    expect(details.open).toBe(false);

    target
      .querySelector<HTMLButtonElement>('button[aria-label="Jump to Bridge"]')!
      .click();

    expect(onJumpToCheckpoint).toHaveBeenCalledWith('cp-1');
    expect(details.open).toBe(false);
  });

  it('updates a checkpoint timestamp when adjusted in its expanded drawer', async () => {
    const onUpdateCheckpoint = vi.fn();
    renderPanel({ onUpdateCheckpoint });
    expandFirstDrawer();

    const tsButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"][aria-label="Timestamp for Bridge"]',
    )!;
    tsButton.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    await tick();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ checkpointId: 'cp-1', timestampMs: 42_600 }),
    );
  });

  it('updates a checkpoint BPM override when stepped from an explicit tempo', async () => {
    const onUpdateCheckpoint = vi.fn();
    renderPanel({
      checkpoints: [makeCheckpoint({ bpm_override: 96 })],
      onUpdateCheckpoint,
    });
    expandFirstDrawer();

    const bpmButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"][aria-label="BPM override for Bridge"]',
    )!;
    bpmButton.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    await tick();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ checkpointId: 'cp-1', bpmOverride: 97 }),
    );
  });

  it('clears a checkpoint BPM override back to inherited track tempo when double-clicked', () => {
    const onUpdateCheckpoint = vi.fn();
    renderPanel({
      checkpoints: [makeCheckpoint({ bpm_override: 96 })],
      onUpdateCheckpoint,
    });
    expandFirstDrawer();

    const bpmButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"][aria-label="BPM override for Bridge"]',
    )!;
    bpmButton.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ checkpointId: 'cp-1', bpmOverride: null }),
    );
  });

  it('updates checkpoint count-in beats when another beat option is selected', () => {
    const onUpdateCheckpoint = vi.fn();
    renderPanel({ onUpdateCheckpoint });
    expandFirstDrawer();

    findButtonByText('8').click();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ checkpointId: 'cp-1', countInBeats: 8 }),
    );
  });

  it('enables playback cueing with its descriptive guidance when Cue during playback is toggled', () => {
    const onUpdateCheckpoint = vi.fn();
    renderPanel({ onUpdateCheckpoint });
    expandFirstDrawer();

    const cueToggle =
      target.querySelector<HTMLInputElement>('input.cue-switch')!;
    const label = cueToggle.closest('label')!;
    expect(label.textContent?.trim()).toBe('Cue during playback');
    expect(label.getAttribute('title')).toContain(
      'continuous playback reaches this checkpoint',
    );

    cueToggle.checked = true;
    cueToggle.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({
        checkpointId: 'cp-1',
        cueDuringPlayback: true,
      }),
    );
  });

  it('when renaming a checkpoint with an input method, ignores Enter during composition and saves once confirmed', async () => {
    const onUpdateCheckpoint = vi.fn();
    renderPanel({ onUpdateCheckpoint });
    expandFirstDrawer();

    const input = target.querySelector<HTMLInputElement>('#cp-name-cp-1')!;
    input.focus();
    input.value = 'Chorus';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 229,
        bubbles: true,
      }),
    );
    expect(onUpdateCheckpoint).not.toHaveBeenCalled();

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();
    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ checkpointId: 'cp-1', name: 'Chorus' }),
    );
  });

  it('cancels a checkpoint rename without saving when Escape is pressed', () => {
    const onUpdateCheckpoint = vi.fn();
    renderPanel({ onUpdateCheckpoint });
    expandFirstDrawer();

    const input = target.querySelector<HTMLInputElement>('#cp-name-cp-1')!;
    input.focus();
    input.value = 'Unsaved';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    flushSync();

    expect(input.value).toBe('Bridge');
    expect(onUpdateCheckpoint).not.toHaveBeenCalled();
  });

  it('when a checkpoint is deleted, removes it and moves focus to the add button when none remain', async () => {
    const onDeleteCheckpoint = vi.fn();
    let checkpoints = $state<Checkpoint[]>([makeCheckpoint()]);
    mounted = mount(CheckpointsPanel, {
      target,
      props: {
        get checkpoints() {
          return checkpoints;
        },
        activeTrack: makeTrack(),
        currentPositionMs: 0,
        durationMs: 180_000,
        onAddCheckpoint: vi.fn(),
        onUpdateCheckpoint: vi.fn(),
        onDeleteCheckpoint: async (id) => {
          onDeleteCheckpoint(id);
          checkpoints = [];
        },
        onJumpToCheckpoint: vi.fn(),
      },
    });
    flushSync();
    expandFirstDrawer();

    findButtonByText('Delete checkpoint').click();
    await vi.waitFor(() => {
      flushSync();
      expect(onDeleteCheckpoint).toHaveBeenCalledWith('cp-1');
      expect(document.activeElement).toBe(findButtonByText('+ Add checkpoint'));
    });
  });
});
