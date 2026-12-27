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

  function mountModal(
    props: Partial<ComponentProps<typeof SettingsModal>> = {},
  ) {
    const callbacks = {
      onDefaultVolumeChange: vi.fn(),
      onWaveformWheelModeChange: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onRefreshOutputDevices: vi.fn(),
      onSelectMidiPort: vi.fn(),
      onDisconnectMidiPort: vi.fn(),
      onRefreshMidiPorts: vi.fn(),
      onChordWindowChange: vi.fn(),
      onSelectTheme: vi.fn(),
      onExportLibrary: vi.fn<() => Promise<string | null>>(),
      onImportLibrary:
        vi.fn<() => Promise<import('../api').LibraryImportSummary | null>>(),
      onClose: vi.fn(),
    };
    callbacks.onExportLibrary.mockResolvedValue(null);
    callbacks.onImportLibrary.mockResolvedValue(null);
    const instance = mount(SettingsModal, {
      target,
      props: {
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

  it('moves focus to the dialog container instead of the close button when opened', () => {
    trigger.focus();
    const { instance } = mountModal();

    instance.open();
    flushSync();

    expect(dialog().hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(dialog());
    const closeBtn =
      dialog().querySelector<HTMLButtonElement>('.modal-close-btn')!;
    expect(document.activeElement).not.toBe(closeBtn);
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

    const notPrevented = dialog().dispatchEvent(
      new Event('cancel', { cancelable: true }),
    );
    flushSync();

    // preventDefault must run so the native dismissal never double-fires.
    expect(notPrevented).toBe(false);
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

  it('when a category is selected, renders only that category section and updates the active rail item', () => {
    const { instance } = mountModal();
    instance.open();
    flushSync();

    const pane = target.querySelector<HTMLElement>('.detail-pane')!;
    expect(pane.querySelectorAll('section[data-section]').length).toBe(1);
    expect(pane.querySelector('[data-section="audio"]')).not.toBeNull();
    expect(categoryButton('Audio & output').getAttribute('aria-current')).toBe(
      'page',
    );

    const cases: Array<[string, string]> = [
      ['MIDI controller', 'midi'],
      ['Practice defaults', 'practice'],
      ['Appearance', 'appearance'],
      ['Library & backups', 'library'],
      ['Audio & output', 'audio'],
    ];

    for (const [label, sectionId] of cases) {
      const button = categoryButton(label);
      button.click();
      flushSync();

      const sections = pane.querySelectorAll<HTMLElement>(
        'section[data-section]',
      );
      expect(sections.length).toBe(1);
      expect(sections[0].dataset.section).toBe(sectionId);
      expect(button.getAttribute('aria-current')).toBe('page');
      for (const other of target.querySelectorAll('.category-btn')) {
        if (other !== button) {
          expect(other.getAttribute('aria-current')).toBeNull();
        }
      }
    }
  });

  it('when the library category is selected, shows its backup controls', () => {
    const { instance } = mountModal();
    instance.open();
    flushSync();

    const pane = target.querySelector<HTMLElement>('.detail-pane')!;
    categoryButton('Library & backups').click();
    flushSync();

    expect(
      categoryButton('Library & backups').getAttribute('aria-current'),
    ).toBe('page');
    const librarySection = pane.querySelector<HTMLElement>(
      '[data-section="library"]',
    )!;
    expect(librarySection.textContent).toContain('Library Data');
    const labels = [
      ...librarySection.querySelectorAll<HTMLButtonElement>('button'),
    ].map((button) => button.textContent?.trim());
    expect(labels).toContain('Export library JSON…');
    expect(labels).toContain('Import…');
  });

  it('shows the current audio settings and persisted default volumes in their respective categories', () => {
    const { instance } = mountModal({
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
    expect(audioSection.querySelector('#settings-track-volume')).toBeNull();
    expect(audioSection.querySelector('#settings-cue-volume')).toBeNull();

    // The default-volume sliders live in the Practice defaults category and
    // render only persisted startup defaults with no live mute controls.
    categoryButton('Practice defaults').click();
    flushSync();

    const practiceSection = target.querySelector<HTMLElement>(
      '[data-section="practice"]',
    )!;
    expect(practiceSection.textContent).toContain(
      'Applied automatically when Practice Bench launches.',
    );
    expect(practiceSection.textContent).toContain('Default track volume');
    expect(practiceSection.textContent).toContain('Default metronome & cues');
    const pcts = [...practiceSection.querySelectorAll<HTMLElement>('.pct')].map(
      (pct) => pct.textContent?.trim(),
    );
    expect(pcts).toEqual(['82%', '65%']);
    expect(practiceSection.querySelectorAll('.mute-btn')).toHaveLength(0);
    expect(
      practiceSection.querySelector('#settings-track-volume'),
    ).not.toBeNull();
    expect(
      practiceSection.querySelector('#settings-cue-volume'),
    ).not.toBeNull();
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
    categoryButton('Practice defaults').click();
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
    categoryButton('Practice defaults').click();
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

  it('closes when clicking the backdrop, but stays open if a drag starts inside and releases on the backdrop', () => {
    const { instance, callbacks } = mountModal();
    instance.open();
    flushSync();

    const modal = dialog();
    const header = modal.querySelector<HTMLElement>('.modal-header')!;

    // Drag starting inside and releasing on the backdrop must keep Settings open.
    header.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 1,
        buttons: 1,
      }),
    );
    modal.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    flushSync();
    expect(modal.hasAttribute('open')).toBe(true);
    expect(callbacks.onClose).not.toHaveBeenCalled();

    // Positive control: pressing and clicking directly on the backdrop closes Settings.
    modal.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 1,
        buttons: 1,
      }),
    );
    modal.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    flushSync();
    expect(modal.hasAttribute('open')).toBe(false);
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('marks only loading setting rows as busy while keeping all controls interactive', () => {
    const { instance, callbacks } = mountModal({
      settingsLoading: {
        chordWindowMs: true,
        preferredPort: false,
        defaultTrackVolume: true,
        defaultCueVolume: false,
        waveformBeatGridVisible: false,
        waveformWheelMode: true,
      },
    });
    instance.open();
    flushSync();

    // No modal-wide aria-busy flag.
    expect(dialog().getAttribute('aria-busy')).toBeNull();

    categoryButton('MIDI controller').click();
    flushSync();
    const portRow = target
      .querySelector('#settings-midi-port-select')!
      .closest('.row')!;
    const chordRow = target.querySelector('.chord-window-row')!;
    expect(portRow.getAttribute('aria-busy')).toBeNull();
    expect(chordRow.getAttribute('aria-busy')).toBe('true');

    const increaseBtn = chordRow.querySelector<HTMLButtonElement>(
      'button[aria-label="Increase chord window"]',
    )!;
    expect(increaseBtn.disabled).toBe(false);
    increaseBtn.click();
    expect(callbacks.onChordWindowChange).toHaveBeenCalledWith(90);

    categoryButton('Practice defaults').click();
    flushSync();
    const trackRow = target
      .querySelector('#settings-track-volume')!
      .closest('.row-line')!;
    const cueRow = target
      .querySelector('#settings-cue-volume')!
      .closest('.row-line')!;
    expect(trackRow.getAttribute('aria-busy')).toBe('true');
    expect(cueRow.getAttribute('aria-busy')).toBeNull();

    const trackSlider = target.querySelector<HTMLInputElement>(
      '#settings-track-volume',
    )!;
    expect(trackSlider.disabled).toBe(false);
    trackSlider.value = '0.5';
    trackSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(callbacks.onDefaultVolumeChange).toHaveBeenCalledWith({
      track_volume: 0.5,
    });

    const wheelGroup = practiceSectionRow('Vertical scroll on waveform');
    expect(wheelGroup?.getAttribute('aria-busy')).toBe('true');
    const panBtn = target.querySelector<HTMLButtonElement>(
      '[aria-label="Vertical scroll on waveform"] button:last-child',
    )!;
    expect(panBtn.disabled).toBe(false);
    panBtn.click();
    expect(callbacks.onWaveformWheelModeChange).toHaveBeenCalledWith('pan');
  });

  function practiceSectionRow(label: string): Element | null {
    const labels = [...target.querySelectorAll('.row-label')];
    return (
      labels.find((el) => el.textContent?.trim() === label)?.closest('.row') ??
      null
    );
  }

  it('renders the waveform vertical scroll preference and requests mode changes when toggled', () => {
    const { instance, callbacks } = mountModal({ waveformWheelMode: 'zoom' });
    instance.open();
    flushSync();
    categoryButton('Practice defaults').click();
    flushSync();

    const group = target.querySelector<HTMLElement>(
      '[aria-label="Vertical scroll on waveform"]',
    )!;
    const [zoomBtn, panBtn] = [
      ...group.querySelectorAll<HTMLButtonElement>('button'),
    ];
    expect(zoomBtn.textContent?.trim()).toBe('Zoom timeline');
    expect(panBtn.textContent?.trim()).toBe('Pan timeline');
    expect(zoomBtn.getAttribute('aria-pressed')).toBe('true');
    expect(panBtn.getAttribute('aria-pressed')).toBe('false');

    panBtn.click();
    expect(callbacks.onWaveformWheelModeChange).toHaveBeenCalledWith('pan');
  });
});
