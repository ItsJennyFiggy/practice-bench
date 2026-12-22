<script lang="ts">
  import type { Checkpoint, WaveformOverview } from '../api';
  import { formatTimecode } from '../format';
  import { msToX, paintWaveformCanvas, xToMs } from '../waveform-math';

  interface Props {
    waveform: WaveformOverview | null;
    durationMs: number;
    positionMs: number;
    zoomStartMs: number;
    zoomEndMs: number;
    checkpoints: Checkpoint[];
    isOffline?: boolean;
    theme?: 'dark' | 'light';
    onSeek: (positionMs: number) => void;
  }

  let {
    waveform,
    durationMs,
    positionMs,
    zoomStartMs,
    zoomEndMs,
    checkpoints,
    isOffline = false,
    theme = 'dark',
    onSeek,
  }: Props = $props();

  let containerEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let stageWidth = $state(0);
  let scrubbingPointerId: number | null = null;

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
    const repaint = () => drawOverview();
    document.addEventListener('selectionchange', repaint);
    window.addEventListener('focus', repaint);
    return () => {
      document.removeEventListener('selectionchange', repaint);
      window.removeEventListener('focus', repaint);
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
      scrubbingPointerId = null;
      return;
    }
    seekAtClientX(event.clientX);
  }

  function endScrub(event: PointerEvent): void {
    if (event.pointerId === scrubbingPointerId) {
      scrubbingPointerId = null;
    }
  }
</script>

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

  {#if isZoomed}
    <div
      class="viewport-lens"
      class:is-dimmed={isOffline}
      style:left="{lensLeftPct}%"
      style:width="{lensWidthPct}%"
      aria-hidden="true"
    ></div>
  {/if}

  {#if durationMs > 0}
    <div
      class="overview-playhead"
      class:is-dimmed={isOffline}
      style:left="{playheadPct}%"
      aria-hidden="true"
    ></div>
  {/if}
</div>

<style>
  .overview-scrubber {
    height: 44px;
    flex: none;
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

  .overview-playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.5px;
    background: var(--color-accent-playhead);
    pointer-events: none;
  }
</style>
