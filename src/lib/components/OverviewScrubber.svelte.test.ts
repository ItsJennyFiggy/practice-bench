import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WaveformOverview } from '../api';
import * as waveformMath from '../waveform-math';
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

  function mountZoomedScrubber(
    props: Partial<ComponentProps<typeof OverviewScrubber>> = {},
  ) {
    const onSeek = vi.fn();
    const onViewportChange = vi.fn();
    mounted = mount(OverviewScrubber, {
      target,
      props: {
        waveform: sampleWaveform,
        durationMs: 100_000,
        positionMs: 25_000,
        zoomStartMs: 20_000,
        zoomEndMs: 60_000,
        checkpoints: [],
        isOffline: false,
        theme: 'dark',
        onSeek,
        onViewportChange,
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
    const startHandle = target.querySelector<HTMLElement>(
      '.viewport-lens-handle.is-start',
    ) as HTMLElement;
    const endHandle = target.querySelector<HTMLElement>(
      '.viewport-lens-handle.is-end',
    ) as HTMLElement;
    return { onSeek, onViewportChange, slider, startHandle, endHandle };
  }

  it('dragging the left handle resizes the window start while keeping the end anchored', () => {
    const { onViewportChange, startHandle } = mountZoomedScrubber();

    // Lens spans 20%..60% of 1000px => left handle near x=200px.
    // Drag to x=350px => 35,000ms start, end stays 60,000ms.
    dispatchPointer(startHandle, 'pointerdown', {
      clientX: 200,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 350,
      buttons: 1,
      pointerId: 1,
    });

    expect(onViewportChange).toHaveBeenCalledTimes(1);
    expect(onViewportChange).toHaveBeenCalledWith(35_000, 60_000);
  });

  it('clamps the left handle at 0 and at endMs minus the minimum window', () => {
    const { onViewportChange, startHandle } = mountZoomedScrubber();

    // Drag far left past 0 => clamps to 0.
    dispatchPointer(startHandle, 'pointerdown', {
      clientX: 200,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(startHandle, 'pointermove', {
      clientX: -500,
      buttons: 1,
      pointerId: 1,
    });
    expect(onViewportChange).toHaveBeenLastCalledWith(0, 60_000);

    // Drag right past endMs - minWindow (60,000 - 1,500 = 58,500 => x=585px).
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 900,
      buttons: 1,
      pointerId: 1,
    });
    expect(onViewportChange).toHaveBeenLastCalledWith(58_500, 60_000);
  });

  it('dragging the right handle resizes the window end while keeping the start anchored', () => {
    const { onViewportChange, endHandle } = mountZoomedScrubber();

    // Lens spans 20%..60% of 1000px => right handle near x=600px.
    // Drag to x=800px => 80,000ms end, start stays 20,000ms.
    dispatchPointer(endHandle, 'pointerdown', {
      clientX: 600,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(endHandle, 'pointermove', {
      clientX: 800,
      buttons: 1,
      pointerId: 1,
    });

    expect(onViewportChange).toHaveBeenCalledTimes(1);
    expect(onViewportChange).toHaveBeenCalledWith(20_000, 80_000);
  });

  it('clamps the right handle at durationMs and at startMs plus the minimum window', () => {
    const { onViewportChange, endHandle } = mountZoomedScrubber();

    // Drag far right past duration => clamps to 100,000ms.
    dispatchPointer(endHandle, 'pointerdown', {
      clientX: 600,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(endHandle, 'pointermove', {
      clientX: 1500,
      buttons: 1,
      pointerId: 1,
    });
    expect(onViewportChange).toHaveBeenLastCalledWith(20_000, 100_000);

    // Drag left past startMs + minWindow (20,000 + 1,500 = 21,500 => x=215px).
    dispatchPointer(endHandle, 'pointermove', {
      clientX: 50,
      buttons: 1,
      pointerId: 1,
    });
    expect(onViewportChange).toHaveBeenLastCalledWith(20_000, 21_500);
  });

  it('does not trigger overview seeking when pressing a resize handle', () => {
    const { onSeek, onViewportChange, startHandle } = mountZoomedScrubber();

    dispatchPointer(startHandle, 'pointerdown', {
      clientX: 200,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 350,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(startHandle, 'pointerup', {
      clientX: 350,
      buttons: 0,
      pointerId: 1,
    });

    expect(onSeek).not.toHaveBeenCalled();
    expect(onViewportChange).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      label: 'pointercancel',
      end: (handle: HTMLElement) => {
        dispatchPointer(handle, 'pointercancel', {
          buttons: 0,
          pointerId: 1,
        });
      },
    },
    {
      label: 'lostpointercapture',
      end: (handle: HTMLElement) => {
        dispatchPointer(handle, 'lostpointercapture', {
          buttons: 1,
          pointerId: 1,
        });
      },
    },
    {
      label: 'released primary button during move',
      end: (handle: HTMLElement) => {
        dispatchPointer(handle, 'pointermove', {
          clientX: 400,
          buttons: 0,
          pointerId: 1,
        });
      },
    },
  ])('cleanly ends resize on $label', ({ end }) => {
    const { onViewportChange, startHandle } = mountZoomedScrubber();

    dispatchPointer(startHandle, 'pointerdown', {
      clientX: 200,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 300,
      buttons: 1,
      pointerId: 1,
    });
    expect(onViewportChange).toHaveBeenCalledTimes(1);

    end(startHandle);

    // Further moves with the button held must not emit additional changes.
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 500,
      buttons: 1,
      pointerId: 1,
    });
    expect(onViewportChange).toHaveBeenCalledTimes(1);
  });

  it('does not start resize from a non-primary button', () => {
    const { onSeek, onViewportChange, startHandle } = mountZoomedScrubber();

    startHandle.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 2,
        buttons: 2,
        pointerId: 1,
        clientX: 200,
      }),
    );
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 400,
      buttons: 2,
      pointerId: 1,
    });

    expect(onViewportChange).not.toHaveBeenCalled();
    expect(onSeek).not.toHaveBeenCalled();

    // Positive control: primary button drag resizes normally.
    dispatchPointer(startHandle, 'pointerdown', {
      clientX: 200,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 300,
      buttons: 1,
      pointerId: 1,
    });
    expect(onViewportChange).toHaveBeenCalledTimes(1);
  });

  it('hides resize handles when the track is offline', () => {
    mountZoomedScrubber({ isOffline: true });
    expect(target.querySelector('.viewport-lens')).not.toBeNull();
    expect(target.querySelector('.viewport-lens-handle')).toBeNull();
  });

  it('hides resize handles when no viewport change handler is provided', () => {
    mountZoomedScrubber({ onViewportChange: undefined });
    expect(target.querySelector('.viewport-lens')).not.toBeNull();
    expect(target.querySelector('.viewport-lens-handle')).toBeNull();
  });

  it('respects a custom minWindowMs floor for pointer drags and aria bounds', () => {
    const { onViewportChange, startHandle, endHandle } = mountZoomedScrubber({
      durationMs: 200_000,
      zoomStartMs: 20_000,
      zoomEndMs: 40_000,
      minWindowMs: 6_250,
    });

    expect(startHandle.getAttribute('aria-valuemax')).toBe('33750');
    expect(endHandle.getAttribute('aria-valuemin')).toBe('26250');

    dispatchPointer(startHandle, 'pointerdown', {
      clientX: 100,
      buttons: 1,
      pointerId: 1,
    });
    dispatchPointer(startHandle, 'pointermove', {
      clientX: 900,
      buttons: 1,
      pointerId: 1,
    });

    expect(onViewportChange).toHaveBeenLastCalledWith(33_750, 40_000);
  });

  it('renders resize handles as siblings of the scrubber slider and resizes via keyboard without seeking', () => {
    const { onSeek, onViewportChange, slider, startHandle, endHandle } =
      mountZoomedScrubber();

    expect(slider.contains(startHandle)).toBe(false);
    expect(slider.contains(endHandle)).toBe(false);
    expect(startHandle.getAttribute('aria-valuetext')).toBe('00:20.0');
    expect(endHandle.getAttribute('aria-valuetext')).toBe('01:00.0');

    startHandle.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onViewportChange).toHaveBeenLastCalledWith(25_000, 60_000);

    startHandle.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Home',
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onViewportChange).toHaveBeenLastCalledWith(0, 60_000);

    endHandle.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onViewportChange).toHaveBeenLastCalledWith(20_000, 45_000);

    endHandle.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'End',
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onViewportChange).toHaveBeenLastCalledWith(20_000, 100_000);

    expect(onSeek).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: 'pointerup',
      end: (slider: HTMLElement) => {
        dispatchPointer(slider, 'pointerup', {
          clientX: 400,
          buttons: 0,
          pointerId: 1,
        });
      },
    },
    {
      label: 'pointercancel',
      end: (slider: HTMLElement) => {
        dispatchPointer(slider, 'pointercancel', {
          buttons: 0,
          pointerId: 1,
        });
      },
    },
    {
      label: 'lostpointercapture',
      end: (slider: HTMLElement) => {
        dispatchPointer(slider, 'lostpointercapture', {
          buttons: 1,
          pointerId: 1,
        });
      },
    },
    {
      label: 'released primary button during move',
      end: (slider: HTMLElement) => {
        dispatchPointer(slider, 'pointermove', {
          clientX: 400,
          buttons: 0,
          pointerId: 1,
        });
      },
    },
  ])(
    'notifies scrub state once on start and once on $label without duplicates',
    ({ end }) => {
      const onScrubStateChange = vi.fn();
      const { slider } = mountScrubber({ onScrubStateChange });

      dispatchPointer(slider, 'pointerdown', {
        clientX: 250,
        buttons: 1,
        pointerId: 1,
      });
      dispatchPointer(slider, 'pointermove', {
        clientX: 450,
        buttons: 1,
        pointerId: 1,
      });
      expect(onScrubStateChange.mock.calls).toEqual([[true]]);

      end(slider);
      dispatchPointer(slider, 'pointerup', {
        clientX: 450,
        buttons: 0,
        pointerId: 1,
      });
      expect(onScrubStateChange.mock.calls).toEqual([[true], [false]]);
    },
  );

  it('notifies scrub end once when going offline mid-scrub and does not repeat on unmount', () => {
    const onScrubStateChange = vi.fn();
    const reactiveProps = $state({
      waveform: sampleWaveform,
      durationMs: 100_000,
      positionMs: 25_000,
      zoomStartMs: 0,
      zoomEndMs: 100_000,
      checkpoints: [],
      isOffline: false,
      theme: 'dark' as const,
      onSeek: vi.fn(),
      onScrubStateChange,
    });
    mounted = mount(OverviewScrubber, { target, props: reactiveProps });
    flushSync();
    const slider = target.querySelector<HTMLElement>(
      '.overview-scrubber',
    ) as HTMLElement;
    const releasePointerCapture = vi.fn();
    Object.defineProperty(slider, 'releasePointerCapture', {
      configurable: true,
      value: releasePointerCapture,
    });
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

    dispatchPointer(slider, 'pointerdown', {
      clientX: 250,
      buttons: 1,
      pointerId: 1,
    });
    expect(onScrubStateChange.mock.calls).toEqual([[true]]);

    reactiveProps.isOffline = true;
    flushSync();
    expect(onScrubStateChange.mock.calls).toEqual([[true], [false]]);
    expect(releasePointerCapture).toHaveBeenCalledWith(1);

    unmount(mounted);
    mounted = null;
    expect(onScrubStateChange.mock.calls).toEqual([[true], [false]]);
    expect(releasePointerCapture).toHaveBeenCalledTimes(1);
  });

  it('notifies scrub end when unmounted while a scrub gesture is active', () => {
    const onScrubStateChange = vi.fn();
    const { slider } = mountScrubber({ onScrubStateChange });

    dispatchPointer(slider, 'pointerdown', {
      clientX: 250,
      buttons: 1,
      pointerId: 1,
    });
    expect(onScrubStateChange.mock.calls).toEqual([[true]]);

    unmount(mounted!);
    mounted = null;
    expect(onScrubStateChange.mock.calls).toEqual([[true], [false]]);
  });

  it('notifies scrub end when track duration changes mid-scrub', () => {
    const onScrubStateChange = vi.fn();
    const reactiveProps = $state({
      waveform: sampleWaveform,
      durationMs: 100_000,
      positionMs: 25_000,
      zoomStartMs: 0,
      zoomEndMs: 100_000,
      checkpoints: [],
      isOffline: false,
      theme: 'dark' as const,
      onSeek: vi.fn(),
      onScrubStateChange,
    });
    mounted = mount(OverviewScrubber, { target, props: reactiveProps });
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

    dispatchPointer(slider, 'pointerdown', {
      clientX: 250,
      buttons: 1,
      pointerId: 1,
    });
    expect(onScrubStateChange.mock.calls).toEqual([[true]]);

    reactiveProps.durationMs = 150_000;
    flushSync();
    expect(onScrubStateChange.mock.calls).toEqual([[true], [false]]);
  });

  it('repaints via requestAnimationFrame on selectionchange, focus, and visible visibilitychange, skips hidden, and coalesces duplicates', () => {
    const queued = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      queued.set(id, cb);
      return id;
    });
    const cancelSpy = vi.fn((id: number) => {
      queued.delete(id);
    });
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);
    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const paintSpy = vi.spyOn(waveformMath, 'paintWaveformCanvas');

    const flushFrames = (timestamp: number) => {
      const batch = Array.from(queued.values());
      queued.clear();
      for (const cb of batch) {
        cb(timestamp);
      }
    };

    try {
      mountScrubber();
      const canvas =
        target.querySelector<HTMLCanvasElement>('.overview-canvas');
      paintSpy.mockClear();

      // Hidden visibilitychange must not schedule a repaint.
      document.dispatchEvent(new Event('visibilitychange'));
      expect(rafSpy).not.toHaveBeenCalled();
      expect(paintSpy).not.toHaveBeenCalled();

      // Positive control: visible visibilitychange schedules independently (frame ID 0).
      hiddenSpy.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(paintSpy).not.toHaveBeenCalled();
      flushFrames(16);
      expect(paintSpy).toHaveBeenCalledTimes(1);
      expect(paintSpy.mock.calls[0]?.[0]).toBe(canvas);

      // Positive control: window focus schedules independently.
      window.dispatchEvent(new Event('focus'));
      expect(rafSpy).toHaveBeenCalledTimes(2);
      expect(paintSpy).toHaveBeenCalledTimes(1);
      flushFrames(32);
      expect(paintSpy).toHaveBeenCalledTimes(2);

      // Coalescing: duplicate events before the frame runs queue only one repaint.
      document.dispatchEvent(new Event('selectionchange'));
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(rafSpy).toHaveBeenCalledTimes(3);
      expect(paintSpy).toHaveBeenCalledTimes(2);
      flushFrames(48);
      expect(paintSpy).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cancels a queued canvas repaint animation frame on unmount', () => {
    const queued = new Map<number, FrameRequestCallback>();
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      queued.set(0, cb);
      return 0;
    });
    const cancelSpy = vi.fn((id: number) => {
      queued.delete(id);
    });
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);

    try {
      mountScrubber();
      document.dispatchEvent(new Event('selectionchange'));
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(cancelSpy).not.toHaveBeenCalled();

      unmount(mounted!);
      mounted = null;
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      expect(cancelSpy).toHaveBeenCalledWith(0);

      window.dispatchEvent(new Event('focus'));
      expect(rafSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
