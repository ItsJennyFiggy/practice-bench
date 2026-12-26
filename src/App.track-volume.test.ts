import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song, Track } from './lib/api';
import {
  deferred,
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

describe('App per-track volume overrides', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
    resetAppApiMocks(apiMocks);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  function mountLibrary(
    songs: Song[],
    tracks: Track[],
    settings: Record<string, string> | Promise<Record<string, string>> = {},
  ) {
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
    apiMocks.setTrackVolumeOverride.mockImplementation(
      async (trackId: string, volumeOverride: number | null) => {
        const updated = {
          ...trackState.get(trackId)!,
          volume_override: volumeOverride,
        };
        trackState.set(trackId, updated);
        return { ...updated };
      },
    );
    if (settings instanceof Promise) {
      apiMocks.listSettings.mockReturnValue(settings);
    } else {
      apiMocks.listSettings.mockResolvedValue(settings);
    }

    mounted = mount(App, { target });
    flushSync();
    return { trackState };
  }

  async function openVolumePopover(): Promise<void> {
    target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
    await tick();
  }

  function setSlider(id: string, value: string): void {
    const slider = target.querySelector<HTMLInputElement>(id)!;
    slider.value = value;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  }

  function trackSliderText(): string | null {
    return (
      target
        .querySelector('#track-volume-slider')
        ?.getAttribute('aria-valuetext') ?? null
    );
  }

  // `.click()` models keyboard activation (no outside `pointerdown`), so
  // switching versions/songs here leaves the volume popover open to observe
  // live slider/badge transitions directly.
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

  async function waitForQuiescence(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }

  it('when switching from a track with a volume override to a track without one, restores the default track volume without leaking the previous level', async () => {
    mountLibrary(
      [makeSong('s1', 'Nocturne', 't1')],
      [
        {
          ...makeTrack('t1', 's1', 'Loud Master'),
          volume_override: 0.35,
          sort_order: 0,
        },
        {
          ...makeTrack('t2', 's1', 'Quiet Master'),
          volume_override: null,
          sort_order: 1,
        },
      ],
      { 'practice.defaultTrackVolume': '0.75' },
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.35 }),
      );
    });

    await openVolumePopover();
    expect(target.querySelector('.track-override-badge')?.textContent).toBe(
      'Override',
    );
    expect(trackSliderText()).toBe('35%');

    apiMocks.setMixer.mockClear();
    clickButtonByText('button[role="tab"]', 'Quiet Master');

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.75 }),
      );
      expect(target.querySelector('.track-override-badge')).toBeNull();
      expect(target.querySelector('.track-override-reset-btn')).toBeNull();
      expect(trackSliderText()).toBe('75%');
    });
    await waitForQuiescence();
    expect(apiMocks.setMixer).not.toHaveBeenCalledWith(
      expect.objectContaining({ track_volume: 0.35 }),
    );
  });

  it('when switching to a track with a saved volume override, applies that override and shows the override indicator', async () => {
    mountLibrary(
      [makeSong('s1', 'Nocturne', 't1')],
      [
        {
          ...makeTrack('t1', 's1', 'Default Take'),
          volume_override: null,
          sort_order: 0,
        },
        {
          ...makeTrack('t2', 's1', 'Hot Take'),
          volume_override: 0.42,
          sort_order: 1,
        },
      ],
      { 'practice.defaultTrackVolume': '0.8' },
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.8 }),
      );
    });

    await openVolumePopover();
    expect(target.querySelector('.track-override-badge')).toBeNull();

    apiMocks.setMixer.mockClear();
    clickButtonByText('button[role="tab"]', 'Hot Take');

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.42 }),
      );
      expect(target.querySelector('.track-override-badge')?.textContent).toBe(
        'Override',
      );
      expect(trackSliderText()).toBe('42%');
    });
  });

  it('when adjusting the Track slider with an active track, persists the override across song switches and shows the indicator without changing Practice defaults', async () => {
    mountLibrary(
      [makeSong('s1', 'Prelude', 't1'), makeSong('s2', 'Intermezzo', 't2')],
      [makeTrack('t1', 's1', 'Original'), makeTrack('t2', 's2', 'Studio')],
      { 'practice.defaultTrackVolume': '0.8' },
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.8 }),
      );
    });
    apiMocks.setSetting.mockClear();

    await openVolumePopover();
    setSlider('#track-volume-slider', '0.55');

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.55 }),
      );
      expect(apiMocks.setTrackVolumeOverride).toHaveBeenCalledWith('t1', 0.55);
      expect(target.querySelector('.track-override-badge')?.textContent).toBe(
        'Override',
      );
    });
    await waitForQuiescence();
    expect(apiMocks.setSetting).not.toHaveBeenCalled();

    // Switch to another song and back to verify cross-song state stays synced.
    apiMocks.setMixer.mockClear();
    clickButtonByText('.song-toggle-btn', 'Intermezzo');
    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.8 }),
      );
    });
    apiMocks.setMixer.mockClear();
    clickButtonByText('.song-toggle-btn', 'Prelude');
    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.55 }),
      );
    });
  });

  it('when clicking the track Reset button while an earlier slider save is still pending, clears the override and restores the default track volume', async () => {
    const t1: Track = {
      ...makeTrack('t1', 's1', 'Main'),
      volume_override: 0.4,
    };
    const { trackState } = mountLibrary([makeSong('s1', 'Etude', 't1')], [t1], {
      'practice.defaultTrackVolume': '0.85',
      'practice.defaultCueVolume': '0.6',
    });

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.4, cue_volume: 0.6 }),
      );
    });

    await openVolumePopover();
    const firstSaveGate = deferred<Track>();
    const overrideCalls: Array<[string, number | null]> = [];
    apiMocks.setTrackVolumeOverride.mockImplementation(
      async (trackId: string, volumeOverride: number | null) => {
        overrideCalls.push([trackId, volumeOverride]);
        if (overrideCalls.length === 1) {
          return await firstSaveGate.promise;
        }
        const updated = {
          ...trackState.get(trackId)!,
          volume_override: volumeOverride,
        };
        trackState.set(trackId, updated);
        return updated;
      },
    );

    setSlider('#track-volume-slider', '0.25');
    target
      .querySelector<HTMLButtonElement>('.track-override-reset-btn')!
      .click();
    flushSync();

    firstSaveGate.resolve({ ...t1, volume_override: 0.25 });

    await vi.waitFor(() => {
      expect(overrideCalls).toEqual([
        ['t1', 0.25],
        ['t1', null],
      ]);
      expect(target.querySelector('.track-override-badge')).toBeNull();
      expect(trackSliderText()).toBe('85%');
    });
    expect(apiMocks.setMixer.mock.calls.at(-1)?.[0]).toMatchObject({
      track_volume: 0.85,
      cue_volume: 0.6,
    });
  });

  it('when switching tracks while a volume adjustment on the previous track is still saving, applies the newly selected track volume without leaking the previous edit', async () => {
    const t1 = makeTrack('t1', 's1', 'Take A');
    const t2: Track = {
      ...makeTrack('t2', 's1', 'Take B'),
      volume_override: 0.5,
      sort_order: 1,
    };
    const { trackState } = mountLibrary(
      [makeSong('s1', 'Sonata', 't1')],
      [t1, t2],
      { 'practice.defaultTrackVolume': '0.9' },
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.9 }),
      );
    });

    await openVolumePopover();
    const slowOverride = deferred<Track>();
    apiMocks.setTrackVolumeOverride.mockImplementationOnce(
      async (trackId: string, volumeOverride: number | null) => {
        const updated = {
          ...trackState.get(trackId)!,
          volume_override: volumeOverride,
        };
        trackState.set(trackId, updated);
        await slowOverride.promise;
        return updated;
      },
    );

    setSlider('#track-volume-slider', '0.25');
    // Immediately shows pending override badge & Reset even while first save is in flight.
    expect(target.querySelector('.track-override-badge')?.textContent).toBe(
      'Override',
    );
    clickButtonByText('button[role="tab"]', 'Take B');

    // Before Take A's save resolves, Take B's slider must immediately reflect Take B (50%), not Take A's 25% draft.
    await vi.waitFor(() => {
      expect(trackSliderText()).toBe('50%');
    });

    slowOverride.resolve({ ...t1, volume_override: 0.25 });
    await slowOverride.promise;

    await waitForQuiescence();
    expect(trackSliderText()).toBe('50%');
    expect(apiMocks.setMixer.mock.calls.at(-1)?.[0]).toMatchObject({
      track_volume: 0.5,
    });
    expect(apiMocks.setTrackVolumeOverride).toHaveBeenCalledWith('t1', 0.25);
    expect(apiMocks.setTrackVolumeOverride).not.toHaveBeenCalledWith(
      't2',
      expect.anything(),
    );
  });

  it('when switching away and back to a track whose volume override is still saving, restores the pending override instead of stale default volume', async () => {
    const t1 = makeTrack('t1', 's1', 'Take A');
    const t2: Track = {
      ...makeTrack('t2', 's1', 'Take B'),
      volume_override: 0.5,
      sort_order: 1,
    };
    const { trackState } = mountLibrary(
      [makeSong('s1', 'Sonata', 't1')],
      [t1, t2],
      { 'practice.defaultTrackVolume': '0.9' },
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.9 }),
      );
    });

    await openVolumePopover();
    const slowOverride = deferred<Track>();
    apiMocks.setTrackVolumeOverride.mockImplementationOnce(
      async (trackId: string, volumeOverride: number | null) => {
        const updated = {
          ...trackState.get(trackId)!,
          volume_override: volumeOverride,
        };
        await slowOverride.promise;
        trackState.set(trackId, updated);
        return updated;
      },
    );

    // Drag Take A to 25% (stalled in flight), switch to Take B, then bounce back to Take A before the save resolves.
    setSlider('#track-volume-slider', '0.25');
    clickButtonByText('button[role="tab"]', 'Take B');
    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.5 }),
      );
    });

    apiMocks.setMixer.mockClear();
    clickButtonByText('button[role="tab"]', 'Take A');

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.25 }),
      );
    });
    await waitForQuiescence();
    expect(apiMocks.setMixer).not.toHaveBeenCalledWith(
      expect.objectContaining({ track_volume: 0.9 }),
    );

    slowOverride.resolve({ ...t1, volume_override: 0.25 });
    await slowOverride.promise;
    await vi.waitFor(() => {
      expect(target.querySelector('.track-override-badge')?.textContent).toBe(
        'Override',
      );
    });
  });

  it('when a newer track switch arrives while an earlier track switch is still waiting on the mixer, skips the stale track volume update', async () => {
    const t1 = makeTrack('t1', 's1', 'Take A');
    const t2: Track = {
      ...makeTrack('t2', 's1', 'Take B'),
      volume_override: 0.3,
      sort_order: 1,
    };
    const t3: Track = {
      ...makeTrack('t3', 's1', 'Take C'),
      volume_override: 0.7,
      sort_order: 2,
    };
    mountLibrary([makeSong('s1', 'Sonata', 't1')], [t1, t2, t3], {
      'practice.defaultTrackVolume': '0.9',
    });

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.9 }),
      );
    });

    await openVolumePopover();
    // Stall the mixer queue on a mute toggle so the queued switch to Take B waits.
    const muteGate = deferred<void>();
    apiMocks.setMixer.mockImplementationOnce(() => muteGate.promise);
    target
      .querySelector<HTMLButtonElement>('button[aria-label="Mute track"]')!
      .click();
    flushSync();

    apiMocks.setMixer.mockClear();
    clickButtonByText('button[role="tab"]', 'Take B');
    await vi.waitFor(() => {
      expect(apiMocks.setActiveTrack).toHaveBeenCalledWith('s1', 't2');
    });
    clickButtonByText('button[role="tab"]', 'Take C');
    await vi.waitFor(() => {
      expect(apiMocks.setActiveTrack).toHaveBeenCalledWith('s1', 't3');
    });

    muteGate.resolve();
    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.7 }),
      );
    });
    await waitForQuiescence();
    expect(apiMocks.setMixer).not.toHaveBeenCalledWith(
      expect.objectContaining({ track_volume: 0.3 }),
    );
  });

  it('when Reset to defaults is clicked before a new slider override finishes saving, clears the override once the pending save settles and leaves the override badge hidden', async () => {
    const t1 = makeTrack('t1', 's1', 'Studio');
    const { trackState } = mountLibrary(
      [makeSong('s1', 'Ballade', 't1')],
      [t1],
      {
        'practice.defaultTrackVolume': '0.85',
        'practice.defaultCueVolume': '0.55',
      },
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.85, cue_volume: 0.55 }),
      );
    });

    await openVolumePopover();
    const firstSaveGate = deferred<Track>();
    const overrideCalls: Array<[string, number | null]> = [];
    apiMocks.setTrackVolumeOverride.mockImplementation(
      async (trackId: string, volumeOverride: number | null) => {
        overrideCalls.push([trackId, volumeOverride]);
        if (overrideCalls.length === 1) {
          return await firstSaveGate.promise;
        }
        const updated = {
          ...trackState.get(trackId)!,
          volume_override: volumeOverride,
        };
        trackState.set(trackId, updated);
        return updated;
      },
    );

    // Track starts with volume_override: null. Drag slider (stalled), then click Reset to defaults.
    setSlider('#track-volume-slider', '0.3');
    expect(target.querySelector('.track-override-badge')?.textContent).toBe(
      'Override',
    );
    target.querySelector<HTMLButtonElement>('.reset-defaults-btn')!.click();
    flushSync();
    expect(target.querySelector('.track-override-badge')).toBeNull();

    firstSaveGate.resolve({ ...t1, volume_override: 0.3 });

    await vi.waitFor(() => {
      expect(overrideCalls).toEqual([
        ['t1', 0.3],
        ['t1', null],
      ]);
    });
    await waitForQuiescence();
    expect(target.querySelector('.track-override-badge')).toBeNull();
    expect(apiMocks.setMixer.mock.calls.at(-1)?.[0]).toMatchObject({
      track_volume: 0.85,
      cue_volume: 0.55,
    });
  });

  it('when dragging the Track slider rapidly while a save is already in flight, coalesces intermediate edits and persists the final level', async () => {
    const t1 = makeTrack('t1', 's1', 'Studio');
    const { trackState } = mountLibrary([makeSong('s1', 'Etude', 't1')], [t1], {
      'practice.defaultTrackVolume': '0.8',
    });

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.8 }),
      );
    });

    await openVolumePopover();
    const firstSaveGate = deferred<Track>();
    const overrideCalls: Array<[string, number | null]> = [];
    apiMocks.setTrackVolumeOverride.mockImplementation(
      async (trackId: string, volumeOverride: number | null) => {
        overrideCalls.push([trackId, volumeOverride]);
        if (overrideCalls.length === 1) {
          return await firstSaveGate.promise;
        }
        const updated = {
          ...trackState.get(trackId)!,
          volume_override: volumeOverride,
        };
        trackState.set(trackId, updated);
        return updated;
      },
    );

    setSlider('#track-volume-slider', '0.7');
    setSlider('#track-volume-slider', '0.6');
    setSlider('#track-volume-slider', '0.5');
    setSlider('#track-volume-slider', '0.4');
    setSlider('#track-volume-slider', '0.3');

    firstSaveGate.resolve({ ...t1, volume_override: 0.7 });

    await vi.waitFor(() => {
      expect(overrideCalls).toEqual([
        ['t1', 0.7],
        ['t1', 0.3],
      ]);
      expect(trackSliderText()).toBe('30%');
    });
  });

  it('when startup settings finish loading after a track with a volume override is already active, preserves the track override while applying the saved cue default', async () => {
    const settingsGate = deferred<Record<string, string>>();
    mountLibrary(
      [makeSong('s1', 'Waltz', 't1')],
      [{ ...makeTrack('t1', 's1', 'Master'), volume_override: 0.4 }],
      settingsGate.promise,
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.4 }),
      );
    });
    apiMocks.setMixer.mockClear();

    settingsGate.resolve({
      'practice.defaultTrackVolume': '0.7',
      'practice.defaultCueVolume': '0.35',
    });

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.4, cue_volume: 0.35 }),
      );
    });
    expect(apiMocks.setMixer).not.toHaveBeenCalledWith(
      expect.objectContaining({ track_volume: 0.7 }),
    );
  });

  it('when startup settings finish loading after a track without an override is already active, applies the saved default track volume', async () => {
    const settingsGate = deferred<Record<string, string>>();
    mountLibrary(
      [makeSong('s1', 'Waltz', 't1')],
      [makeTrack('t1', 's1', 'Master')],
      settingsGate.promise,
    );

    await vi.waitFor(() => {
      expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
        't1',
        expect.any(Number),
      );
    });

    settingsGate.resolve({
      'practice.defaultTrackVolume': '0.7',
      'practice.defaultCueVolume': '0.35',
    });

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.7, cue_volume: 0.35 }),
      );
    });
  });

  it('when Reset to defaults is clicked in the popover header, clears the active track override and restores both Track and Cue volumes without altering mute state', async () => {
    mountLibrary(
      [makeSong('s1', 'Ballade', 't1')],
      [{ ...makeTrack('t1', 's1', 'Studio'), volume_override: 0.35 }],
      {
        'practice.defaultTrackVolume': '0.85',
        'practice.defaultCueVolume': '0.55',
      },
    );

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.35, cue_volume: 0.55 }),
      );
    });

    await openVolumePopover();
    setSlider('#metronome-volume-slider', '0.2');
    target
      .querySelector<HTMLButtonElement>('button[aria-label="Mute track"]')!
      .click();

    await vi.waitFor(() => {
      expect(apiMocks.setMixer).toHaveBeenCalledWith(
        expect.objectContaining({ cue_volume: 0.2, track_muted: true }),
      );
    });
    apiMocks.setMixer.mockClear();

    const resetAllBtn = target.querySelector<HTMLButtonElement>(
      '.reset-defaults-btn',
    )!;
    resetAllBtn.click();

    await vi.waitFor(() => {
      expect(apiMocks.setTrackVolumeOverride).toHaveBeenCalledWith('t1', null);
      expect(apiMocks.setMixer).toHaveBeenCalledWith({
        track_volume: 0.85,
        cue_volume: 0.55,
        track_muted: true,
        cue_muted: false,
      });
      expect(target.querySelector('.track-override-badge')).toBeNull();
      expect(resetAllBtn.disabled).toBe(true);
    });
  });
});
