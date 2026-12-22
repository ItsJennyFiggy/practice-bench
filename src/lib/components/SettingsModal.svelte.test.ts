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

  /**
   * happy-dom has no layout engine, so scroll-spy tests stub the pane's
   * scroll metrics and every section's bounding rect explicitly.
   */
  function stubPaneLayout(options: {
    scrollTop: number;
    clientHeight: number;
    scrollHeight: number;
    sectionTops: Record<string, number>;
  }): HTMLElement {
    const pane = target.querySelector<HTMLElement>('.detail-pane')!;
    for (const [key, value] of Object.entries({
      scrollTop: options.scrollTop,
      clientHeight: options.clientHeight,
      scrollHeight: options.scrollHeight,
    })) {
      Object.defineProperty(pane, key, { value, configurable: true });
    }
    vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue({
      top: 0,
    } as unknown as DOMRect);
    for (const section of pane.querySelectorAll<HTMLElement>(
      '[data-section]',
    )) {
      const top = options.sectionTops[section.dataset.section ?? ''];
      vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({
        top,
      } as unknown as DOMRect);
    }
    return pane;
  }

  // Pane geometry measured at 1280×800 (?preview=settings, real Chrome):
  // 474px client vs 597px content (123px overflow). Section content tops:
  // audio 0, midi 152.58, practice 331.94, appearance 428.33,
  // library 502.72.
  const MEASURED_CLIENT_HEIGHT = 474;
  const MEASURED_SCROLL_HEIGHT = 597;
  const MEASURED_CONTENT_TOPS: Record<string, number> = {
    audio: 0,
    midi: 152.58,
    practice: 331.94,
    appearance: 428.33,
    library: 502.72,
  };

  function measuredLayout(scrollTop: number) {
    return {
      scrollTop,
      clientHeight: MEASURED_CLIENT_HEIGHT,
      scrollHeight: MEASURED_SCROLL_HEIGHT,
      sectionTops: Object.fromEntries(
        Object.entries(MEASURED_CONTENT_TOPS).map(([id, top]) => [
          id,
          top - scrollTop,
        ]),
      ),
    };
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

  it('when the detail pane is scrolled manually, moves the rail highlight through every populated section', () => {
    const { instance } = mountModal();
    instance.open();
    flushSync();

    // Scroll positions against the measured 1280×800 geometry (123px
    // overflow), each landing the sweeping trigger line inside a different
    // section. Every populated section must be reachable by wheel-scroll,
    // not only by rail click.
    const cases: Array<[number, string]> = [
      [0, 'Audio & output'],
      [37, 'MIDI controller'],
      [74, 'Practice defaults'],
      [92, 'Appearance'],
      [111, 'Library & backups'],
      [123, 'Library & backups'],
    ];
    for (const [scrollTop, expectedLabel] of cases) {
      const pane = stubPaneLayout(measuredLayout(scrollTop));
      pane.dispatchEvent(new Event('scroll'));
      flushSync();

      expect(categoryButton(expectedLabel).getAttribute('aria-current')).toBe(
        'page',
      );
      for (const button of target.querySelectorAll('.category-btn')) {
        if (button.textContent?.trim() !== expectedLabel) {
          expect(button.getAttribute('aria-current')).toBeNull();
        }
      }
    }
  });

  it('when a rail category is clicked, keeps the clicked highlight even when the pane scroll event follows', () => {
    const { instance } = mountModal();
    instance.open();
    flushSync();

    categoryButton('Practice defaults').click();
    flushSync();
    expect(
      categoryButton('Practice defaults').getAttribute('aria-current'),
    ).toBe('page');

    // The click's programmatic scroll clamps at the pane bottom (short
    // overflow), where the position-derived section is Library; the
    // suppression window must keep the clicked highlight.
    const pane = stubPaneLayout(measuredLayout(123));
    pane.dispatchEvent(new Event('scroll'));
    flushSync();

    expect(
      categoryButton('Practice defaults').getAttribute('aria-current'),
    ).toBe('page');
    expect(
      categoryButton('Library & backups').getAttribute('aria-current'),
    ).toBeNull();
  });

  it('when the user scrolls after a rail click, the highlight follows the scroll position again', () => {
    const { instance } = mountModal();
    instance.open();
    flushSync();

    categoryButton('Practice defaults').click();
    flushSync();

    // A wheel interaction inside the pane re-enables the scroll-spy
    // handler immediately, ahead of the scroll it causes.
    const pane = stubPaneLayout(measuredLayout(0));
    pane.dispatchEvent(new Event('wheel', { bubbles: true }));
    pane.dispatchEvent(new Event('scroll'));
    flushSync();

    expect(categoryButton('Audio & output').getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      categoryButton('Practice defaults').getAttribute('aria-current'),
    ).toBeNull();
  });

  it('when the pane is scrolled by keyboard after a rail click, the highlight follows the scroll position once the fallback window elapses', () => {
    vi.useFakeTimers();
    try {
      const { instance } = mountModal();
      instance.open();
      flushSync();

      categoryButton('Practice defaults').click();
      flushSync();

      // Keyboard-driven scrolls fire no wheel or pointer events, so the
      // scroll-spy stays suppressed until the 250ms fallback timer lifts it.
      const pane = stubPaneLayout(measuredLayout(0));
      pane.dispatchEvent(new Event('scroll'));
      flushSync();
      expect(
        categoryButton('Practice defaults').getAttribute('aria-current'),
      ).toBe('page');

      vi.advanceTimersByTime(250);
      pane.dispatchEvent(new Event('scroll'));
      flushSync();

      expect(
        categoryButton('Audio & output').getAttribute('aria-current'),
      ).toBe('page');
      expect(
        categoryButton('Practice defaults').getAttribute('aria-current'),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('when the pane has no scrollable range, keeps the current highlight on scroll events', () => {
    vi.useFakeTimers();
    try {
      const { instance } = mountModal();
      instance.open();
      flushSync();

      categoryButton('MIDI controller').click();
      flushSync();
      // Let the click's suppression window expire so the scroll handler is
      // live again, then fire a scroll event against a pane whose content
      // fits entirely (no position-derived highlight exists).
      vi.advanceTimersByTime(300);
      const pane = stubPaneLayout({
        scrollTop: 0,
        clientHeight: MEASURED_CLIENT_HEIGHT,
        scrollHeight: MEASURED_CLIENT_HEIGHT,
        sectionTops: MEASURED_CONTENT_TOPS,
      });
      pane.dispatchEvent(new Event('scroll'));
      flushSync();

      expect(
        categoryButton('MIDI controller').getAttribute('aria-current'),
      ).toBe('page');
      expect(
        categoryButton('Audio & output').getAttribute('aria-current'),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('when the library category is selected, scrolls the pane to the library section and shows its backup controls', () => {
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
    categoryButton('Library & backups').click();
    flushSync();

    expect(scrolledEl).toBe(pane.querySelector('[data-section="library"]'));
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
});
