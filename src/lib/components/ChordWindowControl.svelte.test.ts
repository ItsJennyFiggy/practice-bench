import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChordWindowControl from './ChordWindowControl.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ChordWindowControl', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountControl(
    props: Partial<ComponentProps<typeof ChordWindowControl>> = {},
  ) {
    const callbacks = {
      onChange: vi.fn(),
    };
    const instance = mount(ChordWindowControl, {
      target,
      props: {
        value: 80,
        ...callbacks,
        ...props,
      },
    });
    mounted = instance;
    flushSync();
    return { instance, callbacks };
  }

  function scrubber(): HTMLElement {
    return target.querySelector<HTMLElement>('[role="spinbutton"]')!;
  }

  function stepButton(label: string): HTMLButtonElement {
    return target.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`,
    )!;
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
    vi.restoreAllMocks();
  });

  it('shows the current chord window', () => {
    mountControl();

    expect(scrubber().textContent?.trim()).toBe('80 ms');
    expect(scrubber().getAttribute('aria-valuenow')).toBe('80');
  });

  it.each([
    { from: 80, label: 'Increase chord window', shift: false, expected: 90 },
    { from: 80, label: 'Decrease chord window', shift: false, expected: 70 },
    { from: 80, label: 'Increase chord window', shift: true, expected: 81 },
    { from: 495, label: 'Increase chord window', shift: false, expected: 500 },
    { from: 5, label: 'Decrease chord window', shift: false, expected: 0 },
    { from: 500, label: 'Increase chord window', shift: false, expected: null },
    { from: 0, label: 'Decrease chord window', shift: false, expected: null },
  ])(
    'when the step control is clicked, requests the chord window stepped and clamped to the allowed range (%#)',
    ({ from, label, shift, expected }) => {
      const { callbacks } = mountControl({ value: from });

      stepButton(label).dispatchEvent(
        new MouseEvent('click', { bubbles: true, shiftKey: shift }),
      );
      flushSync();

      if (expected === null) {
        expect(callbacks.onChange).not.toHaveBeenCalled();
        expect(scrubber().textContent?.trim()).toBe(`${from} ms`);
      } else {
        expect(callbacks.onChange).toHaveBeenCalledTimes(1);
        expect(callbacks.onChange).toHaveBeenCalledWith(expected);
      }
    },
  );

  it('when the chord window scrubber steps with the keyboard, requests the stepped window', () => {
    const { callbacks } = mountControl();

    scrubber().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    flushSync();

    expect(callbacks.onChange).toHaveBeenCalledTimes(1);
    expect(callbacks.onChange).toHaveBeenCalledWith(90);
  });

  it('preserves a second chord window edit even if the first save resolves before the second', async () => {
    const saves: Array<ReturnType<typeof deferred<void>>> = [];
    const onChange = vi.fn<(windowMs: number) => Promise<void>>(() => {
      const gate = deferred<void>();
      saves.push(gate);
      return gate.promise;
    });
    mountControl({ onChange });

    const increase = stepButton('Increase chord window');
    increase.click();
    flushSync();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenNthCalledWith(1, 90);
    expect(scrubber().textContent?.trim()).toBe('90 ms');

    // A second step while the first save is still in flight.
    increase.click();
    flushSync();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenNthCalledWith(2, 100);
    expect(scrubber().textContent?.trim()).toBe('100 ms');

    // The earlier save resolves first; the newer edit must not snap back to
    // the persisted window.
    saves[0].resolve();
    await saves[0].promise;
    flushSync();
    expect(scrubber().textContent?.trim()).toBe('100 ms');

    // Positive control: once the newer save itself resolves, the scrubber
    // falls back to the current window prop.
    saves[1].resolve();
    await saves[1].promise;
    flushSync();
    expect(scrubber().textContent?.trim()).toBe('80 ms');
  });
});
