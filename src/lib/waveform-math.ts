import type { Checkpoint } from './api';
import { clampNumeric } from './format';

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 32;
export const MAX_FRAME_DELTA_MS = 100;
export const OVERVIEW_HEIGHT_PX = 44;

const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32] as const;
const MAX_COUNT_IN_BEATS = 64;
const MAX_SCHEDULE_SPAN_MS = 1_000_000_000_000;

export interface ViewportWindow {
  startMs: number;
  endMs: number;
  spanMs: number;
}

export interface CueTick {
  checkpointId: string;
  timestampMs: number;
  beatIndex: number;
  accent: boolean;
}

export interface RenderWaveformOptions {
  peaks: readonly number[];
  rms: readonly number[];
  durationMs: number;
  startMs: number;
  endMs: number;
  width: number;
  height: number;
  peakColor: string;
  rmsColor: string;
  playheadMs: number;
  playheadColor: string;
  cueTicksMs?: readonly number[];
  cueTickColor?: string;
  checkpointTicksMs?: readonly number[];
  checkpointTickColor?: string;
}

/**
 * Computes clamped `[startMs, endMs]` bounds for a zoom factor and desired center timestamp.
 */
export function computeViewportWindow(
  durationMs: number,
  zoom: number,
  centerMs: number,
): ViewportWindow {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return { startMs: 0, endMs: 0, spanMs: 0 };
  }
  const safeZoom = clampNumeric(zoom, MIN_ZOOM, MAX_ZOOM);
  const spanMs = durationMs / safeZoom;
  const maxStart = Math.max(0, durationMs - spanMs);
  const safeCenter = clampNumeric(centerMs, 0, durationMs);
  const startMs = clampNumeric(safeCenter - spanMs / 2, 0, maxStart);
  const endMs = Math.min(durationMs, startMs + spanMs);
  return { startMs, endMs, spanMs: Math.max(0, endMs - startMs) };
}

/**
 * Steps cleanly between discrete zoom presets in the requested direction.
 */
export function zoomStep(currentZoom: number, direction: 'in' | 'out'): number {
  const safe = clampNumeric(currentZoom, MIN_ZOOM, MAX_ZOOM);
  if (direction === 'in') {
    const next = ZOOM_STEPS.find((step) => step > safe + 1e-6);
    return next ?? MAX_ZOOM;
  }
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i -= 1) {
    if (ZOOM_STEPS[i] < safe - 1e-6) {
      return ZOOM_STEPS[i];
    }
  }
  return MIN_ZOOM;
}

/**
 * Maps a millisecond position inside `[startMs, endMs]` to a pixel X coordinate.
 */
export function msToX(
  ms: number,
  startMs: number,
  endMs: number,
  widthPx: number,
): number {
  if (
    !Number.isFinite(widthPx) ||
    widthPx <= 0 ||
    !Number.isFinite(ms) ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    endMs <= startMs
  ) {
    return 0;
  }
  return ((ms - startMs) / (endMs - startMs)) * widthPx;
}

/**
 * Maps a canvas pixel X coordinate back into milliseconds within `[startMs, endMs]`.
 */
export function xToMs(
  xPx: number,
  startMs: number,
  endMs: number,
  widthPx: number,
): number {
  if (
    !Number.isFinite(widthPx) ||
    widthPx <= 0 ||
    !Number.isFinite(xPx) ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    endMs <= startMs
  ) {
    return Number.isFinite(startMs) ? Math.max(0, startMs) : 0;
  }
  const ratio = clampNumeric(xPx / widthPx, 0, 1);
  return startMs + ratio * (endMs - startMs);
}

/**
 * Filters checkpoints to those falling within `[startMs, endMs]`, sorted ascending.
 */
export function getVisibleCheckpoints(
  checkpoints: readonly Checkpoint[],
  startMs: number,
  endMs: number,
): Checkpoint[] {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return [];
  }
  return checkpoints
    .filter((cp) => cp.timestamp_ms >= startMs && cp.timestamp_ms <= endMs)
    .sort((a, b) => a.timestamp_ms - b.timestamp_ms);
}

function validBpm(bpm: number | null): number | null {
  return bpm !== null && Number.isFinite(bpm) && bpm > 0 ? bpm : null;
}

/**
 * Computes audible cue-tick timestamps before checkpoints with playback cueing enabled,
 * matching Rust's count-in bounds and gap check against the previous checkpoint (or 0:00).
 */
export function computeCueTickPositionsMs(
  checkpoints: readonly Checkpoint[],
  trackDefaultBpm: number | null,
): CueTick[] {
  const sorted = [...checkpoints].sort(
    (a, b) => a.timestamp_ms - b.timestamp_ms,
  );
  const ticks: CueTick[] = [];

  for (let idx = 0; idx < sorted.length; idx += 1) {
    const cp = sorted[idx];
    if (
      !cp.cue_during_playback ||
      !Number.isFinite(cp.count_in_beats) ||
      cp.count_in_beats <= 0 ||
      cp.count_in_beats > MAX_COUNT_IN_BEATS
    ) {
      continue;
    }
    const bpm = validBpm(cp.bpm_override) ?? validBpm(trackDefaultBpm);
    if (bpm === null) {
      continue;
    }
    const beatMs = 60_000 / bpm;
    const totalF64 = cp.count_in_beats * beatMs;
    if (!Number.isFinite(totalF64) || totalF64 > MAX_SCHEDULE_SPAN_MS) {
      continue;
    }
    const totalMs = Math.round(totalF64);
    const cueStartMs = cp.timestamp_ms - totalMs;
    const prevBoundaryMs = idx === 0 ? 0 : sorted[idx - 1].timestamp_ms;
    if (cueStartMs < prevBoundaryMs) {
      continue;
    }
    for (let beat = 0; beat < cp.count_in_beats; beat += 1) {
      ticks.push({
        checkpointId: cp.id,
        timestampMs: cueStartMs + Math.round(beat * beatMs),
        beatIndex: beat,
        accent: beat === 0,
      });
    }
  }

  return ticks;
}

