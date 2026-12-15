<script lang="ts">
  import type { Checkpoint, WaveformOverview } from '../api';
  import { clampNumeric, formatTimecode } from '../format';
  import {
    OVERVIEW_HEIGHT_PX,
    renderWaveformBars,
    xToMs,
  } from '../waveform-math';

  interface Props {
    waveform: WaveformOverview | null;
    durationMs: number;
    positionMs: number;
    viewportStartMs: number;
    viewportEndMs: number;
    checkpoints: readonly Checkpoint[];
    onSeek: (positionMs: number) => Promise<void> | void;
  }

  let {
    waveform,
    durationMs,
    positionMs,
    viewportStartMs,
    viewportEndMs,
    checkpoints,
    onSeek,
  }: Props = $props();

  let containerEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let widthPx = $state(600);
  let themeTick = $state(0);
  let stopDrag: (() => void) | null = null;

  let clampedPositionMs = $derived(
    durationMs > 0 ? clampNumeric(positionMs, 0, durationMs) : 0,
  );
  let viewportLeftPct = $derived(
    durationMs > 0 ? (viewportStartMs / durationMs) * 100 : 0,
  );
  let viewportWidthPct = $derived(
    durationMs > 0
      ? Math.max(2, ((viewportEndMs - viewportStartMs) / durationMs) * 100)
      : 100,
  );

  function drawCanvas(): void {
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
    const targetH = Math.max(1, Math.round(OVERVIEW_HEIGHT_PX * dpr));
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
      startMs: 0,
      endMs: durationMs,
      width: widthPx,
      height: OVERVIEW_HEIGHT_PX,
      peakColor:
        styles.getPropertyValue('--color-waveform-peak').trim() || '#464e5e',
      rmsColor:
        styles.getPropertyValue('--color-waveform-rms').trim() || '#848da0',
      playheadMs: clampedPositionMs,
      playheadColor:
        styles.getPropertyValue('--color-accent-playhead').trim() || '#f5f6f8',
      checkpointTicksMs: checkpoints.map((cp) => cp.timestamp_ms),
      checkpointTickColor:
        styles.getPropertyValue('--color-accent-primary').trim() || '#e59a38',
    });
  }

  $effect(() => {
    const el = containerEl;
    if (!el) {
      return;
    }
    widthPx = Math.max(1, el.clientWidth || 600);
    if (typeof ResizeObserver !== 'function') {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? el.clientWidth;
      if (nextWidth > 0) {
        widthPx = nextWidth;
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
    void clampedPositionMs;
    void checkpoints;
    void widthPx;
    drawCanvas();
  });

  $effect(() => {
    return () => {
      stopDrag?.();
    };
  });

  function seekFromClientX(clientX: number): void {
    if (durationMs <= 0) {
      return;
    }
    const el = containerEl;
    const rect = el?.getBoundingClientRect();
    const measuredWidth = rect && rect.width > 0 ? rect.width : widthPx;
    const localX = rect ? clientX - rect.left : clientX;
    const targetMs = Math.round(xToMs(localX, 0, durationMs, measuredWidth));
    void Promise.resolve(onSeek(targetMs)).catch(() => {});
  }

  function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || durationMs <= 0) {
      return;
    }
    const activePointerId = event.pointerId;
    seekFromClientX(event.clientX);

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== activePointerId) {
        return;
      }
      seekFromClientX(moveEvent.clientX);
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

  function handleKeyDown(event: KeyboardEvent): void {
    if (durationMs <= 0) {
      return;
    }
    const delta = event.shiftKey ? 1_000 : 5_000;
    let nextMs: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      nextMs = clampNumeric(clampedPositionMs + delta, 0, durationMs);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      nextMs = clampNumeric(clampedPositionMs - delta, 0, durationMs);
    } else if (event.key === 'Home') {
      nextMs = 0;
    } else if (event.key === 'End') {
      nextMs = durationMs;
    }
    if (nextMs !== null) {
      event.preventDefault();
      void Promise.resolve(onSeek(Math.round(nextMs))).catch(() => {});
    }
  }
</script>

<div
  bind:this={containerEl}
  class="overview-scrubber"
  role="slider"
  tabindex="0"
  aria-label="Track overview"
  aria-valuemin={0}
  aria-valuemax={Math.max(0, durationMs)}
  aria-valuenow={Math.round(clampedPositionMs)}
  aria-valuetext={formatTimecode(clampedPositionMs)}
  onpointerdown={handlePointerDown}
  onkeydown={handleKeyDown}
>
  <canvas bind:this={canvasEl} class="overview-canvas" aria-hidden="true"
  ></canvas>
  <div
    class="viewport-window"
    style:left={`${viewportLeftPct}%`}
    style:width={`${viewportWidthPct}%`}
    aria-hidden="true"
  ></div>
</div>

<style>
  .overview-scrubber {
    position: relative;
    height: 44px;
    flex-shrink: 0;
    border-bottom: 1px solid var(--color-border-subtle);
    background-color: var(--color-surface-panel);
    cursor: pointer;
    overflow: hidden;
  }

  .overview-canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  .viewport-window {
    position: absolute;
    top: 0;
    bottom: 0;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-xs);
    background-color: color-mix(
      in srgb,
      var(--color-ink-primary) 6%,
      transparent
    );
    pointer-events: none;
  }
</style>
