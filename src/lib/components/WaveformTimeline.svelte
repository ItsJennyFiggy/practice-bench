<script lang="ts">
  import { untrack } from 'svelte';
  import type { Checkpoint, WaveformOverview } from '../api';
  import { formatTimecode } from '../format';
  import {
    anchorZoomCenter,
    computeBeatGridTickPositionsMs,
    computeCueTickPositionsMs,
    computeViewportWindow,
    effectiveMaxZoom,
    getVisibleCheckpoints,
    msToX,
    paintWaveformCanvas,
    xToMs,
    zoomStep,
  } from '../waveform-math';
  import OverviewScrubber from './OverviewScrubber.svelte';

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
    onSeek: (positionMs: number) => void;
    onSelectCheckpoint: (checkpoint: Checkpoint) => void;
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
    onSeek,
    onSelectCheckpoint,
    onHoverTimeChange,
  }: Props = $props();

  let zoomFactor = $state(1);
  let centerMs = $state(0);
  let stageEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let stageWidth = $state(0);
  let scrubbingPointerId: number | null = null;
  let lastTrackId: string | null = null;
  let wheelZoomAccum = 0;
  let wheelZoomResetTimer: ReturnType<typeof setTimeout> | null = null;

  let safeDurationMs = $derived(
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0,
  );
  let maxZoom = $derived(effectiveMaxZoom(safeDurationMs));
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
      wheelZoomAccum = 0;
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
      if (wheelZoomResetTimer !== null) {
        clearTimeout(wheelZoomResetTimer);
        wheelZoomResetTimer = null;
      }
    };
  });

  function handleStageWheel(event: WheelEvent): void {
    if (safeDurationMs <= 0 || event.deltaY === 0) {
      return;
    }
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 35 : event.deltaMode === 2 ? 120 : 1;
    const delta = event.deltaY * scale;
    if (
      wheelZoomAccum !== 0 &&
      Math.sign(delta) !== Math.sign(wheelZoomAccum)
    ) {
      wheelZoomAccum = 0;
    }
    wheelZoomAccum += delta;
    if (wheelZoomResetTimer !== null) {
      clearTimeout(wheelZoomResetTimer);
    }
    wheelZoomResetTimer = setTimeout(() => {
      wheelZoomAccum = 0;
      wheelZoomResetTimer = null;
    }, 200);
    if (Math.abs(wheelZoomAccum) >= 70) {
      const direction = wheelZoomAccum < 0 ? 'in' : 'out';
      wheelZoomAccum = 0;
      const focalMs = clientXToStageMs(event.clientX);
      applyZoom(direction, focalMs);
    }
  }

  function handleOverviewSeek(ms: number): void {
    if (zoomFactor > 1) {
      centerMs = ms;
    }
    onSeek(ms);
  }

  function applyZoom(direction: 'in' | 'out' | 'fit', anchorMs?: number): void {
    if (safeDurationMs <= 0) {
      return;
    }
    const nextZoom = zoomStep(zoomFactor, direction, maxZoom);
    if (nextZoom === zoomFactor) {
      return;
    }
    const nextWindow = computeViewportWindow(
      safeDurationMs,
      nextZoom,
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
    zoomFactor = nextZoom;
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

  function pctInWindow(ms: number): number {
    const span = viewport.endMs - viewport.startMs;
    if (span <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(100, ((ms - viewport.startMs) / span) * 100));
  }
</script>

<div class="timeline-stack">
  <OverviewScrubber
    {waveform}
    {durationMs}
    {positionMs}
    zoomStartMs={viewport.startMs}
    zoomEndMs={viewport.endMs}
    {checkpoints}
    {isOffline}
    {theme}
    onSeek={handleOverviewSeek}
  />

  <div class="time-ruler" aria-label="Time ruler">
    {#each rulerTicks as tickMs, i (`${i}-${tickMs}`)}
      <span class="ruler-tick tabular-nums">{formatTimecode(tickMs)}</span>
    {/each}
  </div>

  <div class="checkpoint-lane" aria-label="Checkpoint lane">
    {#each visibleCheckpoints as cp, visibleIdx (cp.id)}
      {@const cpIndex = checkpoints.findIndex((item) => item.id === cp.id)}
      {@const isActive = cp.id === activeCheckpointId}
      {@const xPx =
        stageWidth > 0
          ? msToX(cp.timestamp_ms, viewport.startMs, viewport.endMs, stageWidth)
          : 0}
      {@const clampedLeftPx = Math.min(
        Math.max(0, xPx),
        Math.max(0, stageWidth - 88),
      )}
      {@const nextCp = visibleCheckpoints[visibleIdx + 1]}
      {@const nextPx =
        nextCp && stageWidth > 0
          ? msToX(
              nextCp.timestamp_ms,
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
      {@const leftPct = pctInWindow(cp.timestamp_ms)}
      <button
        type="button"
        class="lane-flag tabular-nums"
        class:is-active={isActive}
        aria-current={isActive ? 'true' : undefined}
        style:left={stageWidth > 0
          ? `${clampedLeftPx}px`
          : `${Math.min(92, leftPct)}%`}
        style:max-width="{flagMaxWidthPx}px"
        title="{cpIndex + 1} · {cp.name} ({formatTimecode(cp.timestamp_ms)})"
        onclick={() => onSelectCheckpoint(cp)}
      >
        {cpIndex + 1}
        {cp.name}
      </button>
    {/each}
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

    {#each beatGridTickPositions as tickMs, i (`${tickMs}-${i}`)}
      <div
        class="beat-grid-tick-line"
        class:is-dimmed={isOffline}
        style:left="{pctInWindow(tickMs)}%"
        aria-hidden="true"
      ></div>
    {/each}

    <canvas bind:this={canvasEl} class="waveform-canvas"></canvas>

    {#each cueTickPositions as cueMs, i (`${cueMs}-${i}`)}
      <div
        class="cue-tick-line"
        class:is-dimmed={isOffline}
        style:left="{pctInWindow(cueMs)}%"
        aria-hidden="true"
      ></div>
    {/each}

    {#each visibleCheckpoints as cp (cp.id)}
      <div
        class="checkpoint-hairline"
        class:is-active={cp.id === activeCheckpointId}
        class:is-dimmed={isOffline}
        style:left="{pctInWindow(cp.timestamp_ms)}%"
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
