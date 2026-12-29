import type { Checkpoint } from './api';

export interface ViewportWindow {
  startMs: number;
  endMs: number;
}

export const MIN_ZOOM_WINDOW_MS = 1_500;
export const MAX_INTERPOLATION_DELTA_MS = 100;
export const MAX_COUNT_IN_BEATS = 64;
export const WHEEL_LINE_PX = 16;
export const WHEEL_PAGE_PX = 400;
export const MAX_WHEEL_DELTA_PX = 400;
export const WHEEL_ZOOM_SENSITIVITY = 0.004;
export const PINCH_ZOOM_SENSITIVITY = 0.014;
const DISCRETE_WHEEL_DELTA_PX = 50;
const MAX_SCHEDULE_SPAN_MS = 1_000_000_000_000;

export interface WaveformWheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

export type WaveformWheelAction =
  | { kind: 'none' }
  | { kind: 'pan'; deltaPx: number }
  | { kind: 'zoom'; deltaPx: number; sensitivity: number };

/**
 * Classifies a wheel or trackpad event into a pan, zoom, or no-op action.
 *
 * Keeps browser-synthesized trackpad pinch (`ctrlKey` without `metaKey` or
 * `shiftKey`, pixel delta mode, small or fractional vertical delta) distinct
 * from explicit `Cmd + scroll` / discrete `Ctrl + mouse wheel` so modifier +
 * vertical scroll flips the active `wheelMode` at standard wheel zoom
 * sensitivity rather than jumping at pinch speed.
 */
export function resolveWaveformWheelAction(
  input: WaveformWheelInput,
  wheelMode: 'zoom' | 'pan',
): WaveformWheelAction {
  const deltaMode = input.deltaMode ?? 0;
  const normX = normalizeWheelDelta(input.deltaX, deltaMode);
  const normY = normalizeWheelDelta(input.deltaY, deltaMode);
  if (normX === 0 && normY === 0) {
    return { kind: 'none' };
  }

  // Browser-synthesized pinch takes priority over minor horizontal finger drift.
  const isTrackpadPinch =
    Boolean(input.ctrlKey) &&
    !input.metaKey &&
    !input.shiftKey &&
    deltaMode === 0 &&
    normY !== 0 &&
    (Math.abs(input.deltaY) < DISCRETE_WHEEL_DELTA_PX ||
      !Number.isInteger(input.deltaY));
  if (isTrackpadPinch) {
    return {
      kind: 'zoom',
      deltaPx: normY,
      sensitivity: PINCH_ZOOM_SENSITIVITY,
    };
  }

  if (Math.abs(normX) > Math.abs(normY)) {
    return { kind: 'pan', deltaPx: normX };
  }

  if (input.shiftKey) {
    return { kind: 'pan', deltaPx: normY };
  }

  if (input.metaKey || input.ctrlKey) {
    return wheelMode === 'zoom'
      ? { kind: 'pan', deltaPx: normY }
      : {
          kind: 'zoom',
          deltaPx: normY,
          sensitivity: WHEEL_ZOOM_SENSITIVITY,
        };
  }

  return wheelMode === 'pan'
    ? { kind: 'pan', deltaPx: normY }
    : {
        kind: 'zoom',
        deltaPx: normY,
        sensitivity: WHEEL_ZOOM_SENSITIVITY,
      };
}

export function normalizeWheelDelta(
  delta: number,
  deltaMode = 0,
  maxAbsDelta = MAX_WHEEL_DELTA_PX,
): number {
  if (!Number.isFinite(delta) || delta === 0) {
    return 0;
  }
  const scale =
    deltaMode === 1 ? WHEEL_LINE_PX : deltaMode === 2 ? WHEEL_PAGE_PX : 1;
  const scaled = delta * scale;
  if (!Number.isFinite(scaled)) {
    return 0;
  }
  const safeMax =
    Number.isFinite(maxAbsDelta) && maxAbsDelta > 0
      ? maxAbsDelta
      : MAX_WHEEL_DELTA_PX;
  return Math.max(-safeMax, Math.min(safeMax, scaled));
}

