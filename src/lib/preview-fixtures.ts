import type {
  AudioOutputDeviceInfo,
  AudioStreamInfo,
  Checkpoint,
  ClickSound,
  LoopBounds,
  LoopSettings,
  MidiConnectionState,
  MixerSettings,
  MidiTrigger,
  PracticeAction,
  Song,
  SpeedRampConfig,
  SpeedRampSnapshot,
  Track,
  WaveformOverview,
} from './api';
import type { MidiLearnTarget, MidiMapScope } from './midi-learn';
import { formatMidiTrigger } from './midi-trigger';
import {
  buildSpeedRampSnapshot,
  DEFAULT_LOOP_SETTINGS,
  DEFAULT_SPEED_RAMP_SNAPSHOT,
} from './loop-contract';
import { DEFAULT_CHORD_WINDOW_MS } from './settings-contract';
import {
  PRACTICE_ACTIONS,
  type EffectiveMidiBinding,
} from './stores/midi-bindings.svelte';

export type PreviewMode =
  'workstation' | 'empty' | 'offline' | 'popover' | 'midi-map' | 'settings';

/**
 * Fixture state for the MIDI Map Mode screen: effective bindings, the armed
 * learn target, scope, and live-monitor hardware state, all rendered without
 * a backend.
 */
export interface PreviewMidiMapState {
  bindings: EffectiveMidiBinding[];
  armedTarget: MidiLearnTarget | null;
  scope: MidiMapScope;
  ports: string[];
  preferredPort: string | null;
  connectionState: MidiConnectionState;
  monitorEntries: string[];
}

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
  loopBounds: LoopBounds | null;
  loopEnabled: boolean;
  loopSettings: LoopSettings;
  speedRamp: SpeedRampSnapshot;
  offlineTrackIds: string[];
  initialVolumeOpen: boolean;
  initialSettingsOpen: boolean;
  mixer: MixerSettings;
  clickSound: ClickSound;
  outputDevices: AudioOutputDeviceInfo[];
  preferredDevice: string | null;
  activeOutput: AudioStreamInfo | null;
  midiMap: PreviewMidiMapState | null;
  /**
   * Normal-mode effective bindings for dispatch-feedback echo labels,
   * rendered without a backend. Only set for previews that model bound
   * hardware outside Map Mode; Map Mode previews carry their own bindings.
   */
  dispatchBindings?: EffectiveMidiBinding[];
  /** Settings-modal MIDI state, rendered without a backend. */
  midiPorts: string[];
  midiConnectionState: MidiConnectionState;
  midiPreferredPort: string | null;
  chordWindowMs: number;
  /** Persisted practice default volumes, rendered without a backend. */
  defaultTrackVolume: number;
  defaultCueVolume: number;
}

