import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixerSettings } from '../api';
import SettingsModal from './SettingsModal.svelte';

describe('SettingsModal', () => {
  let target: HTMLElement;
  let trigger: HTMLButtonElement;
  let mounted: ReturnType<typeof mount> | null = null;

  const baseMixer: MixerSettings = {
    track_volume: 0.82,
    cue_volume: 0.65,
    track_muted: false,
    cue_muted: false,
  };

  function mountModal(
    props: Partial<ComponentProps<typeof SettingsModal>> = {},
  ) {
    const callbacks = {
      onUpdateMixer: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onRefreshOutputDevices: vi.fn(),
      onClose: vi.fn(),
    };
    const instance = mount(SettingsModal, {
      target,
      props: {
        mixer: baseMixer,
        clickSound: 'Woodblock',
        outputDevices: [
          { name: 'Roland FP-60X (USB)', is_default: true },
          { name: 'MacBook Pro Speakers', is_default: false },
        ],
        preferredDevice: 'Roland FP-60X (USB)',
        activeOutput: {
          device_name: 'Roland FP-60X (USB)',
          sample_rate: 48_000,
          channels: 2,
        },
        ...callbacks,
        ...props,
      },
    });
    mounted = instance;
    flushSync();
    return { instance, callbacks };
  }

  function dialog(): HTMLDialogElement {
    return target.querySelector<HTMLDialogElement>('dialog.settings-modal')!;
  }

  function categoryButton(label: string): HTMLButtonElement {
    return [
      ...target.querySelectorAll<HTMLButtonElement>('.category-btn'),
    ].find((button) => button.textContent?.trim() === label)!;
  }

  beforeEach(() => {
    target = document.createElement('div');
    document.body.appendChild(target);
    trigger = document.createElement('button');
    document.body.appendChild(trigger);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    trigger.remove();
    vi.restoreAllMocks();
  });

  it('moves focus into the dialog when opened', () => {
    trigger.focus();
    const { instance } = mountModal();

    instance.open();
    flushSync();

    expect(dialog().hasAttribute('open')).toBe(true);
    const closeBtn =
      dialog().querySelector<HTMLButtonElement>('.modal-close-btn')!;
    expect(document.activeElement).toBe(closeBtn);
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it('when the close control is clicked, closes the dialog and returns focus to the trigger', () => {
    trigger.focus();
    const { instance, callbacks } = mountModal();
    instance.open();
    flushSync();

    dialog().querySelector<HTMLButtonElement>('.modal-close-btn')!.click();
    flushSync();

    expect(dialog().hasAttribute('open')).toBe(false);
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it('when Escape is pressed inside the dialog, closes it and returns focus to the trigger', () => {
    trigger.focus();
    const { instance } = mountModal();
    instance.open();
    flushSync();

    const closeBtn =
      dialog().querySelector<HTMLButtonElement>('.modal-close-btn')!;
    const notPrevented = closeBtn.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    // preventDefault must run so the native cancel never double-fires.
    expect(notPrevented).toBe(false);
    expect(dialog().hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('when a cancel request arrives, closes the dialog', () => {
    trigger.focus();
    const { instance, callbacks } = mountModal();
    instance.open();
    flushSync();

    dialog().dispatchEvent(new Event('cancel', { cancelable: true }));
    flushSync();

    expect(dialog().hasAttribute('open')).toBe(false);
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it('when a category is selected, scrolls the stacked pane to its anchor and keeps every section rendered', () => {
    let scrolledEl: Element | null = null;
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      scrolledEl = this;
    });
    const { instance } = mountModal();
    instance.open();
    flushSync();

    const pane = target.querySelector<HTMLElement>('.detail-pane')!;
    const midiButton = categoryButton('MIDI controller');
    midiButton.click();
    flushSync();

    expect(scrolledEl).toBe(pane.querySelector('[data-section="midi"]'));
    expect(midiButton.getAttribute('aria-current')).toBe('page');
    expect(
      categoryButton('Audio & output').getAttribute('aria-current'),
    ).toBeNull();

    // Stacked pane preserved: every section stays rendered, nothing hides.
    const sections = pane.querySelectorAll<HTMLElement>(
      'section[data-section]',
    );
    expect(sections.length).toBe(5);
    for (const section of sections) {
      expect(section.hasAttribute('hidden')).toBe(false);
    }
    expect(pane.querySelector('#settings-output-select')).not.toBeNull();
  });

  it('renders the current audio settings from props', () => {
    const { instance } = mountModal({
      mixer: { ...baseMixer, cue_muted: true },
      clickSound: 'Soft',
    });
    instance.open();
    flushSync();

    const pills = [
      ...target.querySelectorAll<HTMLButtonElement>('.segment-btn'),
    ];
    const pressed = pills.filter(
      (pill) => pill.getAttribute('aria-pressed') === 'true',
    );
    expect(pressed.length).toBe(1);
    expect(pressed[0].textContent?.trim()).toBe('Soft');

    const pcts = [...target.querySelectorAll<HTMLElement>('.pct')].map((pct) =>
      pct.textContent?.trim(),
    );
    expect(pcts).toEqual(['82%', '65%']);

    expect(target.querySelector('.row-value')?.textContent?.trim()).toBe(
      '48,000 Hz',
    );

    const select = target.querySelector<HTMLSelectElement>(
      '#settings-output-select',
    )!;
    expect(select.value).toBe('Roland FP-60X (USB)');
    const optionLabels = [...select.options].map((option) =>
      option.textContent?.trim(),
    );
    expect(optionLabels).toEqual([
      'System default',
      'Roland FP-60X (USB) (Default)',
      'MacBook Pro Speakers',
    ]);

    const muteButtons = [
      ...target.querySelectorAll<HTMLButtonElement>('.mute-btn'),
    ];
    expect(muteButtons[0].getAttribute('aria-pressed')).toBe('false');
    expect(muteButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(
      target.querySelector('.output-dot')?.classList.contains('is-connected'),
    ).toBe(true);
  });
});
