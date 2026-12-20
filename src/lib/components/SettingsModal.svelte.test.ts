import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixerSettings } from '../api';
import SettingsModal from './SettingsModal.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
      onDefaultVolumeChange: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onRefreshOutputDevices: vi.fn(),
      onSelectMidiPort: vi.fn(),
      onDisconnectMidiPort: vi.fn(),
      onRefreshMidiPorts: vi.fn(),
      onChordWindowChange: vi.fn(),
      onSelectTheme: vi.fn(),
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
        midiPorts: ['Roland FP-60X (USB)', 'KeyLab 61'],
        midiConnectedPort: 'Roland FP-60X (USB)',
        midiPreferredPort: 'Roland FP-60X (USB)',
        chordWindowMs: 80,
        defaultTrackVolume: 0.82,
        defaultCueVolume: 0.65,
        theme: 'dark',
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

  it('when the browser natively requests dismissal, closes the dialog and returns focus to the trigger', () => {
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

  it('when open is requested while the dialog is already open, closing it still returns focus to the original trigger', () => {
    trigger.focus();
    const { instance, callbacks } = mountModal();
    instance.open();
    flushSync();

    // A second open request while already open (e.g., a double activation of
    // the settings gear) must be a no-op: the focus-return target captured by
    // the first open must survive untouched.
    instance.open();
    flushSync();

    expect(dialog().hasAttribute('open')).toBe(true);

    dialog().querySelector<HTMLButtonElement>('.modal-close-btn')!.click();
    flushSync();

    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it('when the close control is clicked again after the dialog has closed, does not notify a second time', () => {
    trigger.focus();
    const { instance, callbacks } = mountModal();
    instance.open();
    flushSync();

    const closeBtn =
      dialog().querySelector<HTMLButtonElement>('.modal-close-btn')!;
    closeBtn.click();
    flushSync();
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);

    // A late second close request (double activation, a stray dismissal
    // event) must be a no-op: no second notification, and focus stays where
    // the first close put it.
    closeBtn.click();
    flushSync();

    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(dialog().hasAttribute('open')).toBe(false);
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

  it('shows the current audio settings and persisted default volumes when the dialog is opened', () => {
    const { instance } = mountModal({
      mixer: { ...baseMixer, cue_muted: true },
      clickSound: 'Soft',
    });
    instance.open();
    flushSync();

    const audioSection = target.querySelector<HTMLElement>(
      '[data-section="audio"]',
    )!;
    const pills = [
      ...audioSection.querySelectorAll<HTMLButtonElement>('.segment-btn'),
    ];
    const pressed = pills.filter(
      (pill) => pill.getAttribute('aria-pressed') === 'true',
    );
    expect(pressed.length).toBe(1);
    expect(pressed[0].textContent?.trim()).toBe('Soft');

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

    expect(
      target.querySelector('.status-dot')?.classList.contains('is-connected'),
    ).toBe(true);

    // The default-volume sliders live in the Practice defaults section and
    // render the persisted defaults, not the live mixer values.
    const practiceSection = target.querySelector<HTMLElement>(
      '[data-section="practice"]',
    )!;
    const pcts = [...practiceSection.querySelectorAll<HTMLElement>('.pct')].map(
      (pct) => pct.textContent?.trim(),
    );
    expect(pcts).toEqual(['82%', '65%']);

    const muteButtons = [
      ...practiceSection.querySelectorAll<HTMLButtonElement>('.mute-btn'),
    ];
    expect(muteButtons[0].getAttribute('aria-pressed')).toBe('false');
    expect(muteButtons[1].getAttribute('aria-pressed')).toBe('true');

    // The audio section no longer carries the volume sliders (positive
    // control above: the same ids render inside the practice section).
    expect(
      practiceSection.querySelector('#settings-track-volume'),
    ).not.toBeNull();
    expect(
      practiceSection.querySelector('#settings-cue-volume'),
    ).not.toBeNull();
    expect(audioSection.querySelector('#settings-track-volume')).toBeNull();
    expect(audioSection.querySelector('#settings-cue-volume')).toBeNull();
  });

  it('preserves a second default track volume edit even if the first save resolves before the second', async () => {
    const saves: Array<ReturnType<typeof deferred<void>>> = [];
    const onDefaultVolumeChange = vi.fn<
      (
        patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
      ) => Promise<void>
    >(() => {
      const gate = deferred<void>();
      saves.push(gate);
      return gate.promise;
    });
    const { instance } = mountModal({ onDefaultVolumeChange });
    instance.open();
    flushSync();

    const slider = target.querySelector<HTMLInputElement>(
      '#settings-track-volume',
    )!;

    slider.value = '0.5';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(onDefaultVolumeChange).toHaveBeenCalledTimes(1);
    expect(onDefaultVolumeChange).toHaveBeenCalledWith({ track_volume: 0.5 });
    expect(slider.getAttribute('aria-valuetext')).toBe('50%');

    // A second drag while the first save is still in flight.
    slider.value = '0.9';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(onDefaultVolumeChange).toHaveBeenCalledTimes(2);
    expect(slider.getAttribute('aria-valuetext')).toBe('90%');

    // The earlier save resolves first; the newer edit must not snap back to
    // the persisted default value.
    saves[0].resolve();
    await saves[0].promise;
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('90%');

    // Positive control: once the newer save itself resolves, the slider
    // falls back to the default volume prop.
    saves[1].resolve();
    await saves[1].promise;
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('82%');
  });

  it('preserves a second default cue volume edit even if the first save resolves before the second', async () => {
    const saves: Array<ReturnType<typeof deferred<void>>> = [];
    const onDefaultVolumeChange = vi.fn<
      (
        patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
      ) => Promise<void>
    >(() => {
      const gate = deferred<void>();
      saves.push(gate);
      return gate.promise;
    });
    const { instance } = mountModal({ onDefaultVolumeChange });
    instance.open();
    flushSync();

    const slider = target.querySelector<HTMLInputElement>(
      '#settings-cue-volume',
    )!;

    slider.value = '0.3';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(onDefaultVolumeChange).toHaveBeenCalledTimes(1);
    expect(onDefaultVolumeChange).toHaveBeenCalledWith({ cue_volume: 0.3 });
    expect(slider.getAttribute('aria-valuetext')).toBe('30%');

    // A second drag while the first save is still in flight.
    slider.value = '0.7';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(onDefaultVolumeChange).toHaveBeenCalledTimes(2);
    expect(slider.getAttribute('aria-valuetext')).toBe('70%');

    // The earlier save resolves first; the newer edit must not snap back to
    // the persisted default value.
    saves[0].resolve();
    await saves[0].promise;
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('70%');

    // Positive control: once the newer save itself resolves, the slider
    // falls back to the default volume prop.
    saves[1].resolve();
    await saves[1].promise;
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('65%');
  });
});
