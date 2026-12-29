import { describe, expect, it, vi } from 'vitest';
import type { Checkpoint } from './api';
import {
  advanceInterpolatedPosition,
  anchorZoomCenter,
  applyContinuousZoom,
  computeBeatGridTickPositionsMs,
  computeCueTickPositionsMs,
  computeViewportWindow,
  effectiveMaxZoom,
  getVisibleCheckpoints,
  middleTruncatePath,
  msToX,
  normalizeWheelDelta,
  paintWaveformCanvas,
  PINCH_ZOOM_SENSITIVITY,
  renderWaveformBars,
  resolveWaveformWheelAction,
  WHEEL_LINE_PX,
  WHEEL_PAGE_PX,
  WHEEL_ZOOM_SENSITIVITY,
  MAX_WHEEL_DELTA_PX,
  type WaveformWheelAction,
  type WaveformWheelInput,
  xToMs,
  zoomStep,
} from './waveform-math';

function makeCp(
  id: string,
  timestampMs: number,
  overrides: Partial<Checkpoint> = {},
): Checkpoint {
  return {
    id,
    track_id: 't1',
    name: id,
    timestamp_ms: timestampMs,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
    ...overrides,
  };
}

describe('waveform math helpers', () => {
  it('keeps zoomed viewport windows clamped within the track bounds', () => {
    expect(computeViewportWindow(200_000, 1, 100_000)).toEqual({
      startMs: 0,
      endMs: 200_000,
    });
    expect(computeViewportWindow(200_000, 4, 5_000)).toEqual({
      startMs: 0,
      endMs: 50_000,
    });
    expect(computeViewportWindow(200_000, 4, 195_000)).toEqual({
      startMs: 150_000,
      endMs: 200_000,
    });
  });

  it('returns an empty viewport window when track duration is non-positive or non-finite', () => {
    expect(computeViewportWindow(0, 4, 1_000)).toEqual({
      startMs: 0,
      endMs: 0,
    });
    expect(computeViewportWindow(-5_000, 4, 1_000)).toEqual({
      startMs: 0,
      endMs: 0,
    });
    expect(computeViewportWindow(Number.NaN, 4, 1_000)).toEqual({
      startMs: 0,
      endMs: 0,
    });
  });

  it('caps maximum zoom according to track duration and 1.5s minimum window', () => {
    expect(effectiveMaxZoom(15_000)).toBe(10);
    expect(effectiveMaxZoom(200_000)).toBe(32);
    expect(effectiveMaxZoom(0)).toBe(1);
  });

  it('keeps the focal timestamp anchored at the same relative viewport position when zooming', () => {
    // Cursor at 25% of [0, 200_000] = 50_000ms, zooming into a 50_000ms span.
    const nextCenter = anchorZoomCenter(50_000, 0, 200_000, 50_000, 200_000);
    const nextWindow = computeViewportWindow(200_000, 4, nextCenter);
    const focalPctAfter =
      (50_000 - nextWindow.startMs) / (nextWindow.endMs - nextWindow.startMs);
    expect(focalPctAfter).toBeCloseTo(0.25, 5);
  });

  it('clamps zoom steps between 1x and the maximum limit', () => {
    expect(zoomStep(1, 'out')).toBe(1);
    expect(zoomStep(30, 'in', 32)).toBe(32);
    expect(zoomStep(Number.NaN, 'in', Number.NaN)).toBe(1.5);
    expect(zoomStep(8, 'fit')).toBe(1);
  });

  it('normalizes wheel deltas across pixel, line, and page modes and clamps spikes', () => {
    expect(normalizeWheelDelta(-12, 0)).toBe(-12);
    expect(normalizeWheelDelta(-3, 1)).toBe(-3 * WHEEL_LINE_PX);
    expect(normalizeWheelDelta(1, 2)).toBe(WHEEL_PAGE_PX);
    expect(normalizeWheelDelta(-5_000, 0)).toBe(-MAX_WHEEL_DELTA_PX);
    expect(normalizeWheelDelta(5_000, 0)).toBe(MAX_WHEEL_DELTA_PX);
    expect(normalizeWheelDelta(0, 1)).toBe(0);
    expect(normalizeWheelDelta(Number.NaN, 0)).toBe(0);
    expect(normalizeWheelDelta(Number.POSITIVE_INFINITY, 0)).toBe(0);
  });

  it('applies a smooth, monotonic exponential zoom curve clamped to [1, maxZoom]', () => {
    const fine = applyContinuousZoom(2, -10, 32);
    const medium = applyContinuousZoom(2, -50, 32);
    const large = applyContinuousZoom(2, -100, 32);
    expect(fine).toBeGreaterThan(2);
    expect(medium).toBeGreaterThan(fine);
    expect(large).toBeGreaterThan(medium);

    const out = applyContinuousZoom(large, 100, 32);
    expect(out).toBeCloseTo(2, 6);

    expect(applyContinuousZoom(1, 100, 32)).toBe(1);
    expect(applyContinuousZoom(30, -400, 32)).toBe(32);
    expect(applyContinuousZoom(4, 0, 32)).toBe(4);
    expect(applyContinuousZoom(4, Number.NaN, 32)).toBe(4);
    expect(applyContinuousZoom(4, -50, 32, 0)).toBe(4);
  });

  it('maps timestamps to horizontal pixels and returns 0 when inputs are non-finite', () => {
    expect(msToX(40_000, 20_000, 60_000, 800)).toBe(400);
    expect(msToX(40_000, 20_000, 60_000, Number.NaN)).toBe(0);
  });

  it('maps horizontal pixels back to clamped millisecond timestamps', () => {
    expect(xToMs(400, 20_000, 60_000, 800)).toBe(40_000);
    expect(xToMs(-25, 20_000, 60_000, 800)).toBe(20_000);
    expect(xToMs(1200, 20_000, 60_000, 800)).toBe(60_000);
  });

  it('filters visible checkpoint flags inclusively within the zoomed range', () => {
    const cps = [
      makeCp('before', 10_000),
      makeCp('start', 20_000),
      makeCp('mid', 35_000),
      makeCp('end', 70_000),
      makeCp('after', 90_000),
    ];
    expect(getVisibleCheckpoints(cps, 20_000, 70_000).map((c) => c.id)).toEqual(
      ['start', 'mid', 'end'],
    );
  });

  it('schedules pre-cue beat ticks only when the count-in fits after the previous checkpoint', () => {
    const cps = [
      makeCp('verse', 10_000, { cue_during_playback: true, count_in_beats: 4 }),
      makeCp('intro', 1_000, { cue_during_playback: true, count_in_beats: 4 }),
    ];
    expect(computeCueTickPositionsMs(cps, 120)).toEqual([
      8_000, 8_500, 9_000, 9_500,
    ]);
  });

  it('uses valid checkpoint BPM overrides when scheduling pre-cue ticks', () => {
    const cps = [
      makeCp('chorus', 20_000, {
        cue_during_playback: true,
        bpm_override: 60,
        count_in_beats: 2,
      }),
    ];
    expect(computeCueTickPositionsMs(cps, 120)).toEqual([18_000, 19_000]);
  });

  it('ignores checkpoints with oversized count-in beat counts when scheduling pre-cue ticks', () => {
    const cps = [
      makeCp('huge', 50_000, {
        cue_during_playback: true,
        count_in_beats: 90,
      }),
    ];
    expect(computeCueTickPositionsMs(cps, 120)).toEqual([]);
  });

  it('computes visual beat-grid ticks for cue-enabled and cue-disabled checkpoints alike', () => {
    const cps = [
      makeCp('cued', 10_000, { cue_during_playback: true, count_in_beats: 4 }),
      makeCp('uncued', 20_000, {
        cue_during_playback: false,
        count_in_beats: 2,
      }),
      makeCp('no-count-in', 30_000, {
        cue_during_playback: false,
        count_in_beats: 0,
      }),
    ];
    // 120 BPM -> 500ms per beat. The cue-disabled checkpoint still contributes
    // its two count-in beats to the visual grid; the zero-count-in checkpoint
    // contributes nothing.
    expect(computeBeatGridTickPositionsMs(cps, 120)).toEqual([
      8_000, 8_500, 9_000, 9_500, 19_000, 19_500,
    ]);
    // Audible cue scheduling is untouched: only the cue-enabled checkpoint.
    expect(computeCueTickPositionsMs(cps, 120)).toEqual([
      8_000, 8_500, 9_000, 9_500,
    ]);
  });

  it('applies the same prior-checkpoint gap rule to visual beat-grid ticks', () => {
    const cps = [
      makeCp('fits', 10_000, { count_in_beats: 4 }),
      // 4 beats at 120 BPM need 2000ms, but only 500ms follow the prior
      // checkpoint, so this count-in is skipped for the grid exactly like it
      // would be for audible cues.
      makeCp('overlaps', 10_500, { count_in_beats: 4 }),
    ];
    expect(computeBeatGridTickPositionsMs(cps, 120)).toEqual([
      8_000, 8_500, 9_000, 9_500,
    ]);
    expect(computeBeatGridTickPositionsMs(cps, null)).toEqual([]);
  });

  it('advances playback interpolation smoothly without overshooting large deltas or track end', () => {
    expect(advanceInterpolatedPosition(1_000, 350, true, 10_000)).toBe(1_100);
    expect(advanceInterpolatedPosition(9_980, 50, true, 10_000)).toBe(10_000);
    expect(advanceInterpolatedPosition(0, 16, true, 0)).toBe(0);
    expect(advanceInterpolatedPosition(1_000, 50, false, 10_000)).toBe(1_000);
  });

  it('scales interpolated playhead delta by tempoRatio and clamps to track end', () => {
    expect(advanceInterpolatedPosition(1_000, 80, true, 10_000, 0.5)).toBe(
      1_040,
    );
    expect(advanceInterpolatedPosition(1_000, 80, true, 10_000, 1.25)).toBe(
      1_100,
    );
    expect(advanceInterpolatedPosition(9_950, 80, true, 10_000, 1.25)).toBe(
      10_000,
    );
    expect(advanceInterpolatedPosition(1_000, 50, true, 10_000, 0)).toBe(1_050);
    expect(
      advanceInterpolatedPosition(1_000, 50, true, 10_000, Number.NaN),
    ).toBe(1_050);
  });

  it('skips waveform drawing when dimensions are zero or non-finite or peaks are empty', () => {
    const fillRect = () => {
      throw new Error('should not draw');
    };
    const fakeCtx = {
      save: () => {},
      restore: () => {},
      fillRect,
    } as unknown as CanvasRenderingContext2D;

    const cases = [
      { width: 0, height: 100, peaks: [0.5], rms: [0.2] },
      { width: 100, height: 0, peaks: [0.5], rms: [0.2] },
      { width: Number.NaN, height: 100, peaks: [0.5], rms: [0.2] },
      {
        width: 100,
        height: Number.POSITIVE_INFINITY,
        peaks: [0.5],
        rms: [0.2],
      },
      { width: 100, height: 100, peaks: [], rms: [] },
    ];

    for (const c of cases) {
      expect(() =>
        renderWaveformBars(fakeCtx, {
          ...c,
          colors: { peakColor: '#fff', rmsColor: '#aaa' },
        }),
      ).not.toThrow();
    }
  });

  it('middle-truncates long file paths while leaving short paths intact', () => {
    expect(middleTruncatePath('/music/short.flac', 40)).toBe(
      '/music/short.flac',
    );
    const truncated = middleTruncatePath(
      '/Volumes/music/Piano/Practice/Alicia_Piano_Transcription.flac',
      40,
    );
    expect(truncated.length).toBe(40);
    expect(truncated).toContain('…');
    expect(
      truncated.endsWith('Alicia_Piano_Transcription.flac'.slice(-20)),
    ).toBe(true);
  });

  it('aligns zoomed waveform bars with msToX and batches peak bars before RMS bars', () => {
    const drawn: Array<{ color: string; x: number }> = [];
    const ctxState = {
      fillStyle: '',
      save: () => {},
      restore: () => {},
      fillRect(x: number) {
        drawn.push({ color: String(ctxState.fillStyle), x });
      },
    };
    const fakeCtx = ctxState as unknown as CanvasRenderingContext2D;

    const peaks = [0.2, 0.4, 0.6, 0.8, 0.5, 0.3, 0.7, 0.9, 0.4, 0.6];
    const rms = peaks.map((p) => p * 0.5);
    const width = 400;
    const durationMs = 10_000;
    const startRatio = 0.25; // mid-bucket 2 ([0.2, 0.3))
    const endRatio = 0.75;

    renderWaveformBars(fakeCtx, {
      width,
      height: 100,
      peaks,
      rms,
      startRatio,
      endRatio,
      colors: { peakColor: '#fff', rmsColor: '#aaa' },
    });

    const bucketCount = 6; // buckets 2..7 inclusive
    expect(drawn).toHaveLength(bucketCount * 2);
    const peakDraws = drawn.slice(0, bucketCount);
    const rmsDraws = drawn.slice(bucketCount);
    expect(peakDraws.every((entry) => entry.color === '#fff')).toBe(true);
    expect(rmsDraws.every((entry) => entry.color === '#aaa')).toBe(true);

    const bucket2ExpectedX = msToX(
      (2 / peaks.length) * durationMs,
      startRatio * durationMs,
      endRatio * durationMs,
      width,
    );
    const bucket3ExpectedX = msToX(
      (3 / peaks.length) * durationMs,
      startRatio * durationMs,
      endRatio * durationMs,
      width,
    );
    expect(peakDraws[0].x).toBeCloseTo(bucket2ExpectedX, 5);
    expect(peakDraws[1].x).toBeCloseTo(bucket3ExpectedX, 5);
    expect(rmsDraws[0].x).toBeCloseTo(bucket2ExpectedX, 5);
    expect(rmsDraws[1].x).toBeCloseTo(bucket3ExpectedX, 5);
  });

  it('skips canvas backing-store reassignment when dimensions are unchanged while still clearing and redrawing', () => {
    const originalDpr = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      value: 2,
    });
    try {
      let backingWidth = 0;
      let backingHeight = 0;
      const widthSetter = vi.fn((value: number) => {
        backingWidth = value;
      });
      const heightSetter = vi.fn((value: number) => {
        backingHeight = value;
      });
      const setTransform = vi.fn();
      const clearRect = vi.fn();
      const fillRect = vi.fn();
      const fakeCtx = {
        fillStyle: '',
        setTransform,
        clearRect,
        save: vi.fn(),
        restore: vi.fn(),
        fillRect,
      } as unknown as CanvasRenderingContext2D;

      const canvas = {
        getContext: vi.fn(() => fakeCtx),
      } as unknown as HTMLCanvasElement;
      Object.defineProperty(canvas, 'width', {
        get: () => backingWidth,
        set: widthSetter,
      });
      Object.defineProperty(canvas, 'height', {
        get: () => backingHeight,
        set: heightSetter,
      });

      const host = document.createElement('div');
      Object.defineProperty(host, 'clientWidth', {
        configurable: true,
        value: 300,
      });
      Object.defineProperty(host, 'clientHeight', {
        configurable: true,
        value: 100,
      });

      paintWaveformCanvas(canvas, host, {
        fallbackWidth: 300,
        fallbackHeight: 100,
        peaks: [0.5, 0.8],
        rms: [0.25, 0.4],
      });
      expect(widthSetter).toHaveBeenCalledTimes(1);
      expect(heightSetter).toHaveBeenCalledTimes(1);
      expect(widthSetter).toHaveBeenLastCalledWith(600);
      expect(heightSetter).toHaveBeenLastCalledWith(200);
      expect(setTransform).toHaveBeenCalledTimes(1);
      expect(clearRect).toHaveBeenCalledTimes(1);
      expect(fillRect).toHaveBeenCalledTimes(4);

      paintWaveformCanvas(canvas, host, {
        fallbackWidth: 300,
        fallbackHeight: 100,
        peaks: [0.4, 0.9],
        rms: [0.2, 0.45],
      });
      expect(widthSetter).toHaveBeenCalledTimes(1);
      expect(heightSetter).toHaveBeenCalledTimes(1);
      expect(setTransform).toHaveBeenCalledTimes(2);
      expect(clearRect).toHaveBeenCalledTimes(2);
      expect(fillRect).toHaveBeenCalledTimes(8);

      const resizedHost = document.createElement('div');
      Object.defineProperty(resizedHost, 'clientWidth', {
        configurable: true,
        value: 400,
      });
      Object.defineProperty(resizedHost, 'clientHeight', {
        configurable: true,
        value: 100,
      });
      paintWaveformCanvas(canvas, resizedHost, {
        fallbackWidth: 400,
        fallbackHeight: 100,
        peaks: [0.4, 0.9],
        rms: [0.2, 0.45],
      });
      expect(widthSetter).toHaveBeenCalledTimes(2);
      expect(widthSetter).toHaveBeenLastCalledWith(800);
      expect(heightSetter).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        value: originalDpr,
      });
    }
  });
});

