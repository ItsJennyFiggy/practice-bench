<script lang="ts">
  import { untrack } from 'svelte';
  import type { Checkpoint, LoopBounds, WaveformOverview } from '../api';
  import { formatTimecode } from '../format';
  import { MIN_LOOP_SPAN_MS } from '../loop-contract';
  import {
    anchorZoomCenter,
    applyContinuousZoom,
    computeBeatGridTickPositionsMs,
    computeCueTickPositionsMs,
    computeViewportWindow,
    effectiveMaxZoom,
    getVisibleCheckpoints,
    msToX,
    normalizeWheelDelta,
    paintWaveformCanvas,
    PINCH_ZOOM_SENSITIVITY,
    xToMs,
    zoomStep,
  } from '../waveform-math';
  import {
    DEFAULT_WAVEFORM_WHEEL_MODE,
    type WaveformWheelMode,
  } from '../settings-contract';
  import OverviewScrubber from './OverviewScrubber.svelte';
  import type { CheckpointPatch } from './CheckpointsPanel.svelte';

  const CHECKPOINT_DRAG_THRESHOLD_PX = 4;
  const LOOP_BADGE_WIDTH_PX = 20;
  const LOOP_BADGE_GAP_PX = 2;

  interface CheckpointDragState {
    checkpointId: string;
    trackId: string | null;
    pointerId: number;
    sourceEl: HTMLElement | null;
    startClientX: number;
    originalMs: number;
    startMs: number;
    previewMs: number;
    dragging: boolean;
  }

  interface LoopDragState {
    edge: 'a' | 'b';
    trackId: string | null;
    pointerId: number;
    sourceEl: HTMLElement | null;
    startClientX: number;
    originalStartMs: number;
    originalEndMs: number;
    previewStartMs: number;
    previewEndMs: number;
  }

  interface PendingCheckpointMove {
    seq: number;
    checkpointId: string;
    trackId: string | null;
    timestampMs: number;
  }

  interface Props {
    trackId?: string | null;
    waveform: WaveformOverview | null;
    positionMs: number;
    durationMs: number;
    checkpoints: Checkpoint[];
    activeCheckpointId: string | null;
    trackDefaultBpm: number | null;
    isOffline?: boolean;
    theme?: 'dark' | 'light';
    beatGridVisible?: boolean;
    wheelMode?: WaveformWheelMode;
    onSeek: (positionMs: number) => void;
    onSelectCheckpoint: (checkpoint: Checkpoint) => void;
    onUpdateCheckpoint?: (
      checkpointId: string,
      patch: CheckpointPatch,
    ) => Promise<void> | void;
    loopBounds?: LoopBounds | null;
    loopEnabled?: boolean;
    onUpdateLoopBounds?: (startMs: number, endMs: number) => void;
    onHoverTimeChange?: (hoverMs: number | null) => void;
  }

  let {
    trackId = null,
    waveform,
    positionMs,
    durationMs,
    checkpoints,
    activeCheckpointId,
    trackDefaultBpm,
    isOffline = false,
    theme = 'dark',
    beatGridVisible = false,
    wheelMode = DEFAULT_WAVEFORM_WHEEL_MODE,
    onSeek,
    onSelectCheckpoint,
    onUpdateCheckpoint,
    loopBounds = null,
    loopEnabled = false,
    onUpdateLoopBounds,
    onHoverTimeChange,
  }: Props = $props();

  let zoomFactor = $state(1);
  let centerMs = $state(0);
  let stageEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let stageWidth = $state(0);
  let scrubbingPointerId: number | null = null;
  let checkpointDrag = $state<CheckpointDragState | null>(null);
  let pendingCheckpointMove = $state.raw<PendingCheckpointMove | null>(null);
  let pendingMoveSeq = 0;
  let suppressClickForId: string | null = null;
  let lastTrackId: string | null = null;
  let laneEl = $state<HTMLDivElement | null>(null);
  let loopDrag = $state<LoopDragState | null>(null);

  let safeDurationMs = $derived(
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0,
  );
  let canDragCheckpoints = $derived(
    !isOffline && safeDurationMs > 0 && onUpdateCheckpoint !== undefined,
  );
  let isDraggingCheckpoint = $derived(checkpointDrag?.dragging ?? false);
  let maxZoom = $derived(effectiveMaxZoom(safeDurationMs));
  let minViewportWindowMs = $derived(
    safeDurationMs > 0 ? safeDurationMs / maxZoom : 0,
  );
  let viewport = $derived(
    computeViewportWindow(safeDurationMs, zoomFactor, centerMs),
  );
  let visibleCheckpoints = $derived(
    getVisibleCheckpoints(checkpoints, viewport.startMs, viewport.endMs),
  );
  let cueTickPositions = $derived(
    computeCueTickPositionsMs(checkpoints, trackDefaultBpm).filter(
      (ms) => ms >= viewport.startMs && ms <= viewport.endMs,
    ),
  );
  // Visual-only overlay: computed independently of cue_during_playback and
  // never fed back into audio cue scheduling.
  let beatGridTickPositions = $derived(
    beatGridVisible
      ? computeBeatGridTickPositionsMs(checkpoints, trackDefaultBpm).filter(
          (ms) => ms >= viewport.startMs && ms <= viewport.endMs,
        )
      : [],
  );
  let rulerTicks = $derived.by(() => {
    const start = viewport.startMs;
    const end = viewport.endMs;
    if (end <= start) {
      return [0];
    }
    const steps = 5;
    return Array.from({ length: steps + 1 }, (_, i) =>
      Math.round(start + ((end - start) * i) / steps),
    );
  });

  let clampedPlayhead = $derived(
    Number.isFinite(positionMs)
      ? Math.max(0, Math.min(safeDurationMs, positionMs))
      : 0,
  );
  let playheadVisible = $derived(
    safeDurationMs > 0 &&
      clampedPlayhead >= viewport.startMs &&
      clampedPlayhead <= viewport.endMs,
  );
  let playheadPct = $derived.by(() => {
    const span = viewport.endMs - viewport.startMs;
    if (span <= 0) {
      return 0;
    }
    return Math.max(
      0,
      Math.min(100, ((clampedPlayhead - viewport.startMs) / span) * 100),
    );
  });

  $effect(() => {
    const nextTrackId = trackId;
    if (nextTrackId !== lastTrackId) {
      lastTrackId = nextTrackId;
      zoomFactor = 1;
      centerMs = safeDurationMs / 2;
    }
  });

  $effect(() => {
    const head = clampedPlayhead;
    const zoom = untrack(() => zoomFactor);
    const currentViewport = untrack(() => viewport);
    if (
      zoom > 1 &&
      scrubbingPointerId === null &&
      (head < currentViewport.startMs || head > currentViewport.endMs)
    ) {
      centerMs = head;
    }
  });

  function drawStage(): void {
    if (!canvasEl || !stageEl) {
      return;
    }
    paintWaveformCanvas(canvasEl, stageEl, {
      fallbackWidth: stageWidth || 720,
      fallbackHeight: 360,
      peaks: waveform && safeDurationMs > 0 ? waveform.peaks : [],
      rms: waveform && safeDurationMs > 0 ? waveform.rms : [],
      startRatio: safeDurationMs > 0 ? viewport.startMs / safeDurationMs : 0,
      endRatio: safeDurationMs > 0 ? viewport.endMs / safeDurationMs : 1,
      dimmed: isOffline,
    });
  }

  $effect(() => {
    const host = stageEl;
    if (!host) {
      return;
    }
    stageWidth = host.clientWidth;
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      stageWidth = entries[0]?.contentRect.width ?? host.clientWidth;
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
    };
  });

  $effect(() => {
    void canvasEl;
    void stageEl;
    void stageWidth;
    void waveform;
    void safeDurationMs;
    void viewport.startMs;
    void viewport.endMs;
    void isOffline;
    void theme;
    drawStage();
  });

  $effect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    const repaint = () => drawStage();
    document.addEventListener('selectionchange', repaint);
    window.addEventListener('focus', repaint);
    return () => {
      document.removeEventListener('selectionchange', repaint);
      window.removeEventListener('focus', repaint);
    };
  });

  function panViewportByPixels(deltaPx: number): void {
    const span = viewport.endMs - viewport.startMs;
    const width = stageEl?.getBoundingClientRect().width || stageWidth;
    if (safeDurationMs <= 0 || zoomFactor <= 1 || width <= 0 || span <= 0) {
      return;
    }
    const deltaMs = (deltaPx / width) * span;
    const half = span / 2;
    const currentCenter = (viewport.startMs + viewport.endMs) / 2;
    centerMs = Math.max(
      half,
      Math.min(safeDurationMs - half, currentCenter + deltaMs),
    );
  }

  function handleStageWheel(event: WheelEvent): void {
    if (safeDurationMs <= 0) {
      return;
    }
    const normX = normalizeWheelDelta(event.deltaX, event.deltaMode);
    const normY = normalizeWheelDelta(event.deltaY, event.deltaMode);
    if (normX === 0 && normY === 0) {
      return;
    }
    event.preventDefault();

    const isPinchOrModZoom = event.ctrlKey || event.metaKey;
    if (isPinchOrModZoom) {
      if (normY !== 0) {
        const focalMs = clientXToStageMs(event.clientX);
        applyZoomFactor(
          applyContinuousZoom(
            zoomFactor,
            normY,
            maxZoom,
            PINCH_ZOOM_SENSITIVITY,
          ),
          focalMs,
        );
      }
      return;
    }

    const isHorizontalDominant = Math.abs(normX) > Math.abs(normY);
    if (isHorizontalDominant || (event.shiftKey && normY !== 0)) {
      panViewportByPixels(isHorizontalDominant ? normX : normY);
      return;
    }

    if (wheelMode === 'pan') {
      panViewportByPixels(normY);
      return;
    }

    const focalMs = clientXToStageMs(event.clientX);
    applyZoomFactor(applyContinuousZoom(zoomFactor, normY, maxZoom), focalMs);
  }

  function handleOverviewSeek(ms: number): void {
    if (zoomFactor > 1) {
      centerMs = ms;
    }
    onSeek(ms);
  }

  function handleViewportChange(startMs: number, endMs: number): void {
    if (
      safeDurationMs <= 0 ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs)
    ) {
      return;
    }
    let clampedStart = Math.max(0, Math.min(safeDurationMs, startMs));
    let clampedEnd = Math.max(0, Math.min(safeDurationMs, endMs));
    const span = clampedEnd - clampedStart;
    if (!Number.isFinite(span) || span <= 0) {
      return;
    }
    const minSpan = safeDurationMs / maxZoom;
    if (span < minSpan) {
      const startDelta = Math.abs(clampedStart - viewport.startMs);
      const endDelta = Math.abs(clampedEnd - viewport.endMs);
      if (startDelta <= endDelta) {
        clampedEnd = Math.min(safeDurationMs, clampedStart + minSpan);
        clampedStart = Math.max(0, clampedEnd - minSpan);
      } else {
        clampedStart = Math.max(0, clampedEnd - minSpan);
        clampedEnd = Math.min(safeDurationMs, clampedStart + minSpan);
      }
    }
    const effectiveSpan = clampedEnd - clampedStart;
    zoomFactor = Math.min(maxZoom, Math.max(1, safeDurationMs / effectiveSpan));
    centerMs = (clampedStart + clampedEnd) / 2;
  }

  function applyZoomFactor(nextZoom: number, anchorMs?: number): void {
    if (safeDurationMs <= 0) {
      return;
    }
    const clampedZoom = Math.max(1, Math.min(maxZoom, nextZoom));
    if (clampedZoom === zoomFactor) {
      return;
    }
    const nextWindow = computeViewportWindow(
      safeDurationMs,
      clampedZoom,
      centerMs,
    );
    const nextSpan = nextWindow.endMs - nextWindow.startMs;
    centerMs =
      anchorMs !== undefined
        ? anchorZoomCenter(
            anchorMs,
            viewport.startMs,
            viewport.endMs,
            nextSpan,
            safeDurationMs,
          )
        : clampedPlayhead;
    zoomFactor = clampedZoom;
  }

  function applyZoom(direction: 'in' | 'out' | 'fit', anchorMs?: number): void {
    applyZoomFactor(zoomStep(zoomFactor, direction, maxZoom), anchorMs);
  }

  function clientXToStageMs(clientX: number): number {
    if (!stageEl || safeDurationMs <= 0) {
      return 0;
    }
    const rect = stageEl.getBoundingClientRect();
    const width = rect.width || stageWidth;
    return xToMs(clientX - rect.left, viewport.startMs, viewport.endMs, width);
  }

  function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || isOffline || safeDurationMs <= 0) {
      return;
    }
    event.preventDefault();
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      document.activeElement !== event.currentTarget
    ) {
      document.activeElement.blur();
    }
    window.getSelection?.()?.removeAllRanges();
    scrubbingPointerId = event.pointerId;
    const target = event.currentTarget as HTMLElement | null;
    if (typeof target?.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(event.pointerId);
      } catch {
        // Ignore in synthetic test environments.
      }
    }
    const ms = clientXToStageMs(event.clientX);
    onHoverTimeChange?.(ms);
    onSeek(ms);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (safeDurationMs <= 0) {
      return;
    }
    const ms = clientXToStageMs(event.clientX);
    onHoverTimeChange?.(ms);
    if (scrubbingPointerId !== null && event.pointerId === scrubbingPointerId) {
      if (isOffline || (event.buttons & 1) === 0) {
        scrubbingPointerId = null;
        return;
      }
      onSeek(ms);
    }
  }

  function endScrub(event: PointerEvent): void {
    if (event.pointerId === scrubbingPointerId) {
      scrubbingPointerId = null;
    }
  }

  function effectiveCheckpointMs(cp: Checkpoint): number {
    if (
      checkpointDrag !== null &&
      checkpointDrag.dragging &&
      checkpointDrag.checkpointId === cp.id
    ) {
      return checkpointDrag.previewMs;
    }
    if (
      pendingCheckpointMove !== null &&
      pendingCheckpointMove.trackId === trackId &&
      pendingCheckpointMove.checkpointId === cp.id
    ) {
      return pendingCheckpointMove.timestampMs;
    }
    return cp.timestamp_ms;
  }

  function releaseFlagCapture(
    target: EventTarget | null,
    pointerId: number,
  ): void {
    const el = target as HTMLElement | null;
    if (typeof el?.releasePointerCapture === 'function') {
      try {
        if (
          typeof el.hasPointerCapture !== 'function' ||
          el.hasPointerCapture(pointerId)
        ) {
          el.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore in synthetic test environments.
      }
    }
  }

  function cancelCheckpointDrag(
    target?: EventTarget | null,
    pointerId?: number,
  ): void {
    const active = checkpointDrag;
    if (!active) {
      return;
    }
    if (active.dragging) {
      suppressClickForId = active.checkpointId;
    }
    checkpointDrag = null;
    releaseFlagCapture(
      target ?? active.sourceEl,
      pointerId ?? active.pointerId,
    );
  }

  $effect(() => {
    const active = checkpointDrag;
    if (!active) {
      return;
    }
    if (
      isOffline ||
      safeDurationMs <= 0 ||
      !onUpdateCheckpoint ||
      trackId !== active.trackId ||
      !checkpoints.some((cp) => cp.id === active.checkpointId)
    ) {
      cancelCheckpointDrag();
    }
  });

  $effect(() => {
    const pending = pendingCheckpointMove;
    if (!pending) {
      return;
    }
    const matching = checkpoints.find((cp) => cp.id === pending.checkpointId);
    if (
      isOffline ||
      trackId !== pending.trackId ||
      !matching ||
      matching.timestamp_ms === pending.timestampMs
    ) {
      pendingCheckpointMove = null;
    }
  });

  $effect(() => {
    if (!isDraggingCheckpoint || typeof window === 'undefined') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      cancelCheckpointDrag();
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  });

  function handleFlagPointerDown(event: PointerEvent, cp: Checkpoint): void {
    // Defense-in-depth: keep flag pointer gestures isolated from any ancestor handlers.
    event.stopPropagation();
    suppressClickForId = null;
    if (event.button !== 0 || !canDragCheckpoints) {
      return;
    }
    event.preventDefault();
    const target = event.currentTarget as HTMLElement | null;
    const startMs = effectiveCheckpointMs(cp);
    checkpointDrag = {
      checkpointId: cp.id,
      trackId,
      pointerId: event.pointerId,
      sourceEl: target,
      startClientX: event.clientX,
      originalMs: cp.timestamp_ms,
      startMs,
      previewMs: startMs,
      dragging: false,
    };
    if (typeof target?.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(event.pointerId);
      } catch {
        // Ignore in synthetic test environments.
      }
    }
  }

  function handleFlagPointerMove(event: PointerEvent): void {
    const active = checkpointDrag;
    if (!active || event.pointerId !== active.pointerId) {
      return;
    }
    event.stopPropagation();
    if (!canDragCheckpoints || (event.buttons & 1) === 0) {
      cancelCheckpointDrag(event.currentTarget, event.pointerId);
      return;
    }
    const deltaPx = event.clientX - active.startClientX;
    if (!active.dragging && Math.abs(deltaPx) < CHECKPOINT_DRAG_THRESHOLD_PX) {
      return;
    }
    const rect = stageEl?.getBoundingClientRect();
    const width = rect?.width || stageWidth;
    const span = viewport.endMs - viewport.startMs;
    if (width <= 0 || span <= 0) {
      return;
    }
    const rawMs = active.startMs + (deltaPx / width) * span;
    const previewMs = Math.round(
      Math.max(viewport.startMs, Math.min(viewport.endMs, rawMs)),
    );
    checkpointDrag = {
      ...active,
      dragging: true,
      previewMs,
    };
  }

  function handleFlagPointerUp(event: PointerEvent, cp: Checkpoint): void {
    const active = checkpointDrag;
    if (!active || event.pointerId !== active.pointerId) {
      return;
    }
    event.stopPropagation();
    const wasDragging = active.dragging;
    const finalMs = active.previewMs;
    const originalMs = active.originalMs;
    if (wasDragging) {
      suppressClickForId = active.checkpointId;
    }
    checkpointDrag = null;
    releaseFlagCapture(event.currentTarget, event.pointerId);
    if (!wasDragging || !onUpdateCheckpoint) {
      return;
    }
    const latest =
      checkpoints.find((item) => item.id === active.checkpointId) ?? cp;
    if (finalMs === originalMs || finalMs === latest.timestamp_ms) {
      return;
    }
    const seq = ++pendingMoveSeq;
    const pending: PendingCheckpointMove = {
      seq,
      checkpointId: latest.id,
      trackId,
      timestampMs: finalMs,
    };
    pendingCheckpointMove = pending;
    void Promise.resolve(
      onUpdateCheckpoint(latest.id, {
        name: latest.name,
        timestampMs: finalMs,
        bpmOverride: latest.bpm_override,
        countInBeats: latest.count_in_beats,
        cueDuringPlayback: latest.cue_during_playback,
      }),
    )
      .catch(() => {})
      .finally(() => {
        if (pendingCheckpointMove?.seq === seq) {
          pendingCheckpointMove = null;
        }
      });
  }

  function handleFlagPointerCancel(event: PointerEvent): void {
    if (!checkpointDrag || event.pointerId !== checkpointDrag.pointerId) {
      return;
    }
    event.stopPropagation();
    cancelCheckpointDrag(event.currentTarget, event.pointerId);
  }

  function handleFlagLostPointerCapture(event: PointerEvent): void {
    if (!checkpointDrag || event.pointerId !== checkpointDrag.pointerId) {
      return;
    }
    cancelCheckpointDrag();
  }

  function handleFlagClick(event: MouseEvent, cp: Checkpoint): void {
    if (suppressClickForId === cp.id) {
      suppressClickForId = null;
      if (event.detail > 0) {
        return;
      }
    }
    onSelectCheckpoint(cp);
  }

  function pctInWindow(ms: number): number {
    const span = viewport.endMs - viewport.startMs;
    if (span <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(100, ((ms - viewport.startMs) / span) * 100));
  }

  // --- Loop A–B lane (DESIGN.md waveform Z-order layers 3 and 5) ---

  let canDragLoop = $derived(
    !isOffline &&
      safeDurationMs > 0 &&
      onUpdateLoopBounds !== undefined &&
      loopBounds !== null,
  );
  let isDraggingLoop = $derived(loopDrag !== null);
  let effectiveLoopBounds = $derived.by((): LoopBounds | null => {
    if (loopDrag) {
      return {
        start_ms: loopDrag.previewStartMs,
        end_ms: loopDrag.previewEndMs,
      };
    }
    return loopBounds;
  });
  // Visible portion of the loop span inside the zoomed viewport, plus
  // per-badge visibility and clamped lane positions so narrow spans or edge
  // loops never clip badges, and actively dragged badges remain mounted.
  let loopSpanVisual = $derived.by(() => {
    const bounds = effectiveLoopBounds;
    if (!bounds || safeDurationMs <= 0) {
      return null;
    }
    const visibleStart = Math.max(bounds.start_ms, viewport.startMs);
    const visibleEnd = Math.min(bounds.end_ms, viewport.endMs);
    const hasBar = visibleEnd > visibleStart;
    const draggingA = loopDrag?.edge === 'a';
    const draggingB = loopDrag?.edge === 'b';
    const showA =
      draggingA ||
      (bounds.start_ms >= viewport.startMs &&
        bounds.start_ms <= viewport.endMs);
    const showB =
      draggingB ||
      (bounds.end_ms >= viewport.startMs && bounds.end_ms <= viewport.endMs);
    if (!hasBar && !showA && !showB) {
      return null;
    }
    const leftPct = hasBar ? pctInWindow(visibleStart) : 0;
    const rightPct = hasBar ? pctInWindow(visibleEnd) : 0;
    const aPct = Math.max(0, Math.min(100, pctInWindow(bounds.start_ms)));
    const bPct = Math.max(0, Math.min(100, pctInWindow(bounds.end_ms)));
    let aLeftPx = 0;
    let bLeftPx = 0;
    if (stageWidth > 0) {
      const maxBadgeLeft = Math.max(0, stageWidth - LOOP_BADGE_WIDTH_PX);
      const rawAX = msToX(
        bounds.start_ms,
        viewport.startMs,
        viewport.endMs,
        stageWidth,
      );
      const rawBX = msToX(
        bounds.end_ms,
        viewport.startMs,
        viewport.endMs,
        stageWidth,
      );
      aLeftPx = Math.max(0, Math.min(maxBadgeLeft, rawAX));
      bLeftPx = Math.max(
        0,
        Math.min(maxBadgeLeft, rawBX - LOOP_BADGE_WIDTH_PX),
      );
      if (
        showA &&
        showB &&
        bLeftPx < aLeftPx + LOOP_BADGE_WIDTH_PX + LOOP_BADGE_GAP_PX
      ) {
        const pairWidth = LOOP_BADGE_WIDTH_PX * 2 + LOOP_BADGE_GAP_PX;
        const maxPairLeft = Math.max(0, stageWidth - pairWidth);
        const midPx = (rawAX + rawBX) / 2;
        aLeftPx = Math.max(0, Math.min(maxPairLeft, midPx - pairWidth / 2));
        bLeftPx = Math.min(
          maxBadgeLeft,
          aLeftPx + LOOP_BADGE_WIDTH_PX + LOOP_BADGE_GAP_PX,
        );
      }
    }
    return {
      hasBar,
      leftPct,
      widthPct: Math.max(0, rightPct - leftPct),
      showA,
      showB,
      aPct,
      bPct,
      aLeftPx,
      bLeftPx,
    };
  });
  // Active-loop wash + outside dimming render only while the loop is ON;
  // disabled loops keep ghosted lane markers with zero wash (DESIGN.md).
  let loopWash = $derived.by(() => {
    if (!loopEnabled || !loopSpanVisual || !loopSpanVisual.hasBar) {
      return null;
    }
    return loopSpanVisual;
  });

  function cancelLoopDrag(
    target?: EventTarget | null,
    pointerId?: number,
  ): void {
    const active = loopDrag;
    if (!active) {
      return;
    }
    loopDrag = null;
    releaseFlagCapture(
      target ?? active.sourceEl,
      pointerId ?? active.pointerId,
    );
  }

  $effect(() => () => {
    cancelLoopDrag();
  });

  $effect(() => {
    const active = loopDrag;
    if (!active) {
      return;
    }
    if (
      isOffline ||
      safeDurationMs <= 0 ||
      !onUpdateLoopBounds ||
      trackId !== active.trackId ||
      loopBounds === null
    ) {
      cancelLoopDrag();
    }
  });

  $effect(() => {
    if (!isDraggingLoop || typeof window === 'undefined') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      cancelLoopDrag();
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  });

  function handleLoopBadgePointerDown(
    event: PointerEvent,
    edge: 'a' | 'b',
  ): void {
    // Defense-in-depth: keep badge gestures isolated from stage scrubbing.
    event.stopPropagation();
    if (event.button !== 0 || !canDragLoop || !loopBounds) {
      return;
    }
    event.preventDefault();
    const target = event.currentTarget as HTMLElement | null;
    loopDrag = {
      edge,
      trackId,
      pointerId: event.pointerId,
      sourceEl: target,
      startClientX: event.clientX,
      originalStartMs: loopBounds.start_ms,
      originalEndMs: loopBounds.end_ms,
      previewStartMs: loopBounds.start_ms,
      previewEndMs: loopBounds.end_ms,
    };
    if (typeof target?.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(event.pointerId);
      } catch {
        // Ignore in synthetic test environments.
      }
    }
  }

  function handleLoopBadgePointerMove(event: PointerEvent): void {
    const active = loopDrag;
    if (!active || event.pointerId !== active.pointerId) {
      return;
    }
    event.stopPropagation();
    if (!canDragLoop || (event.buttons & 1) === 0) {
      cancelLoopDrag(event.currentTarget, event.pointerId);
      return;
    }
    const rect = laneEl?.getBoundingClientRect();
    const width = rect?.width || stageWidth;
    const span = viewport.endMs - viewport.startMs;
    if (width <= 0 || span <= 0) {
      return;
    }
    const deltaMs = ((event.clientX - active.startClientX) / width) * span;
    if (active.edge === 'a') {
      const minStart = Math.max(0, viewport.startMs);
      const maxStart = Math.min(
        viewport.endMs,
        active.originalEndMs - MIN_LOOP_SPAN_MS,
      );
      if (minStart > maxStart) {
        return;
      }
      const nextStart = Math.round(
        Math.max(
          minStart,
          Math.min(maxStart, active.originalStartMs + deltaMs),
        ),
      );
      if (nextStart !== active.previewStartMs) {
        loopDrag = { ...active, previewStartMs: nextStart };
      }
    } else {
      const minEnd = Math.max(
        viewport.startMs,
        active.originalStartMs + MIN_LOOP_SPAN_MS,
      );
      const maxEnd = Math.min(safeDurationMs, viewport.endMs);
      if (minEnd > maxEnd) {
        return;
      }
      const nextEnd = Math.round(
        Math.min(maxEnd, Math.max(minEnd, active.originalEndMs + deltaMs)),
      );
      if (nextEnd !== active.previewEndMs) {
        loopDrag = { ...active, previewEndMs: nextEnd };
      }
    }
  }

  function handleLoopBadgePointerUp(event: PointerEvent): void {
    const active = loopDrag;
    if (!active || event.pointerId !== active.pointerId) {
      return;
    }
    event.stopPropagation();
    loopDrag = null;
    releaseFlagCapture(event.currentTarget, event.pointerId);
    if (!onUpdateLoopBounds) {
      return;
    }
    const changed =
      active.previewStartMs !== active.originalStartMs ||
      active.previewEndMs !== active.originalEndMs;
    if (changed) {
      // Single commit for the whole gesture, on release.
      onUpdateLoopBounds(active.previewStartMs, active.previewEndMs);
    }
  }

  function handleLoopBadgePointerCancel(event: PointerEvent): void {
    if (!loopDrag || event.pointerId !== loopDrag.pointerId) {
      return;
    }
    event.stopPropagation();
    cancelLoopDrag(event.currentTarget, event.pointerId);
  }

  function handleLoopBadgeLostPointerCapture(event: PointerEvent): void {
    if (!loopDrag || event.pointerId !== loopDrag.pointerId) {
      return;
    }
    cancelLoopDrag();
  }

  function handleLoopBadgeKeyDown(event: KeyboardEvent, edge: 'a' | 'b'): void {
    if (!canDragLoop || !loopBounds || !onUpdateLoopBounds) {
      return;
    }
    const stepMs = event.shiftKey ? 1000 : 100;
    let nextStart = loopBounds.start_ms;
    let nextEnd = loopBounds.end_ms;
    if (edge === 'a') {
      if (event.key === 'ArrowLeft') {
        nextStart = Math.max(0, nextStart - stepMs);
      } else if (event.key === 'ArrowRight') {
        nextStart = Math.min(nextEnd - MIN_LOOP_SPAN_MS, nextStart + stepMs);
      } else {
        return;
      }
    } else {
      if (event.key === 'ArrowLeft') {
        nextEnd = Math.max(nextStart + MIN_LOOP_SPAN_MS, nextEnd - stepMs);
      } else if (event.key === 'ArrowRight') {
        nextEnd = Math.min(safeDurationMs, nextEnd + stepMs);
      } else {
        return;
      }
    }
    event.preventDefault();
    event.stopPropagation();
    if (nextStart !== loopBounds.start_ms || nextEnd !== loopBounds.end_ms) {
      onUpdateLoopBounds(nextStart, nextEnd);
    }
  }
