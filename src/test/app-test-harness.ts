import { vi } from 'vitest';
import type {
  Checkpoint,
  LoopBounds,
  LoopSettings,
  LoopStateSnapshot,
  PracticeAction,
  Song,
  SpeedRampConfig,
  SpeedRampSnapshot,
  Track,
  TransportSnapshot,
} from '../lib/api';
import {
  autoSnapLoopBounds,
  buildSpeedRampSnapshot,
  DEFAULT_SPEED_RAMP_CONFIG,
} from '../lib/loop-contract';

export function makeDefaultLoopState(): LoopStateSnapshot {
  return {
    bounds: null,
    enabled: false,
    settings: {
      repeat_mode: 'seamless',
      gap_ms: 1500,
      count_in_beats: 4,
    },
  };
}

export function makeDefaultSpeedRamp(): SpeedRampSnapshot {
  return {
    enabled: false,
    config: {
      start_ratio: 0.7,
      target_ratio: 1.0,
      step_ratio: 0.05,
      repeats_per_step: 2,
      bump_mode: 'count_in',
      completion_mode: 'hold_tempo',
    },
    current_pass: 0,
    total_passes: 14,
    current_step_index: 0,
    total_steps: 7,
    repeats_completed_in_step: 0,
    active_tempo_ratio: 0.7,
    next_tempo_ratio: 0.75,
    completed: false,
  };
}

export function makeTransportSnapshot(
  overrides: Partial<TransportSnapshot> = {},
): TransportSnapshot {
  return {
    track_id: null,
    is_playing: false,
    position_ms: 0,
    duration_ms: 0,
    active_count_in: [],
    tempo_ratio: 1,
    pitch_semitones: 0,
    fine_tune_cents: 0,
    loop_state: makeDefaultLoopState(),
    speed_ramp: makeDefaultSpeedRamp(),
    ...overrides,
  };
}

export function createAppApiMocks() {
  return {
    listSongs: vi.fn<() => Promise<Song[]>>(),
    listTracks: vi.fn<(songId: string) => Promise<Track[]>>(),
    listCheckpoints: vi.fn<(trackId: string) => Promise<Checkpoint[]>>(),
    listOfflineTracks: vi.fn<() => Promise<Track[]>>(),
    importTrackAsSong: vi.fn(),
    renameTrack: vi.fn(),
    setTrackVolumeOverride: vi.fn(),
    updateTrackDsp: vi.fn(),
    updateTrackLoop: vi.fn(),
    updateTrackSpeedRamp: vi.fn(),
    deleteTrack: vi.fn(),
    moveTrack: vi.fn(),
    setActiveTrack: vi.fn(),
    setTrackDefaultBpm: vi.fn(),
    pickAudioFiles: vi.fn(),
    pickJsonSavePath: vi.fn(),
    pickJsonOpenPath: vi.fn(),
    exportLibraryToFile: vi.fn(),
    importLibraryFromFile: vi.fn(),
    relinkTrack: vi.fn(),
    discoverSiblingRelinks: vi.fn(),
    revealInFinder: vi.fn(),
    getSetting: vi.fn(),
    listSettings: vi.fn(),
    setSetting: vi.fn(),
    deleteSetting: vi.fn(),
    listAudioOutputDevices: vi.fn(),
    selectAudioOutputDevice: vi.fn(),
    onAudioOutputChanged: vi.fn(),
    setMixer: vi.fn(),
    setClickSound: vi.fn(),
    setPlaybackDsp: vi.fn(),
    setLoopBounds: vi.fn(),
    clearLoopBounds: vi.fn(),
    setLoopConfig: vi.fn(),
    setSpeedRamp: vi.fn(),
    loadTrackAudio: vi.fn(),
    unloadTrackAudio: vi.fn(),
    addCheckpoint: vi.fn(),
    updateCheckpoint: vi.fn(),
    jumpToCheckpoint: vi.fn(),
    syncActiveTrackMarkers: vi.fn(),
    setPlaying: vi.fn(),
    restartCheckpoint: vi.fn(),
    previousCheckpoint: vi.fn(),
    nextCheckpoint: vi.fn(),
    getTransportSnapshot: vi.fn(),
    listMidiPorts: vi.fn(),
    getMidiStatus: vi.fn(),
    selectMidiPort: vi.fn(),
    reconcileMidiPorts: vi.fn(),
    disconnectMidiPort: vi.fn(),
    setMidiChordWindow: vi.fn(),
    listenMidiInput: vi.fn(),
    onMidiTopologyChanged: vi.fn(),
    pollExpiredMidiActions: vi.fn(),
    clearPendingMidiNotes: vi.fn(),
    listMidiBindings: vi.fn(),
    syncMidiBindings: vi.fn(),
    deleteGlobalMidiBinding: vi.fn(),
    upsertSongMidiOverride: vi.fn(),
    resetSongMidiOverride: vi.fn(),
    upsertGlobalMidiBinding: vi.fn(),
  } satisfies Partial<
    Record<keyof typeof import('../lib/api'), ReturnType<typeof vi.fn>>
  >;
}

