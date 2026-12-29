<script lang="ts">
  import type { Checkpoint, LoopBounds, WaveformOverview } from '../api';
  import { formatTimecode } from '../format';
  import {
    MIN_ZOOM_WINDOW_MS,
    msToX,
    paintWaveformCanvas,
    xToMs,
  } from '../waveform-math';

  interface Props {
    waveform: WaveformOverview | null;
    durationMs: number;
    positionMs: number;
    zoomStartMs: number;
    zoomEndMs: number;
    minWindowMs?: number;
    checkpoints: Checkpoint[];
    isOffline?: boolean;
    theme?: 'dark' | 'light';
    loopBounds?: LoopBounds | null;
    loopEnabled?: boolean;
    onSeek: (positionMs: number) => void;
    onViewportChange?: (startMs: number, endMs: number) => void;
    onScrubStateChange?: (scrubbing: boolean) => void;
  }

  let {
    waveform,
    durationMs,
    positionMs,
    zoomStartMs,
    zoomEndMs,
    minWindowMs,
    checkpoints,
    isOffline = false,
    theme = 'dark',
    loopBounds = null,
    loopEnabled = false,
    onSeek,
    onViewportChange,
    onScrubStateChange,
  }: Props = $props();

  let containerEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let stageWidth = $state(0);
  let scrubbingPointerId: number | null = null;
  let lastNotifiedScrubbing = false;
  let resizeEdge = $state<'start' | 'end' | null>(null);
  let resizePointerId: number | null = null;
  let resizeCaptureEl: HTMLElement | null = null;
  let lastDurationMs = 0;

  let safeDurationMs = $derived(
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0,
  );
  let clampedPositionMs = $derived(
    Number.isFinite(positionMs)
      ? Math.max(0, Math.min(safeDurationMs, positionMs))
      : 0,
  );
  let playheadPct = $derived(
    safeDurationMs > 0
      ? Math.max(0, Math.min(100, (clampedPositionMs / safeDurationMs) * 100))
      : 0,
  );
  let isZoomed = $derived(
    safeDurationMs > 0 && (zoomStartMs > 0 || zoomEndMs < safeDurationMs),
  );
  let lensLeftPct = $derived(
    safeDurationMs > 0
      ? Math.max(0, Math.min(100, (zoomStartMs / safeDurationMs) * 100))
      : 0,
  );
  let lensWidthPct = $derived(
    safeDurationMs > 0
      ? Math.min(
          100 - lensLeftPct,
          Math.max(2, ((zoomEndMs - zoomStartMs) / safeDurationMs) * 100),
        )
      : 100,
  );
  let effectiveMinWindowMs = $derived.by(() => {
    if (safeDurationMs <= 0) {
      return 0;
    }
    const fallback = Math.min(MIN_ZOOM_WINDOW_MS, safeDurationMs);
    if (
      minWindowMs !== undefined &&
      Number.isFinite(minWindowMs) &&
      minWindowMs > 0
    ) {
      return Math.min(safeDurationMs, minWindowMs);
    }
    return fallback;
  });
  let canResize = $derived(
    !isOffline && safeDurationMs > 0 && onViewportChange !== undefined,
  );
  let showLens = $derived(isZoomed || (canResize && resizeEdge !== null));
  let loopSpan = $derived.by(() => {
    if (!loopBounds || safeDurationMs <= 0) {
      return null;
    }
    const start = Math.max(0, Math.min(safeDurationMs, loopBounds.start_ms));
    const end = Math.max(0, Math.min(safeDurationMs, loopBounds.end_ms));
    if (end <= start) {
      return null;
    }
    return {
      leftPct: (start / safeDurationMs) * 100,
      widthPct: ((end - start) / safeDurationMs) * 100,
    };
  });

  function drawOverview(): void {
    if (!canvasEl || !containerEl) {
      return;
    }
    paintWaveformCanvas(canvasEl, containerEl, {
      fallbackWidth: stageWidth || 600,
      fallbackHeight: 44,
      peaks: waveform?.peaks ?? [],
      rms: waveform?.rms ?? [],
      dimmed: isOffline,
    });
  }

  $effect(() => {
    const host = containerEl;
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
    void containerEl;
    void stageWidth;
    void waveform;
    void isOffline;
    void theme;
    drawOverview();
  });

  $effect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    let rafId: number | null = null;
    const scheduleRepaint = () => {
      if (rafId !== null) {
        return;
      }
      rafId = requestAnimationFrame(() => {
        rafId = null;
        drawOverview();
      });
    };
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        scheduleRepaint();
      }
    };
    document.addEventListener('selectionchange', scheduleRepaint);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', scheduleRepaint);
    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      document.removeEventListener('selectionchange', scheduleRepaint);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', scheduleRepaint);
    };
  });

  function seekAtClientX(clientX: number): void {
    if (isOffline || safeDurationMs <= 0 || !containerEl) {
      return;
    }
    const rect = containerEl.getBoundingClientRect();
    const width = rect.width || stageWidth;
    const targetMs = xToMs(clientX - rect.left, 0, safeDurationMs, width);
    onSeek(targetMs);
  }

  function cancelResize(): void {
    const pointerId = resizePointerId;
    const captureEl = resizeCaptureEl;
    resizeEdge = null;
    resizePointerId = null;
    resizeCaptureEl = null;
    if (
      pointerId !== null &&
      typeof captureEl?.releasePointerCapture === 'function'
    ) {
      try {
        captureEl.releasePointerCapture(pointerId);
      } catch {
        // Ignore in synthetic test environments or when capture already ended.
      }
    }
  }

  function notifyScrubbing(active: boolean): void {
    if (lastNotifiedScrubbing === active) {
      return;
    }
    lastNotifiedScrubbing = active;
    onScrubStateChange?.(active);
  }

  function stopScrub(): void {
    const pointerId = scrubbingPointerId;
    scrubbingPointerId = null;
    if (
      pointerId !== null &&
      typeof containerEl?.releasePointerCapture === 'function'
    ) {
      try {
        containerEl.releasePointerCapture(pointerId);
      } catch {
        // Ignore in synthetic test environments or when capture already ended.
      }
    }
    notifyScrubbing(false);
  }

  $effect(() => {
    const currentDuration = safeDurationMs;
    const canKeepResizing = canResize;
    const offline = isOffline;
    if (
      resizeEdge !== null &&
      (!canKeepResizing || currentDuration !== lastDurationMs)
    ) {
      cancelResize();
    }
    if (
      scrubbingPointerId !== null &&
      (offline || currentDuration <= 0 || currentDuration !== lastDurationMs)
    ) {
      stopScrub();
    }
    lastDurationMs = currentDuration;
  });

  $effect(() => () => {
    stopScrub();
  });

  function clearFocusAndSelection(currentTarget: EventTarget | null): void {
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      document.activeElement !== currentTarget
    ) {
      document.activeElement.blur();
    }
    window.getSelection?.()?.removeAllRanges();
  }

  function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || isOffline || safeDurationMs <= 0) {
      return;
    }
    event.preventDefault();
    clearFocusAndSelection(event.currentTarget);
    scrubbingPointerId = event.pointerId;
    notifyScrubbing(true);
    if (typeof containerEl?.setPointerCapture === 'function') {
      try {
        containerEl.setPointerCapture(event.pointerId);
      } catch {
        // Ignore in synthetic test environments.
      }
    }
    seekAtClientX(event.clientX);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (scrubbingPointerId === null || event.pointerId !== scrubbingPointerId) {
      return;
    }
    if (isOffline || safeDurationMs <= 0 || (event.buttons & 1) === 0) {
      stopScrub();
      return;
    }
    seekAtClientX(event.clientX);
  }

  function endScrub(event: PointerEvent): void {
    if (event.pointerId === scrubbingPointerId) {
      stopScrub();
    }
  }

  function handleResizeStart(event: PointerEvent, edge: 'start' | 'end'): void {
    // Stop propagation so handle drags never trigger overview scrubbing.
    event.stopPropagation();
    if (event.button !== 0 || !canResize) {
      return;
    }
    event.preventDefault();
    clearFocusAndSelection(event.currentTarget);
    const target = event.currentTarget as HTMLElement | null;
    resizeEdge = edge;
    resizePointerId = event.pointerId;
    resizeCaptureEl = target;
    if (typeof target?.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(event.pointerId);
      } catch {
        // Ignore in synthetic test environments.
      }
    }
  }

  function handleResizeMove(event: PointerEvent): void {
    if (resizeEdge === null || event.pointerId !== resizePointerId) {
      return;
    }
    event.stopPropagation();
    if (!canResize || (event.buttons & 1) === 0) {
      cancelResize();
      return;
    }
    if (!containerEl) {
      return;
    }
    const rect = containerEl.getBoundingClientRect();
    const width = rect.width || stageWidth;
    if (width <= 0) {
      return;
    }
    const ms = xToMs(event.clientX - rect.left, 0, safeDurationMs, width);
    if (resizeEdge === 'start') {
      const nextStart = Math.max(
        0,
        Math.min(ms, zoomEndMs - effectiveMinWindowMs),
      );
      onViewportChange?.(nextStart, zoomEndMs);
    } else {
      const nextEnd = Math.min(
        safeDurationMs,
        Math.max(ms, zoomStartMs + effectiveMinWindowMs),
      );
      onViewportChange?.(zoomStartMs, nextEnd);
    }
  }

  function handleResizeEnd(event: PointerEvent): void {
    if (event.pointerId === resizePointerId) {
      cancelResize();
    }
  }

  function handleResizeKeyDown(
    event: KeyboardEvent,
    edge: 'start' | 'end',
  ): void {
    if (!canResize) {
      return;
    }
    const stepMs = event.shiftKey ? 15_000 : 5_000;
    if (edge === 'start') {
      const maxStart = Math.max(0, zoomEndMs - effectiveMinWindowMs);
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(
          Math.max(0, Math.round(zoomStartMs - stepMs)),
          zoomEndMs,
        );
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(
          Math.min(Math.round(maxStart), Math.round(zoomStartMs + stepMs)),
          zoomEndMs,
        );
      } else if (event.key === 'Home') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(0, zoomEndMs);
      } else if (event.key === 'End') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(Math.round(maxStart), zoomEndMs);
      }
    } else {
      const minEnd = Math.min(
        safeDurationMs,
        zoomStartMs + effectiveMinWindowMs,
      );
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(
          zoomStartMs,
          Math.max(Math.round(minEnd), Math.round(zoomEndMs - stepMs)),
        );
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(
          zoomStartMs,
          Math.min(Math.round(safeDurationMs), Math.round(zoomEndMs + stepMs)),
        );
      } else if (event.key === 'Home') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(zoomStartMs, Math.round(minEnd));
      } else if (event.key === 'End') {
        event.preventDefault();
        event.stopPropagation();
        onViewportChange?.(zoomStartMs, Math.round(safeDurationMs));
      }
    }
  }
