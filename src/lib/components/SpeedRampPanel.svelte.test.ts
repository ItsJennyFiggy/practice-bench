import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpeedRampConfig, SpeedRampSnapshot } from '../api';
import { buildSpeedRampSnapshot } from '../loop-contract';
import SpeedRampPanel from './SpeedRampPanel.svelte';

function makeSnapshot(
  configOverrides: Partial<SpeedRampConfig> = {},
  options: Parameters<typeof buildSpeedRampSnapshot>[1] = {},
): SpeedRampSnapshot {
  const config: SpeedRampConfig = {
    start_ratio: 0.7,
    target_ratio: 0.95,
    step_ratio: 0.05,
    repeats_per_step: 1,
    bump_mode: 'count_in',
    completion_mode: 'hold_tempo',
    ...configOverrides,
  };
  return buildSpeedRampSnapshot(config, {
    enabled: true,
    currentStepIndex: 1,
    repeatsCompletedInStep: 0,
    completed: false,
    ...options,
  });
}

describe('SpeedRampPanel', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  function mountPanel(
    snapshot: SpeedRampSnapshot = makeSnapshot(),
    overrides: {
      disabled?: boolean;
      isPlaying?: boolean;
      onUpdateConfig?: (config: SpeedRampConfig) => void;
      onClose?: () => void;
    } = {},
  ) {
    const onUpdateConfig = overrides.onUpdateConfig ?? vi.fn();
    const onClose = overrides.onClose ?? vi.fn();
    mounted = mount(SpeedRampPanel, {
      target,
      props: {
        snapshot,
        disabled: overrides.disabled ?? false,
        isPlaying: overrides.isPlaying ?? false,
        onUpdateConfig,
        onClose,
      },
    });
    flushSync();
    return { onUpdateConfig, onClose };
  }

  function editScrubber(label: string, value: string): void {
    const btn = target.querySelector<HTMLButtonElement>(
      `button[role="spinbutton"][aria-label="${label}"]`,
    )!;
    btn.click();
    flushSync();
    const input = target.querySelector<HTMLInputElement>(
      `input[aria-label="${label}"]`,
    )!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();
  }

  it('renders all six configuration fields, segmented progressbar, and pass readout', () => {
    mountPanel();

    expect(
      target.querySelector(
        'button[role="spinbutton"][aria-label="Start tempo"]',
      )?.textContent,
    ).toBe('70%');
    expect(
      target.querySelector('button[role="spinbutton"][aria-label="End tempo"]')
        ?.textContent,
    ).toBe('95%');
    expect(
      target.querySelector('button[role="spinbutton"][aria-label="Step size"]')
        ?.textContent,
    ).toBe('+5%');
    expect(
      target.querySelector(
        'button[role="spinbutton"][aria-label="Repeats per step"]',
      )?.textContent,
    ).toBe('1x');
    expect(
      target.querySelector<HTMLSelectElement>('select[aria-label="On bump"]')
        ?.value,
    ).toBe('count_in');
    expect(
      target.querySelector<HTMLSelectElement>('select[aria-label="Completion"]')
        ?.value,
    ).toBe('hold_tempo');

    const progress = target.querySelector('[role="progressbar"]')!;
    expect(progress.getAttribute('aria-valuenow')).toBe('2');
    expect(progress.getAttribute('aria-valuemin')).toBe('0');
    expect(progress.getAttribute('aria-valuemax')).toBe('6');
    expect(progress.querySelectorAll('.ramp-segment')).toHaveLength(6);
    expect(progress.querySelectorAll('.ramp-segment.is-filled')).toHaveLength(
      2,
    );
    expect(target.querySelector('.ramp-readout')?.textContent?.trim()).toBe(
      'Pass 2 of 6 · 75% → 80%',
    );
  });

  it('clamps Start below End and End above Start alongside contract bounds', () => {
    const { onUpdateConfig } = mountPanel(
      makeSnapshot({ start_ratio: 0.7, target_ratio: 0.9 }),
    );

    editScrubber('Start tempo', '120');
    expect(onUpdateConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ start_ratio: 0.89, target_ratio: 0.9 }),
    );

    editScrubber('End tempo', '40');
    expect(onUpdateConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ start_ratio: 0.7, target_ratio: 0.71 }),
    );

    editScrubber('Step size', '80');
    expect(onUpdateConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ step_ratio: 0.5 }),
    );

    editScrubber('Repeats per step', '25');
    expect(onUpdateConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ repeats_per_step: 20 }),
    );
  });

  it('emits bump mode, completion mode, and close actions cleanly', () => {
    const { onUpdateConfig, onClose } = mountPanel();

    const bumpSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="On bump"]',
    )!;
    bumpSelect.value = 'gap';
    bumpSelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(onUpdateConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ bump_mode: 'gap' }),
    );

    const completionSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Completion"]',
    )!;
    completionSelect.value = 'restart_cycle';
    completionSelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(onUpdateConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ completion_mode: 'restart_cycle' }),
    );

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Turn off Speed Ramp"]',
      )!
      .click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the completed state with a full progressbar and target tempo readout', () => {
    mountPanel(
      makeSnapshot(
        { start_ratio: 0.7, target_ratio: 0.95, step_ratio: 0.05 },
        { enabled: true, currentStepIndex: 5, completed: true },
      ),
    );

    const progress = target.querySelector('[role="progressbar"]')!;
    expect(progress.getAttribute('aria-valuenow')).toBe('6');
    expect(progress.querySelectorAll('.ramp-segment.is-filled')).toHaveLength(
      6,
    );
    expect(target.querySelector('.ramp-readout')?.textContent?.trim()).toBe(
      'Pass 6 of 6 · Complete (95%)',
    );
  });

  it('renders a continuous progress bar when total passes exceed discrete segment capacity', () => {
    mountPanel(
      makeSnapshot(
        {
          start_ratio: 0.5,
          target_ratio: 1.0,
          step_ratio: 0.05,
          repeats_per_step: 2,
        },
        { enabled: true, currentStepIndex: 2, repeatsCompletedInStep: 1 },
      ),
    );

    const progress = target.querySelector('[role="progressbar"]')!;
    expect(progress.querySelectorAll('.ramp-segment')).toHaveLength(0);
    expect(progress.querySelector('.ramp-bar-fill')).not.toBeNull();
    expect(progress.getAttribute('aria-valuenow')).toBe('6');
    expect(progress.getAttribute('aria-valuemax')).toBe('22');
  });

  it('locks configuration inputs during playback with a pause note while keeping Turn off enabled', async () => {
    const { onUpdateConfig, onClose } = mountPanel(makeSnapshot(), {
      isPlaying: true,
    });

    const spinbuttons = target.querySelectorAll<HTMLButtonElement>(
      'button[role="spinbutton"]',
    );
    expect(spinbuttons).toHaveLength(4);
    for (const btn of spinbuttons) {
      expect(btn.disabled).toBe(true);
    }
    const bumpSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="On bump"]',
    )!;
    const completionSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Completion"]',
    )!;
    expect(bumpSelect.disabled).toBe(true);
    expect(completionSelect.disabled).toBe(true);
    expect(target.querySelector('.ramp-grid')?.getAttribute('title')).toBe(
      'Pause to edit ramp settings',
    );
    expect(target.querySelector('.ramp-lock-note')?.textContent?.trim()).toBe(
      'Pause to edit ramp settings',
    );

    bumpSelect.value = 'gap';
    bumpSelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    await vi.waitFor(() => {
      expect(onUpdateConfig).not.toHaveBeenCalled();
    });

    const closeBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Turn off Speed Ramp"]',
    )!;
    expect(closeBtn.disabled).toBe(false);
    closeBtn.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