export type AppApiMocks = ReturnType<typeof createAppApiMocks>;

export function makeSong(
  id: string,
  title: string,
  activeTrackId: string,
): Song {
  return {
    id,
    title,
    active_track_id: activeTrackId,
    created_at: 100,
    updated_at: 100,
  };
}

export function makeTrack(id: string, songId: string, label: string): Track {
  return {
    id,
    song_id: songId,
    label,
    file_path: `/music/${id}.flac`,
    file_size: 2048,
    fingerprint: `fp-${id}-0123456789abcdef`,
    default_bpm: 112,
    volume_override: null,
    tempo_ratio: null,
    pitch_semitones: null,
    fine_tune_cents: null,
    loop_start_ms: null,
    loop_end_ms: null,
    loop_repeat_mode: null,
    loop_gap_ms: null,
    loop_count_in_beats: null,
    ramp_start_ratio: null,
    ramp_target_ratio: null,
    ramp_step_ratio: null,
    ramp_repeats_per_step: null,
    ramp_bump_mode: null,
    ramp_completion_mode: null,
    sort_order: 0,
    created_at: 100,
    updated_at: 100,
  };
}

export function makeCheckpoint(
  id: string,
  trackId: string,
  timestampMs = 15_000,
): Checkpoint {
  return {
    id,
    track_id: trackId,
    name: 'Theme A',
    timestamp_ms: timestampMs,
    bpm_override: null,
    count_in_beats: 4,
    cue_during_playback: false,
    sort_order: 0,
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Negative assertions after MIDI input must outlast the hazard window — the
// 80ms chord simultaneity window plus one 50ms chord-expiry poll tick —
// before claiming nothing was saved or dispatched. vi.waitFor is deliberately
// not used for these waits: it resolves on the first passing poll, which can
// happen before the hazard window has fully elapsed, letting a late side
// effect slip through undetected.
export function waitOutMidiHazardWindow(ms = 150): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function resetAppApiMocks(apiMocks: AppApiMocks) {
  let activeLoadedTrackId: string | null = null;
  let activeIsPlaying = false;
  let activePositionMs = 0;
  let activeDurationMs = 0;
  let activeTempoRatio = 1;
  let activeCheckpoints: Checkpoint[] = [];
  let activeLoopBounds: LoopBounds | null = null;
  let activeLoopEnabled = false;
  let activeLoopSettings: LoopSettings = {
    repeat_mode: 'seamless',
    gap_ms: 1500,
    count_in_beats: 4,
  };
  let activeSpeedRamp: SpeedRampSnapshot = buildSpeedRampSnapshot(
    { ...DEFAULT_SPEED_RAMP_CONFIG },
    { enabled: false },
  );

  function sessionSnapshot(
    extra: Partial<TransportSnapshot> = {},
  ): TransportSnapshot {
    return makeTransportSnapshot({
      track_id: activeLoadedTrackId,
      is_playing: activeIsPlaying,
      position_ms: activePositionMs,
      duration_ms: activeDurationMs,
      tempo_ratio: activeTempoRatio,
      loop_state: {
        bounds: activeLoopBounds,
        enabled: activeLoopEnabled,
        settings: activeLoopSettings,
      },
      speed_ramp: activeSpeedRamp,
      ...extra,
    });
  }

  function stubCheckpoints(checkpoints: Checkpoint[]): void {
    activeCheckpoints = [...checkpoints];
    apiMocks.listCheckpoints.mockResolvedValue([...checkpoints]);
  }

  function stubLoadTrackAudio(
    impl: (
      trackId: string,
      peakCount: number,
    ) => Promise<
      Awaited<ReturnType<typeof import('../lib/api').loadTrackAudio>>
    >,
  ) {
    apiMocks.loadTrackAudio.mockImplementation(
      async (trackId: string, peakCount: number) => {
        const loaded = await impl(trackId, peakCount);
        activeLoadedTrackId = loaded.track_id;
        activeIsPlaying = loaded.snapshot.is_playing;
        activePositionMs = loaded.snapshot.position_ms;
        activeDurationMs = loaded.duration_ms;
        activeTempoRatio = loaded.snapshot.tempo_ratio;
        // The renderer clears loop bounds and the enabled flag on every
        // load; settings persist until hydration pushes the track's own.
        activeLoopBounds = loaded.snapshot.loop_state.bounds;
        activeLoopEnabled = loaded.snapshot.loop_state.enabled;
        activeLoopSettings = loaded.snapshot.loop_state.settings;
        activeSpeedRamp = loaded.snapshot.speed_ramp;
        return loaded;
      },
    );
  }

  for (const mockFn of Object.values(apiMocks)) {
    mockFn.mockReset();
  }

  apiMocks.listSongs.mockResolvedValue([]);
  apiMocks.listTracks.mockResolvedValue([]);
  apiMocks.listCheckpoints.mockResolvedValue([]);
  apiMocks.listOfflineTracks.mockResolvedValue([]);
  apiMocks.pickAudioFiles.mockResolvedValue([]);
  apiMocks.pickJsonSavePath.mockResolvedValue(null);
  apiMocks.pickJsonOpenPath.mockResolvedValue(null);
  apiMocks.exportLibraryToFile.mockResolvedValue(undefined);
  apiMocks.importLibraryFromFile.mockResolvedValue({
    songs_imported: 0,
    songs_skipped: 0,
  });
  apiMocks.discoverSiblingRelinks.mockResolvedValue([]);
  apiMocks.revealInFinder.mockResolvedValue(undefined);
  apiMocks.getSetting.mockResolvedValue(null);
  apiMocks.listSettings.mockResolvedValue({});
  apiMocks.setSetting.mockResolvedValue(undefined);
  apiMocks.deleteSetting.mockResolvedValue(undefined);
  apiMocks.listAudioOutputDevices.mockResolvedValue([]);
  apiMocks.selectAudioOutputDevice.mockResolvedValue({
    device_name: 'Default',
    sample_rate: 48_000,
    channels: 2,
  });
  apiMocks.onAudioOutputChanged.mockResolvedValue(() => {});
  apiMocks.setMixer.mockResolvedValue(undefined);
  apiMocks.setClickSound.mockResolvedValue(undefined);
  apiMocks.setPlaybackDsp.mockImplementation(async (params) => {
    activeTempoRatio = params.tempo_ratio;
    return sessionSnapshot({
      tempo_ratio: params.tempo_ratio,
      pitch_semitones: params.pitch_semitones,
      fine_tune_cents: params.fine_tune_cents,
    });
  });
  apiMocks.setLoopBounds.mockImplementation(
    async (startMs: number, endMs: number) => {
      activeLoopBounds = { start_ms: startMs, end_ms: endMs };
      return sessionSnapshot();
    },
  );
  apiMocks.clearLoopBounds.mockImplementation(async () => {
    activeLoopBounds = null;
    activeLoopEnabled = false;
    return sessionSnapshot();
  });
  apiMocks.setLoopConfig.mockImplementation(
    async (params: { enabled: boolean; settings?: LoopSettings | null }) => {
      if (params.enabled && activeLoopBounds === null) {
        throw new Error('loop bounds must be set before enabling loop');
      }
      activeLoopEnabled = params.enabled;
      if (params.settings) {
        activeLoopSettings = params.settings;
      }
      return sessionSnapshot();
    },
  );
  apiMocks.setSpeedRamp.mockImplementation(
    async (params: { enabled: boolean; config?: SpeedRampConfig | null }) => {
      if (!params.enabled) {
        const nextConfig = params.config ?? activeSpeedRamp.config;
        activeSpeedRamp = buildSpeedRampSnapshot(nextConfig, {
          enabled: false,
        });
        return sessionSnapshot();
      }
      const nextConfig = params.config ?? activeSpeedRamp.config;
      if (activeLoopBounds === null) {
        const snapped = autoSnapLoopBounds(
          activePositionMs,
          activeDurationMs,
          activeCheckpoints,
        );
        if (snapped === null) {
          throw {
            code: 'invalid_input',
            message: 'track is too short for a loop region',
          };
        }
        activeLoopBounds = snapped;
      }
      activeTempoRatio = nextConfig.start_ratio;
      activeLoopEnabled = true;
      activeSpeedRamp = buildSpeedRampSnapshot(nextConfig, {
        enabled: true,
      });
      if (activePositionMs >= activeLoopBounds.end_ms) {
        activePositionMs = activeLoopBounds.start_ms;
      }
      return sessionSnapshot();
    },
  );
  apiMocks.setTrackVolumeOverride.mockRejectedValue(
    new Error('setTrackVolumeOverride mock not configured'),
  );
  apiMocks.updateTrackDsp.mockRejectedValue(
    new Error('updateTrackDsp mock not configured'),
  );
  apiMocks.updateTrackLoop.mockRejectedValue(
    new Error('updateTrackLoop mock not configured'),
  );
  apiMocks.updateTrackSpeedRamp.mockRejectedValue(
    new Error('updateTrackSpeedRamp mock not configured'),
  );
  apiMocks.listMidiPorts.mockResolvedValue([]);
  apiMocks.getMidiStatus.mockResolvedValue({
    status: 'Disconnected',
    preferred_port: null,
    monitor_entries: [],
  });
  apiMocks.selectMidiPort.mockResolvedValue('Disconnected');
  apiMocks.reconcileMidiPorts.mockResolvedValue('Disconnected');
  apiMocks.disconnectMidiPort.mockResolvedValue('Disconnected');
  apiMocks.setMidiChordWindow.mockResolvedValue(undefined);
  apiMocks.listenMidiInput.mockResolvedValue(() => {});
  apiMocks.onMidiTopologyChanged.mockResolvedValue(() => {});
  apiMocks.pollExpiredMidiActions.mockResolvedValue([]);
  apiMocks.clearPendingMidiNotes.mockResolvedValue(undefined);
  apiMocks.listMidiBindings.mockResolvedValue([]);
  apiMocks.syncMidiBindings.mockResolvedValue(undefined);
  apiMocks.deleteGlobalMidiBinding.mockResolvedValue(undefined);
  apiMocks.upsertSongMidiOverride.mockImplementation(
    async (params: {
      songId: string;
      action: PracticeAction;
      triggerSpec?: string | null;
      disabled: boolean;
    }) => ({
      id: 'ov-1',
      song_id: params.songId,
      action: params.action,
      trigger_spec: params.triggerSpec ?? null,
      disabled: params.disabled,
    }),
  );
  apiMocks.resetSongMidiOverride.mockResolvedValue(undefined);
  apiMocks.upsertGlobalMidiBinding.mockImplementation(
    async (action: PracticeAction, triggerSpec: string) => ({
      id: 'g-1',
      song_id: null,
      action,
      trigger_spec: triggerSpec,
      disabled: false,
    }),
  );
  apiMocks.unloadTrackAudio.mockImplementation(async () => {
    activeLoadedTrackId = null;
    activeIsPlaying = false;
    activePositionMs = 0;
    activeDurationMs = 0;
    activeTempoRatio = 1;
    activeCheckpoints = [];
    activeLoopBounds = null;
    activeLoopEnabled = false;
    activeSpeedRamp = buildSpeedRampSnapshot(activeSpeedRamp.config, {
      enabled: false,
    });
    return makeTransportSnapshot();
  });
  apiMocks.setPlaying.mockImplementation(async (playing: boolean) => {
    activeIsPlaying = playing;
    return sessionSnapshot();
  });
  apiMocks.getTransportSnapshot.mockImplementation(async () =>
    sessionSnapshot(),
  );
  apiMocks.addCheckpoint.mockImplementation(async (input) =>
    makeCheckpoint(
      'cp-new',
      input?.trackId ?? activeLoadedTrackId ?? 't1',
      input?.timestampMs ?? 0,
    ),
  );
  apiMocks.syncActiveTrackMarkers.mockImplementation(async (trackId?: string) =>
    sessionSnapshot({
      track_id: trackId ?? activeLoadedTrackId,
    }),
  );
  apiMocks.setTrackDefaultBpm.mockImplementation(
    async (trackId: string, defaultBpm: number | null) => ({
      ...makeTrack(trackId, 's1', 'Track'),
      default_bpm: defaultBpm,
    }),
  );
  apiMocks.updateCheckpoint.mockImplementation(async (input) => {
    const existing = activeCheckpoints.find((cp) => cp.id === input?.id);
    if (existing) {
      return {
        ...existing,
        name: input?.name ?? existing.name,
        timestamp_ms: input?.timestampMs ?? existing.timestamp_ms,
        bpm_override:
          input?.bpmOverride !== undefined
            ? input.bpmOverride
            : existing.bpm_override,
        count_in_beats: input?.countInBeats ?? existing.count_in_beats,
        cue_during_playback:
          input?.cueDuringPlayback ?? existing.cue_during_playback,
      };
    }
    return {
      ...makeCheckpoint(
        input?.id ?? 'cp-updated',
        activeLoadedTrackId ?? 't1',
        input?.timestampMs ?? 0,
      ),
      name: input?.name ?? 'Checkpoint',
      bpm_override: input?.bpmOverride ?? null,
      count_in_beats: input?.countInBeats ?? 0,
      cue_during_playback: input?.cueDuringPlayback ?? false,
    };
  });
  apiMocks.jumpToCheckpoint.mockImplementation(async (checkpointId: string) => {
    const match = activeCheckpoints.find((cp) => cp.id === checkpointId);
    if (match) {
      const bpm =
        match.bpm_override !== null &&
        Number.isFinite(match.bpm_override) &&
        match.bpm_override > 0
          ? match.bpm_override
          : null;
      if (match.count_in_beats > 0 && bpm !== null) {
        activePositionMs =
          match.timestamp_ms -
          Math.round(match.count_in_beats * (60_000 / bpm));
      } else {
        activePositionMs = match.timestamp_ms;
      }
    }
    return sessionSnapshot({
      track_id: activeLoadedTrackId ?? 't1',
    });
  });
  apiMocks.restartCheckpoint.mockImplementation(async () => {
    activePositionMs = 15_000;
    return sessionSnapshot({
      track_id: activeLoadedTrackId ?? 't1',
    });
  });
  apiMocks.previousCheckpoint.mockImplementation(async () => {
    activePositionMs = 5_000;
    return sessionSnapshot({
      track_id: activeLoadedTrackId ?? 't1',
    });
  });
  apiMocks.nextCheckpoint.mockImplementation(async () => {
    activePositionMs = 25_000;
    return sessionSnapshot({
      track_id: activeLoadedTrackId ?? 't1',
    });
  });
  apiMocks.setActiveTrack.mockImplementation(async (songId, trackId) =>
    makeSong(songId, 'Song', trackId),
  );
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
      duration_ms: 120_000,
    }),
  }));

  return { stubLoadTrackAudio, stubCheckpoints };
}
