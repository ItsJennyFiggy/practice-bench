import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deferred,
  makeCheckpoint,
  makeSong,
  makeTrack,
  makeTransportSnapshot,
  resetAppApiMocks,
} from './test/app-test-harness';

const apiMocks = await vi.hoisted(async () => {
  const { createAppApiMocks } = await import('./test/app-test-harness');
  return createAppApiMocks();
});

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    ...apiMocks,
  };
});

import App from './App.svelte';

describe('App loop A–B keyboard shortcuts and hydration', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let stubLoadTrackAudio!: ReturnType<
    typeof resetAppApiMocks
  >['stubLoadTrackAudio'];
  let stubCheckpoints!: ReturnType<typeof resetAppApiMocks>['stubCheckpoints'];

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
    ({ stubLoadTrackAudio, stubCheckpoints } = resetAppApiMocks(apiMocks));
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  function pressKey(key: string, init: KeyboardEventInit = {}): void {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
    flushSync();
  }

  async function mountWithTrack(
    options: {
      positionMs?: number;
      loopBounds?: { start_ms: number; end_ms: number } | null;
      checkpoints?: ReturnType<typeof makeCheckpoint>[];
      trackOverrides?: Partial<ReturnType<typeof makeTrack>>;
    } = {},
  ): Promise<void> {
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = {
      ...makeTrack('t1', 's1', 'Original Master'),
      ...options.trackOverrides,
    };
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    if (options.checkpoints) {
      stubCheckpoints(options.checkpoints);
    }
    apiMocks.updateTrackLoop.mockImplementation(async (params) => ({
      ...t1,
      loop_start_ms: params.startMs ?? null,
      loop_end_ms: params.endMs ?? null,
      loop_repeat_mode: params.settings?.repeat_mode ?? null,
      loop_gap_ms: params.settings?.gap_ms ?? null,
      loop_count_in_beats: params.settings?.count_in_beats ?? null,
    }));
    stubLoadTrackAudio(async (trackId: string) => ({
      track_id: trackId,
      duration_ms: 120_000,
      waveform: {
        duration_ms: 120_000,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.5, 0.8],
        rms: [0.25, 0.4],
      },
      snapshot: makeTransportSnapshot({
        track_id: trackId,
        position_ms: options.positionMs ?? 0,
        duration_ms: 120_000,
        loop_state: {
          bounds: options.loopBounds ?? null,
          enabled: false,
          settings: {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
      }),
    }));
    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(
        target.querySelector<HTMLButtonElement>('#play-pause-btn')?.disabled,
      ).toBe(false);
    });
  }

  it('pressing I sets bound A at the playhead and loops to the track end when no bounds exist', async () => {
    await mountWithTrack({ positionMs: 24_500 });
    apiMocks.setLoopBounds.mockClear();

    pressKey('i');

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(24_500, 120_000);
    });
    await vi.waitFor(() => {
      expect(apiMocks.updateTrackLoop).toHaveBeenCalledWith(
        expect.objectContaining({
          trackId: 't1',
          startMs: 24_500,
          endMs: 120_000,
        }),
      );
    });
  });

  it('pressing O with existing bounds sets bound B at the playhead while preserving A', async () => {
    await mountWithTrack({
      positionMs: 24_500,
      loopBounds: { start_ms: 10_000, end_ms: 60_000 },
    });
    apiMocks.setLoopBounds.mockClear();

    pressKey('o');

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(10_000, 24_500);
    });
  });

  it('pressing L toggles the loop on and back off when bounds exist', async () => {
    await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 60_000 },
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('#loop-toggle-btn')?.disabled,
      ).toBe(false);
    });
    apiMocks.setLoopConfig.mockClear();

    pressKey('l');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: true,
        settings: null,
      });
    });

    pressKey('l');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: false,
        settings: null,
      });
    });
  });

  it('keeps I, O, and L silent while typing in an input even though they fire on the window', async () => {
    await mountWithTrack({
      positionMs: 24_500,
      loopBounds: { start_ms: 10_000, end_ms: 60_000 },
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('#loop-toggle-btn')?.disabled,
      ).toBe(false);
    });
    apiMocks.setLoopBounds.mockClear();
    apiMocks.setLoopConfig.mockClear();

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    for (const key of ['i', 'o', 'l']) {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    }
    flushSync();
    input.remove();

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).not.toHaveBeenCalled();
      expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();
    });

    // Positive control: the same keys fire when the window is the target.
    pressKey('i');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalled();
    });
    pressKey('l');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: true,
        settings: null,
      });
    });
  });

  it('ignores I, O, and L when cmd/ctrl/alt modifiers are held', async () => {
    await mountWithTrack({
      positionMs: 24_500,
      loopBounds: { start_ms: 10_000, end_ms: 60_000 },
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('#loop-toggle-btn')?.disabled,
      ).toBe(false);
    });
    apiMocks.setLoopBounds.mockClear();
    apiMocks.setLoopConfig.mockClear();

    pressKey('i', { metaKey: true });
    pressKey('o', { ctrlKey: true });
    pressKey('l', { altKey: true });

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).not.toHaveBeenCalled();
      expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();
    });

    // Positive control: unmodified keys still fire.
    pressKey('i');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalled();
    });
    pressKey('l');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: true,
        settings: null,
      });
    });
  });

  it('hydrates persisted loop bounds and settings from the track on load, disabled', async () => {
    await mountWithTrack({
      trackOverrides: {
        loop_start_ms: 34_200,
        loop_end_ms: 52_600,
        loop_repeat_mode: 'gap',
        loop_gap_ms: 2_000,
        loop_count_in_beats: 2,
      },
    });

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(34_200, 52_600);
    });
    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: false,
        settings: { repeat_mode: 'gap', gap_ms: 2_000, count_in_beats: 2 },
      });
    });
    // Hydration never auto-starts playback or enables the loop.
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(
        target
          .querySelector<HTMLButtonElement>('#loop-toggle-btn')
          ?.getAttribute('aria-pressed'),
      ).toBe('false');
    });
  });

  function findLoopSectionButton(): HTMLButtonElement | null {
    return (
      Array.from(target.querySelectorAll<HTMLButtonElement>('button')).find(
        (btn) => btn.textContent?.trim() === 'Loop section',
      ) ?? null
    );
  }

  async function expandFirstCheckpoint(): Promise<HTMLButtonElement> {
    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('.checkpoint-row-btn'),
      ).not.toBeNull();
    });
    if (!findLoopSectionButton()) {
      target.querySelector<HTMLButtonElement>('.checkpoint-row-btn')!.click();
      flushSync();
    }
    let loopBtn: HTMLButtonElement | null = null;
    await vi.waitFor(() => {
      loopBtn = findLoopSectionButton();
      expect(loopBtn).not.toBeNull();
      expect(loopBtn!.disabled).toBe(false);
    });
    return loopBtn!;
  }

  async function flushAsyncWork(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  it('clicking Loop section sets bounds before enabling Loop A–B without starting playback', async () => {
    const cp1 = { ...makeCheckpoint('cp1', 't1', 15_000), name: 'Verse' };
    const cp2 = {
      ...makeCheckpoint('cp2', 't1', 42_000),
      name: 'Chorus',
      sort_order: 1,
    };
    await mountWithTrack({ checkpoints: [cp1, cp2] });
    const loopBtn = await expandFirstCheckpoint();
    apiMocks.setLoopBounds.mockClear();
    apiMocks.setLoopConfig.mockClear();
    apiMocks.updateTrackLoop.mockClear();
    apiMocks.setPlaying.mockClear();

    const boundsDeferred = deferred<ReturnType<typeof makeTransportSnapshot>>();
    apiMocks.setLoopBounds.mockImplementationOnce(() => boundsDeferred.promise);
    apiMocks.setLoopConfig.mockImplementationOnce(async () =>
      makeTransportSnapshot({
        track_id: 't1',
        duration_ms: 120_000,
        loop_state: {
          bounds: { start_ms: 15_000, end_ms: 42_000 },
          enabled: true,
          settings: {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
      }),
    );

    loopBtn.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(15_000, 42_000);
    });
    await flushAsyncWork();
    expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();

    boundsDeferred.resolve(
      makeTransportSnapshot({
        track_id: 't1',
        duration_ms: 120_000,
        loop_state: {
          bounds: { start_ms: 15_000, end_ms: 42_000 },
          enabled: false,
          settings: {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
      }),
    );

    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: true,
        settings: null,
      });
      expect(apiMocks.updateTrackLoop).toHaveBeenCalledWith(
        expect.objectContaining({
          trackId: 't1',
          startMs: 15_000,
          endMs: 42_000,
        }),
      );
      expect(
        target
          .querySelector<HTMLButtonElement>('#loop-toggle-btn')
          ?.getAttribute('aria-pressed'),
      ).toBe('true');
    });
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();
  });

  it('clicking Loop section when Loop A–B is already on updates bounds without toggling loop config', async () => {
    const cp1 = { ...makeCheckpoint('cp1', 't1', 15_000), name: 'Verse' };
    const cp2 = {
      ...makeCheckpoint('cp2', 't1', 42_000),
      name: 'Chorus',
      sort_order: 1,
    };
    await mountWithTrack({
      checkpoints: [cp1, cp2],
      trackOverrides: { loop_start_ms: 5_000, loop_end_ms: 20_000 },
    });
    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('#loop-toggle-btn')?.disabled,
      ).toBe(false);
    });
    pressKey('l');
    await vi.waitFor(() => {
      expect(
        target
          .querySelector<HTMLButtonElement>('#loop-toggle-btn')
          ?.getAttribute('aria-pressed'),
      ).toBe('true');
    });

    const loopBtn = await expandFirstCheckpoint();
    apiMocks.setLoopBounds.mockClear();
    apiMocks.setLoopConfig.mockClear();
    apiMocks.updateTrackLoop.mockClear();

    loopBtn.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(15_000, 42_000);
      expect(apiMocks.updateTrackLoop).toHaveBeenCalledWith(
        expect.objectContaining({
          trackId: 't1',
          startMs: 15_000,
          endMs: 42_000,
        }),
      );
    });
    await flushAsyncWork();
    expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();
  });

  it('pressing I or O sets loop bounds without enabling Loop A–B', async () => {
    await mountWithTrack({ positionMs: 24_500 });
    apiMocks.setLoopBounds.mockClear();
    apiMocks.setLoopConfig.mockClear();
    apiMocks.updateTrackLoop.mockClear();

    pressKey('i');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(24_500, 120_000);
      expect(apiMocks.updateTrackLoop).toHaveBeenCalledTimes(1);
    });
    pressKey('o');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledTimes(2);
      expect(apiMocks.updateTrackLoop).toHaveBeenCalledTimes(2);
    });
    await flushAsyncWork();
    expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();
    expect(
      target
        .querySelector<HTMLButtonElement>('#loop-toggle-btn')
        ?.getAttribute('aria-pressed'),
    ).toBe('false');

    // Positive control: pressing L still enables Loop A–B once bounds exist.
    pressKey('l');
    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: true,
        settings: null,
      });
    });
  });

  it('does not enable Loop A–B when Loop section fails to set bounds', async () => {
    const cp1 = { ...makeCheckpoint('cp1', 't1', 15_000), name: 'Verse' };
    await mountWithTrack({ checkpoints: [cp1] });
    const loopBtn = await expandFirstCheckpoint();
    apiMocks.setLoopBounds.mockClear();
    apiMocks.setLoopConfig.mockClear();
    apiMocks.updateTrackLoop.mockClear();
    apiMocks.setLoopBounds.mockRejectedValueOnce(new Error('bounds rejected'));

    loopBtn.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(15_000, 120_000);
      expect(apiMocks.updateTrackLoop).toHaveBeenCalledWith(
        expect.objectContaining({
          trackId: 't1',
          startMs: 15_000,
          endMs: 120_000,
        }),
      );
      expect(target.textContent).toContain('bounds rejected');
    });
    await flushAsyncWork();
    expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();
    expect(
      target
        .querySelector<HTMLButtonElement>('#loop-toggle-btn')
        ?.getAttribute('aria-pressed'),
    ).toBe('false');

    // Positive control: retrying when setLoopBounds succeeds enables Loop A–B.
    loopBtn.click();
    flushSync();
    await vi.waitFor(() => {
      expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
        enabled: true,
        settings: null,
      });
    });
  });

  it('still enables Loop A–B without an unhandled rejection when persistence fails while bounds are pending', async () => {
    const cp1 = { ...makeCheckpoint('cp1', 't1', 15_000), name: 'Verse' };
    await mountWithTrack({ checkpoints: [cp1] });
    const loopBtn = await expandFirstCheckpoint();
    apiMocks.setLoopBounds.mockClear();
    apiMocks.setLoopConfig.mockClear();
    apiMocks.updateTrackLoop.mockClear();

    const boundsDeferred = deferred<ReturnType<typeof makeTransportSnapshot>>();
    apiMocks.setLoopBounds.mockImplementationOnce(() => boundsDeferred.promise);
    apiMocks.updateTrackLoop.mockRejectedValueOnce(new Error('persist failed'));

    const unhandled: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => {
      unhandled.push(event.reason);
    };
    window.addEventListener('unhandledrejection', onUnhandled);
    try {
      loopBtn.click();
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.setLoopBounds).toHaveBeenCalledWith(15_000, 120_000);
        expect(apiMocks.updateTrackLoop).toHaveBeenCalledTimes(1);
      });
      await flushAsyncWork();
      expect(unhandled).toEqual([]);
      expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();

      boundsDeferred.resolve(
        makeTransportSnapshot({
          track_id: 't1',
          duration_ms: 120_000,
          loop_state: {
            bounds: { start_ms: 15_000, end_ms: 120_000 },
            enabled: false,
            settings: {
              repeat_mode: 'seamless',
              gap_ms: 1500,
              count_in_beats: 4,
            },
          },
        }),
      );

      await vi.waitFor(() => {
        expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
          enabled: true,
          settings: null,
        });
      });
      await flushAsyncWork();
      expect(unhandled).toEqual([]);
    } finally {
      window.removeEventListener('unhandledrejection', onUnhandled);
    }
  });
});