describe('resolveWaveformWheelAction', () => {
  const wheelMatrix: Array<{
    name: string;
    input: WaveformWheelInput;
    expected: Record<'pan' | 'zoom', WaveformWheelAction>;
  }> = [
    {
      name: 'small trackpad pinch',
      input: { deltaX: 0, deltaY: -12, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -12,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
        zoom: {
          kind: 'zoom',
          deltaPx: -12,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
      },
    },
    {
      name: 'boundary integer trackpad pinch (-49)',
      input: { deltaX: 0, deltaY: -49, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -49,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
        zoom: {
          kind: 'zoom',
          deltaPx: -49,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
      },
    },
    {
      name: 'fractional trackpad pinch',
      input: { deltaX: 0, deltaY: -4.5, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -4.5,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
        zoom: {
          kind: 'zoom',
          deltaPx: -4.5,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
      },
    },
    {
      name: 'fast non-integer trackpad pinch',
      input: { deltaX: 0, deltaY: -55.5, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -55.5,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
        zoom: {
          kind: 'zoom',
          deltaPx: -55.5,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
      },
    },
    {
      name: 'trackpad pinch with slight horizontal drift',
      input: { deltaX: 20, deltaY: -12, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -12,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
        zoom: {
          kind: 'zoom',
          deltaPx: -12,
          sensitivity: PINCH_ZOOM_SENSITIVITY,
        },
      },
    },
    {
      name: 'Cmd + trackpad scroll',
      input: { deltaX: 0, deltaY: -12, deltaMode: 0, metaKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -12,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
        zoom: { kind: 'pan', deltaPx: -12 },
      },
    },
    {
      name: 'Cmd + mouse wheel (pixel mode)',
      input: { deltaX: 0, deltaY: -120, deltaMode: 0, metaKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -120,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
        zoom: { kind: 'pan', deltaPx: -120 },
      },
    },
    {
      name: 'Cmd + mouse wheel (line mode)',
      input: { deltaX: 0, deltaY: -3, deltaMode: 1, metaKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -3 * WHEEL_LINE_PX,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
        zoom: { kind: 'pan', deltaPx: -3 * WHEEL_LINE_PX },
      },
    },
    {
      name: 'discrete Ctrl + mouse wheel (line mode)',
      input: { deltaX: 0, deltaY: -3, deltaMode: 1, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -3 * WHEEL_LINE_PX,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
        zoom: { kind: 'pan', deltaPx: -3 * WHEEL_LINE_PX },
      },
    },
    {
      name: 'discrete Ctrl + mouse wheel (pixel mode -50 boundary)',
      input: { deltaX: 0, deltaY: -50, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -50,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
        zoom: { kind: 'pan', deltaPx: -50 },
      },
    },
    {
      name: 'discrete Ctrl + mouse wheel (pixel mode)',
      input: { deltaX: 0, deltaY: -120, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -120,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
        zoom: { kind: 'pan', deltaPx: -120 },
      },
    },
    {
      name: 'Ctrl + Cmd + vertical scroll',
      input: {
        deltaX: 0,
        deltaY: -12,
        deltaMode: 0,
        ctrlKey: true,
        metaKey: true,
      },
      expected: {
        pan: {
          kind: 'zoom',
          deltaPx: -12,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
        zoom: { kind: 'pan', deltaPx: -12 },
      },
    },
    {
      name: 'plain vertical scroll',
      input: { deltaX: 0, deltaY: -100, deltaMode: 0 },
      expected: {
        pan: { kind: 'pan', deltaPx: -100 },
        zoom: {
          kind: 'zoom',
          deltaPx: -100,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        },
      },
    },
    {
      name: 'Shift + vertical scroll',
      input: { deltaX: 0, deltaY: 120, deltaMode: 0, shiftKey: true },
      expected: {
        pan: { kind: 'pan', deltaPx: 120 },
        zoom: { kind: 'pan', deltaPx: 120 },
      },
    },
    {
      name: 'Ctrl + Shift + small pixel scroll',
      input: {
        deltaX: 0,
        deltaY: 12,
        deltaMode: 0,
        ctrlKey: true,
        shiftKey: true,
      },
      expected: {
        pan: { kind: 'pan', deltaPx: 12 },
        zoom: { kind: 'pan', deltaPx: 12 },
      },
    },
    {
      name: 'Ctrl + Shift + fractional pixel scroll',
      input: {
        deltaX: 0,
        deltaY: -4.5,
        deltaMode: 0,
        ctrlKey: true,
        shiftKey: true,
      },
      expected: {
        pan: { kind: 'pan', deltaPx: -4.5 },
        zoom: { kind: 'pan', deltaPx: -4.5 },
      },
    },
    {
      name: 'horizontal swipe',
      input: { deltaX: 48, deltaY: 10, deltaMode: 0 },
      expected: {
        pan: { kind: 'pan', deltaPx: 48 },
        zoom: { kind: 'pan', deltaPx: 48 },
      },
    },
    {
      name: 'horizontal swipe while holding Ctrl',
      input: { deltaX: 20, deltaY: 0, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: { kind: 'pan', deltaPx: 20 },
        zoom: { kind: 'pan', deltaPx: 20 },
      },
    },
    {
      name: 'zero delta',
      input: { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: true },
      expected: {
        pan: { kind: 'none' },
        zoom: { kind: 'none' },
      },
    },
    {
      name: 'non-finite delta',
      input: {
        deltaX: Number.NaN,
        deltaY: Number.POSITIVE_INFINITY,
        deltaMode: 0,
        ctrlKey: true,
      },
      expected: {
        pan: { kind: 'none' },
        zoom: { kind: 'none' },
      },
    },
  ];

  const modes: Array<'pan' | 'zoom'> = ['pan', 'zoom'];
  const cases = modes.flatMap((mode) =>
    wheelMatrix.map((entry) => ({
      mode,
      name: entry.name,
      input: entry.input,
      expected: entry.expected[mode],
    })),
  );

  it.each(cases)('routes $name in $mode mode', ({ mode, input, expected }) => {
    expect(resolveWaveformWheelAction(input, mode)).toEqual(expected);
  });
});
