import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, SpeedRampConfig, Track } from './lib/api';
import { buildSpeedRampSnapshot } from './lib/loop-contract';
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

describe('App Speed Ramp trainer and status bar loop readout', () => {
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

  async function mountWithTrack(
    options: {
      positionMs?: number;
      durationMs?: number;
      checkpoints?: Checkpoint[];
      loopBounds?: { start_ms: number; end_ms: number } | null;
      trackOverrides?: Partial<Track>;
    } = {},
  ): Promise<Track> {
    const durationMs = options.durationMs ?? 120_000;
    const song = makeSong('s1', 'Alicia', 't1');
    const t1: Track = {
      ...makeTrack('t1', 's1', 'Original Master'),
      ...options.trackOverrides,
    };
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1]);
    stubCheckpoints(options.checkpoints ?? []);
    apiMocks.updateTrackSpeedRamp.mockImplementation(
      async (_trackId: string, config: SpeedRampConfig | null) => ({
        ...t1,
        ramp_start_ratio: config?.start_ratio ?? null,
        ramp_target_ratio: config?.target_ratio ?? null,
        ramp_step_ratio: config?.step_ratio ?? null,
        ramp_repeats_per_step: config?.repeats_per_step ?? null,
        ramp_bump_mode: config?.bump_mode ?? null,
        ramp_completion_mode: config?.completion_mode ?? null,
      }),
    );
    stubLoadTrackAudio(async (trackId: string) => ({
      track_id: trackId,
      duration_ms: durationMs,
      waveform: {
        duration_ms: durationMs,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.5, 0.8],
        rms: [0.25, 0.4],
      },
      snapshot: makeTransportSnapshot({
        track_id: trackId,
        position_ms: options.positionMs ?? 0,
        duration_ms: durationMs,
        loop_state: {
          bounds: options.loopBounds ?? null,
          enabled: false,
          settings: {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
        speed_ramp: buildSpeedRampSnapshot(
          {
            start_ratio: 0.7,
            target_ratio: 1.0,
            step_ratio: 0.05,
            repeats_per_step: 2,
            bump_mode: 'count_in',
            completion_mode: 'hold_tempo',
          },
          { enabled: false },
        ),
      }),
    }));
    mounted = mount(App, { target });
    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
      expect(
        target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')
          ?.disabled,
      ).toBe(false);
    });
    return t1;
  }

  it('toggling Speed Ramp calls setSpeedRamp and reveals then closes the docked panel without starting playback', async () => {
    await mountWithTrack({
      loopBounds: { start_ms: 34_200, end_ms: 52_600 },
    });
    await vi.waitFor(() => {
      expect(apiMocks.setSpeedRamp).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: false }),
      );
    });
    apiMocks.setSpeedRamp.mockClear();

    const chip = target.querySelector<HTMLButtonElement>(
      '#trainer-toggle-btn',
    )!;
    chip.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setSpeedRamp).toHaveBeenCalledWith({
        enabled: true,
        config: expect.objectContaining({
          start_ratio: 0.7,
          target_ratio: 1.0,
          step_ratio: 0.05,
          repeats_per_step: 2,
          bump_mode: 'count_in',
          completion_mode: 'hold_tempo',
        }),
      });
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).not.toBeNull();
    });
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();

    chip.click();
    flushSync();
    await vi.waitFor(() => {
      expect(apiMocks.setSpeedRamp).toHaveBeenCalledWith({
        enabled: false,
        config: null,
      });
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).toBeNull();
    });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
  });

  it('hydrates persisted ramp_* fields disarmed when loading a track', async () => {
    await mountWithTrack({
      trackOverrides: {
        ramp_start_ratio: 0.65,
        ramp_target_ratio: 0.9,
        ramp_step_ratio: 0.05,
        ramp_repeats_per_step: 3,
        ramp_bump_mode: 'gap',
        ramp_completion_mode: 'stop_playback',
      },
    });

    await vi.waitFor(() => {
      expect(apiMocks.setSpeedRamp).toHaveBeenCalledWith({
        enabled: false,
        config: {
          start_ratio: 0.65,
          target_ratio: 0.9,
          step_ratio: 0.05,
          repeats_per_step: 3,
          bump_mode: 'gap',
          completion_mode: 'stop_playback',
        },
      });
    });
    expect(
      target
        .querySelector<HTMLButtonElement>('#trainer-toggle-btn')
        ?.getAttribute('aria-pressed'),
    ).toBe('false');
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();
  });

  it('coalesces rapid Speed Ramp config edits into in-flight and latest updateTrackSpeedRamp writes', async () => {
    const t1 = await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });
    const firstWrite = deferred<Track>();
    apiMocks.updateTrackSpeedRamp
      .mockImplementationOnce(() => firstWrite.promise)
      .mockImplementationOnce(
        async (_trackId: string, config: SpeedRampConfig | null) => ({
          ...t1,
          ramp_start_ratio: config?.start_ratio ?? null,
          ramp_target_ratio: config?.target_ratio ?? null,
          ramp_step_ratio: config?.step_ratio ?? null,
          ramp_repeats_per_step: config?.repeats_per_step ?? null,
          ramp_bump_mode: config?.bump_mode ?? null,
          ramp_completion_mode: config?.completion_mode ?? null,
        }),
      );

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    await vi.waitFor(() => {
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).not.toBeNull();
    });

    const bumpSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="On bump"]',
    )!;
    const completionSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Completion"]',
    )!;

    bumpSelect.value = 'gap';
    bumpSelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.updateTrackSpeedRamp).toHaveBeenCalledTimes(1);
    });

    bumpSelect.value = 'seamless';
    bumpSelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();

    completionSelect.value = 'restart_cycle';
    completionSelect.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();

    expect(apiMocks.updateTrackSpeedRamp).toHaveBeenCalledTimes(1);

    firstWrite.resolve({
      ...t1,
      ramp_bump_mode: 'gap',
    });

    await vi.waitFor(() => {
      expect(apiMocks.updateTrackSpeedRamp).toHaveBeenCalledTimes(2);
    });
    expect(apiMocks.updateTrackSpeedRamp).toHaveBeenLastCalledWith(
      't1',
      expect.objectContaining({
        bump_mode: 'seamless',
        completion_mode: 'restart_cycle',
      }),
    );
  });

  it('displays the formatted loop readout in the bottom status bar when loop bounds exist', async () => {
    await mountWithTrack({
      positionMs: 44_600,
      loopBounds: { start_ms: 34_200, end_ms: 52_600 },
    });

    await vi.waitFor(() => {
      expect(
        target.querySelector('#bottom-cursor-readout')?.textContent?.trim(),
      ).toBe('Cursor 00:44.6  ·  Loop 00:18.4 (00:34.2 – 00:52.6)');
    });
  });

  it('auto-snaps loop bounds from current to next checkpoint when toggling Speed Ramp with no bounds set', async () => {
    await mountWithTrack({
      positionMs: 30_000,
      loopBounds: null,
      checkpoints: [
        makeCheckpoint('cp1', 't1', 20_000),
        makeCheckpoint('cp2', 't1', 45_000),
        makeCheckpoint('cp3', 't1', 80_000),
      ],
    });
    const loopBtn =
      target.querySelector<HTMLButtonElement>('#loop-toggle-btn')!;
    expect(loopBtn.disabled).toBe(true);

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('#bottom-cursor-readout')?.textContent?.trim(),
      ).toBe('Cursor 00:30.0  ·  Loop 00:25.0 (00:20.0 – 00:45.0)');
      expect(loopBtn.disabled).toBe(false);
      expect(loopBtn.getAttribute('aria-pressed')).toBe('true');
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).not.toBeNull();
    });
    expect(apiMocks.setPlaying).not.toHaveBeenCalled();
  });

  it('falls back to the full track duration when toggling Speed Ramp with no matching checkpoint pair', async () => {
    await mountWithTrack({
      positionMs: 10_000,
      durationMs: 120_000,
      loopBounds: null,
    });
    const loopBtn =
      target.querySelector<HTMLButtonElement>('#loop-toggle-btn')!;

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('#bottom-cursor-readout')?.textContent?.trim(),
      ).toBe('Cursor 00:10.0  ·  Loop 02:00.0 (00:00.0 – 02:00.0)');
      expect(loopBtn.disabled).toBe(false);
      expect(loopBtn.getAttribute('aria-pressed')).toBe('true');
    });
  });

  it('surfaces an error and leaves Speed Ramp off when toggling on a track shorter than the minimum loop span', async () => {
    await mountWithTrack({
      positionMs: 0,
      durationMs: 250,
      loopBounds: null,
    });
    const chip = target.querySelector<HTMLButtonElement>(
      '#trainer-toggle-btn',
    )!;
    const loopBtn =
      target.querySelector<HTMLButtonElement>('#loop-toggle-btn')!;

    chip.click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('.error-strip[role="status"]')?.textContent,
      ).toContain('track is too short for a loop region');
      expect(chip.getAttribute('aria-pressed')).toBe('false');
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).toBeNull();
      expect(loopBtn.disabled).toBe(true);
    });
  });

  it('locks Speed Ramp config controls during playback while keeping Turn off available', async () => {
    await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    await vi.waitFor(() => {
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).not.toBeNull();
    });

    const bumpSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="On bump"]',
    )!;
    const startBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Start tempo"]',
    )!;
    const closeBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Turn off Speed Ramp"]',
    )!;
    expect(bumpSelect.disabled).toBe(false);
    expect(startBtn.disabled).toBe(false);

    target.querySelector<HTMLButtonElement>('#play-pause-btn')!.click();
    flushSync();

    await vi.waitFor(() => {
      expect(bumpSelect.disabled).toBe(true);
      expect(startBtn.disabled).toBe(true);
      expect(target.querySelector('.ramp-lock-note')?.textContent?.trim()).toBe(
        'Pause to edit ramp settings',
      );
      expect(closeBtn.disabled).toBe(false);
    });

    apiMocks.setSpeedRamp.mockClear();
    closeBtn.click();
    flushSync();
    await vi.waitFor(() => {
      expect(apiMocks.setSpeedRamp).toHaveBeenCalledWith({
        enabled: false,
        config: null,
      });
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).toBeNull();
    });
  });

  it('re-arms Speed Ramp at Start tempo when config is edited while paused', async () => {
    await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    await vi.waitFor(() => {
      expect(
        target.querySelector('section[aria-label="Speed Ramp"]'),
      ).not.toBeNull();
    });
    apiMocks.setSpeedRamp.mockClear();

    const startBtn = target.querySelector<HTMLButtonElement>(
      'button[role="spinbutton"][aria-label="Start tempo"]',
    )!;
    startBtn.click();
    flushSync();
    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Start tempo"]',
    )!;
    input.value = '80';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setSpeedRamp).toHaveBeenCalledWith({
        enabled: true,
        config: expect.objectContaining({ start_ratio: 0.8 }),
      });
      expect(target.querySelector('.ramp-readout')?.textContent?.trim()).toBe(
        'Pass 1 of 10 · 80% → 85%',
      );
    });
    const lastCall = apiMocks.setSpeedRamp.mock.results.at(-1);
    const snapshot = await lastCall?.value;
    expect(snapshot.tempo_ratio).toBe(0.8);
  });

  it('updates the transport Tempo readout to start_ratio and enables reset when arming Speed Ramp without mutating persisted track DSP', async () => {
    await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });
    const tempoReadout = () =>
      target
        .querySelector<HTMLButtonElement>(
          'button[role="spinbutton"][aria-label="Tempo percentage"]',
        )
        ?.textContent?.trim();

    expect(tempoReadout()).toBe('100% · 112 BPM');
    expect(
      target.querySelector<HTMLButtonElement>('#tempo-reset')?.disabled,
    ).toBe(true);

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    flushSync();

    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('70% · 78 BPM');
      expect(
        target.querySelector<HTMLButtonElement>('#tempo-reset')?.disabled,
      ).toBe(false);
    });
    expect(apiMocks.updateTrackDsp).not.toHaveBeenCalled();
  });

  it('updates the transport Tempo readout as live snapshot polls advance Speed Ramp passes', async () => {
    vi.useFakeTimers();
    await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });
    const tempoReadout = () =>
      target
        .querySelector<HTMLButtonElement>(
          'button[role="spinbutton"][aria-label="Tempo percentage"]',
        )
        ?.textContent?.trim();

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('70% · 78 BPM');
    });

    target.querySelector<HTMLButtonElement>('#play-pause-btn')!.click();
    await vi.waitFor(() => {
      expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
    });

    const rampConfig: SpeedRampConfig = {
      start_ratio: 0.7,
      target_ratio: 1.0,
      step_ratio: 0.05,
      repeats_per_step: 2,
      bump_mode: 'count_in',
      completion_mode: 'hold_tempo',
    };
    const makePollSnapshot = (tempoRatio: number, stepIndex: number) =>
      makeTransportSnapshot({
        track_id: 't1',
        is_playing: true,
        position_ms: 12_000,
        duration_ms: 120_000,
        tempo_ratio: tempoRatio,
        loop_state: {
          bounds: { start_ms: 10_000, end_ms: 40_000 },
          enabled: true,
          settings: {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
        speed_ramp: buildSpeedRampSnapshot(rampConfig, {
          enabled: true,
          currentStepIndex: stepIndex,
        }),
      });

    let currentPollSnapshot = makePollSnapshot(0.7, 0);
    apiMocks.getTransportSnapshot.mockImplementation(
      async () => currentPollSnapshot,
    );

    currentPollSnapshot = makePollSnapshot(0.75, 1);
    await vi.advanceTimersByTimeAsync(200);
    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('75% · 84 BPM');
    });

    currentPollSnapshot = makePollSnapshot(0.8, 2);
    await vi.advanceTimersByTimeAsync(200);
    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('80% · 90 BPM');
    });
  });

  it('keeps the live tempo readout and enabled reset button after disarming Speed Ramp until reset restores 100%', async () => {
    const t1 = await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });
    apiMocks.updateTrackDsp.mockResolvedValue({
      ...t1,
      tempo_ratio: null,
      pitch_semitones: null,
      fine_tune_cents: null,
    });
    const tempoReadout = () =>
      target
        .querySelector<HTMLButtonElement>(
          'button[role="spinbutton"][aria-label="Tempo percentage"]',
        )
        ?.textContent?.trim();

    const chip = target.querySelector<HTMLButtonElement>(
      '#trainer-toggle-btn',
    )!;
    chip.click();
    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('70% · 78 BPM');
    });

    chip.click();
    await vi.waitFor(() => {
      expect(chip.getAttribute('aria-pressed')).toBe('false');
    });
    expect(tempoReadout()).toBe('70% · 78 BPM');
    const resetBtn = target.querySelector<HTMLButtonElement>('#tempo-reset')!;
    expect(resetBtn.disabled).toBe(false);

    resetBtn.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenCalledWith({
        tempo_ratio: 1,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      });
      expect(tempoReadout()).toBe('100% · 112 BPM');
      expect(
        target.querySelector<HTMLButtonElement>('#tempo-reset')?.disabled,
      ).toBe(true);
    });
  });

  it('hydrates the next track persisted tempo without leaking the previous track Speed Ramp tempo', async () => {
    const durationMs = 120_000;
    const song = makeSong('s1', 'Alicia', 't1');
    const t1 = makeTrack('t1', 's1', 'Original Master');
    const t2: Track = {
      ...makeTrack('t2', 's1', 'Live Take'),
      tempo_ratio: 0.9,
      sort_order: 1,
    };
    apiMocks.listSongs.mockResolvedValue([song]);
    apiMocks.listTracks.mockResolvedValue([t1, t2]);
    stubCheckpoints([]);
    stubLoadTrackAudio(async (trackId: string) => ({
      track_id: trackId,
      duration_ms: durationMs,
      waveform: {
        duration_ms: durationMs,
        sample_rate: 48_000,
        channels: 2,
        peaks: [0.5, 0.8],
        rms: [0.25, 0.4],
      },
      snapshot: makeTransportSnapshot({
        track_id: trackId,
        duration_ms: durationMs,
        loop_state: {
          bounds:
            trackId === 't1' ? { start_ms: 10_000, end_ms: 40_000 } : null,
          enabled: false,
          settings: {
            repeat_mode: 'seamless',
            gap_ms: 1500,
            count_in_beats: 4,
          },
        },
        speed_ramp: buildSpeedRampSnapshot(
          {
            start_ratio: 0.7,
            target_ratio: 1.0,
            step_ratio: 0.05,
            repeats_per_step: 2,
            bump_mode: 'count_in',
            completion_mode: 'hold_tempo',
          },
          { enabled: false },
        ),
      }),
    }));

    mounted = mount(App, { target });
    const tempoReadout = () =>
      target
        .querySelector<HTMLButtonElement>(
          'button[role="spinbutton"][aria-label="Tempo percentage"]',
        )
        ?.textContent?.trim();

    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')
          ?.disabled,
      ).toBe(false);
    });

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('70% · 78 BPM');
    });

    const t2Tab = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    ).find((btn) => btn.textContent?.includes('Live Take'))!;
    t2Tab.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't2',
        expect.any(Number),
      );
      expect(tempoReadout()).toBe('90% · 101 BPM');
    });
  });

  it('still updates the Tempo readout to start_ratio when arming Speed Ramp after a rejected manual DSP edit', async () => {
    const t1 = await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });
    apiMocks.updateTrackDsp.mockResolvedValue({
      ...t1,
      tempo_ratio: 0.95,
    });
    const tempoReadout = () =>
      target
        .querySelector<HTMLButtonElement>(
          'button[role="spinbutton"][aria-label="Tempo percentage"]',
        )
        ?.textContent?.trim();

    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenCalled();
    });
    apiMocks.setPlaybackDsp.mockRejectedValueOnce({
      code: 'audio_output',
      message: 'Failed to apply tempo',
    });

    target.querySelector<HTMLButtonElement>('#tempo-down')!.click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target.querySelector('.error-strip[role="status"]')?.textContent,
      ).toContain('Failed to apply tempo');
    });

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    flushSync();

    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('70% · 78 BPM');
      expect(
        target.querySelector<HTMLButtonElement>('#tempo-reset')?.disabled,
      ).toBe(false);
    });
  });

  it('persists track tempo_ratio without overwriting it with live Speed Ramp tempo when adjusting pitch', async () => {
    const t1 = await mountWithTrack({
      loopBounds: { start_ms: 10_000, end_ms: 40_000 },
    });
    apiMocks.updateTrackDsp.mockImplementation(
      async (input: {
        tempoRatio: number | null;
        pitchSemitones: number | null;
        fineTuneCents: number | null;
      }) => ({
        ...t1,
        tempo_ratio: input.tempoRatio,
        pitch_semitones: input.pitchSemitones,
        fine_tune_cents: input.fineTuneCents,
      }),
    );
    const tempoReadout = () =>
      target
        .querySelector<HTMLButtonElement>(
          'button[role="spinbutton"][aria-label="Tempo percentage"]',
        )
        ?.textContent?.trim();

    target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!.click();
    await vi.waitFor(() => {
      expect(tempoReadout()).toBe('70% · 78 BPM');
    });
    apiMocks.setPlaybackDsp.mockClear();

    target.querySelector<HTMLButtonElement>('#pitch-up')!.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenCalledWith({
        tempo_ratio: 0.7,
        pitch_semitones: 1,
        fine_tune_cents: 0,
      });
      expect(apiMocks.updateTrackDsp).toHaveBeenCalledWith({
        trackId: 't1',
        tempoRatio: 1,
        pitchSemitones: 1,
        fineTuneCents: 0,
      });
    });
    expect(tempoReadout()).toBe('70% · 78 BPM');
  });
});
