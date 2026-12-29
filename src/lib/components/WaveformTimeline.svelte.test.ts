import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, WaveformOverview } from '../api';
import { formatTimecode } from '../format';
import * as waveformMath from '../waveform-math';
import {
  anchorZoomCenter,
  applyContinuousZoom,
  computeViewportWindow,
  PINCH_ZOOM_SENSITIVITY,
  WHEEL_ZOOM_SENSITIVITY,
} from '../waveform-math';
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
    const onUpdateLoopBounds = vi.fn();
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
        onUpdateLoopBounds,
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
    const lane = target.querySelector<HTMLElement>('.loop-lane');
    if (lane) {
      vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 1000,
        bottom: 20,
        width: 1000,
        height: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
    }
    return {
      onSeek,
      onSelectCheckpoint,
      onUpdateCheckpoint,
      onUpdateLoopBounds,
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

  function dispatchWheel(stage: HTMLElement, init: WheelEventInit): WheelEvent {
    const ev = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: 500,
      ...init,
    });
    if (init.clientX !== undefined && ev.clientX !== init.clientX) {
      Object.defineProperty(ev, 'clientX', { value: init.clientX });
    }
    if (init.ctrlKey !== undefined && ev.ctrlKey !== init.ctrlKey) {
      Object.defineProperty(ev, 'ctrlKey', { value: init.ctrlKey });
    }
    if (init.metaKey !== undefined && ev.metaKey !== init.metaKey) {
      Object.defineProperty(ev, 'metaKey', { value: init.metaKey });
    }
    if (init.shiftKey !== undefined && ev.shiftKey !== init.shiftKey) {
      Object.defineProperty(ev, 'shiftKey', { value: init.shiftKey });
    }
    stage.dispatchEvent(ev);
    flushSync();
    return ev;
  }

  it('keeps the pointer timestamp fixed beneath the cursor when zooming smoothly with the wheel', () => {
    const { stage } = mountTimeline();

    // Cursor at x = 250px on a 1000px stage -> 25% of 200,000ms = 50,000ms.
    const wheelEv = dispatchWheel(stage, {
      clientX: 250,
      deltaY: -100,
    });

    expect(wheelEv.defaultPrevented).toBe(true);
    const nextZoom = applyContinuousZoom(1, -100, 32);
    const spanMs = 200_000 / nextZoom;
    const expectedStart = 50_000 - 0.25 * spanMs;
    const expectedEnd = expectedStart + spanMs;

    const ticks = Array.from(
      target.querySelectorAll<HTMLElement>('.ruler-tick'),
    ).map((el) => el.textContent?.trim());
    expect(ticks[0]).toBe(formatTimecode(Math.round(expectedStart)));
    expect(ticks[ticks.length - 1]).toBe(
      formatTimecode(Math.round(expectedEnd)),
    );
  });

  it('zooms immediately on small trackpad pinch deltas in pan mode and reverses cleanly', () => {
    const { stage } = mountTimeline({ wheelMode: 'pan' });
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );

    const initialTicks = readTicks();

    const pinchEv = dispatchWheel(stage, { deltaY: -15, ctrlKey: true });
    expect(pinchEv.defaultPrevented).toBe(true);
    const afterPinch = readTicks();
    expect(afterPinch).not.toEqual(initialTicks);

    // Zooming out by the opposite delta returns cleanly to full track bounds.
    dispatchWheel(stage, { deltaY: 15, ctrlKey: true });
    expect(readTicks()).toEqual(initialTicks);
  });

  it('zooms faster on trackpad pinch than plain wheel for equal deltaY', () => {
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );
    const toSpanMs = (ticks: (string | undefined)[]) => {
      const parse = (label: string) => {
        const [mm, rest] = label.split(':');
        return Number(mm) * 60_000 + Number(rest) * 1_000;
      };
      return parse(ticks[ticks.length - 1]!) - parse(ticks[0]!);
    };

    const { stage: wheelStage } = mountTimeline();
    const wheelEv = dispatchWheel(wheelStage, {
      clientX: 500,
      deltaY: -40,
    });
    expect(wheelEv.defaultPrevented).toBe(true);
    const wheelZoom = applyContinuousZoom(1, -40, 32, WHEEL_ZOOM_SENSITIVITY);
    const wheelWindow = computeViewportWindow(200_000, wheelZoom, 100_000);
    const wheelTicks = readTicks();
    expect(wheelTicks[0]).toBe(formatTimecode(Math.round(wheelWindow.startMs)));
    expect(wheelTicks[wheelTicks.length - 1]).toBe(
      formatTimecode(Math.round(wheelWindow.endMs)),
    );

    unmount(mounted!);
    mounted = null;

    const { stage: pinchStage } = mountTimeline();
    const pinchEv = dispatchWheel(pinchStage, {
      clientX: 500,
      deltaY: -40,
      ctrlKey: true,
    });
    expect(pinchEv.defaultPrevented).toBe(true);
    const pinchZoom = applyContinuousZoom(1, -40, 32, PINCH_ZOOM_SENSITIVITY);
    const pinchWindow = computeViewportWindow(200_000, pinchZoom, 100_000);
    const pinchTicks = readTicks();
    expect(pinchTicks[0]).toBe(formatTimecode(Math.round(pinchWindow.startMs)));
    expect(pinchTicks[pinchTicks.length - 1]).toBe(
      formatTimecode(Math.round(pinchWindow.endMs)),
    );
    expect(toSpanMs(pinchTicks)).toBeLessThan(toSpanMs(wheelTicks));
  });

  it('in pan mode, routes Cmd+scroll to standard wheel zoom sensitivity rather than pinch speed', () => {
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );
    const toSpanMs = (ticks: (string | undefined)[]) => {
      const parse = (label: string) => {
        const [mm, rest] = label.split(':');
        return Number(mm) * 60_000 + Number(rest) * 1_000;
      };
      return parse(ticks[ticks.length - 1]!) - parse(ticks[0]!);
    };

    const { stage: cmdStage } = mountTimeline({ wheelMode: 'pan' });
    const cmdEv = dispatchWheel(cmdStage, {
      clientX: 500,
      deltaY: -40,
      metaKey: true,
    });
    expect(cmdEv.defaultPrevented).toBe(true);
    const cmdZoom = applyContinuousZoom(1, -40, 32, WHEEL_ZOOM_SENSITIVITY);
    const cmdWindow = computeViewportWindow(200_000, cmdZoom, 100_000);
    const cmdTicks = readTicks();
    expect(cmdTicks[0]).toBe(formatTimecode(Math.round(cmdWindow.startMs)));
    expect(cmdTicks[cmdTicks.length - 1]).toBe(
      formatTimecode(Math.round(cmdWindow.endMs)),
    );

    unmount(mounted!);
    mounted = null;

    const { stage: pinchStage } = mountTimeline({ wheelMode: 'pan' });
    const pinchEv = dispatchWheel(pinchStage, {
      clientX: 500,
      deltaY: -40,
      ctrlKey: true,
    });
    expect(pinchEv.defaultPrevented).toBe(true);
    const pinchTicks = readTicks();
    expect(toSpanMs(cmdTicks)).toBeGreaterThan(toSpanMs(pinchTicks));
  });

  it('in zoom mode, routes Cmd+scroll to pan while keeping plain scroll at wheel zoom speed and trackpad pinch at pinch speed', () => {
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );
    const toSpanMs = (ticks: (string | undefined)[]) => {
      const parse = (label: string) => {
        const [mm, rest] = label.split(':');
        return Number(mm) * 60_000 + Number(rest) * 1_000;
      };
      return parse(ticks[ticks.length - 1]!) - parse(ticks[0]!);
    };

    const { stage } = mountTimeline({ positionMs: 0, wheelMode: 'zoom' });
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    zoomInBtn.click();
    flushSync();

    const zoomedWindow = computeViewportWindow(200_000, 1.5, 0);
    const zoomedSpan = zoomedWindow.endMs - zoomedWindow.startMs;
    const beforePanTicks = readTicks();
    expect(beforePanTicks[0]).toBe('00:00.0');

    // Cmd + scroll pans the zoomed viewport without changing the zoom span.
    const cmdEv = dispatchWheel(stage, {
      clientX: 500,
      deltaY: 150,
      metaKey: true,
    });
    expect(cmdEv.defaultPrevented).toBe(true);
    const pannedCenter =
      (zoomedWindow.startMs + zoomedWindow.endMs) / 2 +
      (150 / 1000) * zoomedSpan;
    const pannedWindow = computeViewportWindow(200_000, 1.5, pannedCenter);
    const afterCmdTicks = readTicks();
    expect(afterCmdTicks[0]).toBe(
      formatTimecode(Math.round(pannedWindow.startMs)),
    );
    expect(afterCmdTicks[afterCmdTicks.length - 1]).toBe(
      formatTimecode(Math.round(pannedWindow.endMs)),
    );
    expect(toSpanMs(afterCmdTicks)).toBe(toSpanMs(beforePanTicks));

    // Plain vertical scroll zooms at standard wheel sensitivity.
    const focalMs = Math.round(
      pannedWindow.startMs + 0.5 * (pannedWindow.endMs - pannedWindow.startMs),
    );
    const wheelEv = dispatchWheel(stage, {
      clientX: 500,
      deltaY: -40,
    });
    expect(wheelEv.defaultPrevented).toBe(true);
    const afterWheelZoom = applyContinuousZoom(
      1.5,
      -40,
      32,
      WHEEL_ZOOM_SENSITIVITY,
    );
    const afterWheelSpan = computeViewportWindow(
      200_000,
      afterWheelZoom,
      pannedCenter,
    );
    const afterWheelCenter = anchorZoomCenter(
      focalMs,
      pannedWindow.startMs,
      pannedWindow.endMs,
      afterWheelSpan.endMs - afterWheelSpan.startMs,
      200_000,
    );
    const afterWheelWindow = computeViewportWindow(
      200_000,
      afterWheelZoom,
      afterWheelCenter,
    );
    const afterWheelTicks = readTicks();
    expect(afterWheelTicks[0]).toBe(
      formatTimecode(Math.round(afterWheelWindow.startMs)),
    );
    expect(afterWheelTicks[afterWheelTicks.length - 1]).toBe(
      formatTimecode(Math.round(afterWheelWindow.endMs)),
    );

    // Trackpad pinch zooms at the faster pinch sensitivity from the same baseline.
    unmount(mounted!);
    mounted = null;

    const { stage: pinchStage } = mountTimeline({
      positionMs: 0,
      wheelMode: 'zoom',
    });
    const pinchZoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    pinchZoomInBtn.click();
    flushSync();
    dispatchWheel(pinchStage, {
      clientX: 500,
      deltaY: 150,
      metaKey: true,
    });

    const pinchEv = dispatchWheel(pinchStage, {
      clientX: 500,
      deltaY: -40,
      ctrlKey: true,
    });
    expect(pinchEv.defaultPrevented).toBe(true);
    const afterPinchZoom = applyContinuousZoom(
      1.5,
      -40,
      32,
      PINCH_ZOOM_SENSITIVITY,
    );
    const afterPinchSpan = computeViewportWindow(
      200_000,
      afterPinchZoom,
      pannedCenter,
    );
    const afterPinchCenter = anchorZoomCenter(
      focalMs,
      pannedWindow.startMs,
      pannedWindow.endMs,
      afterPinchSpan.endMs - afterPinchSpan.startMs,
      200_000,
    );
    const afterPinchWindow = computeViewportWindow(
      200_000,
      afterPinchZoom,
      afterPinchCenter,
    );
    const afterPinchTicks = readTicks();
    expect(afterPinchTicks[0]).toBe(
      formatTimecode(Math.round(afterPinchWindow.startMs)),
    );
    expect(afterPinchTicks[afterPinchTicks.length - 1]).toBe(
      formatTimecode(Math.round(afterPinchWindow.endMs)),
    );
    expect(toSpanMs(afterPinchTicks)).toBeLessThan(toSpanMs(afterWheelTicks));
  });

  it('keeps the pointer timestamp fixed beneath the cursor when pinch-zooming', () => {
    const { stage } = mountTimeline();

    // Cursor at x = 250px on a 1000px stage -> 25% of 200,000ms = 50,000ms.
    const pinchEv = dispatchWheel(stage, {
      clientX: 250,
      deltaY: -40,
      ctrlKey: true,
    });

    expect(pinchEv.defaultPrevented).toBe(true);
    const nextZoom = applyContinuousZoom(1, -40, 32, PINCH_ZOOM_SENSITIVITY);
    const spanMs = 200_000 / nextZoom;
    const expectedStart = 50_000 - 0.25 * spanMs;
    const expectedEnd = expectedStart + spanMs;

    const ticks = Array.from(
      target.querySelectorAll<HTMLElement>('.ruler-tick'),
    ).map((el) => el.textContent?.trim());
    expect(ticks[0]).toBe(formatTimecode(Math.round(expectedStart)));
    expect(ticks[ticks.length - 1]).toBe(
      formatTimecode(Math.round(expectedEnd)),
    );
  });

  it('clamps pinch zoom within [1, maxZoom]', () => {
    const { stage } = mountTimeline();
    const zoomOutBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom out waveform"]',
    )!;
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    const fitBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Fit waveform to view"]',
    )!;
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );

    // Pinching out at 1x stays clamped to full track bounds.
    dispatchWheel(stage, { clientX: 500, deltaY: 35, ctrlKey: true });
    expect(readTicks()[0]).toBe('00:00.0');
    expect(readTicks()[readTicks().length - 1]).toBe('03:20.0');
    expect(zoomOutBtn.disabled).toBe(true);
    expect(fitBtn.disabled).toBe(true);
    expect(zoomInBtn.disabled).toBe(false);

    // Repeated realistic trackpad pinches hit maxZoom (32x) without overshooting.
    for (let i = 0; i < 8; i += 1) {
      dispatchWheel(stage, { clientX: 500, deltaY: -35, ctrlKey: true });
    }
    const maxWindow = computeViewportWindow(200_000, 32, 100_000);
    const maxTicks = readTicks();
    expect(maxTicks[0]).toBe(formatTimecode(Math.round(maxWindow.startMs)));
    expect(maxTicks[maxTicks.length - 1]).toBe(
      formatTimecode(Math.round(maxWindow.endMs)),
    );
    expect(zoomInBtn.disabled).toBe(true);
    expect(zoomOutBtn.disabled).toBe(false);
    expect(fitBtn.disabled).toBe(false);

    // Further pinch-in events remain clamped at the exact maxZoom window.
    dispatchWheel(stage, { clientX: 500, deltaY: -35.5, ctrlKey: true });
    expect(readTicks()).toEqual(maxTicks);
  });

  it('zooms proportionally on a 3-line mouse wheel notch compared to a larger pixel notch', () => {
    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );

    const { stage: lineStage } = mountTimeline();
    dispatchWheel(lineStage, {
      clientX: 500,
      deltaY: -3,
      deltaMode: 1,
    });
    const lineZoom = applyContinuousZoom(1, -48, 32);
    const lineWindow = computeViewportWindow(200_000, lineZoom, 100_000);
    const lineTicks = readTicks();
    expect(lineTicks[0]).toBe(formatTimecode(Math.round(lineWindow.startMs)));
    expect(lineTicks[lineTicks.length - 1]).toBe(
      formatTimecode(Math.round(lineWindow.endMs)),
    );

    unmount(mounted!);
    mounted = null;

    const { stage: pixelStage } = mountTimeline();
    dispatchWheel(pixelStage, {
      clientX: 500,
      deltaY: -100,
      deltaMode: 0,
    });
    const pixelZoom = applyContinuousZoom(1, -100, 32);
    const pixelWindow = computeViewportWindow(200_000, pixelZoom, 100_000);
    const pixelTicks = readTicks();
    expect(pixelTicks[0]).toBe(formatTimecode(Math.round(pixelWindow.startMs)));
    expect(pixelTicks[pixelTicks.length - 1]).toBe(
      formatTimecode(Math.round(pixelWindow.endMs)),
    );

    // 3-line notch (-48px) renders a strictly wider viewport span than a -100px notch.
    const toMs = (label: string) => {
      const [mm, rest] = label.split(':');
      return Number(mm) * 60_000 + Number(rest) * 1_000;
    };
    expect(
      toMs(lineTicks[lineTicks.length - 1]!) - toMs(lineTicks[0]!),
    ).toBeGreaterThan(
      toMs(pixelTicks[pixelTicks.length - 1]!) - toMs(pixelTicks[0]!),
    );
  });

  it('pans horizontally on horizontal or shift+wheel gestures and stays clamped within track bounds', () => {
    const { stage } = mountTimeline({ positionMs: 0 });
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    zoomInBtn.click();
    flushSync();

    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );
    const ticksBefore = readTicks();
    expect(ticksBefore[0]).toBe('00:00.0');

    // Horizontal wheel pans right while staying zoomed in.
    const horizEv = dispatchWheel(stage, {
      clientX: 500,
      deltaX: 150,
      deltaY: 0,
    });
    expect(horizEv.defaultPrevented).toBe(true);
    const ticksAfterHoriz = readTicks();
    expect(ticksAfterHoriz[0]).not.toBe('00:00.0');

    // Shift + vertical wheel also pans horizontally (clamped per event) and clamps at the end of the track.
    dispatchWheel(stage, { clientX: 500, deltaY: 400, shiftKey: true });
    const shiftEv = dispatchWheel(stage, {
      clientX: 500,
      deltaY: 400,
      shiftKey: true,
    });
    expect(shiftEv.defaultPrevented).toBe(true);
    const ticksAtEnd = readTicks();
    expect(ticksAtEnd[0]).not.toBe('00:00.0');
    expect(ticksAtEnd[ticksAtEnd.length - 1]).toBe('03:20.0');

    // Panning further left clamps cleanly to 00:00.0 without zooming out.
    dispatchWheel(stage, { clientX: 500, deltaX: -400, deltaY: 0 });
    dispatchWheel(stage, { clientX: 500, deltaX: -400, deltaY: 0 });
    const ticksAtStart = readTicks();
    expect(ticksAtStart[0]).toBe('00:00.0');
    expect(ticksAtStart[ticksAtStart.length - 1]).toBe(
      ticksBefore[ticksBefore.length - 1],
    );
  });

  it('routes plain vertical wheel events to pan when wheelMode is pan and zoom when wheelMode is zoom', () => {
    const props = $state({
      trackId: 't1',
      waveform: sampleWaveform,
      positionMs: 0,
      durationMs: 200_000,
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000),
      ],
      activeCheckpointId: 'cp1' as string | null,
      trackDefaultBpm: 120 as number | null,
      isOffline: false,
      theme: 'dark' as 'dark' | 'light',
      wheelMode: 'pan' as 'zoom' | 'pan',
      onSeek: vi.fn(),
      onSelectCheckpoint: vi.fn(),
      onHoverTimeChange: vi.fn(),
    });
    mounted = mount(WaveformTimeline, { target, props });
    flushSync();

    const stage = target.querySelector<HTMLElement>('#waveform-stage')!;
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
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    zoomInBtn.click();
    flushSync();

    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );
    const zoomedTicks = readTicks();
    expect(zoomedTicks[0]).toBe('00:00.0');

    // In pan mode, plain vertical wheel pans right without changing zoom span.
    const panEv = dispatchWheel(stage, {
      clientX: 500,
      deltaY: 150,
    });
    expect(panEv.defaultPrevented).toBe(true);
    const pannedTicks = readTicks();
    expect(pannedTicks[0]).not.toBe('00:00.0');

    // Compute the exact window expected after zooming in from the panned viewport.
    const initialZoomWindow = computeViewportWindow(200_000, 1.5, 0);
    const initialSpan = initialZoomWindow.endMs - initialZoomWindow.startMs;
    const pannedCenter =
      (initialZoomWindow.startMs + initialZoomWindow.endMs) / 2 +
      (150 / 1000) * initialSpan;
    const pannedWindow = computeViewportWindow(200_000, 1.5, pannedCenter);
    const nextZoom = applyContinuousZoom(1.5, -120, 32);
    const nextSpan = computeViewportWindow(200_000, nextZoom, pannedCenter);
    const focalMs = Math.round(
      pannedWindow.startMs + 0.5 * (pannedWindow.endMs - pannedWindow.startMs),
    );
    const zoomedCenter = anchorZoomCenter(
      focalMs,
      pannedWindow.startMs,
      pannedWindow.endMs,
      nextSpan.endMs - nextSpan.startMs,
      200_000,
    );
    const expectedZoomWindow = computeViewportWindow(
      200_000,
      nextZoom,
      zoomedCenter,
    );

    // Switching to zoom mode makes the same plain vertical wheel zoom (both edges move inward) instead of panning.
    props.wheelMode = 'zoom';
    flushSync();
    const zoomEv = dispatchWheel(stage, {
      clientX: 500,
      deltaY: -120,
    });
    expect(zoomEv.defaultPrevented).toBe(true);
    const afterZoomTicks = readTicks();
    expect(afterZoomTicks[0]).toBe(
      formatTimecode(Math.round(expectedZoomWindow.startMs)),
    );
    expect(afterZoomTicks[afterZoomTicks.length - 1]).toBe(
      formatTimecode(Math.round(expectedZoomWindow.endMs)),
    );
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
    // Zoom in around 100,000ms (x = 500px on 1000px stage) using continuous wheel zoom.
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
    const expectedZoom = applyContinuousZoom(1, -120, 32);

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
        timestampMs: Math.round(100_000 + 200_000 / expectedZoom / 2),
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

  it('previews a loop badge drag with zero commits during move and commits once on release', async () => {
    const { onUpdateLoopBounds, onSeek } = mountTimeline({
      loopBounds: { start_ms: 40_000, end_ms: 100_000 },
      loopEnabled: true,
    });
    const badgeA = target.querySelector<HTMLElement>('.loop-badge-a')!;

    dispatchPointer(badgeA, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    // +100px at 200ms/px (200_000ms over 1000px) => +20_000ms.
    dispatchPointer(badgeA, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 600,
    });

    expect(badgeA.classList.contains('is-dragging')).toBe(true);
    expect(badgeA.getAttribute('aria-valuenow')).toBe('60000');
    await vi.waitFor(() => {
      expect(onUpdateLoopBounds).not.toHaveBeenCalled();
      expect(onSeek).not.toHaveBeenCalled();
    });

    dispatchPointer(badgeA, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 600,
    });
    expect(onUpdateLoopBounds).toHaveBeenCalledTimes(1);
    expect(onUpdateLoopBounds).toHaveBeenCalledWith(60_000, 100_000);
  });

  it('clamps a dragged loop badge to the 500ms minimum span', () => {
    const { onUpdateLoopBounds } = mountTimeline({
      loopBounds: { start_ms: 40_000, end_ms: 100_000 },
      loopEnabled: true,
    });
    const badgeA = target.querySelector<HTMLElement>('.loop-badge-a')!;

    dispatchPointer(badgeA, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    // +400px => +80_000ms would put A at 120_000, past B - 500.
    dispatchPointer(badgeA, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 900,
    });
    expect(badgeA.getAttribute('aria-valuenow')).toBe('99500');
    dispatchPointer(badgeA, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 900,
    });

    expect(onUpdateLoopBounds).toHaveBeenCalledTimes(1);
    expect(onUpdateLoopBounds).toHaveBeenCalledWith(99_500, 100_000);
  });

  it('reverts a loop badge drag on Escape without committing', async () => {
    const { onUpdateLoopBounds } = mountTimeline({
      loopBounds: { start_ms: 40_000, end_ms: 100_000 },
      loopEnabled: true,
    });
    const badgeA = target.querySelector<HTMLElement>('.loop-badge-a')!;

    dispatchPointer(badgeA, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(badgeA, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 600,
    });
    expect(badgeA.getAttribute('aria-valuenow')).toBe('60000');

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    flushSync();
    expect(badgeA.getAttribute('aria-valuenow')).toBe('40000');

    dispatchPointer(badgeA, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 600,
    });
    await vi.waitFor(() => {
      expect(onUpdateLoopBounds).not.toHaveBeenCalled();
    });
  });

  it('reverts a loop badge drag on pointercancel without committing', async () => {
    const { onUpdateLoopBounds } = mountTimeline({
      loopBounds: { start_ms: 40_000, end_ms: 100_000 },
      loopEnabled: true,
    });
    const badgeB = target.querySelector<HTMLElement>('.loop-badge-b')!;

    dispatchPointer(badgeB, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    dispatchPointer(badgeB, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 700,
    });
    expect(badgeB.getAttribute('aria-valuenow')).toBe('140000');

    dispatchPointer(badgeB, 'pointercancel', {
      button: 0,
      buttons: 0,
      clientX: 700,
    });
    dispatchPointer(badgeB, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: 700,
    });

    await vi.waitFor(() => {
      expect(onUpdateLoopBounds).not.toHaveBeenCalled();
    });
    expect(badgeB.getAttribute('aria-valuenow')).toBe('100000');
  });

  it('keeps a dragged loop badge mounted and clamped to the zoomed viewport edge', () => {
    const { onUpdateLoopBounds } = mountTimeline({
      positionMs: 120_000,
      loopBounds: { start_ms: 100_000, end_ms: 160_000 },
      loopEnabled: true,
    });
    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    )!;
    zoomInBtn.click();
    flushSync();

    const zoomWindow = computeViewportWindow(200_000, 1.5, 120_000);
    expect(zoomWindow.startMs).toBeGreaterThan(0);
    const badgeA = target.querySelector<HTMLElement>('.loop-badge-a')!;
    expect(badgeA).not.toBeNull();

    dispatchPointer(badgeA, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 400,
    });
    // Drag far left past viewport.startMs.
    dispatchPointer(badgeA, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: -600,
    });

    // Badge A remains mounted, dragging, and clamped to viewport.startMs.
    expect(target.querySelector('.loop-badge-a')).toBe(badgeA);
    expect(badgeA.classList.contains('is-dragging')).toBe(true);
    expect(Number(badgeA.getAttribute('aria-valuenow'))).toBe(
      Math.round(zoomWindow.startMs),
    );

    dispatchPointer(badgeA, 'pointerup', {
      button: 0,
      buttons: 0,
      clientX: -600,
    });
    expect(onUpdateLoopBounds).toHaveBeenCalledTimes(1);
    expect(onUpdateLoopBounds).toHaveBeenCalledWith(
      Math.round(zoomWindow.startMs),
      160_000,
    );
  });

  it('cancels an active loop badge drag and releases pointer capture when the track goes offline or changes', async () => {
    const props = $state({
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
      theme: 'dark' as const,
      loopBounds: { start_ms: 40_000, end_ms: 100_000 },
      loopEnabled: true,
      onSeek: vi.fn(),
      onSelectCheckpoint: vi.fn(),
      onUpdateCheckpoint: vi.fn(),
      onUpdateLoopBounds: vi.fn(),
      onHoverTimeChange: vi.fn(),
    });
    mounted = mount(WaveformTimeline, { target, props });
    flushSync();

    const lane = target.querySelector<HTMLElement>('.loop-lane')!;
    vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 20,
      width: 1000,
      height: 20,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const badgeA = target.querySelector<HTMLElement>('.loop-badge-a')!;
    const releasePointerCapture = vi.fn();
    Object.defineProperty(badgeA, 'releasePointerCapture', {
      value: releasePointerCapture,
      configurable: true,
    });
    Object.defineProperty(badgeA, 'hasPointerCapture', {
      value: () => true,
      configurable: true,
    });

    dispatchPointer(badgeA, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 400,
    });
    dispatchPointer(badgeA, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    expect(badgeA.classList.contains('is-dragging')).toBe(true);
    expect(badgeA.getAttribute('aria-valuenow')).toBe('60000');

    props.isOffline = true;
    flushSync();

    expect(releasePointerCapture).toHaveBeenCalledWith(1);
    expect(badgeA.classList.contains('is-dragging')).toBe(false);
    expect(badgeA.getAttribute('aria-valuenow')).toBe('40000');

    // Recover and verify track switch cancels mid-drag as well.
    props.isOffline = false;
    flushSync();
    releasePointerCapture.mockClear();

    dispatchPointer(badgeA, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientX: 400,
    });
    dispatchPointer(badgeA, 'pointermove', {
      button: 0,
      buttons: 1,
      clientX: 500,
    });
    expect(badgeA.classList.contains('is-dragging')).toBe(true);

    props.trackId = 't2';
    flushSync();

    expect(releasePointerCapture).toHaveBeenCalledWith(1);
    expect(badgeA.classList.contains('is-dragging')).toBe(false);
    await vi.waitFor(() => {
      expect(props.onUpdateLoopBounds).not.toHaveBeenCalled();
    });
  });

  it('renders ghosted loop markers without a wash when disabled and the cerulean wash when enabled', () => {
    mountTimeline({
      loopBounds: { start_ms: 40_000, end_ms: 100_000 },
      loopEnabled: false,
    });

    expect(
      target.querySelector('.loop-badge-a')?.classList.contains('is-ghosted'),
    ).toBe(true);
    expect(
      target.querySelector('.loop-badge-b')?.classList.contains('is-ghosted'),
    ).toBe(true);
    expect(target.querySelector('.loop-wash')).toBeNull();
    expect(target.querySelector('.loop-dim')).toBeNull();
    expect(
      target.querySelector('.overview-loop-span.is-ghosted'),
    ).not.toBeNull();

    unmount(mounted!);
    mounted = null;
    mountTimeline({
      loopBounds: { start_ms: 40_000, end_ms: 100_000 },
      loopEnabled: true,
    });

    expect(
      target.querySelector('.loop-badge-a')?.classList.contains('is-ghosted'),
    ).toBe(false);
    expect(target.querySelector('.loop-wash')).not.toBeNull();
    expect(target.querySelectorAll('.loop-dim')).toHaveLength(2);
    expect(target.querySelector('.overview-loop-span.is-ghosted')).toBeNull();
  });

  it('omits any floating count-in badge on the waveform stage during negative pre-roll while holding the playhead armed at 0:00', () => {
    mountTimeline({ positionMs: -1_500 });

    expect(target.querySelector('#waveform-stage')).not.toBeNull();
    expect(target.querySelectorAll('.ruler-tick')).toHaveLength(6);
    const playhead = target.querySelector<HTMLElement>('#playhead-needle');
    expect(playhead).not.toBeNull();
    expect(playhead?.style.transform).toBe('translate3d(0%, 0, 0)');

    expect(target.querySelector('.preroll-badge')).toBeNull();
    expect(target.querySelector('[role="status"]')).toBeNull();
    expect(target.textContent).not.toContain('Count-in');
  });

  it('does not auto-follow the zoomed viewport while dragging the overview scrubber and resumes after release', () => {
    const props = $state({
      trackId: 't1',
      waveform: sampleWaveform,
      positionMs: 100_000,
      durationMs: 200_000,
      checkpoints: [
        makeCheckpoint('cp1', 'Intro', 0),
        makeCheckpoint('cp2', 'Bridge', 100_000),
      ],
      activeCheckpointId: 'cp1',
      trackDefaultBpm: 120,
      isOffline: false,
      theme: 'dark' as const,
      onSeek: vi.fn(),
      onSelectCheckpoint: vi.fn(),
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
    const overview = target.querySelector<HTMLElement>(
      '.overview-scrubber',
    ) as HTMLElement;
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

    const zoomInBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in waveform"]',
    ) as HTMLButtonElement;
    zoomInBtn.click();
    zoomInBtn.click();
    flushSync();

    const readTicks = () =>
      Array.from(target.querySelectorAll<HTMLElement>('.ruler-tick')).map(
        (el) => el.textContent?.trim(),
      );
    const zoomedTicks = readTicks();
    expect(zoomedTicks[0]).not.toBe('00:00.0');

    overview.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 1,
        pointerId: 1,
        clientX: 500,
      }),
    );
    flushSync();

    // Move playhead far outside the zoomed viewport while scrubbing is active.
    props.positionMs = 190_000;
    flushSync();
    expect(readTicks()).toEqual(zoomedTicks);

    // Release the overview scrub; subsequent out-of-window playhead movement auto-follows.
    overview.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 0,
        pointerId: 1,
        clientX: 500,
      }),
    );
    flushSync();

    props.positionMs = 195_000;
    flushSync();
    expect(readTicks()).not.toEqual(zoomedTicks);
    expect(readTicks()[readTicks().length - 1]).toBe(formatTimecode(200_000));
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
      mountTimeline();
      const mainCanvas =
        target.querySelector<HTMLCanvasElement>('.waveform-canvas');
      const mainPaints = () =>
        paintSpy.mock.calls.filter(([canvas]) => canvas === mainCanvas).length;
      paintSpy.mockClear();

      // Hidden visibilitychange must not schedule a repaint.
      document.dispatchEvent(new Event('visibilitychange'));
      expect(rafSpy).not.toHaveBeenCalled();
      expect(paintSpy).not.toHaveBeenCalled();

      // Positive control: visible visibilitychange schedules independently.
      hiddenSpy.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      const callsAfterVisible = rafSpy.mock.calls.length;
      expect(callsAfterVisible).toBeGreaterThan(0);
      expect(mainPaints()).toBe(0);
      flushFrames(16);
      expect(mainPaints()).toBe(1);

      // Positive control: window focus schedules independently.
      window.dispatchEvent(new Event('focus'));
      const callsAfterFocus = rafSpy.mock.calls.length;
      expect(callsAfterFocus).toBeGreaterThan(callsAfterVisible);
      expect(mainPaints()).toBe(1);
      flushFrames(32);
      expect(mainPaints()).toBe(2);

      // Coalescing: duplicate events before the frame runs queue only one repaint.
      document.dispatchEvent(new Event('selectionchange'));
      const callsAfterSelection = rafSpy.mock.calls.length;
      expect(callsAfterSelection).toBeGreaterThan(callsAfterFocus);
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(rafSpy).toHaveBeenCalledTimes(callsAfterSelection);
      expect(mainPaints()).toBe(2);
      flushFrames(48);
      expect(mainPaints()).toBe(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cancels queued canvas repaint animation frames on unmount', () => {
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

    try {
      mountTimeline();
      document.dispatchEvent(new Event('selectionchange'));
      const pendingIds = Array.from(queued.keys());
      expect(pendingIds.length).toBeGreaterThan(0);
      expect(cancelSpy).not.toHaveBeenCalled();

      unmount(mounted!);
      mounted = null;
      for (const id of pendingIds) {
        expect(cancelSpy).toHaveBeenCalledWith(id);
      }
      expect(queued.size).toBe(0);

      const callsAtUnmount = rafSpy.mock.calls.length;
      window.dispatchEvent(new Event('focus'));
      expect(rafSpy).toHaveBeenCalledTimes(callsAtUnmount);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