export function applyContinuousZoom(
  currentZoom: number,
  deltaPx: number,
  maxZoom = 32,
  sensitivity = WHEEL_ZOOM_SENSITIVITY,
): number {
  const safeMax = Number.isFinite(maxZoom) ? Math.max(1, maxZoom) : 32;
  const safeCurrent = Number.isFinite(currentZoom)
    ? Math.max(1, Math.min(safeMax, currentZoom))
    : 1;
  if (
    !Number.isFinite(deltaPx) ||
    deltaPx === 0 ||
    !Number.isFinite(sensitivity) ||
    sensitivity <= 0
  ) {
    return safeCurrent;
  }
  const next = safeCurrent * Math.exp(-deltaPx * sensitivity);
  if (!Number.isFinite(next)) {
    return deltaPx < 0 ? safeMax : 1;
  }
  return Math.max(1, Math.min(safeMax, next));
}

export function effectiveMaxZoom(durationMs: number, maxZoom = 32): number {
  const safeMax = Number.isFinite(maxZoom) ? Math.max(1, maxZoom) : 32;
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return 1;
  }
  return Math.min(safeMax, Math.max(1, durationMs / MIN_ZOOM_WINDOW_MS));
}

export function anchorZoomCenter(
  focalMs: number,
  viewportStartMs: number,
  viewportEndMs: number,
  nextSpanMs: number,
  durationMs: number,
): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return 0;
  }
  const safeFocal = Number.isFinite(focalMs)
    ? Math.max(0, Math.min(durationMs, focalMs))
    : durationMs / 2;
  const oldSpan =
    Number.isFinite(viewportEndMs) && Number.isFinite(viewportStartMs)
      ? viewportEndMs - viewportStartMs
      : 0;
  const u =
    oldSpan > 0
      ? Math.max(0, Math.min(1, (safeFocal - viewportStartMs) / oldSpan))
      : 0.5;
  const safeNextSpan = Number.isFinite(nextSpanMs)
    ? Math.max(0, Math.min(durationMs, nextSpanMs))
    : durationMs;
  const nextCenter = safeFocal + (0.5 - u) * safeNextSpan;
  return Math.max(0, Math.min(durationMs, nextCenter));
}

export function computeViewportWindow(
  durationMs: number,
  zoomFactor: number,
  centerMs: number,
): ViewportWindow {
  const safeDuration = Math.max(
    0,
    Number.isFinite(durationMs) ? durationMs : 0,
  );
  if (safeDuration === 0) {
    return { startMs: 0, endMs: 0 };
  }
  const safeZoom = Number.isFinite(zoomFactor) ? Math.max(1, zoomFactor) : 1;
  const spanMs = Math.min(
    safeDuration,
    Math.max(
      Math.min(safeDuration, MIN_ZOOM_WINDOW_MS),
      safeDuration / safeZoom,
    ),
  );
  const half = spanMs / 2;
  const safeCenter = Number.isFinite(centerMs)
    ? Math.max(0, Math.min(safeDuration, centerMs))
    : 0;
  let startMs = safeCenter - half;
  let endMs = safeCenter + half;
  if (startMs < 0) {
    endMs = Math.min(safeDuration, endMs - startMs);
    startMs = 0;
  }
  if (endMs > safeDuration) {
    startMs = Math.max(0, startMs - (endMs - safeDuration));
    endMs = safeDuration;
  }
  return { startMs, endMs };
}

export function zoomStep(
  currentZoom: number,
  direction: 'in' | 'out' | 'fit',
  maxZoom = 32,
): number {
  if (direction === 'fit') {
    return 1;
  }
  const safeCurrent = Number.isFinite(currentZoom)
    ? Math.max(1, currentZoom)
    : 1;
  const safeMax = Number.isFinite(maxZoom) ? Math.max(1, maxZoom) : 32;
  const next = direction === 'in' ? safeCurrent * 1.5 : safeCurrent / 1.5;
  return Math.max(1, Math.min(safeMax, Number(next.toFixed(4))));
}

export function msToX(
  ms: number,
  startMs: number,
  endMs: number,
  widthPx: number,
): number {
  if (
    !Number.isFinite(ms) ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    !Number.isFinite(widthPx)
  ) {
    return 0;
  }
  const span = endMs - startMs;
  if (span <= 0 || widthPx <= 0) {
    return 0;
  }
  return ((ms - startMs) / span) * widthPx;
}

export function xToMs(
  xPx: number,
  startMs: number,
  endMs: number,
  widthPx: number,
): number {
  const safeStart = Number.isFinite(startMs) ? Math.max(0, startMs) : 0;
  if (
    !Number.isFinite(xPx) ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    !Number.isFinite(widthPx)
  ) {
    return safeStart;
  }
  const span = endMs - startMs;
  if (span <= 0 || widthPx <= 0) {
    return safeStart;
  }
  const ratio = Math.max(0, Math.min(1, xPx / widthPx));
  return Math.round(startMs + ratio * span);
}

