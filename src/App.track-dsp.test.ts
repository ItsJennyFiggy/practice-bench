import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, Song, Track } from './lib/api';
import {
  deferred,
  makeCheckpoint,
  makeSong,
  makeTrack,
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

describe('App per-track tempo and pitch DSP', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let stubCheckpoints!: ReturnType<typeof resetAppApiMocks>['stubCheckpoints'];

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
    ({ stubCheckpoints } = resetAppApiMocks(apiMocks));
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  function mountLibrary(songs: Song[], tracks: Track[]) {
    const songState = songs.map((s) => ({ ...s }));
    const trackState = new Map(tracks.map((t) => [t.id, { ...t }]));

    apiMocks.listSongs.mockImplementation(async () =>
      songState.map((s) => ({ ...s })),
    );
    apiMocks.listTracks.mockImplementation(async (songId: string) =>
      [...trackState.values()]
        .filter((t) => t.song_id === songId)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((t) => ({ ...t })),
    );
    apiMocks.setActiveTrack.mockImplementation(
      async (songId: string, trackId: string) => {
        const song = songState.find((s) => s.id === songId)!;
        song.active_track_id = trackId;
        return { ...song };
      },
    );
    apiMocks.updateTrackDsp.mockImplementation(async (params) => {
      const updated: Track = {
        ...trackState.get(params.trackId)!,
        tempo_ratio: params.tempoRatio ?? null,
        pitch_semitones: params.pitchSemitones ?? null,
        fine_tune_cents: params.fineTuneCents ?? null,
      };
      trackState.set(params.trackId, updated);
      return { ...updated };
    });

    mounted = mount(App, { target });
    flushSync();
    return { trackState };
  }

  function clickButtonByText(selector: string, label: string): void {
    const button = [
      ...target.querySelectorAll<HTMLButtonElement>(selector),
    ].find((el) => el.textContent?.includes(label));
    if (!button) {
      throw new Error(`Button not found (${selector}): ${label}`);
    }
    button.click();
    flushSync();
  }

  it('hydrates persisted tempo and pitch when switching tracks and resets to defaults for tracks without overrides', async () => {
    mountLibrary(
      [makeSong('s1', 'Nocturne', 't1')],
      [
        {
          ...makeTrack('t1', 's1', 'Slow Take'),
          tempo_ratio: 0.75,
          pitch_semitones: -2,
          fine_tune_cents: 10,
          sort_order: 0,
        },
        {
          ...makeTrack('t2', 's1', 'Full Tempo'),
          tempo_ratio: null,
          pitch_semitones: null,
          fine_tune_cents: null,
          sort_order: 1,
        },
      ],
    );

    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenCalledWith({
        tempo_ratio: 0.75,
        pitch_semitones: -2,
        fine_tune_cents: 10,
      });
    });
    expect(
      target
        .querySelector('[aria-label="Tempo percentage"]')
        ?.textContent?.trim(),
    ).toBe('75% · 84 BPM');
    expect(target.querySelector('#pitch-readout')?.textContent?.trim()).toBe(
      '-2 st · +10¢',
    );

    apiMocks.setPlaybackDsp.mockClear();
    clickButtonByText('button[role="tab"]', 'Full Tempo');

    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenCalledWith({
        tempo_ratio: 1,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      });
    });
    expect(
      target
        .querySelector('[aria-label="Tempo percentage"]')
        ?.textContent?.trim(),
    ).toBe('100% · 112 BPM');
    expect(target.querySelector('#pitch-readout')?.textContent?.trim()).toBe(
      '0 st',
    );
  });

  it('applies live tempo edits immediately, coalesces in-flight persistence writes, and stores nulls when reset to defaults', async () => {
    const firstWrite = deferred<Track>();
    const { trackState } = mountLibrary(
      [makeSong('s1', 'Nocturne', 't1')],
      [makeTrack('t1', 's1', 'Take 1')],
    );

    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('#tempo-down')?.disabled,
      ).toBe(false);
    });
    apiMocks.setPlaybackDsp.mockClear();

    apiMocks.updateTrackDsp.mockImplementationOnce(() => firstWrite.promise);

    const tempoDown = target.querySelector<HTMLButtonElement>('#tempo-down')!;
    tempoDown.click();
    flushSync();
    tempoDown.click();
    flushSync();
    tempoDown.click();
    flushSync();

    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenLastCalledWith({
        tempo_ratio: 0.85,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      });
    });
    expect(apiMocks.updateTrackDsp).toHaveBeenCalledTimes(1);
    expect(apiMocks.updateTrackDsp).toHaveBeenCalledWith({
      trackId: 't1',
      tempoRatio: 0.95,
      pitchSemitones: 0,
      fineTuneCents: 0,
    });

    firstWrite.resolve({
      ...trackState.get('t1')!,
      tempo_ratio: 0.95,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    });

    await vi.waitFor(() => {
      expect(apiMocks.updateTrackDsp).toHaveBeenCalledTimes(2);
    });
    expect(apiMocks.updateTrackDsp).toHaveBeenLastCalledWith({
      trackId: 't1',
      tempoRatio: 0.85,
      pitchSemitones: 0,
      fineTuneCents: 0,
    });

    target.querySelector<HTMLButtonElement>('#tempo-reset')!.click();
    await tick();

    await vi.waitFor(() => {
      expect(apiMocks.updateTrackDsp).toHaveBeenLastCalledWith({
        trackId: 't1',
        tempoRatio: null,
        pitchSemitones: null,
        fineTuneCents: null,
      });
    });
    expect(apiMocks.setPlaybackDsp).toHaveBeenLastCalledWith({
      tempo_ratio: 1,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    });
  });

  function mountLibraryWithCheckpoints(
    track: Track,
    checkpoints: Checkpoint[],
  ) {
    stubCheckpoints(checkpoints.map((cp) => ({ ...cp })));
    return mountLibrary([makeSong('s1', 'Nocturne', track.id)], [track]);
  }

  function clickCheckpointRow(name: string): void {
    const row = [
      ...target.querySelectorAll<HTMLButtonElement>('.checkpoint-row-btn'),
    ].find((el) => el.textContent?.includes(name));
    if (!row) {
      throw new Error(`Checkpoint row not found: ${name}`);
    }
    row.click();
    flushSync();
  }

  it('derives the transport bar BPM readout from the active checkpoint override scaled by tempo ratio', async () => {
    mountLibraryWithCheckpoints(
      {
        ...makeTrack('t1', 's1', 'Take 1'),
        default_bpm: 112,
        tempo_ratio: 0.75,
      },
      [
        {
          ...makeCheckpoint('c1', 't1', 0),
          name: 'Intro',
          bpm_override: 100,
          count_in_beats: 0,
          sort_order: 0,
        },
        {
          ...makeCheckpoint('c2', 't1', 30_000),
          name: 'Chorus',
          bpm_override: null,
          count_in_beats: 0,
          sort_order: 1,
        },
      ],
    );

    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('75% · 75 BPM');
    });
  });

  it('falls back to the track default BPM when switching to a checkpoint without a BPM override', async () => {
    mountLibraryWithCheckpoints(
      {
        ...makeTrack('t1', 's1', 'Take 1'),
        default_bpm: 112,
        tempo_ratio: 0.75,
      },
      [
        {
          ...makeCheckpoint('c1', 't1', 0),
          name: 'Intro',
          bpm_override: 100,
          count_in_beats: 0,
          sort_order: 0,
        },
        {
          ...makeCheckpoint('c2', 't1', 30_000),
          name: 'Chorus',
          bpm_override: null,
          count_in_beats: 0,
          sort_order: 1,
        },
      ],
    );

    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('75% · 75 BPM');
    });

    clickCheckpointRow('Chorus');

    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('75% · 84 BPM');
    });
  });

  it('falls back to the track default BPM during negative pre-roll before a 0:00 checkpoint', async () => {
    mountLibraryWithCheckpoints(
      {
        ...makeTrack('t1', 's1', 'Take 1'),
        default_bpm: 112,
        tempo_ratio: 0.5,
      },
      [
        {
          ...makeCheckpoint('c1', 't1', 0),
          name: 'Intro',
          bpm_override: 100,
          count_in_beats: 4,
          sort_order: 0,
        },
        {
          ...makeCheckpoint('c2', 't1', 30_000),
          name: 'Chorus',
          bpm_override: 140,
          count_in_beats: 0,
          sort_order: 1,
        },
      ],
    );

    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('50% · 50 BPM');
    });

    clickCheckpointRow('Chorus');
    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('50% · 70 BPM');
    });

    // Jumping back to Intro with count_in_beats: 4 lands at -2400 ms (before 0:00).
    clickCheckpointRow('Intro');
    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('50% · 56 BPM');
    });
  });

  it('shows tempo percentage only when neither checkpoint override nor track default BPM is set', async () => {
    mountLibraryWithCheckpoints(
      {
        ...makeTrack('t1', 's1', 'Take 1'),
        default_bpm: null,
        tempo_ratio: 0.75,
      },
      [
        {
          ...makeCheckpoint('c1', 't1', 0),
          name: 'Intro',
          bpm_override: null,
          count_in_beats: 0,
          sort_order: 0,
        },
      ],
    );

    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('75%');
    });
  });

  it('never mutates checkpoint or track BPM settings when stepping, editing, or resetting tempo', async () => {
    mountLibraryWithCheckpoints(
      {
        ...makeTrack('t1', 's1', 'Take 1'),
        default_bpm: 112,
        tempo_ratio: 1,
      },
      [
        {
          ...makeCheckpoint('c1', 't1', 0),
          name: 'Intro',
          bpm_override: 100,
          count_in_beats: 0,
          sort_order: 0,
        },
      ],
    );

    await vi.waitFor(() => {
      expect(
        target.querySelector<HTMLButtonElement>('#tempo-down')?.disabled,
      ).toBe(false);
    });
    apiMocks.setPlaybackDsp.mockClear();

    target.querySelector<HTMLButtonElement>('#tempo-down')!.click();
    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenLastCalledWith({
        tempo_ratio: 0.95,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      });
    });

    const scrubber = target.querySelector<HTMLButtonElement>(
      '[aria-label="Tempo percentage"]',
    )!;
    scrubber.click();
    flushSync();

    const tempoInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Tempo percentage"]',
    )!;
    tempoInput.value = '75';
    tempoInput.dispatchEvent(new Event('input', { bubbles: true }));
    tempoInput.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenLastCalledWith({
        tempo_ratio: 0.75,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      });
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('75% · 75 BPM');
    });

    target.querySelector<HTMLButtonElement>('#tempo-reset')!.click();
    await vi.waitFor(() => {
      expect(apiMocks.setPlaybackDsp).toHaveBeenLastCalledWith({
        tempo_ratio: 1,
        pitch_semitones: 0,
        fine_tune_cents: 0,
      });
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('100% · 100 BPM');
    });

    expect(apiMocks.updateCheckpoint).not.toHaveBeenCalled();
    expect(apiMocks.setTrackDefaultBpm).not.toHaveBeenCalled();
  });

  it('updates transport bar BPM when playhead navigation crosses into another checkpoint without changing row selection', async () => {
    mountLibraryWithCheckpoints(
      {
        ...makeTrack('t1', 's1', 'Take 1'),
        default_bpm: 112,
        tempo_ratio: 0.5,
      },
      [
        {
          ...makeCheckpoint('c1', 't1', 0),
          name: 'Intro',
          bpm_override: 100,
          count_in_beats: 0,
          sort_order: 0,
        },
        {
          ...makeCheckpoint('c2', 't1', 20_000),
          name: 'Bridge',
          bpm_override: 140,
          count_in_beats: 0,
          sort_order: 1,
        },
      ],
    );

    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('50% · 50 BPM');
    });

    const rows = [
      ...target.querySelectorAll<HTMLButtonElement>('.checkpoint-row-btn'),
    ];
    expect(rows[0]?.getAttribute('aria-current')).toBe('true');
    expect(rows[1]?.getAttribute('aria-expanded')).toBe('false');

    // Default harness nextCheckpoint advances playhead to 25_000 ms (past Bridge at 20_000 ms).
    target
      .querySelector<HTMLButtonElement>('[aria-label="Next checkpoint"]')!
      .click();
    flushSync();

    await vi.waitFor(() => {
      expect(
        target
          .querySelector('[aria-label="Tempo percentage"]')
          ?.textContent?.trim(),
      ).toBe('50% · 70 BPM');
    });

    expect(rows[0]?.getAttribute('aria-current')).toBe('true');
    expect(rows[1]?.getAttribute('aria-expanded')).toBe('false');
  });
});
