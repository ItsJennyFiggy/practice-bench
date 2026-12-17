import type {
  AudioOutputDeviceInfo,
  AudioStreamInfo,
  Checkpoint,
  ClickSound,
  MixerSettings,
  Song,
  Track,
  WaveformOverview,
} from './api';

export type PreviewMode = 'workstation' | 'empty' | 'offline' | 'popover';

export interface PreviewFixture {
  mode: PreviewMode;
  songs: Song[];
  tracksBySongId: Record<string, Track[]>;
  activeSongId: string | null;
  activeTrackId: string | null;
  checkpoints: Checkpoint[];
  activeCheckpointId: string | null;
  waveform: WaveformOverview | null;
  positionMs: number;
  durationMs: number;
  isPlaying: boolean;
  offlineTrackIds: string[];
  initialVolumeOpen: boolean;
  mixer: MixerSettings;
  clickSound: ClickSound;
  outputDevices: AudioOutputDeviceInfo[];
  preferredDevice: string | null;
  activeOutput: AudioStreamInfo | null;
}

export function resolvePreviewMode(search: string): PreviewMode | null {
  const params = new URLSearchParams(search);
  const raw = params.get('preview');
  if (
    raw === 'workstation' ||
    raw === 'empty' ||
    raw === 'offline' ||
    raw === 'popover'
  ) {
    return raw;
  }
  return null;
}

function buildWaveform(durationMs: number): WaveformOverview {
  const count = 480;
  const peaks: number[] = [];
  const rms: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / count;
    const phrase =
      0.45 +
      0.32 * Math.sin(t * Math.PI * 6.5) +
      0.18 * Math.cos(t * Math.PI * 19.3);
    const transient = Math.abs(Math.sin(i * 0.73) * Math.cos(i * 0.31));
    const peak = Math.min(
      0.95,
      Math.max(0.14, phrase * 0.65 + transient * 0.4),
    );
    const rmsVal = peak * (0.5 + 0.16 * Math.sin(i * 1.17));
    peaks.push(Number(peak.toFixed(4)));
    rms.push(Number(rmsVal.toFixed(4)));
  }
  return {
    duration_ms: durationMs,
    sample_rate: 48_000,
    channels: 2,
    peaks,
    rms,
  };
}

