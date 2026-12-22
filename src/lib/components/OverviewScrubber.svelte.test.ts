import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WaveformOverview } from '../api';
import OverviewScrubber from './OverviewScrubber.svelte';

const sampleWaveform: WaveformOverview = {
  duration_ms: 100_000,
  sample_rate: 48_000,
  channels: 2,
  peaks: [0.3, 0.7, 0.5, 0.9],
  rms: [0.15, 0.35, 0.25, 0.45],
};

function dispatchPointer(
  target: EventTarget,
  type: string,
  options: {
    clientX?: number;
    buttons?: number;
    pointerId?: number;
  } = {},
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: options.buttons ?? 0,
      pointerId: options.pointerId ?? 1,
      clientX: options.clientX ?? 0,
    }),
  );
}

describe('OverviewScrubber', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountScrubber(
    props: Partial<ComponentProps<typeof OverviewScrubber>> = {},
  ) {
    const onSeek = vi.fn();
    mounted = mount(OverviewScrubber, {
      target,
      props: {
        waveform: sampleWaveform,
        durationMs: 100_000,
        positionMs: 25_000,
        zoomStartMs: 0,
        zoomEndMs: 100_000,
        checkpoints: [],
        isOffline: false,
        theme: 'dark',
        onSeek,
        ...props,
      },
    });
    flushSync();
    const slider = target.querySelector<HTMLElement>(
      '.overview-scrubber',
    ) as HTMLElement;
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 44,
      width: 1000,
      height: 44,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    return { onSeek, slider };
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

  it('seeks to pointer positions on press and while dragging across the overview bar', () => {
    const { onSeek, slider } = mountScrubber();

    dispatchPointer(slider, 'pointerdown', {
      clientX: 250,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(slider, 'pointermove', {
      clientX: 600,
      buttons: 1,
      pointerId: 1,
    });

    expect(onSeek).toHaveBeenNthCalledWith(1, 25_000);
    expect(onSeek).toHaveBeenNthCalledWith(2, 60_000);
  });

  it('stops seeking on pointer move when pointer capture is lost', () => {
    const { onSeek, slider } = mountScrubber();

    dispatchPointer(slider, 'pointerdown', {
      clientX: 250,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(slider, 'lostpointercapture', {
      pointerId: 1,
      buttons: 1,
    });
    dispatchPointer(slider, 'pointermove', {
      clientX: 800,
      buttons: 1,
      pointerId: 1,
    });

    expect(onSeek).toHaveBeenCalledTimes(1);
  });

  it('stops seeking on pointer move when the primary button is no longer held', () => {
    const { onSeek, slider } = mountScrubber();

    dispatchPointer(slider, 'pointerdown', {
      clientX: 250,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(slider, 'pointermove', {
      clientX: 800,
      buttons: 0,
      pointerId: 1,
    });

    expect(onSeek).toHaveBeenCalledTimes(1);
  });

  it('does not seek when the track is offline', () => {
    const { onSeek, slider } = mountScrubber({ isOffline: true });

    expect(slider.getAttribute('tabindex')).toBe('-1');
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    dispatchPointer(slider, 'pointerdown', {
      clientX: 400,
      buttons: 1,
      pointerId: 1,
    });
    slider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );

    expect(onSeek).not.toHaveBeenCalled();
  });

  it('supports arrow, Home, and End keyboard seeking and updates formatted time announcements', () => {
    const reactiveProps = $state({
      waveform: sampleWaveform,
      durationMs: 100_000,
      positionMs: 25_000,
      zoomStartMs: 0,
      zoomEndMs: 100_000,
      checkpoints: [],
      isOffline: false,
      theme: 'dark' as const,
      onSeek: vi.fn((ms: number) => {
        reactiveProps.positionMs = ms;
      }),
    });
    mounted = mount(OverviewScrubber, { target, props: reactiveProps });
    flushSync();
    const slider = target.querySelector<HTMLElement>(
      '.overview-scrubber',
    ) as HTMLElement;

    expect(slider.getAttribute('aria-valuetext')).toBe('00:25.0');

    slider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('00:30.0');

    slider.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        shiftKey: true,
        bubbles: true,
      }),
    );
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('00:15.0');

    slider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('00:00.0');

    slider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('01:40.0');

    expect(reactiveProps.onSeek).toHaveBeenCalledTimes(4);
    expect(reactiveProps.onSeek).toHaveBeenNthCalledWith(1, 30_000);
    expect(reactiveProps.onSeek).toHaveBeenNthCalledWith(2, 15_000);
    expect(reactiveProps.onSeek).toHaveBeenNthCalledWith(3, 0);
    expect(reactiveProps.onSeek).toHaveBeenNthCalledWith(4, 100_000);
  });

  it('blurs a previously focused input when pressing the overview scrubber', () => {
    const { onSeek, slider } = mountScrubber();
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      input.focus();
      expect(document.activeElement).toBe(input);

      dispatchPointer(slider, 'pointerdown', {
        clientX: 300,
        buttons: 1,
        pointerId: 1,
      });

      expect(document.activeElement).not.toBe(input);
      expect(onSeek).toHaveBeenCalledTimes(1);
    } finally {
      input.remove();
    }
  });
});
