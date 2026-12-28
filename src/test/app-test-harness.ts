import { vi } from 'vitest';
import type { Checkpoint, PracticeAction, Song, Track } from '../lib/api';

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
    deleteTrack: vi.fn(),
    moveTrack: vi.fn(),
    setActiveTrack: vi.fn(),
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
    loadTrackAudio: vi.fn(),
    unloadTrackAudio: vi.fn(),
    addCheckpoint: vi.fn(),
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
  apiMocks.setPlaybackDsp.mockImplementation(async (params) => ({
    track_id: activeLoadedTrackId,
    is_playing: activeIsPlaying,
    position_ms: 0,
    duration_ms: activeLoadedTrackId ? 120_000 : 0,
    active_count_in: [],
    tempo_ratio: params.tempo_ratio,
    pitch_semitones: params.pitch_semitones,
    fine_tune_cents: params.fine_tune_cents,
  }));
  apiMocks.setTrackVolumeOverride.mockRejectedValue(
    new Error('setTrackVolumeOverride mock not configured'),
  );
  apiMocks.updateTrackDsp.mockRejectedValue(
    new Error('updateTrackDsp mock not configured'),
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
    return {
      track_id: null,
      is_playing: false,
      position_ms: 0,
      duration_ms: 0,
      active_count_in: [],
      tempo_ratio: 1,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    };
  });
  apiMocks.setPlaying.mockImplementation(async (playing: boolean) => {
    activeIsPlaying = playing;
    return {
      track_id: activeLoadedTrackId,
      is_playing: activeIsPlaying,
      position_ms: 0,
      duration_ms: activeLoadedTrackId ? 120_000 : 0,
      active_count_in: [],
      tempo_ratio: 1,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    };
  });
  apiMocks.getTransportSnapshot.mockImplementation(async () => ({
    track_id: activeLoadedTrackId,
    is_playing: activeIsPlaying,
    position_ms: 0,
    duration_ms: activeLoadedTrackId ? 120_000 : 0,
    active_count_in: [],
    tempo_ratio: 1,
    pitch_semitones: 0,
    fine_tune_cents: 0,
  }));
  apiMocks.addCheckpoint.mockImplementation(async (input) =>
    makeCheckpoint(
      'cp-new',
      input?.trackId ?? activeLoadedTrackId ?? 't1',
      input?.timestampMs ?? 0,
    ),
  );
  apiMocks.syncActiveTrackMarkers.mockImplementation(
    async (trackId?: string) => ({
      track_id: trackId ?? activeLoadedTrackId,
      is_playing: false,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
      tempo_ratio: 1,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    }),
  );
  apiMocks.restartCheckpoint.mockImplementation(async () => ({
    track_id: activeLoadedTrackId ?? 't1',
    is_playing: false,
    position_ms: 15_000,
    duration_ms: 120_000,
    active_count_in: [],
    tempo_ratio: 1,
    pitch_semitones: 0,
    fine_tune_cents: 0,
  }));
  apiMocks.previousCheckpoint.mockImplementation(async () => ({
    track_id: activeLoadedTrackId ?? 't1',
    is_playing: false,
    position_ms: 5_000,
    duration_ms: 120_000,
    active_count_in: [],
    tempo_ratio: 1,
    pitch_semitones: 0,
    fine_tune_cents: 0,
  }));
  apiMocks.nextCheckpoint.mockImplementation(async () => ({
    track_id: activeLoadedTrackId ?? 't1',
    is_playing: false,
    position_ms: 25_000,
    duration_ms: 120_000,
    active_count_in: [],
    tempo_ratio: 1,
    pitch_semitones: 0,
    fine_tune_cents: 0,
  }));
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
    snapshot: {
      track_id: trackId,
      is_playing: false,
      position_ms: 0,
      duration_ms: 120_000,
      active_count_in: [],
      tempo_ratio: 1,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    },
  }));

  return { stubLoadTrackAudio };
}
