import { invoke } from '@tauri-apps/api/core';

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
  | 'NextCheckpoint'
  | 'MetronomeToggle';

export interface MidiBindingRecord {
  id: string;
  song_id: string | null;
  action: string;
  trigger_spec: string | null;
  disabled: boolean;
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

// Library commands (23)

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
): Promise<Song> {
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
