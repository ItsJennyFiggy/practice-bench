import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MidiControllerSection from './MidiControllerSection.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('MidiControllerSection', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountSection(
    props: Partial<ComponentProps<typeof MidiControllerSection>> = {},
  ) {
    const callbacks = {
      onSelectPort: vi.fn(),
      onDisconnectPort: vi.fn(),
      onRefreshPorts: vi.fn(),
      onChordWindowChange: vi.fn(),
    };
    const instance = mount(MidiControllerSection, {
      target,
      props: {
        ports: ['Roland FP-60X (USB)', 'KeyLab 61'],
        connectedPort: 'Roland FP-60X (USB)',
        preferredPort: 'Roland FP-60X (USB)',
        chordWindowMs: 80,
        ...callbacks,
        ...props,
      },
    });
    mounted = instance;
    flushSync();
    return { instance, callbacks };
  }

  function portSelect(): HTMLSelectElement {
    return target.querySelector<HTMLSelectElement>(
      '#settings-midi-port-select',
    )!;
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

  it('shows the connected port, its options, and the current chord window', () => {
    mountSection();

    expect(portSelect().value).toBe('Roland FP-60X (USB)');
    expect(
      [...portSelect().options].map((option) => option.textContent?.trim()),
    ).toEqual([
      'Auto (Roland FP-60X (USB))',
      'Roland FP-60X (USB)',
      'KeyLab 61',
    ]);
    expect(
      target.querySelector('.status-dot')?.classList.contains('is-connected'),
    ).toBe(true);

    const connectionRow = [
      ...target.querySelectorAll<HTMLElement>('.row'),
    ].find((row) => row.textContent?.includes('Connection'))!;
    expect(connectionRow.textContent).toContain('Roland FP-60X (USB)');
    expect(
      connectionRow.querySelector<HTMLButtonElement>('.disconnect-btn'),
    ).not.toBeNull();

    expect(scrubber().textContent?.trim()).toBe('80 ms');
    expect(scrubber().getAttribute('aria-valuenow')).toBe('80');
  });

  it('shows the disconnected state without a disconnect control, keeping a missing preferred port selectable', () => {
    mountSection({
      connectedPort: null,
      preferredPort: 'Unplugged Deck',
      ports: ['KeyLab 61'],
    });

    expect(portSelect().value).toBe('Unplugged Deck');
    expect(
      [...portSelect().options].map((option) => option.textContent?.trim()),
    ).toEqual([
      'Auto / Disconnected',
      'Unplugged Deck (Disconnected)',
      'KeyLab 61',
    ]);
    expect(
      target.querySelector('.status-dot')?.classList.contains('is-connected'),
    ).toBe(false);

    const connectionRow = [
      ...target.querySelectorAll<HTMLElement>('.row'),
    ].find((row) => row.textContent?.includes('Connection'))!;
    expect(connectionRow.textContent).toContain('Disconnected');
    expect(
      connectionRow.querySelector<HTMLButtonElement>('.disconnect-btn'),
    ).toBeNull();
  });

  it('when the port selection changes, requests the chosen port, and requests a cleared preference when Auto is chosen', () => {
    const { callbacks } = mountSection();

    portSelect().value = 'KeyLab 61';
    portSelect().dispatchEvent(new Event('change', { bubbles: true }));
    expect(callbacks.onSelectPort).toHaveBeenCalledWith('KeyLab 61');

    portSelect().value = '';
    portSelect().dispatchEvent(new Event('change', { bubbles: true }));
    expect(callbacks.onSelectPort).toHaveBeenCalledWith(null);
    expect(callbacks.onSelectPort).toHaveBeenCalledTimes(2);
  });

  it('when the disconnect control is clicked, requests disconnection', () => {
    const { callbacks } = mountSection();

    target.querySelector<HTMLButtonElement>('.disconnect-btn')!.click();

    expect(callbacks.onDisconnectPort).toHaveBeenCalledTimes(1);
  });

  it('when the refresh control is clicked, requests a port re-scan', () => {
    const { callbacks } = mountSection();

    stepButton('Refresh MIDI ports').click();

    expect(callbacks.onRefreshPorts).toHaveBeenCalledTimes(1);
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
      const { callbacks } = mountSection({ chordWindowMs: from });

      stepButton(label).dispatchEvent(
        new MouseEvent('click', { bubbles: true, shiftKey: shift }),
      );
      flushSync();

      if (expected === null) {
        expect(callbacks.onChordWindowChange).not.toHaveBeenCalled();
        expect(scrubber().textContent?.trim()).toBe(`${from} ms`);
      } else {
        expect(callbacks.onChordWindowChange).toHaveBeenCalledTimes(1);
        expect(callbacks.onChordWindowChange).toHaveBeenCalledWith(expected);
      }
    },
  );

  it('when the chord window scrubber steps with the keyboard, requests the stepped window', () => {
    const { callbacks } = mountSection();

    scrubber().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    flushSync();

    expect(callbacks.onChordWindowChange).toHaveBeenCalledTimes(1);
    expect(callbacks.onChordWindowChange).toHaveBeenCalledWith(90);
  });

  it('preserves a second chord window edit even if the first save resolves before the second', async () => {
    const saves: Array<ReturnType<typeof deferred<void>>> = [];
    const onChordWindowChange = vi.fn<(windowMs: number) => Promise<void>>(
      () => {
        const gate = deferred<void>();
        saves.push(gate);
        return gate.promise;
      },
    );
    mountSection({ onChordWindowChange });

    const increase = stepButton('Increase chord window');
    increase.click();
    flushSync();
    expect(onChordWindowChange).toHaveBeenCalledTimes(1);
    expect(onChordWindowChange).toHaveBeenNthCalledWith(1, 90);
    expect(scrubber().textContent?.trim()).toBe('90 ms');

    // A second step while the first save is still in flight.
    increase.click();
    flushSync();
    expect(onChordWindowChange).toHaveBeenCalledTimes(2);
    expect(onChordWindowChange).toHaveBeenNthCalledWith(2, 100);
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