/**
 * Advances playhead smoothly across animation frames while clamping jumps above 100ms.
 */
export function advanceInterpolatedPosition(
  currentMs: number,
  deltaMs: number,
  durationMs: number,
  isPlaying: boolean,
): number {
  const safeDuration =
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  const safeCurrent = Number.isFinite(currentMs) ? currentMs : 0;
  if (!isPlaying || !Number.isFinite(deltaMs) || deltaMs <= 0) {
    return Math.min(safeDuration, safeCurrent);
  }
  const clampedDelta = Math.min(MAX_FRAME_DELTA_MS, deltaMs);
  return Math.min(safeDuration, safeCurrent + clampedDelta);
}

function drawWaveformPass(
  ctx: CanvasRenderingContext2D,
  samples: readonly number[],
  color: string,
  minHalfHeight: number,
  params: {
    durationMs: number;
    startMs: number;
    endMs: number;
    width: number;
    height: number;
  },
): void {
  const { durationMs, startMs, endMs, width, height } = params;
  const bucketCount = samples.length;
  if (bucketCount === 0) {
    return;
  }
  const midY = height / 2;
  const maxHalfHeight = Math.max(2, height / 2 - 4);
  const pixelCols = Math.max(1, Math.floor(width));

  ctx.fillStyle = color;
  for (let x = 0; x < pixelCols; x += 2) {
    const colStartMs = xToMs(x, startMs, endMs, width);
    const colEndMs = xToMs(Math.min(width, x + 2), startMs, endMs, width);
    const b0 = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((colStartMs / durationMs) * bucketCount)),
    );
    const b1 = Math.min(
      bucketCount - 1,
      Math.max(b0, Math.ceil((colEndMs / durationMs) * bucketCount) - 1),
    );
    let maxVal = 0;
    for (let b = b0; b <= b1; b += 1) {
      const val = samples[b] ?? 0;
      if (Number.isFinite(val) && val > maxVal) {
        maxVal = val;
      }
    }
    const barHalf = Math.max(
      minHalfHeight,
      clampNumeric(maxVal, 0, 1) * maxHalfHeight,
    );
    ctx.fillRect(x, midY - barHalf, 1.5, barHalf * 2);
  }
}

/**
 * Renders dual-layer Peak + RMS waveform bars, 1px checkpoint hairlines, dotted cue ticks, and playhead.
 */
export function renderWaveformBars(
  ctx: CanvasRenderingContext2D,
  opts: RenderWaveformOptions,
): void {
  const { width, height, durationMs, startMs, endMs } = opts;
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return;
  }
  ctx.clearRect(0, 0, width, height);

  if (
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(durationMs) ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    durationMs <= 0 ||
    endMs <= startMs ||
    opts.peaks.length === 0
  ) {
    return;
  }

  const passParams = { durationMs, startMs, endMs, width, height };
  drawWaveformPass(ctx, opts.peaks, opts.peakColor, 1, passParams);
  drawWaveformPass(ctx, opts.rms, opts.rmsColor, 0.5, passParams);

  if (opts.cueTicksMs && opts.cueTicksMs.length > 0 && opts.cueTickColor) {
    ctx.save();
    ctx.strokeStyle = opts.cueTickColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    for (const cueMs of opts.cueTicksMs) {
      if (cueMs < startMs || cueMs > endMs) {
        continue;
      }
      const x = clampNumeric(
        Math.round(msToX(cueMs, startMs, endMs, width)) + 0.5,
        0.5,
        Math.max(0.5, width - 0.5),
      );
      ctx.beginPath();
      ctx.moveTo(x, 2);
      ctx.lineTo(x, height - 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (
    opts.checkpointTicksMs &&
    opts.checkpointTicksMs.length > 0 &&
    opts.checkpointTickColor
  ) {
    ctx.fillStyle = opts.checkpointTickColor;
    for (const cpMs of opts.checkpointTicksMs) {
      if (cpMs < startMs || cpMs > endMs) {
        continue;
      }
      const x = clampNumeric(
        Math.round(msToX(cpMs, startMs, endMs, width)),
        0,
        Math.max(0, width - 1),
      );
      ctx.fillRect(x, 0, 1, height);
    }
  }

  if (
    Number.isFinite(opts.playheadMs) &&
    opts.playheadMs >= startMs &&
    opts.playheadMs <= endMs
  ) {
    const playheadX = clampNumeric(
      Math.round(msToX(opts.playheadMs, startMs, endMs, width)),
      0,
      Math.max(0, width - 2),
    );
    ctx.fillStyle = opts.playheadColor;
    ctx.fillRect(playheadX, 0, 2, height);
  }
}
