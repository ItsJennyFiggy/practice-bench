import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixerSettings } from '../api';
import VolumeOutputPopover from './VolumeOutputPopover.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('VolumeOutputPopover', () => {
  let target: HTMLElement;
  let triggerBtn: HTMLButtonElement;
  let outsideEl: HTMLButtonElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let originalInnerWidth: PropertyDescriptor | undefined;
  let originalInnerHeight: PropertyDescriptor | undefined;

  function setViewport(width: number, height: number): void {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: height,
    });
  }

  function mockTriggerRect(rect: Partial<DOMRect>): void {
    vi.spyOn(triggerBtn, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 28,
      bottom: 28,
      width: 28,
      height: 28,
      x: 0,
      y: 0,
      toJSON: () => ({}),
      ...rect,
    });
  }

  function mountPopover(
    props: Partial<ComponentProps<typeof VolumeOutputPopover>> = {},
  ) {
    const callbacks = {
      onUpdateMixer: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onClose: vi.fn(),
    };
    mounted = mount(VolumeOutputPopover, {
      target,
      props: {
        triggerEl: triggerBtn,
        mixer: {
          track_volume: 0.8,
          cue_volume: 0.5,
          track_muted: false,
          cue_muted: false,
        },
        clickSound: 'Woodblock',
        outputDevices: [
          { name: 'MacBook Pro Speakers', is_default: true },
          { name: 'Roland FP-60X (USB)', is_default: false },
        ],
        preferredDevice: null,
        activeOutput: null,
        ...callbacks,
        ...props,
      },
    });
    flushSync();
    return callbacks;
  }

  beforeEach(() => {
    originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      'innerHeight',
    );
    target = document.createElement('div');
    triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.textContent = 'Volume';
    outsideEl = document.createElement('button');
    outsideEl.type = 'button';
    outsideEl.textContent = 'Outside';
    document.body.appendChild(triggerBtn);
    document.body.appendChild(outsideEl);
    document.body.appendChild(target);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    triggerBtn.remove();
    outsideEl.remove();
    if (originalInnerWidth) {
      Object.defineProperty(window, 'innerWidth', originalInnerWidth);
    }
    if (originalInnerHeight) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeight);
    }
    vi.restoreAllMocks();
  });

  it('clamps popover position inside the viewport relative to the trigger button and updates on resize', () => {
    setViewport(320, 300);
    mockTriggerRect({
      left: 0,
      top: 100,
      right: 20,
      bottom: 128,
      width: 20,
      height: 28,
    });

    mountPopover();

    const popover = target.querySelector<HTMLElement>(
      '[aria-label="Volume and output popover"]',
    )!;
    const caret = target.querySelector<HTMLElement>('.popover-caret')!;
    // At 320px width with 264px popover width, maxRight = 320 - 264 - 8 = 48px.
    // At 300px height with 260px fallback height, maxTop = 300 - 260 - 8 = 32px.
    expect(popover.style.right).toBe('48px');
    expect(popover.style.top).toBe('32px');
    // Unclamped caretRight would be (320 - 10) - 48 - 5 = 257px; clamped to popoverWidth - 18 = 246px.
    expect(caret.style.right).toBe('246px');

    setViewport(1024, 768);
    mockTriggerRect({
      left: 900,
      top: 10,
      right: 928,
      bottom: 38,
      width: 28,
      height: 28,
    });
    window.dispatchEvent(new Event('resize'));
    flushSync();

    // desiredRight = 1024 - 928 - 8 = 88px; top = 38 + 8 = 46px.
    expect(popover.style.right).toBe('88px');
    expect(popover.style.top).toBe('46px');
    // triggerCenterFromRight = 1024 - 914 = 110; caretRight = 110 - 88 - 5 = 17px.
    expect(caret.style.right).toBe('17px');
  });

  it('lists duplicate audio output device names only once', () => {
    mountPopover({
      outputDevices: [
        { name: 'Roland FP-60X (USB)', is_default: true },
        { name: 'Roland FP-60X (USB)', is_default: false },
        { name: 'MacBook Pro Speakers', is_default: false },
      ],
    });

    const select = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Audio output device"]',
    )!;
    const rolandOptions = Array.from(select.options).filter(
      (option) => option.value === 'Roland FP-60X (USB)',
    );
    expect(rolandOptions).toHaveLength(1);
    expect(select.options).toHaveLength(3);
  });

  it('when Escape is pressed, requests closing and restores focus to the trigger even if closing clears the trigger ref', () => {
    const props = $state({
      triggerEl: triggerBtn as HTMLButtonElement | null,
      mixer: {
        track_volume: 0.8,
        cue_volume: 0.5,
        track_muted: false,
        cue_muted: false,
      },
      clickSound: 'Woodblock' as const,
      outputDevices: [
        { name: 'MacBook Pro Speakers', is_default: true },
        { name: 'Roland FP-60X (USB)', is_default: false },
      ],
      preferredDevice: null,
      activeOutput: null,
      onUpdateMixer: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onClose: vi.fn(() => {
        props.triggerEl = null;
      }),
    });
    mounted = mount(VolumeOutputPopover, { target, props });
    flushSync();

    outsideEl.focus();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('when unmounted, ignores Escape, outside clicks, and window resizes', async () => {
    const { onClose } = mountPopover();

    // Positive control: before unmount, pressing outside requests closing.
    outsideEl.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 1,
        buttons: 1,
        detail: 1,
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    // Positive control: Escape closes and returns focus to the trigger button.
    outsideEl.focus();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(triggerBtn);

    onClose.mockClear();
    const rectSpy = vi.spyOn(triggerBtn, 'getBoundingClientRect');
    rectSpy.mockClear();
    window.dispatchEvent(new Event('resize'));
    expect(rectSpy).toHaveBeenCalledTimes(1);

    rectSpy.mockClear();
    outsideEl.focus();

    unmount(mounted!);
    mounted = null;

    outsideEl.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 2,
        buttons: 1,
        detail: 1,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    window.dispatchEvent(new Event('resize'));

    await vi.waitFor(() => {
      expect(onClose).not.toHaveBeenCalled();
      expect(rectSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(outsideEl);
    });
  });

  it('ignores pressing inside the trigger button even though pressing outside closes the popover', async () => {
    const { onClose } = mountPopover();

    triggerBtn.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 1,
        buttons: 1,
        detail: 1,
      }),
    );
    await vi.waitFor(() => {
      expect(onClose).not.toHaveBeenCalled();
    });

    // Positive control: clicking outside does trigger close.
    outsideEl.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 2,
        buttons: 1,
        detail: 1,
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disables Reset to defaults when live volumes already match persisted defaults even if a channel is muted', () => {
    mountPopover({
      mixer: {
        track_volume: 0.75,
        cue_volume: 0.4,
        track_muted: true,
        cue_muted: false,
      },
      defaultTrackVolume: 0.75,
      defaultCueVolume: 0.4,
    });

    const resetBtn = target.querySelector<HTMLButtonElement>(
      '.reset-defaults-btn',
    )!;
    expect(resetBtn.textContent?.trim()).toBe('Reset to defaults');
    expect(resetBtn.disabled).toBe(true);
  });

  it('when Reset to defaults is clicked, requests restoring live volumes to the persisted defaults without changing mute state', () => {
    const { onUpdateMixer } = mountPopover({
      mixer: {
        track_volume: 0.25,
        cue_volume: 0.15,
        track_muted: true,
        cue_muted: true,
      },
      defaultTrackVolume: 0.85,
      defaultCueVolume: 0.6,
    });

    const resetBtn = target.querySelector<HTMLButtonElement>(
      '.reset-defaults-btn',
    )!;
    expect(resetBtn.disabled).toBe(false);

    resetBtn.click();
    flushSync();

    expect(onUpdateMixer).toHaveBeenCalledTimes(1);
    expect(onUpdateMixer).toHaveBeenCalledWith({
      track_volume: 0.85,
      cue_volume: 0.6,
    });
    const patch = onUpdateMixer.mock.calls[0][0];
    expect(patch).not.toHaveProperty('track_muted');
    expect(patch).not.toHaveProperty('cue_muted');
  });

  it('disables Reset to defaults while Practice defaults are still loading', () => {
    const props = $state({
      triggerEl: triggerBtn as HTMLButtonElement | null,
      mixer: {
        track_volume: 0.25,
        cue_volume: 0.15,
        track_muted: false,
        cue_muted: false,
      },
      defaultTrackVolume: 0.85,
      defaultCueVolume: 0.6,
      loadingDefaults: true,
      clickSound: 'Woodblock' as const,
      outputDevices: [
        { name: 'MacBook Pro Speakers', is_default: true },
        { name: 'Roland FP-60X (USB)', is_default: false },
      ],
      preferredDevice: null,
      activeOutput: null,
      onUpdateMixer: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onClose: vi.fn(),
    });
    mounted = mount(VolumeOutputPopover, { target, props });
    flushSync();

    const resetBtn = target.querySelector<HTMLButtonElement>(
      '.reset-defaults-btn',
    )!;
    expect(resetBtn.disabled).toBe(true);

    // Positive control: once defaults finish loading, Reset to defaults enables.
    props.loadingDefaults = false;
    flushSync();
    expect(resetBtn.disabled).toBe(false);
  });

  it('keeps a track volume edit made while Reset to defaults is still saving', async () => {
    const saves: Array<ReturnType<typeof deferred<void>>> = [];
    const onUpdateMixer = vi.fn<
      (patch: Partial<MixerSettings>) => Promise<void>
    >(() => {
      const gate = deferred<void>();
      saves.push(gate);
      return gate.promise;
    });
    mountPopover({
      mixer: {
        track_volume: 0.25,
        cue_volume: 0.15,
        track_muted: false,
        cue_muted: false,
      },
      defaultTrackVolume: 0.85,
      defaultCueVolume: 0.6,
      onUpdateMixer,
    });

    const resetBtn = target.querySelector<HTMLButtonElement>(
      '.reset-defaults-btn',
    )!;
    const trackSlider = target.querySelector<HTMLInputElement>(
      '#track-volume-slider',
    )!;

    resetBtn.click();
    flushSync();
    expect(trackSlider.getAttribute('aria-valuetext')).toBe('85%');

    // User drags the track slider while the reset save is still pending.
    trackSlider.value = '0.4';
    trackSlider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(trackSlider.getAttribute('aria-valuetext')).toBe('40%');

    // Reset settles first; the newer slider edit must remain displayed.
    saves[0].resolve();
    await saves[0].promise;
    flushSync();
    expect(trackSlider.getAttribute('aria-valuetext')).toBe('40%');

    // Positive control: once the newer slider save settles, it falls back to prop.
    saves[1].resolve();
    await saves[1].promise;
    flushSync();
    expect(trackSlider.getAttribute('aria-valuetext')).toBe('25%');
  });

  it('shows the reset volumes even if an earlier slider save resolves after Reset to defaults is clicked', async () => {
    const saves: Array<ReturnType<typeof deferred<void>>> = [];
    const onUpdateMixer = vi.fn<
      (patch: Partial<MixerSettings>) => Promise<void>
    >(() => {
      const gate = deferred<void>();
      saves.push(gate);
      return gate.promise;
    });
    mountPopover({
      mixer: {
        track_volume: 0.25,
        cue_volume: 0.15,
        track_muted: false,
        cue_muted: false,
      },
      defaultTrackVolume: 0.85,
      defaultCueVolume: 0.6,
      onUpdateMixer,
    });

    const resetBtn = target.querySelector<HTMLButtonElement>(
      '.reset-defaults-btn',
    )!;
    const cueSlider = target.querySelector<HTMLInputElement>(
      '#metronome-volume-slider',
    )!;

    // Start a cue slider save, then click Reset to defaults before it settles.
    cueSlider.value = '0.3';
    cueSlider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(cueSlider.getAttribute('aria-valuetext')).toBe('30%');

    resetBtn.click();
    flushSync();
    expect(cueSlider.getAttribute('aria-valuetext')).toBe('60%');

    // Earlier slider save resolves first; reset value must stay displayed.
    saves[0].resolve();
    await saves[0].promise;
    flushSync();
    expect(cueSlider.getAttribute('aria-valuetext')).toBe('60%');

    // Positive control: once the reset save settles, it falls back to prop.
    saves[1].resolve();
    await saves[1].promise;
    flushSync();
    expect(cueSlider.getAttribute('aria-valuetext')).toBe('15%');
  });
});
