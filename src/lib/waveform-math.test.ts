import { describe, expect, it, vi } from 'vitest';
import type { Checkpoint } from './api';
import {
  advanceInterpolatedPosition,
  computeCueTickPositionsMs,
  computeViewportWindow,
  getVisibleCheckpoints,
  msToX,
  renderWaveformBars,
  xToMs,
  zoomStep,
} from './waveform-math';

function makeCheckpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  return {
    id: 'cp-1',
    track_id: 'track-1',
    name: 'Chorus',
    timestamp_ms: 20_000,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
    ...overrides,
  };
}

describe('waveform-math', () => {
  it('clamps zoomed viewport bounds inside track duration across start, middle, and end', () => {
    expect(computeViewportWindow(120_000, 4, 0)).toEqual({
      startMs: 0,
      endMs: 30_000,
      spanMs: 30_000,
    });
    expect(computeViewportWindow(120_000, 4, 60_000)).toEqual({
      startMs: 45_000,
      endMs: 75_000,
      spanMs: 30_000,
    });
    expect(computeViewportWindow(120_000, 4, 120_000)).toEqual({
      startMs: 90_000,
      endMs: 120_000,
      spanMs: 30_000,
    });
  });

  it('returns a zero-span window when track duration is non-positive or non-finite', () => {
    expect(computeViewportWindow(0, 4, 100)).toEqual({
      startMs: 0,
      endMs: 0,
      spanMs: 0,
    });
    expect(computeViewportWindow(Number.NaN, 4, 100)).toEqual({
      startMs: 0,
      endMs: 0,
      spanMs: 0,
    });
  });

  it('caps zoom steps at 32x when zooming in repeatedly', () => {
    let z = 1;
    for (let i = 0; i < 12; i += 1) {
      z = zoomStep(z, 'in');
    }
    expect(z).toBe(32);
  });

  it('floors zoom steps at 1x when zooming out repeatedly', () => {
    let z = 32;
    for (let i = 0; i < 12; i += 1) {
      z = zoomStep(z, 'out');
    }
    expect(z).toBe(1);
  });

  it('converts timestamps to pixel positions and back accurately inside a zoomed viewport', () => {
    const x = msToX(45_000, 30_000, 60_000, 600);
    expect(x).toBe(300);
    expect(xToMs(x, 30_000, 60_000, 600)).toBe(45_000);
  });

  it('clamps pointer coordinates outside the waveform edges to viewport start and end', () => {
    expect(xToMs(-20, 30_000, 60_000, 600)).toBe(30_000);
    expect(xToMs(900, 30_000, 60_000, 600)).toBe(60_000);
  });

  it('returns only checkpoints inside the visible viewport sorted chronologically', () => {
    const visible = getVisibleCheckpoints(
      [
        makeCheckpoint({ id: 'before', timestamp_ms: 9_000 }),
        makeCheckpoint({ id: 'late', timestamp_ms: 40_000 }),
        makeCheckpoint({ id: 'early', timestamp_ms: 15_000 }),
        makeCheckpoint({ id: 'after', timestamp_ms: 55_000 }),
      ],
      10_000,
      50_000,
    );

    expect(visible.map((cp) => cp.id)).toEqual(['early', 'late']);
  });

  it('computes playback cue ticks from checkpoint tempo when an override is set', () => {
    const ticks = computeCueTickPositionsMs(
      [
        makeCheckpoint({
          id: 'cp-1',
          timestamp_ms: 10_000,
          count_in_beats: 4,
          cue_during_playback: true,
          bpm_override: 120,
        }),
      ],
      100,
    );

    expect(ticks.map((t) => t.timestampMs)).toEqual([
      8_000, 8_500, 9_000, 9_500,
    ]);
    expect(ticks[0].accent).toBe(true);
    expect(ticks[1].accent).toBe(false);
  });

  it('falls back to track tempo for playback cue ticks when checkpoint tempo is unset', () => {
    const ticks = computeCueTickPositionsMs(
      [
        makeCheckpoint({
          id: 'cp-1',
          timestamp_ms: 10_000,
          count_in_beats: 2,
          cue_during_playback: true,
          bpm_override: null,
        }),
      ],
      120,
    );

    expect(ticks.map((t) => t.timestampMs)).toEqual([9_000, 9_500]);
  });

  it('omits playback cue ticks when lead-in beats do not fit after the previous checkpoint', () => {
    const ticks = computeCueTickPositionsMs(
      [
        makeCheckpoint({ id: 'first', timestamp_ms: 10_000 }),
        makeCheckpoint({
          id: 'second',
          timestamp_ms: 11_000,
          count_in_beats: 4,
          cue_during_playback: true,
          bpm_override: 120,
        }),
      ],
      120,
    );

    expect(ticks).toEqual([]);
  });

  it('omits playback cue ticks when playback cueing is off or no tempo is available', () => {
    const ticks = computeCueTickPositionsMs(
      [
        makeCheckpoint({
          id: 'off',
          timestamp_ms: 10_000,
          cue_during_playback: false,
          bpm_override: 120,
        }),
        makeCheckpoint({
          id: 'no-bpm',
          timestamp_ms: 30_000,
          cue_during_playback: true,
          bpm_override: null,
        }),
      ],
      null,
    );

    expect(ticks).toEqual([]);
  });

  it('caps playhead step jumps at 100ms per animation frame while playing', () => {
    expect(advanceInterpolatedPosition(5_000, 16, 60_000, true)).toBe(5_016);
    expect(advanceInterpolatedPosition(5_000, 400, 60_000, true)).toBe(5_100);
    expect(advanceInterpolatedPosition(59_950, 80, 60_000, true)).toBe(60_000);
  });

  it('holds playhead steady when paused even when frame time elapses', () => {
    expect(advanceInterpolatedPosition(5_000, 16, 60_000, false)).toBe(5_000);
  });

  it('advances negative count-in pre-roll positions smoothly toward zero during playback', () => {
    expect(advanceInterpolatedPosition(-1_500, 20, 60_000, true)).toBe(-1_480);
  });

  it('renders louder outer peak bars than inner RMS bars alongside checkpoint hairlines and a 2px playhead', () => {
    const peakHeights: number[] = [];
    const rmsHeights: number[] = [];
    const rectCalls: Array<{ x: number; w: number; fillStyle: string }> = [];
    let currentFillStyle = '';

    const fakeCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn((x: number, _y: number, w: number, h: number) => {
        rectCalls.push({ x, w, fillStyle: currentFillStyle });
        if (currentFillStyle === '#464e5e') {
          peakHeights.push(h);
        } else if (currentFillStyle === '#848da0') {
          rmsHeights.push(h);
        }
      }),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      get fillStyle() {
        return currentFillStyle;
      },
      set fillStyle(val: string) {
        currentFillStyle = val;
      },
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    renderWaveformBars(fakeCtx, {
      peaks: [0.8, 0.8, 0.8, 0.8],
      rms: [0.3, 0.3, 0.3, 0.3],
      durationMs: 40_000,
      startMs: 0,
      endMs: 40_000,
      width: 20,
      height: 60,
      peakColor: '#464e5e',
      rmsColor: '#848da0',
      playheadMs: 40_000,
      playheadColor: '#f5f6f8',
      checkpointTicksMs: [40_000],
      checkpointTickColor: '#e59a38',
    });

    expect(peakHeights[0]).toBeGreaterThan(rmsHeights[0]);
    expect(
      rectCalls.find((call) => call.fillStyle === '#e59a38'),
    ).toMatchObject({ x: 19, w: 1 });
    expect(
      rectCalls.find((call) => call.fillStyle === '#f5f6f8'),
    ).toMatchObject({ x: 18, w: 2 });
  });

  it('ignores non-finite dimensions when drawing the waveform canvas', () => {
    const clearRect = vi.fn();
    const fakeCtx = {
      clearRect,
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    renderWaveformBars(fakeCtx, {
      peaks: [0.5],
      rms: [0.2],
      durationMs: 10_000,
      startMs: 0,
      endMs: 10_000,
      width: Number.POSITIVE_INFINITY,
      height: 60,
      peakColor: '#464e5e',
      rmsColor: '#848da0',
      playheadMs: 0,
      playheadColor: '#f5f6f8',
    });

    expect(clearRect).not.toHaveBeenCalled();
  });
});
