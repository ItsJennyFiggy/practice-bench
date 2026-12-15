import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, WaveformOverview } from '../api';
import WaveformTimeline from './WaveformTimeline.svelte';

function makeWaveform(): WaveformOverview {
  return {
    duration_ms: 120_000,
    sample_rate: 48_000,
    channels: 2,
    peaks: Array.from({ length: 64 }, () => 0.7),
    rms: Array.from({ length: 64 }, () => 0.35),
  };
}

function makeCheckpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  return {
    id: 'cp-1',
    track_id: 'track-1',
    name: 'Bridge',
    timestamp_ms: 60_000,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
    ...overrides,
  };
}

describe('WaveformTimeline', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function renderTimeline(
    overrides: Partial<ComponentProps<typeof WaveformTimeline>> = {},
  ): void {
    mounted = mount(WaveformTimeline, {
      target,
      props: {
        waveform: makeWaveform(),
        durationMs: 120_000,
        positionMs: 60_000,
        isPlaying: false,
        activeCountIn: [],
        checkpoints: [makeCheckpoint()],
        trackDefaultBpm: 120,
        onSeek: vi.fn(),
        onJumpToCheckpoint: vi.fn(),
        onSyncSnapshot: vi.fn(),
        ...overrides,
      },
    });
    flushSync();
  }

  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('increases zoom magnification when Zoom in is clicked', () => {
    renderTimeline();

    const zoomIn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in"]',
    )!;
    zoomIn.click();
    zoomIn.click();
    flushSync();

    expect(target.querySelector('.zoom-readout')?.textContent?.trim()).toBe(
      '2×',
    );
  });

  it('steps zoom magnification down when Zoom out is clicked', () => {
    renderTimeline();

    const zoomIn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in"]',
    )!;
    const zoomOut = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom out"]',
    )!;
    zoomIn.click();
    zoomIn.click();
    flushSync();
    zoomOut.click();
    flushSync();

    expect(target.querySelector('.zoom-readout')?.textContent?.trim()).toBe(
      '1.5×',
    );
  });

  it('returns to full track magnification when Fit is clicked', () => {
    renderTimeline();

    target
      .querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')!
      .click();
    flushSync();

    Array.from(target.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Fit')!
      .click();
    flushSync();

    expect(target.querySelector('.zoom-readout')?.textContent?.trim()).toBe(
      '1×',
    );
  });

  it('shows only checkpoints inside the zoomed window when zoomed in', () => {
    renderTimeline({
      positionMs: 60_000,
      checkpoints: [
        makeCheckpoint({ id: 'cp-early', name: 'Intro', timestamp_ms: 5_000 }),
        makeCheckpoint({ id: 'cp-mid', name: 'Bridge', timestamp_ms: 60_000 }),
        makeCheckpoint({ id: 'cp-late', name: 'Outro', timestamp_ms: 115_000 }),
      ],
    });

    const zoomIn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom in"]',
    )!;
    zoomIn.click();
    zoomIn.click();
    flushSync();

    const flags = Array.from(
      target.querySelectorAll<HTMLButtonElement>('.checkpoint-flag'),
    ).map((b) => b.textContent?.trim());
    expect(flags).toEqual(['Bridge']);
  });

  it('jumps playback to a checkpoint when its timeline flag is clicked', () => {
    const onJumpToCheckpoint = vi.fn();
    renderTimeline({ onJumpToCheckpoint });

    target.querySelector<HTMLButtonElement>('.checkpoint-flag')!.click();
    expect(onJumpToCheckpoint).toHaveBeenCalledWith('cp-1');
  });

  it('seeks playback to the clicked position on the waveform timeline', () => {
    const onSeek = vi.fn();
    renderTimeline({ onSeek });

    target.querySelector<HTMLElement>('.waveform-stage')!.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 300,
      }),
    );

    expect(onSeek).toHaveBeenCalledWith(60_000);
  });

  it('seeks playback to the clicked position on the full-track overview strip', () => {
    const onSeek = vi.fn();
    renderTimeline({ onSeek });

    target.querySelector<HTMLElement>('.overview-scrubber')!.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 150,
      }),
    );

    expect(onSeek).toHaveBeenCalledWith(30_000);
  });

  it('displays the count-in pre-roll banner while playback position is before zero', () => {
    renderTimeline({
      positionMs: -1_200,
      activeCountIn: [
        { timestamp_ms: -2_000, accent: true },
        { timestamp_ms: -1_500, accent: false },
        { timestamp_ms: -1_000, accent: false },
        { timestamp_ms: -500, accent: false },
      ],
    });

    const strip = target.querySelector('.preroll-strip')!;
    expect(strip.textContent).toContain('Count-in pre-roll');
    expect(strip.textContent).toContain('-00:01.2');
    expect(strip.textContent).toContain('4 beats');
  });

  it('does not advance display frames while paused', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    renderTimeline({ isPlaying: false });

    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('stops playback frame updates when paused after playing', async () => {
    let nextId = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
      () => nextId++,
    );
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

    let isPlaying = $state(true);
    mounted = mount(WaveformTimeline, {
      target,
      props: {
        waveform: makeWaveform(),
        durationMs: 120_000,
        positionMs: 10_000,
        get isPlaying() {
          return isPlaying;
        },
        activeCountIn: [],
        checkpoints: [],
        trackDefaultBpm: 120,
        onSeek: vi.fn(),
        onJumpToCheckpoint: vi.fn(),
      },
    });
    flushSync();

    isPlaying = false;
    flushSync();
    await tick();

    expect(cancelSpy).toHaveBeenCalled();
  });

  it('redraws waveform canvas sizing when the container width changes and disconnects cleanly when removed', () => {
    let resizeCallback: ResizeObserverCallback | null = null;
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          resizeCallback = cb;
        }
        observe = vi.fn();
        disconnect = disconnect;
        unobserve = vi.fn();
      },
    );

    const setTransform = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform,
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D);

    renderTimeline();
    const callsBefore = setTransform.mock.calls.length;

    resizeCallback!(
      [{ contentRect: { width: 920, height: 260 } } as ResizeObserverEntry],
      {} as ResizeObserver,
    );
    flushSync();

    expect(setTransform.mock.calls.length).toBeGreaterThan(callsBefore);

    unmount(mounted!);
    mounted = null;
    expect(disconnect).toHaveBeenCalled();
  });

  it('renders without errors when 2D canvas drawing context is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    expect(() => {
      renderTimeline();
    }).not.toThrow();
  });
});
