import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, WaveformOverview } from '../api';
import WaveformTimeline from './WaveformTimeline.svelte';

const sampleWaveform: WaveformOverview = {
  duration_ms: 200_000,
  sample_rate: 48_000,
  channels: 2,
  peaks: [0.4, 0.8, 0.6, 0.9],
  rms: [0.2, 0.4, 0.3, 0.45],
};

function makeCheckpoint(
  id: string,
  name: string,
  timestampMs: number,
  overrides: Partial<Checkpoint> = {},
): Checkpoint {
  return {
    id,
    track_id: 't1',
    name,
    timestamp_ms: timestampMs,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
    ...overrides,
  };
}

describe('WaveformTimeline', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountTimeline(
    props: Partial<ComponentProps<typeof WaveformTimeline>> = {},
  ) {
    const onSeek = vi.fn();
    const onSelectCheckpoint = vi.fn();
    const onUpdateCheckpoint = vi.fn();
    const onHoverTimeChange = vi.fn();
    mounted = mount(WaveformTimeline, {
      target,
      props: {
        trackId: 't1',
        waveform: sampleWaveform,
        positionMs: 40_000,
        durationMs: 200_000,
        checkpoints: [
          makeCheckpoint('cp1', 'Intro', 0),
          makeCheckpoint('cp2', 'Bridge', 100_000),
        ],
        activeCheckpointId: 'cp1',
        trackDefaultBpm: 120,
        isOffline: false,
        theme: 'dark',
        onSeek,
        onSelectCheckpoint,
        onUpdateCheckpoint,
        onHoverTimeChange,
        ...props,
      },
    });
    flushSync();
    const stage = target.querySelector<HTMLElement>(
      '#waveform-stage',
    ) as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 360,
      width: 1000,
      height: 360,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    return {
      onSeek,
      onSelectCheckpoint,
      onUpdateCheckpoint,
      onHoverTimeChange,
      stage,
    };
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

  it('keeps the pointer timestamp fixed beneath the cursor when zooming with the wheel', () => {
    const { stage } = mountTimeline();

    // Cursor at x = 250px on a 1000px stage -> 25% of 200,000ms = 50,000ms.
    const wheelEv = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 250,
      deltaY: -120,
    });
    if (wheelEv.clientX !== 250) {
      Object.defineProperty(wheelEv, 'clientX', { value: 250 });
    }
    stage.dispatchEvent(wheelEv);
    flushSync();

    // After zooming in cleanly around x = 250px, ruler start stays < 50s while end > 50s
    // and 50,000ms stays at ~25% rather than snapping to center (50%).
    const ticks = Array.from(
      target.querySelectorAll<HTMLElement>('.ruler-tick'),
    ).map((el) => el.textContent?.trim());
    // 1.5x zoom on 200s => 133.33s span; anchored at 25% -> [16.67s, 150.0s]
    expect(ticks[0]).toBe('00:16.6');
    expect(ticks[ticks.length - 1]).toBe('02:30.0');
  });

  it('accumulates small trackpad wheel deltas before zooming while a discrete notch zooms immediately', () => {
    const { stage } = mountTimeline();
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );

    const initialTicks = readTicks();
    const dispatchWheel = (deltaY: number) => {
      const ev = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: 500,
        deltaY,
      });
      if (ev.clientX !== 500) {
        Object.defineProperty(ev, 'clientX', { value: 500 });
      }
      stage.dispatchEvent(ev);
      flushSync();
    };

    // Three small deltas (-20 each = -60) stay below threshold (70) and do not zoom.
    dispatchWheel(-20);
    dispatchWheel(-20);
    dispatchWheel(-20);
    expect(readTicks()).toEqual(initialTicks);

    // One more small delta crosses -70 and triggers a single zoom-in step.
    dispatchWheel(-15);
    const zoomedInOnce = readTicks();
    expect(zoomedInOnce).not.toEqual(initialTicks);

    // A discrete wheel notch (+100) zooms out immediately back to full range.
    dispatchWheel(100);
    expect(readTicks()).toEqual(initialTicks);
  });

  it('zooms in immediately on a 3-line mouse wheel notch', () => {
    const { stage } = mountTimeline();
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );

    const initialTicks = readTicks();
    const wheelEv = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 500,
      deltaY: -3,
      deltaMode: 1,
    });
    if (wheelEv.clientX !== 500) {
      Object.defineProperty(wheelEv, 'clientX', { value: 500 });
    }
    stage.dispatchEvent(wheelEv);
    flushSync();

    expect(readTicks()).not.toEqual(initialTicks);
  });

  it('does not carry partial wheel zoom motion across tracks', () => {
    const props = $state({
      trackId: 't1',
      waveform: sampleWaveform,
      positionMs: 40_000,
      durationMs: 200_000,
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000),
      ],
      activeCheckpointId: 'cp1' as string | null,
      trackDefaultBpm: 120 as number | null,
      isOffline: false,
      theme: 'dark' as 'dark' | 'light',
      onSeek: vi.fn(),
      onSelectCheckpoint: vi.fn(),
      onHoverTimeChange: vi.fn(),
    });
    mounted = mount(WaveformTimeline, { target, props });
    flushSync();

    const stage = target.querySelector<HTMLElement>(
      '#waveform-stage',
    ) as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 360,
      width: 1000,
      height: 360,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );
    const dispatchWheel = (deltaY: number) => {
      const ev = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: 500,
        deltaY,
      });
      if (ev.clientX !== 500) {
        Object.defineProperty(ev, 'clientX', { value: 500 });
      }
      stage.dispatchEvent(ev);
      flushSync();
    };

    const initialTicks = readTicks();
    dispatchWheel(-60);
    expect(readTicks()).toEqual(initialTicks);

    props.trackId = 't2';
    flushSync();

    // If the -60 delta from t1 had carried over, -15 would cross the -70 threshold and zoom.
    dispatchWheel(-15);
    expect(readTicks()).toEqual(initialTicks);

    // Positive control: continuing to -75 on t2 does zoom in.
    dispatchWheel(-60);
    expect(readTicks()).not.toEqual(initialTicks);
  });

  it('ignores horizontal trackpad scroll gestures without changing zoom', () => {
    const { stage } = mountTimeline();
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    const fitBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Fit waveform to view"]',
    )!;

    // Zoom in first so any unintended zoom-out or pan is directly observable.
    zoomInBtn.click();
    flushSync();
    const ticksBefore = Array.from(
      target.querySelectorAll<HTMLElement>('.ruler-tick'),
    ).map((el) => el.textContent?.trim());
    expect(fitBtn.disabled).toBe(false);

    stage.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: 500,
        deltaX: 80,
        deltaY: 0,
      }),
    );
    flushSync();

    const ticksAfter = Array.from(
      target.querySelectorAll<HTMLElement>('.ruler-tick'),
    ).map((el) => el.textContent?.trim());
    expect(ticksAfter).toEqual(ticksBefore);
    expect(fitBtn.disabled).toBe(false);
  });

  it('zooms in, zooms out, and fits back while disabling controls at bounds', () => {
    mountTimeline({ durationMs: 3_000 });
    const zoomOutBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom out waveform"]',
    )!;
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    const fitBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Fit waveform to view"]',
    )!;

    expect(zoomOutBtn.disabled).toBe(true);
    expect(fitBtn.disabled).toBe(true);
    expect(zoomInBtn.disabled).toBe(false);

    // 3,000ms / 1,500ms => 2x max zoom. Two zoom-in clicks hit ceiling.
    zoomInBtn.click();
    flushSync();
    expect(zoomOutBtn.disabled).toBe(false);
    expect(fitBtn.disabled).toBe(false);
    expect(zoomInBtn.disabled).toBe(false);

    zoomInBtn.click();
    flushSync();
    expect(zoomInBtn.disabled).toBe(true);

    zoomOutBtn.click();
    flushSync();
    expect(zoomInBtn.disabled).toBe(false);
    expect(fitBtn.disabled).toBe(false);

    fitBtn.click();
    flushSync();
    expect(zoomOutBtn.disabled).toBe(true);
    expect(fitBtn.disabled).toBe(true);
  });

  it('renders ruler ticks without error for ultra-short tracks', () => {
    expect(() => mountTimeline({ durationMs: 3, positionMs: 1 })).not.toThrow();
    expect(target.querySelectorAll('.ruler-tick')).toHaveLength(6);
  });

  it('marks only the active checkpoint flag as current', () => {
    mountTimeline();
    const flags = target.querySelectorAll<HTMLButtonElement>('.lane-flag');
    expect(flags[0].getAttribute('aria-current')).toBe('true');
    expect(flags[1].getAttribute('aria-current')).toBeNull();
  });

  it('selects a checkpoint flag when clicked', () => {
    const { onSelectCheckpoint } = mountTimeline();
    const flags = target.querySelectorAll<HTMLButtonElement>('.lane-flag');

    flags[1].click();
    expect(onSelectCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cp2', name: 'Bridge' }),
    );
  });

  it('includes positional index in lane flag labels and tooltips for checkpoints sharing the default name', () => {
    mountTimeline({
      checkpoints: [
        makeCheckpoint('cp1', 'Checkpoint', 0),
        makeCheckpoint('cp2', 'Checkpoint', 34_200),
      ],
      activeCheckpointId: 'cp1',
    });

    const flags = Array.from(
      target.querySelectorAll<HTMLButtonElement>('.lane-flag'),
    ).map((flag) => ({
      text: flag.textContent?.replace(/\s+/g, ' ').trim(),
      title: flag.getAttribute('title'),
    }));

    expect(flags).toEqual([
      { text: '1 Checkpoint', title: '1 · Checkpoint (00:00.0)' },
      { text: '2 Checkpoint', title: '2 · Checkpoint (00:34.2)' },
    ]);
  });

  it('prevents pointer scrubbing and keyboard seeking while offline', () => {
    const { onSeek } = mountTimeline({ isOffline: true });
    const scrubSurface = target.querySelector<HTMLElement>(
      '.waveform-scrub-surface',
    )!;

    expect(scrubSurface.getAttribute('tabindex')).toBe('-1');
    expect(scrubSurface.getAttribute('aria-disabled')).toBe('true');

    scrubSurface.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 300,
      }),
    );
    scrubSurface.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );

    expect(onSeek).not.toHaveBeenCalled();
  });

  it('when zoomed in and paused, clicking the overview scrubber pans the main waveform to the sought position', () => {
    const { onSeek } = mountTimeline({ positionMs: 0 });
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    zoomInBtn.click();
    zoomInBtn.click();
    flushSync();

    const overview = target.querySelector<HTMLElement>('.overview-scrubber')!;
    vi.spyOn(overview, 'getBoundingClientRect').mockReturnValue({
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

    // Click at 80% of the 200,000ms track -> 160,000ms.
    overview.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX: 800,
      }),
    );
    flushSync();

    expect(onSeek).toHaveBeenCalledWith(160_000);
    const ticks = Array.from(
      target.querySelectorAll<HTMLElement>('.ruler-tick'),
    ).map((el) => el.textContent?.trim());
    // At zoom 2.25x on 200s (88.9s span) centered at 160s, window sits at the end (~111s..200s).
    expect(ticks[0]).not.toBe('00:00.0');
    expect(ticks[ticks.length - 1]).toBe('03:20.0');
  });

  it('blurs a previously focused input when pressing the waveform surface', () => {
    const { onSeek } = mountTimeline();
    const input = document.createElement('input');
    document.body.appendChild(input);
    try {
      input.focus();
      expect(document.activeElement).toBe(input);

      const scrubSurface = target.querySelector<HTMLElement>(
        '.waveform-scrub-surface',
      )!;
      scrubSurface.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          pointerId: 1,
          clientX: 300,
        }),
      );

      expect(document.activeElement).not.toBe(input);
      expect(onSeek).toHaveBeenCalledTimes(1);
    } finally {
      input.remove();
    }
  });

  it('renders beat-grid ticks when the overlay is enabled even when cue during playback is off', () => {
    mountTimeline({ beatGridVisible: true });

    // Both default checkpoints have cue_during_playback: false. The checkpoint
    // at 100s with a 4-beat count-in at 120 BPM yields grid ticks at
    // 98.0s/98.5s/99.0s/99.5s; the one at 0s cannot fit a count-in before 0.
    expect(target.querySelectorAll('.beat-grid-tick-line')).toHaveLength(4);
    expect(target.querySelectorAll('.cue-tick-line')).toHaveLength(0);
  });

  it('hides beat-grid ticks when the overlay and cue during playback are both off', () => {
    const props = $state({
      trackId: 't1',
      waveform: sampleWaveform,
      positionMs: 40_000,
      durationMs: 200_000,
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000),
      ],
      activeCheckpointId: 'cp1' as string | null,
      trackDefaultBpm: 120 as number | null,
      isOffline: false,
      theme: 'dark' as 'dark' | 'light',
      beatGridVisible: false,
      onSeek: vi.fn(),
      onSelectCheckpoint: vi.fn(),
      onHoverTimeChange: vi.fn(),
    });
    mounted = mount(WaveformTimeline, { target, props });
    flushSync();

    expect(target.querySelectorAll('.beat-grid-tick-line')).toHaveLength(0);
    expect(target.querySelectorAll('.cue-tick-line')).toHaveLength(0);

    // Positive control: enabling the overlay reveals the grid ticks.
    props.beatGridVisible = true;
    flushSync();
    expect(target.querySelectorAll('.beat-grid-tick-line')).toHaveLength(4);
  });

  it('renders cue ticks from cue during playback regardless of the beat-grid overlay', () => {
    const props = $state({
      trackId: 't1',
      waveform: sampleWaveform,
      positionMs: 40_000,
      durationMs: 200_000,
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000, {
          cue_during_playback: true,
        }),
      ],
      activeCheckpointId: 'cp1' as string | null,
      trackDefaultBpm: 120 as number | null,
      isOffline: false,
      theme: 'dark' as 'dark' | 'light',
      beatGridVisible: false,
      onSeek: vi.fn(),
      onSelectCheckpoint: vi.fn(),
      onHoverTimeChange: vi.fn(),
    });
    mounted = mount(WaveformTimeline, { target, props });
    flushSync();

    expect(target.querySelectorAll('.cue-tick-line')).toHaveLength(4);
    expect(target.querySelectorAll('.beat-grid-tick-line')).toHaveLength(0);

    props.beatGridVisible = true;
    flushSync();

    expect(target.querySelectorAll('.cue-tick-line')).toHaveLength(4);
    expect(target.querySelectorAll('.beat-grid-tick-line')).toHaveLength(4);
  });

  function dispatchPointer(
    el: Element,
    type: string,
    init: PointerEventInit,
  ): void {
    el.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        ...init,
      }),
    );
    flushSync();
  }

  it('selects a checkpoint without updating when pointer movement stays under 4px', async () => {
    const { onSeek, onSelectCheckpoint, onUpdateCheckpoint } = mountTimeline();
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];

    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 503,
    });
    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 503,
    });
    flag.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
    );
    flushSync();

    expect(onSelectCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cp2', name: 'Bridge' }),
    );
    await vi.waitFor(() => {
      expect(onUpdateCheckpoint).not.toHaveBeenCalled();
      expect(onSeek).not.toHaveBeenCalled();
    });
  });

  it('previews a checkpoint drag with zero updates during move and commits once on release', async () => {
    const { onSeek, onSelectCheckpoint, onUpdateCheckpoint } = mountTimeline({
      durationMs: 200_001,
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000, {
          bpm_override: 96,
          count_in_beats: 8,
          cue_during_playback: true,
        }),
      ],
    });
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];
    const hairline = target.querySelectorAll<HTMLElement>(
      '.checkpoint-hairline',
    )[1];

    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 750,
    });

    // 100_000 + (250 / 1000) * 200_001 = 150_000.25 -> rounded to 150_000.
    expect(flag.classList.contains('is-dragging')).toBe(true);
    expect(hairline.classList.contains('is-dragging')).toBe(true);
    expect(parseFloat(flag.style.left)).toBeCloseTo(75, 0);
    expect(parseFloat(hairline.style.left)).toBeCloseTo(75, 0);
    await vi.waitFor(() => {
      expect(onUpdateCheckpoint).not.toHaveBeenCalled();
      expect(onSeek).not.toHaveBeenCalled();
    });

    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 750,
    });
    // Trailing browser click after a drag must not jump/select the checkpoint.
    flag.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
    );
    flushSync();

    expect(flag.classList.contains('is-dragging')).toBe(false);
    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
    expect(onUpdateCheckpoint).toHaveBeenCalledWith('cp2', {
      name: 'Bridge',
      timestampMs: 150_000,
      bpmOverride: 96,
      countInBeats: 8,
      cueDuringPlayback: true,
    });
    await vi.waitFor(() => {
      expect(onSelectCheckpoint).not.toHaveBeenCalled();
    });
  });

  it.each([
    { label: 'before timeline start', endX: -200, expectedMs: 0 },
    { label: 'past timeline end', endX: 1500, expectedMs: 200_000 },
  ])('clamps dragged checkpoint timestamp $label', ({ endX, expectedMs }) => {
    const { onUpdateCheckpoint } = mountTimeline();
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];

    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: endX,
    });
    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: endX,
    });

    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      'cp2',
      expect.objectContaining({ timestampMs: expectedMs }),
    );
  });

  it('does not commit when dragged back to its original timestamp', async () => {
    const { onUpdateCheckpoint } = mountTimeline();
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];

    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 700,
    });
    // Positive control: drag actually engaged and moved preview.
    expect(flag.classList.contains('is-dragging')).toBe(true);
    expect(parseFloat(flag.style.left)).toBeCloseTo(70, 0);

    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 500,
    });

    expect(flag.classList.contains('is-dragging')).toBe(false);
    await vi.waitFor(() => {
      expect(onUpdateCheckpoint).not.toHaveBeenCalled();
    });
  });

  it.each([
    {
      label: 'Escape keydown',
      cancel: () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
      },
    },
    {
      label: 'pointercancel',
      cancel: (flag: HTMLButtonElement) => {
        dispatchPointer(flag, 'pointercancel', { button: 0, buttons: 0 });
      },
    },
    {
      label: 'lostpointercapture',
      cancel: (flag: HTMLButtonElement) => {
        dispatchPointer(flag, 'lostpointercapture', { button: 0, buttons: 0 });
      },
    },
    {
      label: 'released primary button during move',
      cancel: (flag: HTMLButtonElement) => {
        dispatchPointer(flag, 'pointermove', {
          button: 0,
          buttons: 0,
          clientX: 800,
        });
      },
    },
  ])(
    'reverts preview without committing when drag is cancelled by $label',
    async ({ cancel }) => {
      const { onUpdateCheckpoint } = mountTimeline();
      const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];
      const hairline = target.querySelectorAll<HTMLElement>(
        '.checkpoint-hairline',
      )[1];
      const initialFlagLeft = flag.style.left;
      const initialHairlineLeft = hairline.style.left;

      dispatchPointer(flag, 'pointerdown', {
        button: 0,
        buttons: 1,
        clientX: 500,
      });
      dispatchPointer(flag, 'pointermove', {
        button: 0,
        buttons: 1,
        clientX: 750,
      });
      expect(flag.classList.contains('is-dragging')).toBe(true);
      expect(parseFloat(hairline.style.left)).toBeCloseTo(75, 0);

      cancel(flag);
      flushSync();

      expect(flag.classList.contains('is-dragging')).toBe(false);
      expect(flag.style.left).toBe(initialFlagLeft);
      expect(hairline.style.left).toBe(initialHairlineLeft);
      await vi.waitFor(() => {
        expect(onUpdateCheckpoint).not.toHaveBeenCalled();
      });
    },
  );

  it('ignores non-primary button presses on checkpoint flags', async () => {
    const { onUpdateCheckpoint } = mountTimeline();
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];
    const initialLeft = flag.style.left;

    dispatchPointer(flag, 'pointerdown', {
      button: 2,
      buttons: 2,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 2,
      buttons: 2,
      clientX: 750,
    });
    expect(flag.classList.contains('is-dragging')).toBe(false);
    expect(flag.style.left).toBe(initialLeft);

    dispatchPointer(flag, 'pointerup', {
      button: 2,
      buttons: 0,
      clientX: 750,
    });
    await vi.waitFor(() => {
      expect(onUpdateCheckpoint).not.toHaveBeenCalled();
    });

    // Positive control: primary button drag commits normally.
    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 600,
    });
    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 600,
    });
    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
  });

  it('prevents dragging checkpoint flags while offline', async () => {
    const { onSelectCheckpoint, onUpdateCheckpoint } = mountTimeline({
      isOffline: true,
    });
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];

    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 750,
    });
    expect(flag.classList.contains('is-dragging')).toBe(false);
    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 750,
    });

    await vi.waitFor(() => {
      expect(onUpdateCheckpoint).not.toHaveBeenCalled();
    });

    // Positive control: selection remains live while offline.
    flag.click();
    expect(onSelectCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cp2', name: 'Bridge' }),
    );
  });

  function mountReactiveTimeline() {
    const onSeek = vi.fn();
    const onSelectCheckpoint = vi.fn();
    const onUpdateCheckpoint = vi.fn();
    const props = $state({
      trackId: 't1',
      waveform: sampleWaveform,
      positionMs: 40_000,
      durationMs: 200_000,
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000),
      ],
      activeCheckpointId: 'cp1' as string | null,
      trackDefaultBpm: 120 as number | null,
      isOffline: false,
      theme: 'dark' as 'dark' | 'light',
      onSeek,
      onSelectCheckpoint,
      onUpdateCheckpoint,
      onHoverTimeChange: vi.fn(),
    });
    mounted = mount(WaveformTimeline, { target, props });
    flushSync();
    const stage = target.querySelector<HTMLElement>(
      '#waveform-stage',
    ) as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 360,
      width: 1000,
      height: 360,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    return { props, onSelectCheckpoint, onUpdateCheckpoint };
  }

  function spyReleasePointerCapture(el: HTMLElement) {
    const hasDesc = Object.getOwnPropertyDescriptor(el, 'hasPointerCapture');
    const relDesc = Object.getOwnPropertyDescriptor(
      el,
      'releasePointerCapture',
    );
    const hasPointerCapture = vi.fn(() => true);
    const releasePointerCapture = vi.fn();
    Object.defineProperty(el, 'hasPointerCapture', {
      configurable: true,
      value: hasPointerCapture,
    });
    Object.defineProperty(el, 'releasePointerCapture', {
      configurable: true,
      value: releasePointerCapture,
    });
    return {
      releasePointerCapture,
      restore: () => {
        if (hasDesc) {
          Object.defineProperty(el, 'hasPointerCapture', hasDesc);
        } else {
          delete (el as unknown as Record<string, unknown>).hasPointerCapture;
        }
        if (relDesc) {
          Object.defineProperty(el, 'releasePointerCapture', relDesc);
        } else {
          delete (el as unknown as Record<string, unknown>)
            .releasePointerCapture;
        }
      },
    };
  }

  it.each([
    {
      label: 'going offline mid-drag',
      mutate: (props: ReturnType<typeof mountReactiveTimeline>['props']) => {
        props.isOffline = true;
      },
    },
    {
      label: 'switching tracks mid-drag',
      mutate: (props: ReturnType<typeof mountReactiveTimeline>['props']) => {
        props.trackId = 't2';
      },
    },
  ])(
    'cancels drag, releases capture, suppresses trailing click, and skips commit when $label',
    async ({ mutate }) => {
      const { props, onSelectCheckpoint, onUpdateCheckpoint } =
        mountReactiveTimeline();
      const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];
      const hairline = target.querySelectorAll<HTMLElement>(
        '.checkpoint-hairline',
      )[1];
      const initialFlagLeft = flag.style.left;
      const initialHairlineLeft = hairline.style.left;
      const captureSpy = spyReleasePointerCapture(flag);

      try {
        dispatchPointer(flag, 'pointerdown', {
          button: 0,
          buttons: 1,
          clientX: 500,
        });
        dispatchPointer(flag, 'pointermove', {
          button: 0,
          buttons: 1,
          clientX: 750,
        });
        expect(flag.classList.contains('is-dragging')).toBe(true);
        expect(parseFloat(hairline.style.left)).toBeCloseTo(75, 0);

        mutate(props);
        flushSync();

        expect(flag.classList.contains('is-dragging')).toBe(false);
        expect(flag.style.left).toBe(initialFlagLeft);
        expect(hairline.style.left).toBe(initialHairlineLeft);
        expect(captureSpy.releasePointerCapture).toHaveBeenCalledWith(1);

        dispatchPointer(flag, 'pointerup', {
          button: 0,
          buttons: 0,
          clientX: 750,
        });
        flag.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
          }),
        );
        flushSync();

        await vi.waitFor(() => {
          expect(onUpdateCheckpoint).not.toHaveBeenCalled();
          expect(onSelectCheckpoint).not.toHaveBeenCalled();
        });
      } finally {
        captureSpy.restore();
      }
    },
  );

  it('cancels drag and releases capture when the dragged checkpoint is removed mid-drag', async () => {
    const { props, onUpdateCheckpoint } = mountReactiveTimeline();
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];
    const captureSpy = spyReleasePointerCapture(flag);

    try {
      dispatchPointer(flag, 'pointerdown', {
        button: 0,
        buttons: 1,
        clientX: 500,
      });
      dispatchPointer(flag, 'pointermove', {
        button: 0,
        buttons: 1,
        clientX: 750,
      });
      expect(flag.classList.contains('is-dragging')).toBe(true);

      props.checkpoints = [makeCheckpoint('cp1', 'Intro', 0)];
      flushSync();

      expect(captureSpy.releasePointerCapture).toHaveBeenCalledWith(1);

      // Re-adding the same checkpoint id must not resume a stale drag preview.
      props.checkpoints = [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000),
      ];
      flushSync();
      const restoredFlag =
        target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];
      expect(restoredFlag.classList.contains('is-dragging')).toBe(false);
      expect(parseFloat(restoredFlag.style.left)).toBeCloseTo(50, 0);

      dispatchPointer(restoredFlag, 'pointerup', {
        button: 0,
        buttons: 0,
        clientX: 750,
      });
      await vi.waitFor(() => {
        expect(onUpdateCheckpoint).not.toHaveBeenCalled();
      });
    } finally {
      captureSpy.restore();
    }
  });

  it('keeps the dropped preview position while commit is pending and reverts if it fails', async () => {
    let rejectCommit!: (err: Error) => void;
    const onUpdateCheckpoint = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectCommit = reject;
        }),
    );
    mountTimeline({ onUpdateCheckpoint });
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[1];
    const hairline = target.querySelectorAll<HTMLElement>(
      '.checkpoint-hairline',
    )[1];

    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 750,
    });
    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 750,
    });

    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
    expect(flag.classList.contains('is-dragging')).toBe(false);
    expect(parseFloat(flag.style.left)).toBeCloseTo(75, 0);
    expect(parseFloat(hairline.style.left)).toBeCloseTo(75, 0);

    rejectCommit(new Error('disk full'));
    await vi.waitFor(() => {
      expect(parseFloat(flag.style.left)).toBeCloseTo(50, 0);
      expect(parseFloat(hairline.style.left)).toBeCloseTo(50, 0);
    });
  });

  it('clamps a dragged checkpoint to the visible zoomed viewport window', () => {
    const { onUpdateCheckpoint, stage } = mountTimeline();
    // Zoom in around 100,000ms (x = 500px on 1000px stage): 1.5x zoom on 200,000ms
    // yields span 133,333.33ms centered at 100,000ms -> [33,333.33ms, 166,666.67ms].
    const wheelEv = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 500,
      deltaY: -120,
    });
    if (wheelEv.clientX !== 500) {
      Object.defineProperty(wheelEv, 'clientX', { value: 500 });
    }
    stage.dispatchEvent(wheelEv);
    flushSync();

    // cp1 (0ms) is outside the zoomed window, so cp2 is the sole visible flag.
    const flag = target.querySelectorAll<HTMLButtonElement>('.lane-flag')[0];
    dispatchPointer(flag, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(flag, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 1400,
    });
    dispatchPointer(flag, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 1400,
    });

    expect(onUpdateCheckpoint).toHaveBeenCalledTimes(1);
    expect(onUpdateCheckpoint).toHaveBeenCalledWith(
      'cp2',
      expect.objectContaining({
        timestampMs: Math.round(100_000 + 200_000 / 1.5 / 2),
      }),
    );
  });

  it('maps overview lens edge drags into zoom and center updates while keeping the opposite edge anchored', () => {
    const { onSeek } = mountTimeline({ positionMs: 0 });

    // Zoom in once so the viewport lens and its resize handles appear.
    // With positionMs=0 the zoom anchors at the playhead, giving [0, 133333ms].
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    zoomInBtn.click();
    flushSync();

    const overview = target.querySelector<HTMLElement>('.overview-scrubber')!;
    vi.spyOn(overview, 'getBoundingClientRect').mockReturnValue({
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

    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );

    const ticksBefore = readTicks();
    expect(ticksBefore[0]).toBe('00:00.0');
    expect(ticksBefore[ticksBefore.length - 1]).toBe('02:13.3');

    // Drag the left handle to 250px (50,000ms). The window becomes
    // [50,000, 133,333] so both start and anchored end are verifiable.
    const startHandle = target.querySelector<HTMLElement>(
      '.viewport-lens-handle.is-start',
    )!;
    dispatchPointer(startHandle, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 0,
    });
    dispatchPointer(startHandle, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 250,
    });
    dispatchPointer(startHandle, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 250,
    });

    const ticksMid = readTicks();
    expect(ticksMid[0]).toBe('00:50.0');
    expect(ticksMid[ticksMid.length - 1]).toBe('02:13.3');

    // Drag the right handle out to full duration (1000px => 200,000ms) and back
    // inward to 750px (150,000ms) within a single hold: the handle stays
    // mounted while the drag is active.
    const endHandle = target.querySelector<HTMLElement>(
      '.viewport-lens-handle.is-end',
    )!;
    dispatchPointer(endHandle, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 667,
    });
    dispatchPointer(endHandle, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 1000,
    });
    expect(endHandle.isConnected).toBe(true);
    expect(readTicks()[0]).toBe('00:50.0');
    expect(readTicks()[readTicks().length - 1]).toBe('03:20.0');

    dispatchPointer(endHandle, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 750,
    });
    dispatchPointer(endHandle, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 750,
    });

    const ticksAfter = readTicks();
    expect(ticksAfter[0]).toBe('00:50.0');
    expect(ticksAfter[ticksAfter.length - 1]).toBe('02:30.0');
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('does not drift the anchored edge when dragging past max zoom on a track longer than 48s', () => {
    mountTimeline({ durationMs: 200_000, positionMs: 0 });

    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    zoomInBtn.click();
    flushSync();

    const overview = target.querySelector<HTMLElement>('.overview-scrubber')!;
    vi.spyOn(overview, 'getBoundingClientRect').mockReturnValue({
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

    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );

    // Track is 200s => maxZoom is 32x => minWindow is 6,250ms.
    // Drag the left handle repeatedly past endMs - 6,250ms (667px -> ~133.3s).
    const startHandle = target.querySelector<HTMLElement>(
      '.viewport-lens-handle.is-start',
    )!;
    dispatchPointer(startHandle, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 0,
    });
    for (let i = 0; i < 4; i++) {
      dispatchPointer(startHandle, 'pointermove', {
        button: 0,
        buttons: 1,
        clientX: 660,
      });
    }
    dispatchPointer(startHandle, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 660,
    });

    const ticks = readTicks();
    expect(ticks[0]).toBe('02:07.0');
    expect(ticks[ticks.length - 1]).toBe('02:13.3');
  });
});
