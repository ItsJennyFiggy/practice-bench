import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MidiControllerSection from './MidiControllerSection.svelte';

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

  it('shows the connected port, its options, and the connection status', () => {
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

  it('renders the extracted chord window control with the current window', () => {
    mountSection({ chordWindowMs: 150 });

    const scrubber = target.querySelector<HTMLElement>('[role="spinbutton"]')!;
    expect(scrubber.textContent?.trim()).toBe('150 ms');
    expect(scrubber.getAttribute('aria-valuenow')).toBe('150');
  });
});
