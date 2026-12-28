import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoopSettings } from '../api';
import LoopSettingsPopover from './LoopSettingsPopover.svelte';

const defaultSettings: LoopSettings = {
  repeat_mode: 'seamless',
  gap_ms: 1500,
  count_in_beats: 4,
};

describe('LoopSettingsPopover', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let triggerEl: HTMLButtonElement;

  function mountPopover(
    props: Partial<ComponentProps<typeof LoopSettingsPopover>> = {},
  ) {
    const onUpdateSettings = vi.fn();
    const onClearBounds = vi.fn();
    const onClose = vi.fn();
    mounted = mount(LoopSettingsPopover, {
      target,
      props: {
        triggerEl,
        settings: { ...defaultSettings },
        bounds: { start_ms: 34_200, end_ms: 52_600 },
        loopBpm: 112,
        onUpdateSettings,
        onClearBounds,
        onClose,
        ...props,
      },
    });
    flushSync();
    return { onUpdateSettings, onClearBounds, onClose };
  }

  function commitScrubber(label: string, rawValue: string): void {
    const button = target.querySelector<HTMLButtonElement>(
      `button[role="spinbutton"][aria-label="${label}"]`,
    )!;
    button.click();
    flushSync();
    const input = target.querySelector<HTMLInputElement>('input')!;
    input.value = rawValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    flushSync();
  }

  beforeEach(() => {
    target = document.createElement('div');
    document.body.appendChild(target);
    triggerEl = document.createElement('button');
    document.body.appendChild(triggerEl);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    triggerEl.remove();
    vi.restoreAllMocks();
  });

  it('switches the between-repeats mode and marks the selected segment pressed', () => {
    const { onUpdateSettings } = mountPopover();

    const buttons = [
      ...target.querySelectorAll<HTMLButtonElement>('.mode-btn'),
    ];
    const seamless = buttons.find((b) => b.textContent?.trim() === 'Seamless')!;
    const gap = buttons.find((b) => b.textContent?.trim() === 'Gap')!;
    const countIn = buttons.find((b) => b.textContent?.trim() === 'Count-In')!;

    expect(seamless.getAttribute('aria-pressed')).toBe('true');
    expect(gap.getAttribute('aria-pressed')).toBe('false');

    gap.click();
    flushSync();
    expect(onUpdateSettings).toHaveBeenCalledWith({
      ...defaultSettings,
      repeat_mode: 'gap',
    });

    countIn.click();
    flushSync();
    expect(onUpdateSettings).toHaveBeenCalledWith({
      ...defaultSettings,
      repeat_mode: 'count_in',
    });
  });

  it('shows the Gap ms field only in gap mode and clamps commits to 500–5000 ms', () => {
    const { onUpdateSettings } = mountPopover({
      settings: { ...defaultSettings, repeat_mode: 'gap' },
    });

    expect(
      target.querySelector('button[aria-label="Gap milliseconds"]'),
    ).not.toBeNull();
    expect(
      target.querySelector('button[aria-label="Count-in beats"]'),
    ).toBeNull();

    commitScrubber('Gap milliseconds', '100');
    expect(onUpdateSettings).toHaveBeenLastCalledWith({
      ...defaultSettings,
      repeat_mode: 'gap',
      gap_ms: 500,
    });

    commitScrubber('Gap milliseconds', '9000');
    expect(onUpdateSettings).toHaveBeenLastCalledWith({
      ...defaultSettings,
      repeat_mode: 'gap',
      gap_ms: 5000,
    });
  });

  it('shows the Beats field only in count-in mode and clamps commits to 1–16', () => {
    const { onUpdateSettings } = mountPopover({
      settings: { ...defaultSettings, repeat_mode: 'count_in' },
    });

    expect(
      target.querySelector('button[aria-label="Count-in beats"]'),
    ).not.toBeNull();
    expect(
      target.querySelector('button[aria-label="Gap milliseconds"]'),
    ).toBeNull();

    commitScrubber('Count-in beats', '0');
    expect(onUpdateSettings).toHaveBeenLastCalledWith({
      ...defaultSettings,
      repeat_mode: 'count_in',
      count_in_beats: 1,
    });

    commitScrubber('Count-in beats', '99');
    expect(onUpdateSettings).toHaveBeenLastCalledWith({
      ...defaultSettings,
      repeat_mode: 'count_in',
      count_in_beats: 16,
    });
  });

  it('requests clearing bounds from the footer button', () => {
    const { onClearBounds } = mountPopover();
    const clearBtn =
      target.querySelector<HTMLButtonElement>('.clear-bounds-btn')!;
    expect(clearBtn.disabled).toBe(false);
    clearBtn.click();
    flushSync();
    expect(onClearBounds).toHaveBeenCalledTimes(1);
  });

  it('disables the clear button when no bounds exist', () => {
    mountPopover({ bounds: null });
    const clearBtn =
      target.querySelector<HTMLButtonElement>('.clear-bounds-btn')!;
    expect(clearBtn.disabled).toBe(true);
    expect(target.querySelector('.loop-duration')?.textContent?.trim()).toBe(
      '—',
    );
  });

  it('closes on Escape and restores focus to the trigger', () => {
    const { onClose } = mountPopover();
    const modeBtn = target.querySelector<HTMLButtonElement>('.mode-btn')!;
    modeBtn.focus();
    expect(document.activeElement).toBe(modeBtn);
    expect(document.activeElement).not.toBe(triggerEl);

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    flushSync();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(triggerEl);
  });

  it('lets Escape cancel an inline scrubber edit before closing the popover', async () => {
    const { onClose, onUpdateSettings } = mountPopover({
      settings: { repeat_mode: 'gap', gap_ms: 1500, count_in_beats: 4 },
    });
    const scrubberBtn = target.querySelector<HTMLButtonElement>('.scrubber')!;
    scrubberBtn.focus();
    scrubberBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    const input = target.querySelector<HTMLInputElement>('.scrubber-input')!;
    expect(input).not.toBeNull();
    input.value = '2500';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    await vi.waitFor(() => {
      expect(onClose).not.toHaveBeenCalled();
      expect(onUpdateSettings).not.toHaveBeenCalled();
    });
    expect(target.querySelector('.scrubber-input')).toBeNull();
    expect(document.activeElement).toBe(
      target.querySelector<HTMLButtonElement>('.scrubber'),
    );

    // Second Escape closes the popover and restores focus to the trigger.
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    flushSync();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(triggerEl);
  });

  it('closes on an outside pointerdown but stays open for inside presses', () => {
    const { onClose } = mountPopover();
    const popoverEl = target.querySelector<HTMLElement>('.loop-popover')!;

    popoverEl.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        buttons: 1,
      }),
    );
    flushSync();
    expect(onClose).not.toHaveBeenCalled();

    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        buttons: 1,
      }),
    );
    flushSync();
    outside.remove();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the loop duration and the read-only loop BPM', () => {
    mountPopover({ loopBpm: 112 });

    expect(target.querySelector('.loop-duration')?.textContent?.trim()).toBe(
      '00:18.4',
    );
    expect(target.querySelector('.bpm-readout')?.textContent?.trim()).toBe(
      '112',
    );
  });
});