export function createPreviewFixture(mode: PreviewMode): PreviewFixture {
  const outputDevices: AudioOutputDeviceInfo[] = [
    { name: 'Roland FP-60X (USB)', is_default: true },
    { name: 'MacBook Pro Speakers', is_default: false },
  ];
  const activeOutput: AudioStreamInfo = {
    device_name: 'Roland FP-60X (USB)',
    sample_rate: 48_000,
    channels: 2,
  };

  if (mode === 'empty') {
    return {
      mode,
      songs: [],
      tracksBySongId: {},
      activeSongId: null,
      activeTrackId: null,
      checkpoints: [],
      activeCheckpointId: null,
      waveform: null,
      positionMs: 0,
      durationMs: 0,
      isPlaying: false,
      offlineTrackIds: [],
      initialVolumeOpen: false,
      mixer: {
        track_volume: 0.82,
        cue_volume: 0.65,
        track_muted: false,
        cue_muted: false,
      },
      clickSound: 'Woodblock',
      outputDevices,
      preferredDevice: 'Roland FP-60X (USB)',
      activeOutput,
    };
  }

  const songs: Song[] = [
    {
      id: 's1',
      title: 'Alicia',
      active_track_id: 't2',
      created_at: 100,
      updated_at: 500,
    },
    {
      id: 's2',
      title: 'Clair de Lune',
      active_track_id: 't3',
      created_at: 100,
      updated_at: 400,
    },
    {
      id: 's3',
      title: 'Autumn Leaves',
      active_track_id: 't5',
      created_at: 100,
      updated_at: 300,
    },
    {
      id: 's4',
      title: 'River Flows in You',
      active_track_id: 't8',
      created_at: 100,
      updated_at: 200,
    },
    {
      id: 's5',
      title: 'Nuvole Bianche',
      active_track_id: 't9',
      created_at: 100,
      updated_at: 150,
    },
  ];

  const tracksBySongId: Record<string, Track[]> = {
    s1: [
      {
        id: 't1',
        song_id: 's1',
        label: 'Original Master',
        file_path: '/Volumes/music/Piano/Alicia_Original_Master.mp3',
        file_size: 4_200_000,
        fingerprint: 'fp-t1',
        default_bpm: 112,
        sort_order: 0,
        created_at: 100,
        updated_at: 100,
      },
      {
        id: 't2',
        song_id: 's1',
        label: 'Piano Transcription',
        file_path: '/Volumes/music/Piano/Alicia_Piano_Transcription.flac',
        file_size: 18_400_000,
        fingerprint: 'fp-t2',
        default_bpm: 112,
        sort_order: 1,
        created_at: 100,
        updated_at: 200,
      },
    ],
    s2: [
      {
        id: 't3',
        song_id: 's2',
        label: 'Urtext Performance',
        file_path: '/Volumes/music/Debussy/Clair_Urtext.flac',
        file_size: 14_000_000,
        fingerprint: 'fp-t3',
        default_bpm: 68,
        sort_order: 0,
        created_at: 100,
        updated_at: 100,
      },
      {
        id: 't4',
        song_id: 's2',
        label: 'Orchestral Reference',
        file_path: '/Volumes/music/Debussy/Clair_Orchestra.mp3',
        file_size: 6_100_000,
        fingerprint: 'fp-t4',
        default_bpm: 68,
        sort_order: 1,
        created_at: 100,
        updated_at: 150,
      },
    ],
    s3: [
      {
        id: 't5',
        song_id: 's3',
        label: 'Quartet Backing',
        file_path: '/Volumes/music/Jazz/Autumn_Leaves_Quartet.wav',
        file_size: 32_000_000,
        fingerprint: 'fp-t5',
        default_bpm: 132,
        sort_order: 0,
        created_at: 100,
        updated_at: 100,
      },
      {
        id: 't6',
        song_id: 's3',
        label: 'Bass + Drums Only',
        file_path: '/Volumes/music/Jazz/Autumn_Leaves_Rhythm.wav',
        file_size: 29_000_000,
        fingerprint: 'fp-t6',
        default_bpm: 132,
        sort_order: 1,
        created_at: 100,
        updated_at: 120,
      },
      {
        id: 't7',
        song_id: 's3',
        label: 'Piano Solo Take',
        file_path: '/Volumes/music/Jazz/Autumn_Leaves_Piano.flac',
        file_size: 19_000_000,
        fingerprint: 'fp-t7',
        default_bpm: 132,
        sort_order: 2,
        created_at: 100,
        updated_at: 140,
      },
    ],
    s4: [
      {
        id: 't8',
        song_id: 's4',
        label: 'Studio Original',
        file_path: '/Volumes/music/Yiruma/River_Flows.flac',
        file_size: 12_800_000,
        fingerprint: 'fp-t8',
        default_bpm: 74,
        sort_order: 0,
        created_at: 100,
        updated_at: 100,
      },
    ],
    s5: [
      {
        id: 't9',
        song_id: 's5',
        label: 'Live Hall',
        file_path: '/Volumes/music/Einaudi/Nuvole_Bianche.mp3',
        file_size: 8_500_000,
        fingerprint: 'fp-t9',
        default_bpm: 64,
        sort_order: 0,
        created_at: 100,
        updated_at: 100,
      },
    ],
  };

  const checkpoints: Checkpoint[] = [
    {
      id: 'cp1',
      track_id: 't2',
      name: 'Intro',
      timestamp_ms: 0,
      bpm_override: null,
      count_in_beats: 0,
      cue_during_playback: false,
      sort_order: 0,
    },
    {
      id: 'cp2',
      track_id: 't2',
      name: 'Theme A',
      timestamp_ms: 34_200,
      bpm_override: 112,
      count_in_beats: 4,
      cue_during_playback: true,
      sort_order: 1,
    },
    {
      id: 'cp3',
      track_id: 't2',
      name: 'Bridge',
      timestamp_ms: 108_500,
      bpm_override: 108,
      count_in_beats: 4,
      cue_during_playback: false,
      sort_order: 2,
    },
    {
      id: 'cp4',
      track_id: 't2',
      name: 'Outro',
      timestamp_ms: 176_000,
      bpm_override: null,
      count_in_beats: 0,
      cue_during_playback: false,
      sort_order: 3,
    },
  ];

  const durationMs = 200_000;
  return {
    mode,
    songs,
    tracksBySongId,
    activeSongId: 's1',
    activeTrackId: 't2',
    checkpoints,
    activeCheckpointId: 'cp2',
    waveform: buildWaveform(durationMs),
    positionMs: 44_600,
    durationMs,
    isPlaying: mode === 'popover',
    offlineTrackIds: mode === 'offline' ? ['t2', 't3'] : [],
    initialVolumeOpen: mode === 'popover',
    mixer: {
      track_volume: 0.82,
      cue_volume: 0.65,
      track_muted: false,
      cue_muted: false,
    },
    clickSound: 'Woodblock',
    outputDevices,
    preferredDevice: 'Roland FP-60X (USB)',
    activeOutput,
  };
}