export function resolvePreviewMode(search: string): PreviewMode | null {
  const params = new URLSearchParams(search);
  const raw = params.get('preview');
  if (
    raw === 'workstation' ||
    raw === 'empty' ||
    raw === 'offline' ||
    raw === 'popover' ||
    raw === 'midi-map' ||
    raw === 'settings'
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

function unboundBinding(action: PracticeAction): EffectiveMidiBinding {
  return {
    action,
    origin: 'unbound',
    trigger: null,
    label: null,
    globalTrigger: null,
    globalLabel: null,
    songOverride: null,
  };
}

function globalBinding(
  action: PracticeAction,
  trigger: MidiTrigger,
): EffectiveMidiBinding {
  const label = formatMidiTrigger(trigger);
  return {
    action,
    origin: 'global',
    trigger,
    label,
    globalTrigger: trigger,
    globalLabel: label,
    songOverride: null,
  };
}

/**
 * Map Mode state with no bindings and no hardware, used when a preview enters
 * Map Mode from the empty-state Configure MIDI button.
 */
export function createEmptyPreviewMidiMapState(): PreviewMidiMapState {
  return {
    bindings: PRACTICE_ACTIONS.map(unboundBinding),
    armedTarget: null,
    scope: 'global',
    ports: [],
    preferredPort: null,
    connectionState: 'Disconnected',
    monitorEntries: [],
  };
}

/**
 * Map Mode state mirroring the midi-map-v2 design export: Play/Pause bound to
 * Sostenuto (CC66) and Next checkpoint bound to the A0 + B0 chord globally,
 * Previous checkpoint armed for a song-scoped rebind on "Alicia".
 */
function createMidiMapPreviewState(activeSongId: string): PreviewMidiMapState {
  return {
    bindings: PRACTICE_ACTIONS.map((action) => {
      if (action === 'PlayPause') {
        return globalBinding(action, {
          ControlChange: { controller: 66, threshold: 64 },
        });
      }
      if (action === 'NextCheckpoint') {
        return globalBinding(action, { Chord: [21, 23] });
      }
      return unboundBinding(action);
    }),
    armedTarget: {
      scope: 'song',
      songId: activeSongId,
      action: 'PrevCheckpoint',
    },
    scope: 'song',
    ports: ['Roland FP-60X (USB)'],
    preferredPort: 'Roland FP-60X (USB)',
    connectionState: { Connected: { port_name: 'Roland FP-60X (USB)' } },
    monitorEntries: ['Note A0 (Ch 1) vel 64', 'CC 66 (Ch 1) val 127'],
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
      loopBounds: null,
      loopEnabled: false,
      loopSettings: { ...DEFAULT_LOOP_SETTINGS },
      speedRamp: { ...DEFAULT_SPEED_RAMP_SNAPSHOT },
      offlineTrackIds: [],
      initialVolumeOpen: false,
      initialSettingsOpen: false,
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
      midiMap: null,
      midiPorts: [],
      midiConnectionState: 'Disconnected',
      midiPreferredPort: null,
      chordWindowMs: DEFAULT_CHORD_WINDOW_MS,
      defaultTrackVolume: 0.82,
      defaultCueVolume: 0.65,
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

  const EMPTY_LOOP_RAMP = {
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
  } as const;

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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
        volume_override: mode === 'popover' ? 0.68 : null,
        tempo_ratio: mode === 'workstation' ? 0.75 : null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
        // The workstation preview models an active A–B loop over Theme A so
        // the loop lane, overview span, and dock split-button are visible.
        ...(mode === 'workstation'
          ? {
              loop_start_ms: 34_200,
              loop_end_ms: 52_600,
              ramp_start_ratio: 0.7,
              ramp_target_ratio: 0.95,
              ramp_step_ratio: 0.05,
              ramp_repeats_per_step: 1,
              ramp_bump_mode: 'count_in' as const,
              ramp_completion_mode: 'hold_tempo' as const,
            }
          : {}),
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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
        volume_override: null,
        tempo_ratio: null,
        pitch_semitones: null,
        fine_tune_cents: null,
        ...EMPTY_LOOP_RAMP,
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
  const midiMap = mode === 'midi-map' ? createMidiMapPreviewState('s1') : null;
  // The workstation preview models a studio with the controller connected
  // and four bound transport triggers, so the normal-mode MIDI status block
  // and the Active MIDI Trigger dispatch feedback (DESIGN.md — Active MIDI Trigger) are
  // probe-able in a plain browser without a backend.
  const workstationMidi =
    mode === 'workstation'
      ? {
          midiPorts: ['Roland FP-60X (USB)'],
          midiConnectionState: {
            Connected: { port_name: 'Roland FP-60X (USB)' },
          } as MidiConnectionState,
          midiPreferredPort: 'Roland FP-60X (USB)',
          dispatchBindings: PRACTICE_ACTIONS.map((action) => {
            if (action === 'PlayPause') {
              return globalBinding(action, {
                ControlChange: { controller: 66, threshold: 64 },
              });
            }
            if (action === 'PrevCheckpoint') {
              return globalBinding(action, { Note: 21 });
            }
            if (action === 'RestartCheckpoint') {
              return globalBinding(action, {
                ControlChange: { controller: 64, threshold: 64 },
              });
            }
            if (action === 'NextCheckpoint') {
              return globalBinding(action, { Chord: [21, 23] });
            }
            return unboundBinding(action);
          }),
        }
      : {
          midiPorts: midiMap?.ports ?? [],
          midiConnectionState:
            midiMap?.connectionState ?? ('Disconnected' as MidiConnectionState),
          midiPreferredPort: midiMap?.preferredPort ?? null,
          dispatchBindings: undefined,
        };
  // The settings preview shows a connected controller with a second port
  // available; Map Mode mirrors its own drawer fixture; every other mode
  // starts disconnected with no ports.
  const settingsMidi =
    mode === 'settings'
      ? {
          midiPorts: ['Roland FP-60X (USB)', 'KeyLab 61'],
          midiConnectionState: {
            Connected: { port_name: 'Roland FP-60X (USB)' },
          } as MidiConnectionState,
          midiPreferredPort: 'Roland FP-60X (USB)',
        }
      : workstationMidi;
  const workstationRampConfig: SpeedRampConfig = {
    start_ratio: 0.7,
    target_ratio: 0.95,
    step_ratio: 0.05,
    repeats_per_step: 1,
    bump_mode: 'count_in',
    completion_mode: 'hold_tempo',
  };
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
    isPlaying: mode === 'popover' || mode === 'midi-map',
    loopBounds:
      mode === 'workstation' ? { start_ms: 34_200, end_ms: 52_600 } : null,
    loopEnabled: mode === 'workstation',
    loopSettings: { ...DEFAULT_LOOP_SETTINGS },
    speedRamp:
      mode === 'workstation'
        ? buildSpeedRampSnapshot(workstationRampConfig, {
            enabled: true,
            currentStepIndex: 1,
            repeatsCompletedInStep: 0,
            completed: false,
          })
        : { ...DEFAULT_SPEED_RAMP_SNAPSHOT },
    offlineTrackIds: mode === 'offline' ? ['t2', 't3'] : [],
    initialVolumeOpen: mode === 'popover',
    initialSettingsOpen: mode === 'settings',
    mixer: {
      track_volume: mode === 'popover' ? 0.68 : 0.82,
      cue_volume: 0.65,
      track_muted: false,
      cue_muted: false,
    },
    clickSound: 'Woodblock',
    outputDevices,
    preferredDevice: 'Roland FP-60X (USB)',
    activeOutput,
    midiMap,
    ...settingsMidi,
    chordWindowMs: DEFAULT_CHORD_WINDOW_MS,
    defaultTrackVolume: 0.82,
    defaultCueVolume: 0.65,
  };
}
