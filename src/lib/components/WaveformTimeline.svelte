<script lang="ts">
  import { untrack } from 'svelte';
  import type { Checkpoint, ScheduledClick, WaveformOverview } from '../api';
  import { clampNumeric, formatTimecode } from '../format';
  import {
    MAX_ZOOM,
    MIN_ZOOM,
    advanceInterpolatedPosition,
    computeCueTickPositionsMs,
    computeViewportWindow,
    getVisibleCheckpoints,
    msToX,
    renderWaveformBars,
    xToMs,
    zoomStep,
  } from '../waveform-math';
  import OverviewScrubber from './OverviewScrubber.svelte';

  const SNAPSHOT_POLL_MS = 200;
  const RULER_TICK_COUNT = 5;

  interface Props {
    waveform: WaveformOverview | null;
    durationMs: number;
    positionMs: number;
    isPlaying: boolean;
    activeCountIn: readonly ScheduledClick[];
    checkpoints: readonly Checkpoint[];
    trackDefaultBpm: number | null;
    onSeek: (positionMs: number) => Promise<void> | void;
    onJumpToCheckpoint: (checkpointId: string) => Promise<void> | void;
    onSyncSnapshot?: () => Promise<unknown> | void;
  }

  let {
    waveform,
    durationMs,
    positionMs,
    isPlaying,
    activeCountIn,
    checkpoints,
    trackDefaultBpm,
    onSeek,
    onJumpToCheckpoint,
    onSyncSnapshot,
  }: Props = $props();

  let stageEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let widthPx = $state(600);
  let heightPx = $state(240);
  let zoom = $state(MIN_ZOOM);
  let centerMs = $state(0);
  let displayPositionMs = $state(untrack(() => positionMs));
  let themeTick = $state(0);
  let prefersReducedMotion = $state(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  let stopDrag: (() => void) | null = null;

  let viewport = $derived(computeViewportWindow(durationMs, zoom, centerMs));
  let visibleCheckpoints = $derived(
    getVisibleCheckpoints(checkpoints, viewport.startMs, viewport.endMs),
  );
  let cueTicks = $derived(
    computeCueTickPositionsMs(checkpoints, trackDefaultBpm),
  );
  let isPreRoll = $derived(displayPositionMs < 0);
  let rulerTicks = $derived.by(() => {
    if (viewport.spanMs <= 0) {
      return [];
    }
    return Array.from({ length: RULER_TICK_COUNT }, (_, i) => {
      const ratio = i / (RULER_TICK_COUNT - 1);
      const ms = viewport.startMs + ratio * viewport.spanMs;
      return { ms, leftPct: ratio * 100 };
    });
  });

  $effect(() => {
    const incoming = positionMs;
    displayPositionMs = incoming;
    const currentZoom = untrack(() => zoom);
    const currentDuration = untrack(() => durationMs);
    const currentWin = untrack(() => viewport);
    if (currentZoom > MIN_ZOOM && currentDuration > 0 && incoming >= 0) {
      if (incoming < currentWin.startMs || incoming > currentWin.endMs) {
        centerMs = incoming;
      }
    }
  });

  $effect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotion = media.matches;
    const onChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
    };
    media.addEventListener?.('change', onChange);
    return () => {
      media.removeEventListener?.('change', onChange);
    };
  });

  $effect(() => {
    if (!isPlaying) {
      return;
    }

    const pollId = onSyncSnapshot
      ? setInterval(() => {
          void Promise.resolve(onSyncSnapshot()).catch(() => {});
        }, SNAPSHOT_POLL_MS)
      : null;

    if (prefersReducedMotion) {
      return () => {
        if (pollId !== null) {
          clearInterval(pollId);
        }
      };
    }

    let rafId = 0;
    let lastTimestamp: number | null = null;

    const frame = (now: number) => {
      if (lastTimestamp !== null) {
        const deltaMs = now - lastTimestamp;
        displayPositionMs = advanceInterpolatedPosition(
          displayPositionMs,
          deltaMs,
          durationMs,
          true,
        );
        if (zoom > MIN_ZOOM && displayPositionMs > viewport.endMs) {
          centerMs = Math.min(
            durationMs,
            displayPositionMs + viewport.spanMs * 0.35,
          );
        }
      }
      lastTimestamp = now;
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      if (pollId !== null) {
        clearInterval(pollId);
      }
    };
  });

  function drawTimelineCanvas(): void {
    const canvas = canvasEl;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.round(widthPx * dpr));
    const targetH = Math.max(1, Math.round(heightPx * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(canvas);
    renderWaveformBars(ctx, {
      peaks: waveform?.peaks ?? [],
      rms: waveform?.rms ?? [],
      durationMs,
      startMs: viewport.startMs,
      endMs: viewport.endMs,
      width: widthPx,
      height: heightPx,
      peakColor:
        styles.getPropertyValue('--color-waveform-peak').trim() || '#464e5e',
      rmsColor:
        styles.getPropertyValue('--color-waveform-rms').trim() || '#848da0',
      playheadMs: displayPositionMs,
      playheadColor:
        styles.getPropertyValue('--color-accent-playhead').trim() || '#f5f6f8',
      cueTicksMs: cueTicks.map((tick) => tick.timestampMs),
      cueTickColor:
        styles.getPropertyValue('--color-accent-primary').trim() || '#e59a38',
      checkpointTicksMs: visibleCheckpoints.map((cp) => cp.timestamp_ms),
      checkpointTickColor:
        styles.getPropertyValue('--color-accent-primary').trim() || '#e59a38',
    });
  }

  $effect(() => {
    const el = stageEl;
    if (!el) {
      return;
    }
    widthPx = Math.max(1, el.clientWidth || 600);
    heightPx = Math.max(1, el.clientHeight || 240);
    if (typeof ResizeObserver !== 'function') {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      const nextW = rect?.width || el.clientWidth;
      const nextH = rect?.height || el.clientHeight;
      if (nextW > 0) {
        widthPx = nextW;
      }
      if (nextH > 0) {
        heightPx = nextH;
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  });

  $effect(() => {
    if (typeof MutationObserver !== 'function') {
      return;
    }
    const observer = new MutationObserver(() => {
      themeTick += 1;
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => {
      observer.disconnect();
    };
  });

  $effect(() => {
    void themeTick;
    void waveform;
    void durationMs;
    void viewport;
    void displayPositionMs;
    void cueTicks;
    void visibleCheckpoints;
    void widthPx;
    void heightPx;
    drawTimelineCanvas();
  });

  $effect(() => {
    return () => {
      stopDrag?.();
    };
  });

  function applyZoom(nextZoom: number): void {
    const anchor =
      displayPositionMs >= 0 && displayPositionMs <= durationMs
        ? displayPositionMs
        : (viewport.startMs + viewport.endMs) / 2;
    centerMs = anchor;
    zoom = nextZoom;
  }

  function handleOverviewSeek(nextMs: number): void {
    displayPositionMs = nextMs;
    centerMs = nextMs;
    void Promise.resolve(onSeek(nextMs)).catch(() => {});
  }

  function seekFromStageClientX(clientX: number): void {
    if (durationMs <= 0) {
      return;
    }
    const el = stageEl;
    const rect = el?.getBoundingClientRect();
    const measuredWidth = rect && rect.width > 0 ? rect.width : widthPx;
    const localX = rect ? clientX - rect.left : clientX;
    const nextMs = Math.round(
      xToMs(localX, viewport.startMs, viewport.endMs, measuredWidth),
    );
    displayPositionMs = nextMs;
    void Promise.resolve(onSeek(nextMs)).catch(() => {});
  }

  function handleStagePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || durationMs <= 0) {
      return;
    }
    const activePointerId = event.pointerId;
    seekFromStageClientX(event.clientX);

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== activePointerId) {
        return;
      }
      seekFromStageClientX(moveEvent.clientX);
    };
    const onEnd = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== activePointerId) {
        return;
      }
      cleanup();
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', cleanup);
      if (stopDrag === cleanup) {
        stopDrag = null;
      }
    };
    stopDrag?.();
    stopDrag = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', cleanup);
  }

  function handleStageKeyDown(event: KeyboardEvent): void {
    if (durationMs <= 0) {
      return;
    }
    const stepMs = event.shiftKey ? 1_000 : 5_000;
    let nextMs: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      nextMs = clampNumeric(
        Math.max(0, displayPositionMs) + stepMs,
        0,
        durationMs,
      );
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      nextMs = clampNumeric(
        Math.max(0, displayPositionMs) - stepMs,
        0,
        durationMs,
      );
    } else if (event.key === 'Home') {
      nextMs = 0;
    } else if (event.key === 'End') {
      nextMs = durationMs;
    }
    if (nextMs !== null) {
      event.preventDefault();
      displayPositionMs = Math.round(nextMs);
      void Promise.resolve(onSeek(Math.round(nextMs))).catch(() => {});
    }
  }