</script>

<div class="timeline-stack">
  <OverviewScrubber
    {waveform}
    {durationMs}
    {positionMs}
    zoomStartMs={viewport.startMs}
    zoomEndMs={viewport.endMs}
    minWindowMs={minViewportWindowMs}
    {checkpoints}
    {isOffline}
    {theme}
    loopBounds={effectiveLoopBounds}
    {loopEnabled}
    onSeek={handleOverviewSeek}
    onViewportChange={handleViewportChange}
  />

  <div class="time-ruler" aria-label="Time ruler">
    {#each rulerTicks as tickMs, i (`${i}-${tickMs}`)}
      <span class="ruler-tick tabular-nums">{formatTimecode(tickMs)}</span>
    {/each}
  </div>

  <div
    class="checkpoint-lane"
    class:is-dragging={isDraggingCheckpoint}
    aria-label="Checkpoint lane"
  >
    {#each visibleCheckpoints as cp, visibleIdx (cp.id)}
      {@const cpIndex = checkpoints.findIndex((item) => item.id === cp.id)}
      {@const isActive = cp.id === activeCheckpointId}
      {@const isDragging =
        checkpointDrag !== null &&
        checkpointDrag.dragging &&
        checkpointDrag.checkpointId === cp.id}
      {@const displayMs = effectiveCheckpointMs(cp)}
      {@const xPx =
        stageWidth > 0
          ? msToX(displayMs, viewport.startMs, viewport.endMs, stageWidth)
          : 0}
      {@const clampedLeftPx = Math.min(
        Math.max(0, xPx),
        Math.max(0, stageWidth - 88),
      )}
      {@const nextCp = visibleCheckpoints[visibleIdx + 1]}
      {@const nextPx =
        nextCp && stageWidth > 0
          ? msToX(
              effectiveCheckpointMs(nextCp),
              viewport.startMs,
              viewport.endMs,
              stageWidth,
            )
          : null}
      {@const flagMaxWidthPx =
        stageWidth > 0
          ? Math.max(
              24,
              Math.min(
                120,
                stageWidth - clampedLeftPx,
                nextPx !== null
                  ? Math.max(24, nextPx - clampedLeftPx - 4)
                  : 120,
              ),
            )
          : 120}
      {@const leftPct = pctInWindow(displayMs)}
      <button
        type="button"
        class="lane-flag tabular-nums"
        class:is-active={isActive}
        class:is-draggable={canDragCheckpoints}
        class:is-dragging={isDragging}
        aria-current={isActive ? 'true' : undefined}
        style:left={stageWidth > 0
          ? `${clampedLeftPx}px`
          : `${Math.min(92, leftPct)}%`}
        style:max-width="{flagMaxWidthPx}px"
        title="{cpIndex + 1} · {cp.name} ({formatTimecode(displayMs)})"
        onpointerdown={(event) => handleFlagPointerDown(event, cp)}
        onpointermove={handleFlagPointerMove}
        onpointerup={(event) => handleFlagPointerUp(event, cp)}
        onpointercancel={handleFlagPointerCancel}
        onlostpointercapture={handleFlagLostPointerCapture}
        onclick={(event) => handleFlagClick(event, cp)}
      >
        {cpIndex + 1}
        {cp.name}
      </button>
    {/each}
  </div>

  <div
    bind:this={laneEl}
    class="loop-lane"
    class:is-dragging={isDraggingLoop}
    aria-label="Loop lane"
  >
    {#if loopSpanVisual && effectiveLoopBounds}
      {@const ghosted = !loopEnabled}
      {#if loopSpanVisual.hasBar}
        <div
          class="loop-span-bar"
          class:is-ghosted={ghosted}
          style:left="{loopSpanVisual.leftPct}%"
          style:width="{loopSpanVisual.widthPct}%"
          aria-hidden="true"
        ></div>
      {/if}
      {#if loopSpanVisual.showA}
        <div
          class="loop-badge loop-badge-a tabular-nums"
          class:is-ghosted={ghosted}
          class:is-dragging={loopDrag?.edge === 'a'}
          style:left={stageWidth > 0
            ? `${loopSpanVisual.aLeftPx}px`
            : `${loopSpanVisual.aPct}%`}
          role="slider"
          tabindex={canDragLoop ? 0 : -1}
          aria-label="Loop start A"
          aria-valuemin={0}
          aria-valuemax={Math.round(
            effectiveLoopBounds.end_ms - MIN_LOOP_SPAN_MS,
          )}
          aria-valuenow={Math.round(effectiveLoopBounds.start_ms)}
          aria-valuetext={formatTimecode(effectiveLoopBounds.start_ms)}
          onpointerdown={(event) => handleLoopBadgePointerDown(event, 'a')}
          onpointermove={handleLoopBadgePointerMove}
          onpointerup={handleLoopBadgePointerUp}
          onpointercancel={handleLoopBadgePointerCancel}
          onlostpointercapture={handleLoopBadgeLostPointerCapture}
          onkeydown={(event) => handleLoopBadgeKeyDown(event, 'a')}
        >
          A
        </div>
      {/if}
      {#if loopSpanVisual.showB}
        <div
          class="loop-badge loop-badge-b tabular-nums"
          class:is-ghosted={ghosted}
          class:is-dragging={loopDrag?.edge === 'b'}
          class:is-pct-anchored={stageWidth <= 0}
          style:left={stageWidth > 0
            ? `${loopSpanVisual.bLeftPx}px`
            : `${loopSpanVisual.bPct}%`}
          role="slider"
          tabindex={canDragLoop ? 0 : -1}
          aria-label="Loop end B"
          aria-valuemin={Math.round(
            effectiveLoopBounds.start_ms + MIN_LOOP_SPAN_MS,
          )}
          aria-valuemax={Math.round(safeDurationMs)}
          aria-valuenow={Math.round(effectiveLoopBounds.end_ms)}
          aria-valuetext={formatTimecode(effectiveLoopBounds.end_ms)}
          onpointerdown={(event) => handleLoopBadgePointerDown(event, 'b')}
          onpointermove={handleLoopBadgePointerMove}
          onpointerup={handleLoopBadgePointerUp}
          onpointercancel={handleLoopBadgePointerCancel}
          onlostpointercapture={handleLoopBadgeLostPointerCapture}
          onkeydown={(event) => handleLoopBadgeKeyDown(event, 'b')}
        >
          B
        </div>
      {/if}
    {/if}
  </div>

  <div
    bind:this={stageEl}
    id="waveform-stage"
    class="waveform-stage"
    class:is-offline={isOffline}
    onwheel={handleStageWheel}
  >
    <div
      class="waveform-scrub-surface"
      role="slider"
      tabindex={safeDurationMs > 0 && !isOffline ? 0 : -1}
      aria-disabled={isOffline || safeDurationMs <= 0 ? 'true' : undefined}
      aria-label="Waveform playback position"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeDurationMs)}
      aria-valuenow={Math.round(clampedPlayhead)}
      aria-valuetext={formatTimecode(clampedPlayhead)}
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={endScrub}
      onpointercancel={endScrub}
      onlostpointercapture={endScrub}
      onpointerleave={() => onHoverTimeChange?.(null)}
      onkeydown={(event) => {
        if (isOffline || safeDurationMs <= 0) {
          return;
        }
        const stepMs = event.shiftKey ? 15_000 : 5_000;
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          onSeek(
            Math.min(safeDurationMs, Math.round(clampedPlayhead + stepMs)),
          );
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          onSeek(Math.max(0, Math.round(clampedPlayhead - stepMs)));
        } else if (event.key === 'Home') {
          event.preventDefault();
          onSeek(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          onSeek(Math.round(safeDurationMs));
        }
      }}
    ></div>

    <div class="zero-crossing-line" aria-hidden="true"></div>

    {#if loopWash}
      <!-- Active A–B loop wash (DESIGN.md waveform Z-order layer 3): cerulean
           14% fill inside bounds, canvas-colored dimming outside bounds. -->
      <div
        class="loop-wash"
        style:left="{loopWash.leftPct}%"
        style:width="{loopWash.widthPct}%"
        aria-hidden="true"
      ></div>
    {/if}

    {#each beatGridTickPositions as tickMs, i (`${tickMs}-${i}`)}
      <div
        class="beat-grid-tick-line"
        class:is-dimmed={isOffline}
        style:left="{pctInWindow(tickMs)}%"
        aria-hidden="true"
      ></div>
    {/each}

    <canvas bind:this={canvasEl} class="waveform-canvas"></canvas>

    {#if loopWash}
      <div
        class="loop-dim"
        style:left="0%"
        style:width="{loopWash.leftPct}%"
        aria-hidden="true"
      ></div>
      <div
        class="loop-dim"
        style:left="{loopWash.leftPct + loopWash.widthPct}%"
        style:width="{Math.max(0, 100 - loopWash.leftPct - loopWash.widthPct)}%"
        aria-hidden="true"
      ></div>
    {/if}

    {#each cueTickPositions as cueMs, i (`${cueMs}-${i}`)}
      <div
        class="cue-tick-line"
        class:is-dimmed={isOffline}
        style:left="{pctInWindow(cueMs)}%"
        aria-hidden="true"
      ></div>
    {/each}

    {#each visibleCheckpoints as cp (cp.id)}
      {@const isDragging =
        checkpointDrag !== null &&
        checkpointDrag.dragging &&
        checkpointDrag.checkpointId === cp.id}
      <div
        class="checkpoint-hairline"
        class:is-active={cp.id === activeCheckpointId}
        class:is-dragging={isDragging}
        class:is-dimmed={isOffline}
        style:left="{pctInWindow(effectiveCheckpointMs(cp))}%"
        aria-hidden="true"
      ></div>
    {/each}

    {#if playheadVisible}
      <div
        id="playhead-needle"
        class="playhead-needle"
        class:is-dimmed={isOffline}
        style:left="{playheadPct}%"
        aria-hidden="true"
      >
        <div class="playhead-cap"></div>
        <div class="playhead-stem"></div>
      </div>
    {/if}

    {#if positionMs < 0}
      <div class="preroll-badge tabular-nums" role="status">
        Count-in {formatTimecode(positionMs)}
      </div>
    {/if}

    <div
      class="zoom-cluster"
      role="group"
      aria-label="Waveform zoom"
      onpointerdown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        class="zoom-btn tabular-nums"
        aria-label="Zoom out waveform"
        disabled={safeDurationMs <= 0 || zoomFactor <= 1}
        onclick={() => applyZoom('out')}
      >
        −
      </button>
      <button
        type="button"
        class="zoom-btn tabular-nums"
        aria-label="Zoom in waveform"
        disabled={safeDurationMs <= 0 || zoomFactor >= maxZoom}
        onclick={() => applyZoom('in')}
      >
        +
      </button>
      <button
        type="button"
        class="zoom-btn is-text"
        aria-label="Fit waveform to view"
        disabled={safeDurationMs <= 0 || zoomFactor <= 1}
        onclick={() => applyZoom('fit')}
      >
        Fit
      </button>
    </div>
  </div>
</div>

<style>
  .timeline-stack {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    user-select: none;
    -webkit-user-select: none;
  }

  .time-ruler {
    height: 18px;
    flex: none;
    background: var(--color-surface-elevated);
    border-bottom: 1px solid var(--color-border-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-sm);
    pointer-events: none;
  }

  .ruler-tick {
    font-size: var(--text-keycap-size);
    color: var(--color-ink-subtle);
  }

  .checkpoint-lane {
    height: 24px;
    flex: none;
    position: relative;
    overflow: hidden;
    background: var(--color-surface-panel);
    border-bottom: 1px solid var(--color-border-subtle);
    display: flex;
    align-items: center;
  }

  .checkpoint-lane.is-dragging {
    cursor: grabbing;
  }

  .lane-flag {
    position: absolute;
    height: 18px;
    max-width: 120px;
    padding: 0 6px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-accent-primary);
    background: var(--color-surface-elevated);
    color: var(--color-accent-primary);
    font-size: var(--text-keycap-size);
    line-height: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }

  .lane-flag.is-draggable {
    cursor: grab;
  }

  .lane-flag.is-dragging {
    cursor: grabbing;
    z-index: 4;
    box-shadow: 0 0 0 1px var(--color-accent-primary);
  }

  .lane-flag.is-active {
    background: var(--color-accent-primary);
    color: var(--color-accent-on-primary);
    font-weight: 600;
  }

  .lane-flag:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: -2px;
  }

  .loop-lane {
    height: 20px;
    flex: none;
    position: relative;
    overflow: hidden;
    background: var(--color-surface-panel);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .loop-lane.is-dragging {
    cursor: ew-resize;
  }

  .loop-span-bar {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    height: 3px;
    background: var(--color-accent-loop);
    pointer-events: none;
  }

  .loop-span-bar.is-ghosted {
    background: var(--color-ink-subtle);
    opacity: 0.45;
  }

  .loop-badge {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 20px;
    padding: 1px 0;
    box-sizing: border-box;
    text-align: center;
    border-radius: var(--radius-xs);
    background: var(--color-accent-loop);
    color: var(--color-accent-on-loop);
    font-size: var(--text-keycap-size);
    font-weight: 700;
    line-height: 1.2;
    cursor: ew-resize;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    pointer-events: auto;
    z-index: 1;
  }

  .loop-badge-b.is-pct-anchored {
    transform: translate(-100%, -50%);
  }

  .loop-badge.is-ghosted {
    background: var(--color-surface-elevated);
    color: var(--color-ink-subtle);
    box-shadow: inset 0 0 0 1px var(--color-border-strong);
    opacity: 0.75;
  }

  .loop-badge.is-dragging {
    box-shadow: 0 0 0 1px var(--color-accent-loop);
  }

  .loop-badge:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: -2px;
  }

  .loop-wash {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 0;
    background: color-mix(in srgb, var(--color-accent-loop) 14%, transparent);
    border-left: 1px solid var(--color-accent-loop);
    border-right: 1px solid var(--color-accent-loop);
    pointer-events: none;
  }

  .loop-dim {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 2;
    background: var(--color-surface-canvas);
    opacity: 0.35;
    pointer-events: none;
  }

  .waveform-stage {
    flex: 1;
    min-height: 0;
    position: relative;
    overflow: hidden;
    background: var(--color-surface-canvas);
    cursor: crosshair;
    user-select: none;
    -webkit-user-select: none;
    touch-action: none;
  }

  .waveform-stage.is-offline {
    cursor: default;
  }

  .zero-crossing-line {
    position: absolute;
    inset-inline: 0;
    top: 50%;
    height: 1px;
    background: var(--color-border-hairline);
    pointer-events: none;
  }

  .waveform-canvas {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    display: block;
  }

  .cue-tick-line {
    position: absolute;
    top: 0;
    bottom: 0;
    border-left: 1px dotted var(--color-accent-primary);
    opacity: 0.5;
    pointer-events: none;
    z-index: 2;
  }

  /* Neutral solid hairlines (DESIGN.md waveform Z-order Layer 1: subtle
     border-strong beat/time ticks behind the waveform canvas), visually
     distinct from the amber dotted cue ticks. */
  .beat-grid-tick-line {
    position: absolute;
    top: 0;
    bottom: 0;
    border-left: 1px solid var(--color-border-strong);
    opacity: 0.35;
    pointer-events: none;
    z-index: 0;
  }

  .checkpoint-hairline {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--color-accent-primary);
    opacity: 0.6;
    pointer-events: none;
    z-index: 2;
  }

  .checkpoint-hairline.is-active {
    opacity: 0.9;
  }

  .checkpoint-hairline.is-dragging {
    opacity: 1;
    z-index: 4;
  }

  .cue-tick-line.is-dimmed,
  .beat-grid-tick-line.is-dimmed,
  .checkpoint-hairline.is-dimmed,
  .playhead-needle.is-dimmed {
    opacity: 0.3;
  }

  .playhead-needle {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 3;
    pointer-events: none;
  }

  .waveform-scrub-surface {
    position: absolute;
    inset: 0;
    z-index: 5;
    cursor: crosshair;
  }

  .waveform-stage.is-offline .waveform-scrub-surface {
    cursor: not-allowed;
  }

  .waveform-scrub-surface:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: -2px;
  }

  .playhead-cap {
    width: 8px;
    height: 6px;
    background: var(--color-accent-playhead);
    transform: translateX(-50%);
  }

  .playhead-stem {
    width: 2px;
    height: 100%;
    background: var(--color-accent-playhead);
    transform: translateX(-50%);
  }

  .preroll-badge {
    position: absolute;
    top: var(--space-sm);
    left: var(--space-sm);
    z-index: 4;
    padding: 3px var(--space-sm);
    border-radius: var(--radius-sm);
    background: var(--color-accent-primary);
    color: var(--color-accent-on-primary);
    font-size: var(--text-keycap-size);
    font-weight: 700;
  }

  .zoom-cluster {
    position: absolute;
    bottom: var(--space-sm);
    right: var(--space-sm);
    z-index: 30;
    display: inline-flex;
    align-items: center;
    background: var(--color-surface-panel);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
  }

  .zoom-btn {
    height: 24px;
    padding: 0 var(--space-sm);
    border: 0;
    background: transparent;
    color: var(--color-ink-muted);
    font-size: var(--text-keycap-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .zoom-btn.is-text {
    font-family: var(--font-sans);
  }

  .zoom-btn:first-child {
    border-top-left-radius: var(--radius-sm);
    border-bottom-left-radius: var(--radius-sm);
  }

  .zoom-btn:last-child {
    border-top-right-radius: var(--radius-sm);
    border-bottom-right-radius: var(--radius-sm);
  }

  .zoom-btn:not(:last-child) {
    border-right: 1px solid var(--color-border-subtle);
  }

  .zoom-btn:focus-visible {
    position: relative;
    z-index: 1;
    outline-offset: -2px;
  }

  .zoom-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .zoom-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
