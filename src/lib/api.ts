import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';

export type { UnlistenFn };

// Keep synchronized with `shared/ipc-error-codes.json` and Rust `AppErrorCode`.
export const APP_ERROR_CODES = [
  'db',
  'io',
  'invalid_input',
  'not_found',
  'invalid_export',
  'last_track_guard',
  'fingerprint_mismatch',
  'audio_decode',
  'unsupported_track',
  'audio_output',
  'midi_init',
  'midi_connect',
  'midi_port_not_found',
  'internal',
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export interface AppError {
  code: AppErrorCode;
  message: string;
}

export interface Song {
  id: string;
  title: string;
  active_track_id: string | null;
  created_at: number;
  updated_at: number;
}

export interface Track {
  id: string;
  song_id: string;
  label: string;
  file_path: string;
  file_size: number;
  fingerprint: string;
  default_bpm: number | null;
  volume_override: number | null;
  tempo_ratio: number | null;
  pitch_semitones: number | null;
  fine_tune_cents: number | null;
  loop_start_ms: number | null;
  loop_end_ms: number | null;
  loop_repeat_mode: LoopRepeatMode | null;
  loop_gap_ms: number | null;
  loop_count_in_beats: number | null;
  ramp_start_ratio: number | null;
  ramp_target_ratio: number | null;
  ramp_step_ratio: number | null;
  ramp_repeats_per_step: number | null;
  ramp_bump_mode: LoopRepeatMode | null;
  ramp_completion_mode: RampCompletionMode | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface Checkpoint {
  id: string;
  track_id: string;
  name: string;
  timestamp_ms: number;
  bpm_override: number | null;
  count_in_beats: number;
  cue_during_playback: boolean;
  sort_order: number;
}

export interface SiblingRelinkCandidate {
  track_id: string;
  song_id: string;
  label: string;
  old_path: string;
  matched_path: string;
}

export interface LibraryImportSummary {
  songs_imported: number;
  songs_skipped: number;
}

export type PracticeAction =
  | 'PlayPause'
  | 'PreviousTrack'
  | 'NextTrack'
  | 'LoopToggle'
  | 'PrevCheckpoint'
  | 'RestartCheckpoint'
  | 'NextCheckpoint'
  | 'MetronomeToggle';

export interface MidiBindingRecord {
  id: string;
  song_id: string | null;
  action: string;
  trigger_spec: string | null;
  disabled: boolean;
}

export interface WaveformOverview {
  duration_ms: number;
  sample_rate: number;
  channels: number;
  peaks: number[];
  rms: number[];
}

export interface ScheduledClick {
  timestamp_ms: number;
  accent: boolean;
}

export interface PlaybackDspParams {
  tempo_ratio: number;
  pitch_semitones: number;
  fine_tune_cents: number;
}

export type LoopRepeatMode = 'seamless' | 'gap' | 'count_in';

export type RampCompletionMode =
  'hold_tempo' | 'stop_playback' | 'restart_cycle';

export interface LoopBounds {
  start_ms: number;
  end_ms: number;
}

export interface LoopSettings {
  repeat_mode: LoopRepeatMode;
  gap_ms: number;
  count_in_beats: number;
}

export interface LoopStateSnapshot {
  bounds: LoopBounds | null;
  enabled: boolean;
  settings: LoopSettings;
}

export interface SpeedRampConfig {
  start_ratio: number;
  target_ratio: number;
  step_ratio: number;
  repeats_per_step: number;
  bump_mode: LoopRepeatMode;
  completion_mode: RampCompletionMode;
}

export interface SpeedRampSnapshot {
  enabled: boolean;
  config: SpeedRampConfig;
  current_pass: number;
  total_passes: number;
  current_step_index: number;
  total_steps: number;
  repeats_completed_in_step: number;
  active_tempo_ratio: number;
  next_tempo_ratio: number | null;
  completed: boolean;
}

export interface TransportSnapshot {
  track_id: string | null;
  is_playing: boolean;
  position_ms: number;
  duration_ms: number;
  active_count_in: ScheduledClick[];
  tempo_ratio: number;
  pitch_semitones: number;
  fine_tune_cents: number;
  loop_state: LoopStateSnapshot;
  speed_ramp: SpeedRampSnapshot;
}

export interface LoadedTrackAudio {
  track_id: string;
  duration_ms: number;
  waveform: WaveformOverview;
  snapshot: TransportSnapshot;
}

export interface MixerSettings {
  track_volume: number;
  cue_volume: number;
  track_muted: boolean;
  cue_muted: boolean;
}

export type ClickSound = 'Woodblock' | 'Soft' | 'Digital';

export interface AudioOutputDeviceInfo {
  name: string;
  is_default: boolean;
}

export interface AudioStreamInfo {
  device_name: string;
  sample_rate: number;
  channels: number;
}

export type MidiTrigger =
  | { Note: number }
  | { Chord: number[] }
  | { ControlChange: { controller: number; threshold: number } }
  | {
      PedalCombo: {
        controller: number;
        threshold: number;
        notes: number[];
      };
    };

export type MidiEvent =
  | { NoteOn: { channel: number; note: number; velocity: number } }
  | { NoteOff: { channel: number; note: number; velocity: number } }
  | { ControlChange: { channel: number; controller: number; value: number } };

export type MidiConnectionState =
  'Disconnected' | { Connected: { port_name: string } };

export interface MidiStatusSnapshot {
  status: MidiConnectionState;
  preferred_port: string | null;
  monitor_entries: string[];
}

export interface MidiIngestResult {
  event: MidiEvent | null;
  monitor_entry: string | null;
  triggered_actions: PracticeAction[];
}

const APP_ERROR_CODE_SET: ReadonlySet<string> = new Set(APP_ERROR_CODES);

/**
 * Runtime type guard for structured `AppError` payloads rejected across Tauri IPC.
 */
export function isAppError(value: unknown): value is AppError {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  if (!Object.hasOwn(value, 'code') || !Object.hasOwn(value, 'message')) {
    return false;
  }
  const candidate = value as { code?: unknown; message?: unknown };
  return (
    typeof candidate.code === 'string' &&
    APP_ERROR_CODE_SET.has(candidate.code) &&
    typeof candidate.message === 'string'
  );
}

/**
 * Normalizes any IPC rejection or thrown JS error into a structured `AppError`.
 */
export function toAppError(error: unknown): AppError {
  if (isAppError(error)) {
    return error;
  }
  if (error instanceof Error) {
    return {
      code: 'internal',
      message:
        error.message.trim().length > 0 ? error.message : 'Unexpected error',
    };
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return { code: 'internal', message: error };
  }
  return { code: 'internal', message: 'Unexpected error' };
}

// Library commands (28)

export async function pickAudioFiles(
  options: { multiple?: boolean; title?: string } = {},
): Promise<string[]> {
  const selected = await open({
    multiple: options.multiple ?? true,
    title: options.title ?? 'Select audio file',
    filters: [
      {
        name: 'Audio files',
        extensions: ['flac', 'mp3', 'wav', 'ogg'],
      },
    ],
  });
  if (selected === null) {
    return [];
  }
  return Array.isArray(selected) ? selected : [selected];
}

/**
 * Save-dialog picker for JSON backup exports. Returns the chosen path, or
 * null when the dialog is dismissed (a clean no-op for the caller).
 */
export async function pickJsonSavePath(
  options: { title?: string; defaultPath?: string } = {},
): Promise<string | null> {
  return await save({
    title: options.title ?? 'Export library',
    defaultPath: options.defaultPath ?? 'practice-bench-library.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
}

/**
 * Open-dialog picker for JSON backup imports. Returns the chosen path, or
 * null when the dialog is dismissed (a clean no-op for the caller).
 */
export async function pickJsonOpenPath(
  options: { title?: string } = {},
): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    title: options.title ?? 'Import library',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export function listSongs(): Promise<Song[]> {
  return invoke('list_songs');
}

export function getSong(songId: string): Promise<Song> {
  return invoke('get_song', { songId });
}

export function getTrack(trackId: string): Promise<Track> {
  return invoke('get_track', { trackId });
}

export function listTracks(songId: string): Promise<Track[]> {
  return invoke('list_tracks', { songId });
}

export function importTrackAsSong(params: {
  path: string;
  title?: string | null;
  label?: string | null;
  defaultBpm?: number | null;
}): Promise<[Song, Track]> {
  return invoke('import_track_as_song', {
    path: params.path,
    title: params.title ?? null,
    label: params.label ?? null,
    defaultBpm: params.defaultBpm ?? null,
  });
}

export function addVersion(params: {
  songId: string;
  path: string;
  label?: string | null;
  defaultBpm?: number | null;
}): Promise<Track> {
  return invoke('add_version', {
    songId: params.songId,
    path: params.path,
    label: params.label ?? null,
    defaultBpm: params.defaultBpm ?? null,
  });
}

export function renameSong(songId: string, newTitle: string): Promise<Song> {
  return invoke('rename_song', { songId, newTitle });
}

export function renameTrack(trackId: string, newLabel: string): Promise<Track> {
  return invoke('rename_track', { trackId, newLabel });
}

export function setTrackDefaultBpm(
  trackId: string,
  defaultBpm: number | null,
): Promise<Track> {
  return invoke('set_track_default_bpm', { trackId, defaultBpm });
}

export function setTrackVolumeOverride(
  trackId: string,
  volumeOverride: number | null,
): Promise<Track> {
  return invoke('set_track_volume_override', { trackId, volumeOverride });
}

export function updateTrackDsp(params: {
  trackId: string;
  tempoRatio?: number | null;
  pitchSemitones?: number | null;
  fineTuneCents?: number | null;
}): Promise<Track> {
  return invoke('update_track_dsp', {
    trackId: params.trackId,
    tempoRatio: params.tempoRatio ?? null,
    pitchSemitones: params.pitchSemitones ?? null,
    fineTuneCents: params.fineTuneCents ?? null,
  });
}

export function updateTrackLoop(params: {
  trackId: string;
  startMs?: number | null;
  endMs?: number | null;
  settings?: LoopSettings | null;
}): Promise<Track> {
  return invoke('update_track_loop', {
    trackId: params.trackId,
    startMs: params.startMs ?? null,
    endMs: params.endMs ?? null,
    settings: params.settings ?? null,
  });
}

export function updateTrackSpeedRamp(
  trackId: string,
  config: SpeedRampConfig | null,
): Promise<Track> {
  return invoke('update_track_speed_ramp', { trackId, config });
}

export function setActiveTrack(songId: string, trackId: string): Promise<Song> {
  return invoke('set_active_track', { songId, trackId });
}

export function moveTrack(params: {
  trackId: string;
  targetSongId: string;
  confirmEmptySource?: boolean;
}): Promise<Track> {
  return invoke('move_track', {
    trackId: params.trackId,
    targetSongId: params.targetSongId,
    confirmEmptySource: params.confirmEmptySource ?? false,
  });
}

export function deleteTrack(
  trackId: string,
  confirmEmptySong = false,
): Promise<Song | null> {
  return invoke('delete_track', { trackId, confirmEmptySong });
}

export function deleteSong(songId: string): Promise<void> {
  return invoke('delete_song', { songId });
}

export function listCheckpoints(trackId: string): Promise<Checkpoint[]> {
  return invoke('list_checkpoints', { trackId });
}

export function addCheckpoint(params: {
  trackId: string;
  name: string;
  timestampMs: number;
  bpmOverride?: number | null;
  countInBeats: number;
  cueDuringPlayback: boolean;
}): Promise<Checkpoint> {
  return invoke('add_checkpoint', {
    trackId: params.trackId,
    name: params.name,
    timestampMs: params.timestampMs,
    bpmOverride: params.bpmOverride ?? null,
    countInBeats: params.countInBeats,
    cueDuringPlayback: params.cueDuringPlayback,
  });
}

export function updateCheckpoint(params: {
  checkpointId: string;
  name: string;
  timestampMs: number;
  bpmOverride?: number | null;
  countInBeats: number;
  cueDuringPlayback: boolean;
}): Promise<Checkpoint> {
  return invoke('update_checkpoint', {
    checkpointId: params.checkpointId,
    name: params.name,
    timestampMs: params.timestampMs,
    bpmOverride: params.bpmOverride ?? null,
    countInBeats: params.countInBeats,
    cueDuringPlayback: params.cueDuringPlayback,
  });
}

export function deleteCheckpoint(checkpointId: string): Promise<void> {
  return invoke('delete_checkpoint', { checkpointId });
}

export function isTrackOnline(trackId: string): Promise<boolean> {
  return invoke('is_track_online', { trackId });
}

export function listOfflineTracks(): Promise<Track[]> {
  return invoke('list_offline_tracks');
}

export function relinkTrack(params: {
  trackId: string;
  newPath: string;
  allowFingerprintMismatch?: boolean;
}): Promise<Track> {
  return invoke('relink_track', {
    trackId: params.trackId,
    newPath: params.newPath,
    allowFingerprintMismatch: params.allowFingerprintMismatch ?? false,
  });
}

export function discoverSiblingRelinks(
  folder: string,
  excludeTrackId?: string | null,
): Promise<SiblingRelinkCandidate[]> {
  return invoke('discover_sibling_relinks', {
    folder,
    excludeTrackId: excludeTrackId ?? null,
  });
}

export function exportLibraryToFile(path: string): Promise<void> {
  return invoke('export_library_to_file', { path });
}

export function importLibraryFromFile(
  path: string,
): Promise<LibraryImportSummary> {
  return invoke('import_library_from_file', { path });
}

export function revealInFinder(path: string): Promise<void> {
  return invoke('reveal_in_finder', { path });
}

// Preferences commands (9)

export function listMidiBindings(
  songId?: string | null,
): Promise<MidiBindingRecord[]> {
  return invoke('list_midi_bindings', { songId: songId ?? null });
}

export function upsertGlobalMidiBinding(
  action: PracticeAction,
  triggerSpec: string,
): Promise<MidiBindingRecord> {
  return invoke('upsert_global_midi_binding', { action, triggerSpec });
}

export function deleteGlobalMidiBinding(action: PracticeAction): Promise<void> {
  return invoke('delete_global_midi_binding', { action });
}

export function upsertSongMidiOverride(params: {
  songId: string;
  action: PracticeAction;
  triggerSpec?: string | null;
  disabled: boolean;
}): Promise<MidiBindingRecord> {
  return invoke('upsert_song_midi_override', {
    songId: params.songId,
    action: params.action,
    triggerSpec: params.triggerSpec ?? null,
    disabled: params.disabled,
  });
}

export function resetSongMidiOverride(
  songId: string,
  action: PracticeAction,
): Promise<void> {
  return invoke('reset_song_midi_override', { songId, action });
}

export function getSetting(key: string): Promise<string | null> {
  return invoke('get_setting', { key });
}

export function setSetting(key: string, value: string): Promise<void> {
  return invoke('set_setting', { key, value });
}

export function deleteSetting(key: string): Promise<void> {
  return invoke('delete_setting', { key });
}

export function listSettings(): Promise<Record<string, string>> {
  return invoke('list_settings');
}

// Audio commands (19)

export function loadTrackAudio(
  trackId: string,
  waveformBuckets: number,
): Promise<LoadedTrackAudio> {
  return invoke('load_track_audio', { trackId, waveformBuckets });
}

export function unloadTrackAudio(): Promise<TransportSnapshot> {
  return invoke('unload_track_audio');
}

export function syncActiveTrackMarkers(
  trackId: string,
): Promise<TransportSnapshot> {
  return invoke('sync_active_track_markers', { trackId });
}

export function setPlaying(playing: boolean): Promise<TransportSnapshot> {
  return invoke('set_playing', { playing });
}

export function seekMs(positionMs: number): Promise<TransportSnapshot> {
  return invoke('seek_ms', { positionMs });
}

export function jumpToCheckpoint(
  checkpointId: string,
): Promise<TransportSnapshot> {
  return invoke('jump_to_checkpoint', { checkpointId });
}

export function restartCheckpoint(): Promise<TransportSnapshot> {
  return invoke('restart_checkpoint');
}

export function previousCheckpoint(): Promise<TransportSnapshot> {
  return invoke('previous_checkpoint');
}

export function nextCheckpoint(): Promise<TransportSnapshot> {
  return invoke('next_checkpoint');
}

export function getTransportSnapshot(): Promise<TransportSnapshot> {
  return invoke('get_transport_snapshot');
}

export function setMixer(mixer: MixerSettings): Promise<void> {
  return invoke('set_mixer', { mixer });
}

export function setClickSound(sound: ClickSound): Promise<void> {
  return invoke('set_click_sound', { sound });
}

export function setPlaybackDsp(
  params: PlaybackDspParams,
): Promise<TransportSnapshot> {
  return invoke('set_playback_dsp', { params });
}

export function setLoopBounds(
  startMs: number,
  endMs: number,
): Promise<TransportSnapshot> {
  return invoke('set_loop_bounds', { startMs, endMs });
}

export function clearLoopBounds(): Promise<TransportSnapshot> {
  return invoke('clear_loop_bounds');
}

export function setLoopConfig(params: {
  enabled: boolean;
  settings?: LoopSettings | null;
}): Promise<TransportSnapshot> {
  return invoke('set_loop_config', {
    enabled: params.enabled,
    settings: params.settings ?? null,
  });
}

export function setSpeedRamp(params: {
  enabled: boolean;
  config?: SpeedRampConfig | null;
}): Promise<TransportSnapshot> {
  return invoke('set_speed_ramp', {
    enabled: params.enabled,
    config: params.config ?? null,
  });
}

export function listAudioOutputDevices(): Promise<AudioOutputDeviceInfo[]> {
  return invoke('list_audio_output_devices');
}

export function selectAudioOutputDevice(
  deviceName?: string | null,
): Promise<AudioStreamInfo> {
  return invoke('select_audio_output_device', {
    deviceName: deviceName ?? null,
  });
}

export const AUDIO_OUTPUT_CHANGED_EVENT = 'audio://output-changed' as const;

export function onAudioOutputChanged(
  handler: (info: AudioStreamInfo | null) => void,
): Promise<UnlistenFn> {
  return listen<AudioStreamInfo | null>(AUDIO_OUTPUT_CHANGED_EVENT, (event) => {
    handler(event.payload);
  });
}

// MIDI commands (9) & live event stream

export function listMidiPorts(): Promise<string[]> {
  return invoke('list_midi_ports');
}

export function getMidiStatus(): Promise<MidiStatusSnapshot> {
  return invoke('get_midi_status');
}

export function selectMidiPort(
  portName?: string | null,
): Promise<MidiConnectionState> {
  return invoke('select_midi_port', { portName: portName ?? null });
}

export function reconcileMidiPorts(): Promise<MidiConnectionState> {
  return invoke('reconcile_midi_ports');
}

export function disconnectMidiPort(): Promise<MidiConnectionState> {
  return invoke('disconnect_midi_port');
}

export function syncMidiBindings(songId?: string | null): Promise<void> {
  return invoke('sync_midi_bindings', { songId: songId ?? null });
}

export function setMidiChordWindow(windowMs: number): Promise<void> {
  return invoke('set_midi_chord_window', { windowMs });
}

export function pollExpiredMidiActions(): Promise<PracticeAction[]> {
  return invoke('poll_expired_midi_actions');
}

export function clearPendingMidiNotes(): Promise<void> {
  return invoke('clear_pending_midi_notes');
}

export const MIDI_INPUT_EVENT = 'midi://input' as const;
export const MIDI_TOPOLOGY_CHANGED_EVENT = 'midi://topology-changed' as const;

export function listenMidiInput(
  handler: (payload: MidiIngestResult) => void,
): Promise<UnlistenFn> {
  return listen<MidiIngestResult>(MIDI_INPUT_EVENT, (event) => {
    handler(event.payload);
  });
}

export function onMidiTopologyChanged(
  handler: () => void,
): Promise<UnlistenFn> {
  return listen<void>(MIDI_TOPOLOGY_CHANGED_EVENT, () => {
    handler();
  });
}