</script>

<div class="timeline-shell">
  <OverviewScrubber
    {waveform}
    {durationMs}
    positionMs={displayPositionMs}
    viewportStartMs={viewport.startMs}
    viewportEndMs={viewport.endMs}
    {checkpoints}
    onSeek={handleOverviewSeek}
  />

  <div class="zoom-toolbar" role="toolbar" aria-label="Waveform zoom">
    <div class="zoom-group" role="group" aria-label="Zoom level">
      <button
        type="button"
        class="zoom-btn"
        aria-label="Zoom out"
        disabled={zoom <= MIN_ZOOM}
        onclick={() => applyZoom(zoomStep(zoom, 'out'))}
      >
        −
      </button>
      <span class="zoom-readout tabular-nums">{zoom}×</span>
      <button
        type="button"
        class="zoom-btn"
        aria-label="Zoom in"
        disabled={zoom >= MAX_ZOOM}
        onclick={() => applyZoom(zoomStep(zoom, 'in'))}
      >
        +
      </button>
      <button
        type="button"
        class="zoom-btn fit-btn"
        disabled={zoom === MIN_ZOOM}
        onclick={() => {
          zoom = MIN_ZOOM;
          centerMs = durationMs / 2;
        }}
      >
        Fit
      </button>
    </div>

    {#if isPreRoll}
      <div class="preroll-strip tabular-nums" role="status">
        <span>Count-in pre-roll</span>
        <strong>{formatTimecode(displayPositionMs)}</strong>
        {#if activeCountIn.length > 0}
          <span>· {activeCountIn.length} beats</span>
        {/if}
      </div>
    {/if}
  </div>

  <div class="time-ruler tabular-nums" aria-hidden="true">
    {#each rulerTicks as tickItem, index (index)}
      <span
        class="ruler-tick"
        class:is-last={index === rulerTicks.length - 1}
        style:left={`${tickItem.leftPct}%`}
      >
        {formatTimecode(tickItem.ms)}
      </span>
    {/each}
  </div>

  <div class="flag-lane" aria-label="Visible checkpoint flags">
    {#each visibleCheckpoints as cp, index (cp.id)}
      {@const leftPct = msToX(
        cp.timestamp_ms,
        viewport.startMs,
        viewport.endMs,
        100,
      )}
      {@const nextPct =
        index + 1 < visibleCheckpoints.length
          ? msToX(
              visibleCheckpoints[index + 1].timestamp_ms,
              viewport.startMs,
              viewport.endMs,
              100,
            )
          : 100}
      <button
        type="button"
        class="checkpoint-flag"
        style:left={`${leftPct}%`}
        style:max-width={`calc(${Math.max(4, nextPct - leftPct)}% - 4px)`}
        title={`${cp.name} (${formatTimecode(cp.timestamp_ms)})`}
        onclick={() =>
          void Promise.resolve(onJumpToCheckpoint(cp.id)).catch(() => {})}
      >
        {cp.name}
      </button>
    {/each}
  </div>

  <div
    bind:this={stageEl}
    class="waveform-stage"
    role="slider"
    tabindex="0"
    aria-label="Track waveform"
    aria-valuemin={0}
    aria-valuemax={Math.max(0, durationMs)}
    aria-valuenow={Math.round(Math.max(0, displayPositionMs))}
    aria-valuetext={formatTimecode(displayPositionMs)}
    onpointerdown={handleStagePointerDown}
    onkeydown={handleStageKeyDown}
  >
    <canvas bind:this={canvasEl} class="waveform-canvas" aria-hidden="true"
    ></canvas>
  </div>
</div>

<style>
  .timeline-shell {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background-color: var(--color-surface-canvas);
  }

  .zoom-toolbar {
    min-block-size: 32px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-md);
    border-bottom: 1px solid var(--color-border-subtle);
    background-color: var(--color-surface-canvas);
  }

  .zoom-group {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .zoom-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-inline-size: 26px;
    min-block-size: 24px;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-border-control);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: var(--text-label-md-line);
    cursor: pointer;
  }

  .fit-btn {
    padding: 0 var(--space-sm);
  }

  .zoom-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .zoom-readout {
    min-inline-size: 34px;
    text-align: center;
    font-size: var(--text-label-md-size);
    line-height: var(--text-label-md-line);
    color: var(--color-ink-muted);
  }

  .preroll-strip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-xxs) var(--space-sm);
    border: 1px solid var(--color-accent-primary);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-panel);
    color: var(--color-accent-primary);
    font-size: var(--text-label-md-size);
    line-height: var(--text-label-md-line);
  }

  .time-ruler {
    position: relative;
    height: 18px;
    flex-shrink: 0;
    border-bottom: 1px solid var(--color-border-subtle);
    background-color: var(--color-surface-canvas);
    font-size: var(--text-label-sm-size);
    line-height: var(--text-label-sm-line);
    color: var(--color-ink-subtle);
    overflow: hidden;
  }

  .ruler-tick {
    position: absolute;
    top: 2px;
    transform: translateX(2px);
    white-space: nowrap;
  }

  .ruler-tick.is-last {
    transform: translateX(calc(-100% - 4px));
  }

  .flag-lane {
    position: relative;
    height: 24px;
    flex-shrink: 0;
    border-bottom: 1px solid var(--color-border-subtle);
    background-color: var(--color-surface-panel);
    overflow: hidden;
  }

  .checkpoint-flag {
    position: absolute;
    top: 2px;
    transform: translateX(-2px);
    min-block-size: 20px;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-accent-primary);
    border-radius: var(--radius-sm);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: var(--text-label-sm-line);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .waveform-stage {
    position: relative;
    flex: 1;
    min-height: 220px;
    cursor: crosshair;
  }

  .waveform-canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  @media (hover: hover) {
    .zoom-btn:not(:disabled):hover,
    .checkpoint-flag:hover {
      background-color: var(--color-surface-hover);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .zoom-btn,
    .checkpoint-flag {
      transition: background-color var(--motion-state-change);
    }
  }
</style>
