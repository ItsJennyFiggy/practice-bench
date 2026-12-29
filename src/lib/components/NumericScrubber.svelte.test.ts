import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NumericScrubber from './NumericScrubber.svelte';

function dispatchPointer(
  target: EventTarget,
  type: string,
  coords: {
    clientX?: number;
    clientY?: number;
    shiftKey?: boolean;
    detail?: number;
  } = {},
) {
  const EventCtor =
    typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  target.dispatchEvent(
    new EventCtor(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      detail: coords.detail ?? 1,
      clientX: coords.clientX ?? 0,
      clientY: coords.clientY ?? 0,
      shiftKey: coords.shiftKey ?? false,
    }),
  );
}

describe('NumericScrubber', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountScrubber(
    props: Partial<ComponentProps<typeof NumericScrubber>> = {},
  ) {
    const onCommit = vi.fn();
    mounted = mount(NumericScrubber, {
      target,
      props: {
        label: 'Track BPM',
        value: 100,
        min: 20,
        max: 300,
        step: 1,
        pixelsPerStep: 4,
        onCommit,
        ...props,
      },
    });
    flushSync();
    return { onCommit };
  }

  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
  });

  it('increases or decreases the value when dragging horizontally or vertically across the scrubber', () => {
    const { onCommit } = mountScrubber();
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { clientX: 50, clientY: 50 });
    dispatchPointer(window, 'pointermove', { clientX: 66, clientY: 50 });
    dispatchPointer(window, 'pointermove', { clientX: 66, clientY: 42 });
    dispatchPointer(window, 'pointermove', { clientX: 54, clientY: 50 });
    dispatchPointer(window, 'pointerup', { clientX: 54, clientY: 50 });

    expect(onCommit).toHaveBeenNthCalledWith(1, 104);
    expect(onCommit).toHaveBeenNthCalledWith(2, 106);
    expect(onCommit).toHaveBeenNthCalledWith(3, 101);
  });

  it('when a drag-scrub ends on the scrubber, the trailing click does not open text editing', async () => {
    const { onCommit } = mountScrubber();
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { clientX: 50, clientY: 50 });
    dispatchPointer(window, 'pointermove', { clientX: 70, clientY: 50 });
    dispatchPointer(window, 'pointerup', { clientX: 70, clientY: 50 });
    // Real browsers dispatch the trailing click in a later task, after
    // microtasks have run; emulate that ordering so a microtask-based guard
    // reset cannot hide the hazard.
    await Promise.resolve();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();

    // Positive control: the drag itself committed, so the absence below is
    // not vacuous.
    expect(onCommit).toHaveBeenCalledWith(105);
    expect(target.querySelector('input')).toBeNull();
    expect(target.querySelector('[role="spinbutton"]')).not.toBeNull();

    // Positive control: a plain press-and-click afterwards still opens the
    // editor.
    dispatchPointer(button, 'pointerdown', { clientX: 10, clientY: 10 });
    dispatchPointer(window, 'pointerup', { clientX: 10, clientY: 10 });
    await Promise.resolve();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    expect(target.querySelector('input')).not.toBeNull();
  });

  it('uses smaller steps across a wider drag threshold when holding Shift mid-drag', () => {
    const { onCommit } = mountScrubber({
      label: 'Playback speed',
      min: 50,
      max: 150,
      step: 5,
      fineStep: 1,
    });
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { clientX: 20, clientY: 10 });
    dispatchPointer(window, 'pointermove', { clientX: 24, clientY: 10 });
    dispatchPointer(window, 'pointermove', {
      clientX: 40,
      clientY: 10,
      shiftKey: true,
    });
    dispatchPointer(window, 'pointerup', { clientX: 40, clientY: 10 });

    expect(onCommit).toHaveBeenNthCalledWith(1, 105);
    expect(onCommit).toHaveBeenNthCalledWith(2, 106);
  });

  it('steps by coarse, Shift fine, Home, and End bounds when pressing navigation keys', () => {
    const { onCommit } = mountScrubber({
      min: 50,
      max: 150,
      step: 5,
      fineStep: 1,
    });
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    for (const init of [
      { key: 'ArrowUp', bubbles: true },
      { key: 'ArrowDown', shiftKey: true, bubbles: true },
      { key: 'Home', bubbles: true },
      { key: 'End', bubbles: true },
    ]) {
      button.dispatchEvent(new KeyboardEvent('keydown', init));
    }

    expect(onCommit).toHaveBeenNthCalledWith(1, 105);
    expect(onCommit).toHaveBeenNthCalledWith(2, 99);
    expect(onCommit).toHaveBeenNthCalledWith(3, 50);
    expect(onCommit).toHaveBeenNthCalledWith(4, 150);
  });

  it('when clicking the scrubber and pressing Enter, saves a valid number and restores button focus', async () => {
    const { onCommit } = mountScrubber();
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { clientX: 10, clientY: 10 });
    dispatchPointer(window, 'pointerup', { clientX: 10, clientY: 10 });
    flushSync();

    const input = target.querySelector<HTMLInputElement>('input')!;
    input.value = '128';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    flushSync();
    await Promise.resolve();

    expect(onCommit).toHaveBeenCalledWith(128);
    expect(target.querySelector('input')).toBeNull();
    expect(document.activeElement?.getAttribute('role')).toBe('spinbutton');
  });

  it('when pressing Enter during IME text composition or keyCode 229, keeps inline editing open without saving', () => {
    const { onCommit } = mountScrubber();
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { clientX: 10, clientY: 10 });
    dispatchPointer(window, 'pointerup', { clientX: 10, clientY: 10 });
    flushSync();

    const input = target.querySelector<HTMLInputElement>('input')!;
    input.value = '144';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
      }),
    );
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 229,
        bubbles: true,
      }),
    );
    flushSync();

    expect(onCommit).not.toHaveBeenCalled();
    expect(target.querySelector('input')).not.toBeNull();
  });

  it('discards typed edits without saving even if blur fires after pressing Escape', () => {
    const { onCommit } = mountScrubber();
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { clientX: 10, clientY: 10 });
    dispatchPointer(window, 'pointerup', { clientX: 10, clientY: 10 });
    flushSync();

    const input = target.querySelector<HTMLInputElement>('input')!;
    input.value = '220';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    input.dispatchEvent(new FocusEvent('blur'));
    flushSync();

    expect(onCommit).not.toHaveBeenCalled();
    expect(target.querySelector('input')).toBeNull();
  });

  it('when submitting non-numeric text, keeps the previous value without saving and closes inline editing', () => {
    const { onCommit } = mountScrubber();
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { clientX: 10, clientY: 10 });
    dispatchPointer(window, 'pointerup', { clientX: 10, clientY: 10 });
    flushSync();

    const input = target.querySelector<HTMLInputElement>('input')!;
    input.value = 'not-a-number';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    flushSync();

    expect(onCommit).not.toHaveBeenCalled();
    expect(target.querySelector('input')).toBeNull();
  });

  it('when single-clicking a scrubber with a default value, waits for the double-click window before opening text editing', () => {
    vi.useFakeTimers();
    mountScrubber({
      value: 85,
      defaultValue: 100,
      min: 50,
      max: 150,
    });
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { detail: 1 });
    dispatchPointer(window, 'pointerup', { detail: 1 });
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    flushSync();

    // Pointer click must not unmount the button before a second click arrives.
    expect(target.querySelector('input')).toBeNull();
    expect(target.querySelector('[role="spinbutton"]')).not.toBeNull();

    vi.advanceTimersByTime(179);
    flushSync();
    expect(target.querySelector('input')).toBeNull();

    vi.advanceTimersByTime(1);
    flushSync();
    expect(target.querySelector('input')).not.toBeNull();
  });

  it('when double-clicking a scrubber with a default value, resets to the default value without opening text editing', () => {
    vi.useFakeTimers();
    const { onCommit } = mountScrubber({
      value: 85,
      defaultValue: 100,
      min: 50,
      max: 150,
    });
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { detail: 1 });
    dispatchPointer(window, 'pointerup', { detail: 1 });
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    flushSync();
    expect(target.querySelector('input')).toBeNull();

    dispatchPointer(button, 'pointerdown', { detail: 2 });
    dispatchPointer(window, 'pointerup', { detail: 2 });
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    button.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, detail: 2 }),
    );
    vi.advanceTimersByTime(250);
    flushSync();

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(100);
    expect(target.querySelector('input')).toBeNull();
  });

  it('when holding the second click of a double-click past 180 ms, cancels the pending edit timer and still resets on dblclick', () => {
    vi.useFakeTimers();
    const { onCommit } = mountScrubber({
      value: 85,
      defaultValue: 100,
      min: 50,
      max: 150,
    });
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { detail: 1 });
    dispatchPointer(window, 'pointerup', { detail: 1 });
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    flushSync();

    // Press the second click and hold longer than the 180 ms single-click window.
    dispatchPointer(button, 'pointerdown', { detail: 2 });
    vi.advanceTimersByTime(250);
    flushSync();
    expect(target.querySelector('input')).toBeNull();
    expect(target.querySelector('[role="spinbutton"]')).not.toBeNull();

    dispatchPointer(window, 'pointerup', { detail: 2 });
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    button.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, detail: 2 }),
    );
    flushSync();

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(100);
    expect(target.querySelector('input')).toBeNull();
  });

  it('when activating a scrubber with a default value via keyboard Enter or detail-0 click, opens text editing immediately', () => {
    vi.useFakeTimers();
    mountScrubber({
      value: 85,
      defaultValue: 100,
      min: 50,
      max: 150,
    });

    const firstButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;
    firstButton.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    flushSync();
    expect(target.querySelector('input')).not.toBeNull();

    unmount(mounted!);
    mounted = null;
    mountScrubber({
      value: 85,
      defaultValue: 100,
      min: 50,
      max: 150,
    });

    const secondButton = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;
    // Start a pointer click window first so we also prove detail-0 opens
    // immediately instead of waiting for the pending double-click timer.
    dispatchPointer(secondButton, 'pointerdown', { detail: 1 });
    dispatchPointer(window, 'pointerup', { detail: 1 });
    secondButton.dispatchEvent(
      new MouseEvent('click', { bubbles: true, detail: 0 }),
    );
    flushSync();
    expect(target.querySelector('input')).not.toBeNull();
  });

  it('when single-clicking a scrubber without a default value, opens text editing immediately and ignores the trailing pointer click', () => {
    const { onCommit } = mountScrubber({ defaultValue: undefined });
    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;

    dispatchPointer(button, 'pointerdown', { detail: 1 });
    dispatchPointer(window, 'pointerup', { detail: 1 });
    flushSync();

    const input = target.querySelector<HTMLInputElement>('input')!;
    expect(input).not.toBeNull();
    input.value = '142';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    // A trailing pointer click after editing opens must not reopen or reset the draft.
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    flushSync();

    expect(target.querySelector<HTMLInputElement>('input')?.value).toBe('142');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('aborts active dragging without saving further edits when disabled becomes true', () => {
    const onCommit = vi.fn();
    let disabled = $state(false);
    mounted = mount(NumericScrubber, {
      target,
      props: {
        label: 'Track BPM',
        value: 100,
        min: 20,
        max: 300,
        get disabled() {
          return disabled;
        },
        onCommit,
      },
    });
    flushSync();

    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;
    dispatchPointer(button, 'pointerdown', { clientX: 50, clientY: 10 });
    dispatchPointer(window, 'pointermove', { clientX: 58, clientY: 10 });
    expect(onCommit).toHaveBeenCalledTimes(1);

    disabled = true;
    flushSync();
    dispatchPointer(window, 'pointermove', { clientX: 90, clientY: 10 });
    dispatchPointer(window, 'pointerup', { clientX: 90, clientY: 10 });

    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('seeds the text input with the editable format while showing the display format at rest', () => {
    const onCommit = vi.fn();
    mounted = mount(NumericScrubber, {
      target,
      props: {
        label: 'Count-in',
        value: 0,
        min: 0,
        max: 64,
        formatValue: (v) => (v === 0 ? 'Off' : `${v} beats`),
        formatEditValue: (v) => String(v),
        onCommit,
      },
    });
    flushSync();

    const button = target.querySelector<HTMLButtonElement>(
      '[role="spinbutton"]',
    )!;
    expect(button.textContent?.trim()).toBe('Off');

    dispatchPointer(button, 'pointerdown', { clientX: 10, clientY: 10 });
    dispatchPointer(window, 'pointerup', { clientX: 10, clientY: 10 });
    flushSync();

    const input = target.querySelector<HTMLInputElement>('input')!;
    expect(input.value).toBe('0');
  });
});