export function getVisibleCheckpoints(
  checkpoints: readonly Checkpoint[],
  startMs: number,
  endMs: number,
): Checkpoint[] {
  return checkpoints.filter(
    (cp) => cp.timestamp_ms >= startMs && cp.timestamp_ms <= endMs,
  );
}

/**
 * Shared pre-checkpoint beat-tick math: resolves each included checkpoint's
 * tempo (BPM override, then track default), lays out its count-in beats at
 * `60_000 / bpm` millisecond spacing ending at the checkpoint timestamp, and
 * skips the checkpoint when the count-in would reach before the prior
 * checkpoint (mirroring Rust `schedule_playback_cues` gap checks).
 */
function computeTickPositionsMs(
  checkpoints: readonly Checkpoint[],
  trackDefaultBpm: number | null,
  includeCheckpoint: (cp: Checkpoint) => boolean,
): number[] {
  if (checkpoints.length === 0) {
    return [];
  }
  const sorted = [...checkpoints].sort((a, b) =>
    a.timestamp_ms === b.timestamp_ms
      ? a.sort_order - b.sort_order
      : a.timestamp_ms - b.timestamp_ms,
  );
  const ticks: number[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const cp = sorted[i];
    if (
      !includeCheckpoint(cp) ||
      !Number.isFinite(cp.count_in_beats) ||
      cp.count_in_beats <= 0 ||
      cp.count_in_beats > MAX_COUNT_IN_BEATS
    ) {
      continue;
    }
    const overrideBpm =
      cp.bpm_override !== null &&
      Number.isFinite(cp.bpm_override) &&
      cp.bpm_override > 0
        ? cp.bpm_override
        : null;
    const resolvedBpm = overrideBpm ?? trackDefaultBpm;
    if (
      resolvedBpm === null ||
      !Number.isFinite(resolvedBpm) ||
      resolvedBpm <= 0
    ) {
      continue;
    }
    const beatMs = 60_000 / resolvedBpm;
    const totalF64 = cp.count_in_beats * beatMs;
    if (!Number.isFinite(totalF64) || totalF64 > MAX_SCHEDULE_SPAN_MS) {
      continue;
    }
    const totalMs = Math.round(totalF64);
    const cueStartMs = cp.timestamp_ms - totalMs;
    const prevBoundaryMs = i === 0 ? 0 : sorted[i - 1].timestamp_ms;
    if (cueStartMs < prevBoundaryMs) {
      continue;
    }
    const beats = Math.floor(cp.count_in_beats);
    for (let beat = 0; beat < beats; beat += 1) {
      ticks.push(cueStartMs + Math.round(beat * beatMs));
    }
  }
  return ticks;
}

/**
 * Computes audible pre-cue beat timestamps (`ms`) preceding cue-enabled checkpoints,
 * mirroring Rust `schedule_playback_cues` gap checks against the prior checkpoint.
 */
export function computeCueTickPositionsMs(
  checkpoints: readonly Checkpoint[],
  trackDefaultBpm: number | null,
): number[] {
  return computeTickPositionsMs(
    checkpoints,
    trackDefaultBpm,
    (cp) => cp.cue_during_playback,
  );
}

/**
 * Computes visual beat-grid tick timestamps (`ms`) for every checkpoint with a
 * usable count-in and tempo, regardless of `cue_during_playback`. Reuses the
 * exact same tempo/count-in/gap math as `computeCueTickPositionsMs` so the
 * overlay always agrees with audible cue scheduling; it is purely visual and
 * never feeds audio cue scheduling.
 */
export function computeBeatGridTickPositionsMs(
  checkpoints: readonly Checkpoint[],
  trackDefaultBpm: number | null,
): number[] {
  return computeTickPositionsMs(checkpoints, trackDefaultBpm, () => true);
}

export function advanceInterpolatedPosition(
  positionMs: number,
  deltaMs: number,
  isPlaying: boolean,
  durationMs: number,
  tempoRatio = 1,
): number {
  const safePos = Number.isFinite(positionMs) ? positionMs : 0;
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return Math.max(0, safePos);
  }
  if (!isPlaying || !Number.isFinite(deltaMs) || deltaMs <= 0) {
    return safePos;
  }
  const safeRatio =
    Number.isFinite(tempoRatio) && tempoRatio > 0 ? tempoRatio : 1;
  const clampedDelta = Math.min(MAX_INTERPOLATION_DELTA_MS, deltaMs);
  const next = safePos + clampedDelta * safeRatio;
  if (next > durationMs) {
    return durationMs;
  }
  return next;
}