</script>

<div class="overview-scrubber-wrap">
  <div
    bind:this={containerEl}
    class="overview-scrubber"
    class:is-offline={isOffline}
    role="slider"
    tabindex={safeDurationMs > 0 && !isOffline ? 0 : -1}
    aria-disabled={isOffline || safeDurationMs <= 0 ? 'true' : undefined}
    aria-label="Full-song overview scrubber"
    aria-valuemin={0}
    aria-valuemax={Math.round(safeDurationMs)}
    aria-valuenow={Math.round(clampedPositionMs)}
    aria-valuetext={formatTimecode(clampedPositionMs)}
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={endScrub}
    onpointercancel={endScrub}
    onlostpointercapture={endScrub}
    onkeydown={(event) => {
      if (isOffline || safeDurationMs <= 0) {
        return;
      }
      const stepMs = event.shiftKey ? 15_000 : 5_000;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onSeek(Math.max(0, Math.round(clampedPositionMs - stepMs)));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onSeek(
          Math.min(
            Math.round(safeDurationMs),
            Math.round(clampedPositionMs + stepMs),
          ),
        );
      } else if (event.key === 'Home') {
        event.preventDefault();
        onSeek(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        onSeek(Math.round(safeDurationMs));
      }
    }}
  >
    <canvas bind:this={canvasEl} class="overview-canvas"></canvas>

    {#if loopSpan}
      <div
        class="overview-loop-span"
        class:is-ghosted={!loopEnabled}
        style:left="{loopSpan.leftPct}%"
        style:width="{loopSpan.widthPct}%"
        aria-hidden="true"
      ></div>
    {/if}

    {#each checkpoints as cp (cp.id)}
      {@const xPx =
        stageWidth > 0 ? msToX(cp.timestamp_ms, 0, durationMs, stageWidth) : 0}
      {@const leftPct =
        durationMs > 0
          ? Math.max(0, Math.min(100, (cp.timestamp_ms / durationMs) * 100))
          : 0}
      <span
        class="overview-cp-tick"
        class:is-dimmed={isOffline}
        style:left={stageWidth > 0 ? `${xPx}px` : `${leftPct}%`}
        aria-hidden="true"
      ></span>
    {/each}

    {#if durationMs > 0}
      <div
        class="overview-playhead"
        class:is-dimmed={isOffline}
        style:transform="translate3d({playheadPct}%, 0, 0)"
        aria-hidden="true"
      ></div>
    {/if}
  </div>

  {#if showLens}
    <div
      class="viewport-lens"
      class:is-dimmed={isOffline}
      style:left="{lensLeftPct}%"
      style:width="{lensWidthPct}%"
    >
      {#if canResize}
        <div
          class="viewport-lens-handle is-start"
          class:at-edge={lensLeftPct <= 0}
          class:is-resizing={resizeEdge === 'start'}
          role="slider"
          tabindex="0"
          aria-label="Resize viewport start"
          aria-valuemin={0}
          aria-valuemax={Math.round(
            Math.max(0, zoomEndMs - effectiveMinWindowMs),
          )}
          aria-valuenow={Math.round(zoomStartMs)}
          aria-valuetext={formatTimecode(zoomStartMs)}
          onpointerdown={(event) => handleResizeStart(event, 'start')}
          onpointermove={handleResizeMove}
          onpointerup={handleResizeEnd}
          onpointercancel={handleResizeEnd}
          onlostpointercapture={handleResizeEnd}
          onkeydown={(event) => handleResizeKeyDown(event, 'start')}
        ></div>
        <div
          class="viewport-lens-handle is-end"
          class:at-edge={lensLeftPct + lensWidthPct >= 100}
          class:is-resizing={resizeEdge === 'end'}
          role="slider"
          tabindex="0"
          aria-label="Resize viewport end"
          aria-valuemin={Math.round(
            Math.min(safeDurationMs, zoomStartMs + effectiveMinWindowMs),
          )}
          aria-valuemax={Math.round(safeDurationMs)}
          aria-valuenow={Math.round(zoomEndMs)}
          aria-valuetext={formatTimecode(zoomEndMs)}
          onpointerdown={(event) => handleResizeStart(event, 'end')}
          onpointermove={handleResizeMove}
          onpointerup={handleResizeEnd}
          onpointercancel={handleResizeEnd}
          onlostpointercapture={handleResizeEnd}
          onkeydown={(event) => handleResizeKeyDown(event, 'end')}
        ></div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .overview-scrubber-wrap {
    height: 44px;
    flex: none;
    position: relative;
  }

  .overview-scrubber {
    height: 100%;
    position: relative;
    overflow: hidden;
    background: var(--color-surface-panel);
    border-bottom: 1px solid var(--color-border-subtle);
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    touch-action: none;
  }

  .overview-scrubber:focus-visible {
    outline-offset: -2px;
  }

  .overview-scrubber.is-offline {
    cursor: default;
  }

  .overview-canvas {
    width: 100%;
    height: 100%;
    display: block;
  }

  .overview-cp-tick {
    position: absolute;
    bottom: 0;
    width: 1px;
    height: 6px;
    background: var(--color-accent-primary);
    pointer-events: none;
  }

  .overview-cp-tick.is-dimmed,
  .viewport-lens.is-dimmed,
  .overview-playhead.is-dimmed {
    opacity: 0.3;
  }

  .viewport-lens {
    position: absolute;
    top: 2px;
    bottom: 2px;
    border: 1px solid var(--color-ink-primary);
    pointer-events: none;
  }

  .viewport-lens-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 8px;
    pointer-events: auto;
    cursor: ew-resize;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }

  .viewport-lens-handle.is-start {
    left: -4px;
  }

  .viewport-lens-handle.is-start.at-edge {
    left: 0;
  }

  .viewport-lens-handle.is-end {
    right: -4px;
  }

  .viewport-lens-handle.is-end.at-edge {
    right: 0;
  }

  .viewport-lens-handle::after {
    content: '';
    position: absolute;
    top: 50%;
    width: 2px;
    height: 12px;
    transform: translateY(-50%);
    border-radius: var(--radius-xs);
    background: var(--color-ink-subtle);
    opacity: 0;
    transition: opacity var(--motion-state-change);
  }

  .viewport-lens-handle.is-start::after {
    left: 3px;
  }

  .viewport-lens-handle.is-end::after {
    right: 3px;
  }

  .viewport-lens-handle:hover::after,
  .viewport-lens-handle:focus-visible::after,
  .viewport-lens-handle.is-resizing::after {
    opacity: 1;
    background: var(--color-accent-primary);
  }

  .viewport-lens-handle:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: -2px;
  }

  .overview-playhead {
    position: absolute;
    inset: 0;
    pointer-events: none;
    will-change: transform;
  }

  .overview-playhead::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 1.5px;
    background: var(--color-accent-playhead);
  }

  .overview-loop-span {
    position: absolute;
    top: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--color-accent-loop) 20%, transparent);
    border-left: 1px solid var(--color-accent-loop);
    border-right: 1px solid var(--color-accent-loop);
    pointer-events: none;
  }

  .overview-loop-span.is-ghosted {
    background: color-mix(in srgb, var(--color-ink-subtle) 14%, transparent);
    border-color: var(--color-ink-subtle);
    opacity: 0.6;
  }
</style>
