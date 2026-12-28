import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint } from '../api';
import CheckpointsPanel from './CheckpointsPanel.svelte';

function makeCheckpoint(
  id: string,
  name: string,
  timestampMs: number,
  overrides: Partial<Checkpoint> = {},
): Checkpoint {
  return {
    id,
    track_id: 't1',
    name,
    timestamp_ms: timestampMs,
    bpm_override: null,
    count_in_beats: 0,
    cue_during_playback: false,
    sort_order: 0,
    ...overrides,
  };
}

describe('CheckpointsPanel', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  const baseCheckpoints: Checkpoint[] = [
    makeCheckpoint('cp1', 'Intro', 0, { sort_order: 0 }),
    makeCheckpoint('cp2', 'Theme A', 34_200, {
      bpm_override: 112,
      count_in_beats: 4,
      cue_during_playback: true,
      sort_order: 1,
    }),
    makeCheckpoint('cp3', 'Bridge', 108_500, { sort_order: 2 }),
  ];

  function mountPanel(
    props: Partial<ComponentProps<typeof CheckpointsPanel>> = {},
  ) {
    const callbacks = {
      onSelectCheckpoint: vi.fn(),
      onAddCheckpoint: vi.fn(),
      onUpdateCheckpoint: vi.fn(),
      onDeleteCheckpoint: vi.fn(),
      onLoopSection: vi.fn(),
    };
    mounted = mount(CheckpointsPanel, {
      target,
      props: {
        checkpoints: baseCheckpoints,
        activeCheckpointId: 'cp2',
        hasActiveTrack: true,
        durationMs: 200_000,
        trackDefaultBpm: 112,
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

  it('highlights only the active checkpoint row with an open inline editor', () => {
    mountPanel();

    const activeItems = target.querySelectorAll('.checkpoint-item.is-active');
    expect(activeItems).toHaveLength(1);
    expect(activeItems[0]?.textContent).toContain('Theme A');
    expect(target.querySelectorAll('.checkpoint-editor')).toHaveLength(1);
    expect(
      (
        target.querySelector(
          'input[aria-label="Checkpoint name"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Theme A');
  });

  it('disables adding checkpoints when no active track is loaded', () => {
    mountPanel({
      checkpoints: [],
      activeCheckpointId: null,
      hasActiveTrack: false,
    });

    const addBtn = target.querySelector<HTMLButtonElement>(
      '#add-checkpoint-btn',
    );
    expect(addBtn?.disabled).toBe(true);
  });

  it('displays empty checkpoint guidance when the loaded track has no checkpoints', () => {
    mountPanel({
      checkpoints: [],
      activeCheckpointId: null,
      hasActiveTrack: true,
    });

    expect(target.textContent).toContain('No checkpoints yet');
  });

  it('requests checkpoint creation when clicking the Add button', () => {
    const { onAddCheckpoint } = mountPanel();

    target.querySelector<HTMLButtonElement>('#add-checkpoint-btn')?.click();
    expect(onAddCheckpoint).toHaveBeenCalledTimes(1);
  });

  it('when clicking another checkpoint, selects it and moves the open editor to that checkpoint', () => {
    const callbacks = {
      onSelectCheckpoint: vi.fn(),
      onAddCheckpoint: vi.fn(),
      onUpdateCheckpoint: vi.fn(),
      onDeleteCheckpoint: vi.fn(),
    };
    mounted = mount(CheckpointsPanel, {
      target,
      props: {
        checkpoints: baseCheckpoints,
        activeCheckpointId: 'cp2',
        hasActiveTrack: true,
        durationMs: 200_000,
        trackDefaultBpm: 112,
        ...callbacks,
      },
    });
    flushSync();

    const rows = target.querySelectorAll<HTMLButtonElement>(
      '.checkpoint-row-btn',
    );
    rows[0]?.click();
    flushSync();

    expect(callbacks.onSelectCheckpoint).toHaveBeenCalledWith(
      baseCheckpoints[0],
    );
    expect(target.querySelectorAll('.checkpoint-editor')).toHaveLength(1);
    expect(
      (
        target.querySelector(
          'input[aria-label="Checkpoint name"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Intro');
  });

  it('toggles the open editor collapsed without re-selecting when clicking the active checkpoint row', () => {
    const { onSelectCheckpoint } = mountPanel();
    const rows = target.querySelectorAll<HTMLButtonElement>(
      '.checkpoint-row-btn',
    );

    rows[1]?.click();
    flushSync();
    expect(target.querySelectorAll('.checkpoint-editor')).toHaveLength(0);
    expect(onSelectCheckpoint).not.toHaveBeenCalled();

    rows[1]?.click();
    flushSync();
    expect(target.querySelectorAll('.checkpoint-editor')).toHaveLength(1);
    expect(onSelectCheckpoint).not.toHaveBeenCalled();
  });

  it('opens the active checkpoint editor once checkpoints finish loading asynchronously', () => {
    const reactiveProps = $state({
      checkpoints: [] as Checkpoint[],
      activeCheckpointId: 'cp2' as string | null,
      hasActiveTrack: true,
      durationMs: 200_000,
      trackDefaultBpm: 112,
      onSelectCheckpoint: vi.fn(),
      onAddCheckpoint: vi.fn(),
      onUpdateCheckpoint: vi.fn(),
      onDeleteCheckpoint: vi.fn(),
    });
    mounted = mount(CheckpointsPanel, { target, props: reactiveProps });
    flushSync();
    expect(target.querySelectorAll('.checkpoint-editor')).toHaveLength(0);

    reactiveProps.checkpoints = baseCheckpoints;
    flushSync();

    expect(target.querySelectorAll('.checkpoint-editor')).toHaveLength(1);
    expect(
      (
        target.querySelector(
          'input[aria-label="Checkpoint name"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('Theme A');
  });

  it('saves a focused checkpoint name once when confirmed with Enter without duplicating on blur', () => {
    const { onUpdateCheckpoint } = mountPanel();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.focus();
    input.value = 'Theme A (Chorus)';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    flushSync();

    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Theme A (Chorus)',
      timestampMs: 34_200,
      bpmOverride: 112,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
  });

  it('saves an edited checkpoint name when focus leaves the input', () => {
    const { onUpdateCheckpoint } = mountPanel();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.focus();
    input.value = 'Chorus Lead';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
    flushSync();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Chorus Lead',
      timestampMs: 34_200,
      bpmOverride: 112,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
  });

  it('keeps editing the checkpoint name when Enter is pressed during IME composition', () => {
    const { onUpdateCheckpoint } = mountPanel();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.value = 'Composing';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
      }),
    );
    flushSync();

    expect(onUpdateCheckpoint).not.toHaveBeenCalled();
    expect(input.value).toBe('Composing');
  });

  it('discards the edited checkpoint name without saving when Escape is pressed and keeps later blur edits working', () => {
    const { onUpdateCheckpoint } = mountPanel();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.focus();
    input.value = 'Unwanted';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    flushSync();

    expect(onUpdateCheckpoint).not.toHaveBeenCalled();
    expect(input.value).toBe('Theme A');

    input.focus();
    input.value = 'Theme B';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
    flushSync();

    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Theme B',
      timestampMs: 34_200,
      bpmOverride: 112,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
  });

  it('keeps the previous checkpoint name when the edit is confirmed empty', () => {
    const { onUpdateCheckpoint } = mountPanel();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.focus();
    input.value = '   ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    flushSync();

    expect(onUpdateCheckpoint).not.toHaveBeenCalled();
    expect(input.value).toBe('Theme A');
  });

  it('preserves a second checkpoint edit even if the first save is still in flight', async () => {
    let resolveFirst!: () => void;
    const firstSave = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    const onUpdateCheckpoint = vi
      .fn()
      .mockReturnValueOnce(firstSave)
      .mockResolvedValueOnce(undefined);
    mountPanel({ onUpdateCheckpoint });

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.focus();
    input.value = 'Theme A (Edited)';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    flushSync();

    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);

    // Toggle cue while the first name-save promise is still unresolved
    const cueBtn = target.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="Cue during playback"]',
    ) as HTMLButtonElement;
    cueBtn.click();
    flushSync();

    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(2);
    expect(onUpdateCheckpoint).toHaveBeenLastCalledWith('cp2', {
      name: 'Theme A (Edited)',
      timestampMs: 34_200,
      bpmOverride: 112,
      countInBeats: 4,
      cueDuringPlayback: false,
    });

    resolveFirst();
    await firstSave;
  });

  it('updates checkpoint timestamp when a valid timecode is committed', async () => {
    const { onUpdateCheckpoint } = mountPanel();

    const tsBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Timestamp"]',
    ) as HTMLButtonElement;
    tsBtn.click();
    await tick();

    const tsInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Timestamp"]',
    ) as HTMLInputElement;
    tsInput.value = '01:02.5';
    tsInput.dispatchEvent(new Event('input', { bubbles: true }));
    tsInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Theme A',
      timestampMs: 62_500,
      bpmOverride: 112,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
  });

  it('when a checkpoint is expanded, hides its header metadata badges and shows badges only on collapsed rows', () => {
    mountPanel({
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0, {
          bpm_override: 112,
          count_in_beats: 4,
          cue_during_playback: true,
        }),
        makeCheckpoint('cp2', 'Bridge', 34_200, {
          bpm_override: 108,
          count_in_beats: 3,
          cue_during_playback: true,
        }),
      ],
      activeCheckpointId: 'cp1',
    });

    const activeItem = target.querySelector('.checkpoint-item.is-active');
    expect(activeItem?.querySelector('.checkpoint-editor')).not.toBeNull();
    expect(activeItem?.querySelector('.checkpoint-chips')).toBeNull();
    const activeHeaderText =
      activeItem
        ?.querySelector('.checkpoint-row-btn')
        ?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(activeHeaderText).not.toContain('112 BPM');
    expect(activeHeaderText).not.toContain('4 beats');
    expect(activeHeaderText).not.toContain('Cue during playback');

    const collapsedChips = target
      .querySelector('.checkpoint-item:not(.is-active) .checkpoint-chips')
      ?.textContent?.replace(/\s+/g, ' ');
    expect(collapsedChips).toContain('108 BPM');
    expect(collapsedChips).toContain('3 beats');
    expect(collapsedChips).toContain('Cue during playback');
  });

  it('updates count-in beats when custom numbers, boundary values, or Off are entered', async () => {
    const customCheckpoints = [
      makeCheckpoint('cp-custom', 'Odd Meter', 5_000, { count_in_beats: 3 }),
    ];
    const { onUpdateCheckpoint } = mountPanel({
      checkpoints: customCheckpoints,
      activeCheckpointId: 'cp-custom',
    });

    const spinBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Count-in"]',
    ) as HTMLButtonElement;
    expect(spinBtn.textContent?.trim()).toBe('3 beats');

    for (const [entered, expected] of [
      ['6', 6],
      ['0', 0],
      ['64', 64],
      ['Off', 0],
    ] as const) {
      target
        .querySelector<HTMLButtonElement>(
          'button[role="spinbutton"][aria-label="Count-in"]',
        )
        ?.click();
      await tick();

      const input = target.querySelector<HTMLInputElement>(
        'input[aria-label="Count-in"]',
      ) as HTMLInputElement;
      input.value = entered;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      await tick();

      expect(onUpdateCheckpoint).toHaveBeenLastCalledWith('cp-custom', {
        name: 'Odd Meter',
        timestampMs: 5_000,
        bpmOverride: null,
        countInBeats: expected,
        cueDuringPlayback: false,
      });
    }
  });

  it('ignores non-numeric count-in input without updating the checkpoint', async () => {
    const customCheckpoints = [
      makeCheckpoint('cp-custom', 'Odd Meter', 5_000, { count_in_beats: 3 }),
    ];
    const { onUpdateCheckpoint } = mountPanel({
      checkpoints: customCheckpoints,
      activeCheckpointId: 'cp-custom',
    });

    target
      .querySelector<HTMLButtonElement>(
        'button[role="spinbutton"][aria-label="Count-in"]',
      )
      ?.click();
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Count-in"]',
    ) as HTMLInputElement;
    input.value = 'abc';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();

    expect(onUpdateCheckpoint).not.toHaveBeenCalled();
  });

  it('clamps count-in beats to 64 when a larger beat count is entered', async () => {
    const customCheckpoints = [
      makeCheckpoint('cp-custom', 'Odd Meter', 5_000, { count_in_beats: 3 }),
    ];
    const { onUpdateCheckpoint } = mountPanel({
      checkpoints: customCheckpoints,
      activeCheckpointId: 'cp-custom',
    });

    target
      .querySelector<HTMLButtonElement>(
        'button[role="spinbutton"][aria-label="Count-in"]',
      )
      ?.click();
    await tick();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Count-in"]',
    ) as HTMLInputElement;
    input.value = '99';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp-custom', {
      name: 'Odd Meter',
      timestampMs: 5_000,
      bpmOverride: null,
      countInBeats: 64,
      cueDuringPlayback: false,
    });
  });

  it('clears the checkpoint BPM override when committed empty', async () => {
    const { onUpdateCheckpoint } = mountPanel();

    const bpmBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Checkpoint BPM"]',
    ) as HTMLButtonElement;
    bpmBtn.click();
    await tick();

    const bpmInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint BPM"]',
    ) as HTMLInputElement;
    bpmInput.value = '';
    bpmInput.dispatchEvent(new Event('input', { bubbles: true }));
    bpmInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await tick();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Theme A',
      timestampMs: 34_200,
      bpmOverride: null,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
  });

  it('shows the clear BPM override button only when a checkpoint has a BPM override', () => {
    mountPanel();
    expect(
      target.querySelector('button[aria-label="Clear BPM override"]'),
    ).not.toBeNull();

    unmount(mounted!);
    mounted = null;
    mountPanel({ activeCheckpointId: 'cp1' });
    expect(
      target.querySelector('button[aria-label="Clear BPM override"]'),
    ).toBeNull();
  });

  it('when clicking Clear BPM override, requests a null override and returns focus to the BPM scrubber', async () => {
    const reactiveProps = $state({
      checkpoints: baseCheckpoints,
      activeCheckpointId: 'cp2' as string | null,
      hasActiveTrack: true,
      durationMs: 200_000,
      trackDefaultBpm: 112,
      onSelectCheckpoint: vi.fn(),
      onAddCheckpoint: vi.fn(),
      onUpdateCheckpoint: vi.fn((_id, patch) => {
        reactiveProps.checkpoints = reactiveProps.checkpoints.map((cp) =>
          cp.id === 'cp2' ? { ...cp, bpm_override: patch.bpmOverride } : cp,
        );
      }),
      onDeleteCheckpoint: vi.fn(),
    });
    mounted = mount(CheckpointsPanel, { target, props: reactiveProps });
    flushSync();

    const clearBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear BPM override"]',
    ) as HTMLButtonElement;
    clearBtn.focus();
    clearBtn.click();
    await tick();
    flushSync();

    expect(reactiveProps.onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Theme A',
      timestampMs: 34_200,
      bpmOverride: null,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
    expect(
      target.querySelector('button[aria-label="Clear BPM override"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(
      target.querySelector(
        'button[role="spinbutton"][aria-label="Checkpoint BPM"]',
      ),
    );
  });

  it.each(['0', '0.0', '-0'])(
    'clears the checkpoint BPM override when %s is typed and confirmed',
    async (rawZero) => {
      const { onUpdateCheckpoint } = mountPanel();

      const bpmBtn = target.querySelector<HTMLButtonElement>(
        'button[role="spinbutton"][aria-label="Checkpoint BPM"]',
      ) as HTMLButtonElement;
      bpmBtn.click();
      await tick();

      const bpmInput = target.querySelector<HTMLInputElement>(
        'input[aria-label="Checkpoint BPM"]',
      ) as HTMLInputElement;
      bpmInput.value = rawZero;
      bpmInput.dispatchEvent(new Event('input', { bubbles: true }));
      bpmInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      await tick();

      expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
        name: 'Theme A',
        timestampMs: 34_200,
        bpmOverride: null,
        countInBeats: 4,
        cueDuringPlayback: true,
      });
    },
  );

  it.each(['0', '0.0', '-0'])(
    'leaves an already cleared checkpoint BPM unset when %s is typed and confirmed',
    async (rawZero) => {
      const { onUpdateCheckpoint } = mountPanel({
        activeCheckpointId: 'cp1',
      });

      const bpmBtn = target.querySelector<HTMLButtonElement>(
        'button[role="spinbutton"][aria-label="Checkpoint BPM"]',
      ) as HTMLButtonElement;
      bpmBtn.click();
      await tick();

      const bpmInput = target.querySelector<HTMLInputElement>(
        'input[aria-label="Checkpoint BPM"]',
      ) as HTMLInputElement;
      bpmInput.value = rawZero;
      bpmInput.dispatchEvent(new Event('input', { bubbles: true }));
      bpmInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      await vi.waitFor(() => {
        expect(
          target.querySelector('input[aria-label="Checkpoint BPM"]'),
        ).toBeNull();
      });

      expect(onUpdateCheckpoint).not.toHaveBeenCalled();

      // Positive control: a valid BPM still commits from the same editor.
      const reopenedBtn = target.querySelector<HTMLButtonElement>(
        'button[role="spinbutton"][aria-label="Checkpoint BPM"]',
      ) as HTMLButtonElement;
      reopenedBtn.click();
      await tick();
      const reopenedInput = target.querySelector<HTMLInputElement>(
        'input[aria-label="Checkpoint BPM"]',
      ) as HTMLInputElement;
      reopenedInput.value = '104';
      reopenedInput.dispatchEvent(new Event('input', { bubbles: true }));
      reopenedInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      await tick();

      expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
      expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp1', {
        name: 'Intro',
        timestampMs: 0,
        bpmOverride: 104,
        countInBeats: 0,
        cueDuringPlayback: false,
      });
    },
  );

  it('continues averaging checkpoint BPM across repeated taps even after checkpoint properties update', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const reactiveProps = $state({
      checkpoints: baseCheckpoints,
      activeCheckpointId: 'cp2' as string | null,
      hasActiveTrack: true,
      durationMs: 200_000,
      trackDefaultBpm: 112,
      onSelectCheckpoint: vi.fn(),
      onAddCheckpoint: vi.fn(),
      onUpdateCheckpoint: vi.fn((_id, patch) => {
        reactiveProps.checkpoints = reactiveProps.checkpoints.map((cp) =>
          cp.id === 'cp2' ? { ...cp, bpm_override: patch.bpmOverride } : cp,
        );
      }),
      onDeleteCheckpoint: vi.fn(),
    });
    mounted = mount(CheckpointsPanel, { target, props: reactiveProps });
    flushSync();

    const tapBtn = target.querySelector<HTMLButtonElement>(
      '.editor-tap-btn',
    ) as HTMLButtonElement;
    tapBtn.click();
    vi.advanceTimersByTime(500);
    tapBtn.click();
    flushSync();
    expect(reactiveProps.onUpdateCheckpoint).toHaveBeenLastCalledWith('cp2', {
      name: 'Theme A',
      timestampMs: 34_200,
      bpmOverride: 120,
      countInBeats: 4,
      cueDuringPlayback: true,
    });

    vi.advanceTimersByTime(1_000);
    tapBtn.click();
    expect(reactiveProps.onUpdateCheckpoint).toHaveBeenLastCalledWith('cp2', {
      name: 'Theme A',
      timestampMs: 34_200,
      bpmOverride: 80,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
  });

  it('does not compute a BPM from taps split across different checkpoints', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const reactiveProps = $state({
      checkpoints: baseCheckpoints,
      activeCheckpointId: 'cp2' as string | null,
      hasActiveTrack: true,
      durationMs: 200_000,
      trackDefaultBpm: 112,
      onSelectCheckpoint: vi.fn(),
      onAddCheckpoint: vi.fn(),
      onUpdateCheckpoint: vi.fn(),
      onDeleteCheckpoint: vi.fn(),
    });
    mounted = mount(CheckpointsPanel, { target, props: reactiveProps });
    flushSync();

    target.querySelector<HTMLButtonElement>('.editor-tap-btn')?.click();
    reactiveProps.activeCheckpointId = 'cp1';
    flushSync();
    vi.advanceTimersByTime(500);
    target.querySelector<HTMLButtonElement>('.editor-tap-btn')?.click();

    expect(reactiveProps.onUpdateCheckpoint).not.toHaveBeenCalled();
  });

  it('toggles cue during playback when clicking the Cue during playback switch', () => {
    const { onUpdateCheckpoint } = mountPanel();

    const cueBtn = target.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="Cue during playback"]',
    ) as HTMLButtonElement;
    cueBtn.click();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Theme A',
      timestampMs: 34_200,
      bpmOverride: 112,
      countInBeats: 4,
      cueDuringPlayback: false,
    });
  });

  it('requests checkpoint deletion when clicking Delete checkpoint inside the editor', () => {
    const { onDeleteCheckpoint } = mountPanel();

    target.querySelector<HTMLButtonElement>('.delete-cp-btn')?.click();
    expect(onDeleteCheckpoint).toHaveBeenCalledWith('cp2');
  });

  it('numbers checkpoints dynamically by list position while preserving custom names verbatim', () => {
    mountPanel({
      checkpoints: [
        makeCheckpoint('cp-early', 'Checkpoint', 5_000, { sort_order: 1 }),
        makeCheckpoint('cp-mid', 'Checkpoint', 15_000, { sort_order: 2 }),
        makeCheckpoint('cp-custom', 'Checkpoint 2', 40_000, { sort_order: 0 }),
      ],
      activeCheckpointId: 'cp-early',
    });

    const rows = Array.from(
      target.querySelectorAll<HTMLElement>('.checkpoint-row-btn'),
    ).map((row) => ({
      badge: row.querySelector('.checkpoint-badge')?.textContent?.trim(),
      name: row.querySelector('.checkpoint-name')?.textContent?.trim(),
    }));

    expect(rows).toEqual([
      { badge: '1', name: 'Checkpoint' },
      { badge: '2', name: 'Checkpoint' },
      { badge: '3', name: 'Checkpoint 2' },
    ]);
  });

  it('trims surrounding whitespace when committing an edited checkpoint name', () => {
    const { onUpdateCheckpoint } = mountPanel();

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.focus();
    input.value = '  Chorus Drop  ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Chorus Drop',
      timestampMs: 34_200,
      bpmOverride: 112,
      countInBeats: 4,
      cueDuringPlayback: true,
    });
  });

  it('selects the entire default Checkpoint name on initial focus and preserves selection across the opening mouse click', () => {
    mountPanel({
      checkpoints: [makeCheckpoint('cp-default', 'Checkpoint', 10_000)],
      activeCheckpointId: 'cp-default',
    });

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        buttons: 1,
        detail: 1,
      }),
    );
    input.focus();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('Checkpoint'.length);

    const firstMouseUp = new MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      detail: 1,
    });
    input.dispatchEvent(firstMouseUp);
    expect(firstMouseUp.defaultPrevented).toBe(true);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('Checkpoint'.length);

    // Subsequent click while already focused is left untouched for caret placement.
    input.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        buttons: 1,
        detail: 1,
      }),
    );
    const secondMouseUp = new MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0,
      detail: 1,
    });
    input.dispatchEvent(secondMouseUp);
    expect(secondMouseUp.defaultPrevented).toBe(false);
  });

  it('leaves the default Checkpoint mouseup unprevented on non-primary pointer clicks', () => {
    mountPanel({
      checkpoints: [makeCheckpoint('cp-default', 'Checkpoint', 10_000)],
      activeCheckpointId: 'cp-default',
    });

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    input.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 2,
        pointerId: 1,
        buttons: 2,
        detail: 1,
      }),
    );
    const rightMouseUp = new MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 2,
      detail: 1,
    });
    input.dispatchEvent(rightMouseUp);

    expect(rightMouseUp.defaultPrevented).toBe(false);
  });

  it('does not select all text when focusing a custom checkpoint name including Checkpoint 2', () => {
    mountPanel({
      checkpoints: [makeCheckpoint('cp-custom', 'Checkpoint 2', 10_000)],
      activeCheckpointId: 'cp-custom',
    });

    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Checkpoint name"]',
    ) as HTMLInputElement;
    const selectSpy = vi.spyOn(input, 'select');
    input.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        buttons: 1,
        detail: 1,
      }),
    );
    input.focus();

    const mouseUp = new MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      detail: 1,
    });
    input.dispatchEvent(mouseUp);

    expect(selectSpy).not.toHaveBeenCalled();
    expect(mouseUp.defaultPrevented).toBe(false);
  });

  it('renders the beat grid toggle with a sentence-case label reflecting its state', () => {
    mountPanel({ beatGridVisible: false });

    const label = Array.from(
      target.querySelectorAll<HTMLSpanElement>('.beat-grid-label'),
    ).find((el) => el.textContent?.trim() === 'Show beat grid on waveform');
    expect(label).toBeDefined();

    const offSwitch = target.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="Show beat grid on waveform"]',
    ) as HTMLButtonElement;
    expect(offSwitch).not.toBeNull();
    expect(offSwitch.getAttribute('aria-checked')).toBe('false');
    expect(offSwitch.textContent).toContain('Off');

    unmount(mounted!);
    mounted = null;
    mountPanel({ beatGridVisible: true });

    const onSwitch = target.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="Show beat grid on waveform"]',
    ) as HTMLButtonElement;
    expect(onSwitch.getAttribute('aria-checked')).toBe('true');
    expect(onSwitch.textContent).toContain('On');
  });

  it('requests beat grid visibility changes independently of cue during playback', () => {
    const onToggleBeatGrid = vi.fn();
    const { onUpdateCheckpoint } = mountPanel({
      beatGridVisible: false,
      onToggleBeatGrid,
    });

    const beatGridSwitch = target.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="Show beat grid on waveform"]',
    ) as HTMLButtonElement;
    beatGridSwitch.click();
    flushSync();

    expect(onToggleBeatGrid).toHaveBeenCalledTimes(1);
    expect(onToggleBeatGrid).toHaveBeenCalledWith(true);
    expect(onUpdateCheckpoint).not.toHaveBeenCalled();

    // Positive control: the per-checkpoint cue switch still routes through
    // onUpdateCheckpoint, so the silence above is genuine independence.
    const cueSwitch = target.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="Cue during playback"]',
    ) as HTMLButtonElement;
    cueSwitch.click();
    flushSync();
    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
    expect(onToggleBeatGrid).toHaveBeenCalledTimes(1);
  });

  it('sets loop bounds from the expanded checkpoint to the next checkpoint', () => {
    const { onLoopSection } = mountPanel({ activeCheckpointId: 'cp2' });

    const btn = target.querySelector<HTMLButtonElement>('.loop-section-btn')!;
    expect(btn.disabled).toBe(false);
    btn.click();
    flushSync();

    expect(onLoopSection).toHaveBeenCalledTimes(1);
    expect(onLoopSection).toHaveBeenCalledWith(34_200, 108_500);
  });

  it('sets loop bounds to the track end when the expanded checkpoint is last', () => {
    const { onLoopSection } = mountPanel({ activeCheckpointId: 'cp3' });

    const btn = target.querySelector<HTMLButtonElement>('.loop-section-btn')!;
    expect(btn.disabled).toBe(false);
    btn.click();
    flushSync();

    expect(onLoopSection).toHaveBeenCalledWith(108_500, 200_000);
  });

  it('disables Loop section when the span to the next checkpoint is under 500ms', () => {
    const { onLoopSection } = mountPanel({
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0, { sort_order: 0 }),
        makeCheckpoint('cp2', 'Theme A', 300, { sort_order: 1 }),
      ],
      activeCheckpointId: 'cp1',
    });

    const btn = target.querySelector<HTMLButtonElement>('.loop-section-btn')!;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe('Section is shorter than the minimum loop span');
    btn.click();
    flushSync();
    expect(onLoopSection).not.toHaveBeenCalled();
  });

  it('disables Loop section with an offline tooltip when onLoopSection is unavailable', () => {
    mountPanel({ activeCheckpointId: 'cp2', onLoopSection: undefined });

    const btn = target.querySelector<HTMLButtonElement>('.loop-section-btn')!;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe('Audio unavailable while offline');
  });
});