export function middleTruncatePath(filePath: string, maxLength = 52): string {
  if (filePath.length <= maxLength || maxLength < 12) {
    return filePath;
  }
  const headLen = Math.floor((maxLength - 1) * 0.42);
  const tailLen = maxLength - 1 - headLen;
  return `${filePath.slice(0, headLen)}…${filePath.slice(filePath.length - tailLen)}`;
}

export interface WaveformColors {
  peakColor: string;
  rmsColor: string;
}

export function renderWaveformBars(
  ctx: CanvasRenderingContext2D,
  options: {
    width: number;
    height: number;
    peaks: readonly number[];
    rms: readonly number[];
    startRatio?: number;
    endRatio?: number;
    colors: WaveformColors;
    dimmed?: boolean;
  },
): void {
  const { width, height, peaks, rms, colors, dimmed = false } = options;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    peaks.length === 0
  ) {
    return;
  }
  const rawStart = Number.isFinite(options.startRatio)
    ? (options.startRatio as number)
    : 0;
  const rawEnd = Number.isFinite(options.endRatio)
    ? (options.endRatio as number)
    : 1;
  const startRatio = Math.max(0, Math.min(1, rawStart));
  const endRatio = Math.max(startRatio, Math.min(1, rawEnd));

  const startBucket = Math.floor(startRatio * peaks.length);
  const endBucket = Math.min(
    peaks.length,
    Math.max(startBucket + 1, Math.ceil(endRatio * peaks.length)),
  );
  const spanRatio = Math.max(1e-9, endRatio - startRatio);
  const bucketWidthPx = width / (peaks.length * spanRatio);
  const barWidth = Math.max(1.2, bucketWidthPx * 0.7);
  const midY = height / 2;
  const maxHalf = Math.max(1, midY - 3);

  ctx.save();
  if (dimmed) {
    ctx.globalAlpha = 0.3;
  }

  ctx.fillStyle = colors.peakColor;
  for (let idx = startBucket; idx < endBucket; idx += 1) {
    const rawPeak = peaks[idx];
    const peak = Number.isFinite(rawPeak)
      ? Math.max(0, Math.min(1, rawPeak))
      : 0;
    const x = ((idx / peaks.length - startRatio) / spanRatio) * width;
    const peakHalf = Math.max(1, peak * maxHalf);
    ctx.fillRect(x, midY - peakHalf, barWidth, peakHalf * 2);
  }

  ctx.fillStyle = colors.rmsColor;
  for (let idx = startBucket; idx < endBucket; idx += 1) {
    const rawPeak = peaks[idx];
    const rawRms = rms[idx];
    const peak = Number.isFinite(rawPeak)
      ? Math.max(0, Math.min(1, rawPeak))
      : 0;
    const rmsVal = Number.isFinite(rawRms)
      ? Math.max(0, Math.min(peak, rawRms))
      : 0;
    const x = ((idx / peaks.length - startRatio) / spanRatio) * width;
    const rmsHalf = Math.max(0.5, rmsVal * maxHalf);
    ctx.fillRect(x, midY - rmsHalf, barWidth, rmsHalf * 2);
  }

  ctx.restore();
}

export function paintWaveformCanvas(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  options: {
    fallbackWidth: number;
    fallbackHeight: number;
    peaks: readonly number[];
    rms: readonly number[];
    startRatio?: number;
    endRatio?: number;
    dimmed?: boolean;
  },
): void {
  const width = host.clientWidth || options.fallbackWidth;
  const height = host.clientHeight || options.fallbackHeight;
  const dpr = window.devicePixelRatio || 1;
  const targetWidth = Math.max(1, Math.round(width * dpr));
  const targetHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== targetWidth) {
    canvas.width = targetWidth;
  }
  if (canvas.height !== targetHeight) {
    canvas.height = targetHeight;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (options.peaks.length === 0) {
    return;
  }
  const styles = getComputedStyle(host);
  const peakColor =
    styles.getPropertyValue('--color-waveform-peak').trim() || '#464e5e';
  const rmsColor =
    styles.getPropertyValue('--color-waveform-rms').trim() || '#848da0';

  renderWaveformBars(ctx, {
    width,
    height,
    peaks: options.peaks,
    rms: options.rms,
    startRatio: options.startRatio,
    endRatio: options.endRatio,
    colors: { peakColor, rmsColor },
    dimmed: options.dimmed,
  });
}
