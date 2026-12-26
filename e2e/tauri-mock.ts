import type { Page } from '@playwright/test';
import type {
  AudioOutputDeviceInfo,
  Checkpoint,
  MidiBindingRecord,
  MidiConnectionState,
  MidiIngestResult,
  PracticeAction,
  Song,
  Track,
  TransportSnapshot,
} from '../src/lib/api';

export interface TauriMockSeed {
  songs?: Song[];
  tracks?: Track[];
  checkpoints?: Checkpoint[];
  offlineTrackIds?: string[];
  settings?: Record<string, string>;
  midiBindings?: MidiBindingRecord[];
  midiPorts?: string[];
  midiStatus?: MidiConnectionState;
  midiPreferredPort?: string | null;
  audioDevices?: AudioOutputDeviceInfo[];
  dialogOpenQueue?: Array<string | string[] | null>;
}

export interface PracticeBenchE2EHandle {
  queueOpenDialog: (result: string | string[] | null) => void;
  emitMidiInput: (payload: MidiIngestResult) => void;
  emitMidiTopologyChanged: () => void;
  getCallCount: (cmd: string) => number;
}

declare global {
  interface Window {
    __PB_E2E__?: PracticeBenchE2EHandle;
  }
}

const DEFAULT_AUDIO_DEVICES: AudioOutputDeviceInfo[] = [
  { name: 'System Output', is_default: true },
];

export async function installTauriMock(
  page: Page,
  seed: TauriMockSeed = {},
): Promise<void> {
  const initialSeed: Required<TauriMockSeed> = {
    songs: seed.songs ?? [],
    tracks: seed.tracks ?? [],
    checkpoints: seed.checkpoints ?? [],
    offlineTrackIds: seed.offlineTrackIds ?? [],
    settings: seed.settings ?? {},
    midiBindings: seed.midiBindings ?? [],
    midiPorts: seed.midiPorts ?? ['Studio Pedal'],
    midiStatus: seed.midiStatus ?? { Connected: { port_name: 'Studio Pedal' } },
    midiPreferredPort: seed.midiPreferredPort ?? null,
    audioDevices: seed.audioDevices ?? DEFAULT_AUDIO_DEVICES,
    dialogOpenQueue: seed.dialogOpenQueue ?? [],
  };

  await page.addInitScript((config: Required<TauriMockSeed>) => {
    const callbacks = new Map<
      number,
      { cb: (payload: unknown) => void; once: boolean }
    >();
    const eventListeners = new Map<
      string,
      Array<{ eventId: number; callbackId: number }>
    >();
    let nextCallbackId = 1;
    let nextEventId = 1;
    let nextEntityId = 1;

    const songs: Song[] = config.songs.map((song) => ({ ...song }));
    const tracks: Track[] = config.tracks.map((track) => ({ ...track }));
    const checkpoints: Checkpoint[] = config.checkpoints.map((cp) => ({
      ...cp,
    }));
    const offlineTrackIds = new Set<string>(config.offlineTrackIds);
    const settings: Record<string, string> = { ...config.settings };
    const midiBindings: MidiBindingRecord[] = config.midiBindings.map((b) => ({
      ...b,
    }));
    const midiPorts: string[] = [...config.midiPorts];
    let midiStatus: MidiConnectionState = config.midiStatus;
    let midiPreferredPort: string | null = config.midiPreferredPort;
    const midiMonitorEntries: string[] = [];
    const callCounts = new Map<string, number>();
    const audioDevices: AudioOutputDeviceInfo[] = config.audioDevices.map(
      (d) => ({ ...d }),
    );
    const dialogOpenQueue: Array<string | string[] | null> = [
      ...config.dialogOpenQueue,
    ];

    const TRACK_DURATION_MS = 180_000;
    let loadedTrackId: string | null = null;
    let isPlaying = false;
    let positionMs = 0;

    const makeId = (prefix: string): string => `${prefix}-${nextEntityId++}`;

    const basename = (filePath: string): string => {
      const parts = filePath.split(/[\\/]/);
      return parts[parts.length - 1] || filePath;
    };

    const stripExt = (fileName: string): string =>
      fileName.replace(/\.[^.]+$/, '') || fileName;

    const snapshot = (): TransportSnapshot => ({
      track_id: loadedTrackId,
      is_playing: isPlaying,
      position_ms: positionMs,
      duration_ms: loadedTrackId ? TRACK_DURATION_MS : 0,
      active_count_in: [],
    });

    const sortedTrackCheckpoints = (trackId: string): Checkpoint[] =>
      checkpoints
        .filter((cp) => cp.track_id === trackId)
        .sort((a, b) => a.timestamp_ms - b.timestamp_ms);

    const buildWaveform = (bucketCount: number) => {
      const count = Math.max(1, Math.min(2048, bucketCount || 128));
      const peaks = Array.from({ length: count }, (_, idx) =>
        Number((0.25 + 0.55 * Math.abs(Math.sin(idx * 0.23))).toFixed(3)),
      );
      const rms = peaks.map((peak) => Number((peak * 0.65).toFixed(3)));
      return {
        duration_ms: TRACK_DURATION_MS,
        sample_rate: 48_000,
        channels: 2,
        peaks,
        rms,
      };
    };

    const requireSong = (songId: string): Song => {
      const song = songs.find((item) => item.id === songId);
      if (!song) {
        throw { code: 'not_found', message: `Song not found: ${songId}` };
      }
      return song;
    };

    const requireTrack = (trackId: string): Track => {
      const track = tracks.find((item) => item.id === trackId);
      if (!track) {
        throw { code: 'not_found', message: `Track not found: ${trackId}` };
      }
      return track;
    };

    const emitEvent = (eventName: string, payload: unknown): void => {
      const listeners = eventListeners.get(eventName) ?? [];
      for (const listener of [...listeners]) {
        const entry = callbacks.get(listener.callbackId);
        if (!entry) {
          continue;
        }
        entry.cb({
          event: eventName,
          id: listener.eventId,
          payload,
        });
        if (entry.once) {
          callbacks.delete(listener.callbackId);
          unregisterListener(eventName, listener.eventId);
        }
      }
    };

    const unregisterListener = (eventName: string, eventId: number): void => {
      const listeners = eventListeners.get(eventName);
      if (!listeners) {
        return;
      }
      const next = listeners.filter((item) => item.eventId !== eventId);
      if (next.length === 0) {
        eventListeners.delete(eventName);
      } else {
        eventListeners.set(eventName, next);
      }
    };

    const removeTrackDependents = (trackId: string): void => {
      offlineTrackIds.delete(trackId);
      for (let i = checkpoints.length - 1; i >= 0; i -= 1) {
        if (checkpoints[i].track_id === trackId) {
          checkpoints.splice(i, 1);
        }
      }
    };

    const removeSongMidiBindings = (songId: string): void => {
      for (let i = midiBindings.length - 1; i >= 0; i -= 1) {
        if (midiBindings[i].song_id === songId) {
          midiBindings.splice(i, 1);
        }
      }
    };

    const invoke = async (
      cmd: string,
      args: Record<string, unknown> = {},
    ): Promise<unknown> => {
      callCounts.set(cmd, (callCounts.get(cmd) ?? 0) + 1);
      switch (cmd) {
        case 'plugin:event|listen': {
          const eventName = String(args.event);
          const callbackId = Number(args.handler);
          const eventId = nextEventId++;
          const list = eventListeners.get(eventName) ?? [];
          list.push({ eventId, callbackId });
          eventListeners.set(eventName, list);
          return eventId;
        }
        case 'plugin:event|unlisten': {
          unregisterListener(String(args.event), Number(args.eventId));
          return null;
        }
        case 'plugin:event|emit': {
          emitEvent(String(args.event), args.payload);
          return null;
        }
        case 'plugin:event|emit_to': {
          emitEvent(String(args.event), args.payload);
          return null;
        }
        case 'plugin:dialog|open': {
          return dialogOpenQueue.length > 0 ? dialogOpenQueue.shift()! : null;
        }
        case 'plugin:dialog|save': {
          return null;
        }

        // Library commands
        case 'list_songs':
          return songs.map((song) => ({ ...song }));
        case 'get_song':
          return { ...requireSong(String(args.songId)) };
        case 'get_track':
          return { ...requireTrack(String(args.trackId)) };
        case 'list_tracks': {
          const songId = String(args.songId);
          return tracks
            .filter((track) => track.song_id === songId)
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((track) => ({ ...track }));
        }
        case 'import_track_as_song': {
          const filePath = String(args.path);
          const name = stripExt(basename(filePath));
          const now = Date.now();
          const songId = makeId('song');
          const trackId = makeId('track');
          const song: Song = {
            id: songId,
            title:
              typeof args.title === 'string' && args.title.trim().length > 0
                ? args.title.trim()
                : name,
            active_track_id: trackId,
            created_at: now,
            updated_at: now,
          };
          const track: Track = {
            id: trackId,
            song_id: songId,
            label:
              typeof args.label === 'string' && args.label.trim().length > 0
                ? args.label.trim()
                : 'Original',
            file_path: filePath,
            file_size: 1_024_000,
            fingerprint: `fp-${trackId}`,
            default_bpm:
              typeof args.defaultBpm === 'number' ? args.defaultBpm : null,
            volume_override: null,
            sort_order: 0,
            created_at: now,
            updated_at: now,
          };
          songs.push(song);
          tracks.push(track);
          return [{ ...song }, { ...track }];
        }
        case 'add_version': {
          const song = requireSong(String(args.songId));
          const filePath = String(args.path);
          const existing = tracks.filter((t) => t.song_id === song.id);
          const now = Date.now();
          const trackId = makeId('track');
          const track: Track = {
            id: trackId,
            song_id: song.id,
            label:
              typeof args.label === 'string' && args.label.trim().length > 0
                ? args.label.trim()
                : stripExt(basename(filePath)),
            file_path: filePath,
            file_size: 1_024_000,
            fingerprint: `fp-${trackId}`,
            default_bpm:
              typeof args.defaultBpm === 'number' ? args.defaultBpm : null,
            volume_override: null,
            sort_order: existing.length,
            created_at: now,
            updated_at: now,
          };
          tracks.push(track);
          song.updated_at = now;
          return { ...track };
        }
        case 'rename_song': {
          const song = requireSong(String(args.songId));
          song.title = String(args.newTitle).trim();
          song.updated_at = Date.now();
          return { ...song };
        }
        case 'rename_track': {
          const track = requireTrack(String(args.trackId));
          track.label = String(args.newLabel).trim();
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'set_track_default_bpm': {
          const track = requireTrack(String(args.trackId));
          track.default_bpm =
            typeof args.defaultBpm === 'number' ? args.defaultBpm : null;
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'set_track_volume_override': {
          const raw = args.volumeOverride;
          let normalized: number | null;
          if (raw === null || raw === undefined) {
            normalized = null;
          } else if (
            typeof raw !== 'number' ||
            !Number.isFinite(raw) ||
            raw < 0 ||
            raw > 1
          ) {
            throw {
              code: 'invalid_input',
              message: 'volume override must be between 0.0 and 1.0',
            };
          } else {
            normalized = Object.is(raw, -0) ? 0 : raw;
          }
          const track = requireTrack(String(args.trackId));
          track.volume_override = normalized;
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'set_active_track': {
          const song = requireSong(String(args.songId));
          const track = requireTrack(String(args.trackId));
          song.active_track_id = track.id;
          song.updated_at = Date.now();
          return { ...song };
        }
        case 'move_track': {
          const track = requireTrack(String(args.trackId));
          const targetSong = requireSong(String(args.targetSongId));
          track.song_id = targetSong.id;
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'delete_track': {
          const trackId = String(args.trackId);
          const idx = tracks.findIndex((t) => t.id === trackId);
          if (idx < 0) {
            throw { code: 'not_found', message: `Track not found: ${trackId}` };
          }
          const [removed] = tracks.splice(idx, 1);
          removeTrackDependents(removed.id);
          const remaining = tracks.filter((t) => t.song_id === removed.song_id);
          if (remaining.length === 0) {
            const sIdx = songs.findIndex((s) => s.id === removed.song_id);
            if (sIdx >= 0) {
              songs.splice(sIdx, 1);
            }
            removeSongMidiBindings(removed.song_id);
            return null;
          }
          const song = requireSong(removed.song_id);
          if (song.active_track_id === removed.id) {
            song.active_track_id = remaining[0].id;
          }
          return { ...song };
        }
        case 'delete_song': {
          const songId = String(args.songId);
          const sIdx = songs.findIndex((s) => s.id === songId);
          if (sIdx >= 0) {
            songs.splice(sIdx, 1);
          }
          for (let i = tracks.length - 1; i >= 0; i -= 1) {
            if (tracks[i].song_id === songId) {
              const [removedTrack] = tracks.splice(i, 1);
              removeTrackDependents(removedTrack.id);
            }
          }
          removeSongMidiBindings(songId);
          return null;
        }
        case 'list_checkpoints':
          return sortedTrackCheckpoints(String(args.trackId)).map((cp) => ({
            ...cp,
          }));
        case 'add_checkpoint': {
          const trackId = String(args.trackId);
          const existing = checkpoints.filter((cp) => cp.track_id === trackId);
          const cp: Checkpoint = {
            id: makeId('cp'),
            track_id: trackId,
            name: String(args.name),
            timestamp_ms: Math.max(0, Number(args.timestampMs) || 0),
            bpm_override:
              typeof args.bpmOverride === 'number' ? args.bpmOverride : null,
            count_in_beats: Number(args.countInBeats) || 0,
            cue_during_playback: Boolean(args.cueDuringPlayback),
            sort_order: existing.length,
          };
          checkpoints.push(cp);
          return { ...cp };
        }
        case 'update_checkpoint': {
          const cp = checkpoints.find(
            (item) => item.id === String(args.checkpointId),
          );
          if (!cp) {
            throw {
              code: 'not_found',
              message: `Checkpoint not found: ${String(args.checkpointId)}`,
            };
          }
          cp.name = String(args.name);
          cp.timestamp_ms = Math.max(0, Number(args.timestampMs) || 0);
          cp.bpm_override =
            typeof args.bpmOverride === 'number' ? args.bpmOverride : null;
          cp.count_in_beats = Number(args.countInBeats) || 0;
          cp.cue_during_playback = Boolean(args.cueDuringPlayback);
          return { ...cp };
        }
        case 'delete_checkpoint': {
          const cpId = String(args.checkpointId);
          const idx = checkpoints.findIndex((item) => item.id === cpId);
          if (idx >= 0) {
            checkpoints.splice(idx, 1);
          }
          return null;
        }
        case 'is_track_online':
          return !offlineTrackIds.has(String(args.trackId));
        case 'list_offline_tracks':
          return tracks
            .filter((track) => offlineTrackIds.has(track.id))
            .map((track) => ({ ...track }));
        case 'relink_track': {
          const track = requireTrack(String(args.trackId));
          track.file_path = String(args.newPath);
          track.updated_at = Date.now();
          offlineTrackIds.delete(track.id);
          return { ...track };
        }
        case 'discover_sibling_relinks':
          return [];
        case 'export_library_to_file':
          return null;
        case 'import_library_from_file':
          return { songs_imported: 0, songs_skipped: 0 };
        case 'reveal_in_finder':
          return null;

        // Preferences commands
        case 'list_midi_bindings': {
          const songId = typeof args.songId === 'string' ? args.songId : null;
          return midiBindings
            .filter((b) => b.song_id === null || b.song_id === songId)
            .map((b) => ({ ...b }));
        }
        case 'upsert_global_midi_binding': {
          const action = String(args.action) as PracticeAction;
          const triggerSpec = String(args.triggerSpec);
          const existing = midiBindings.find(
            (b) => b.song_id === null && b.action === action,
          );
          if (existing) {
            existing.trigger_spec = triggerSpec;
            existing.disabled = false;
            return { ...existing };
          }
          const created: MidiBindingRecord = {
            id: makeId('mb'),
            song_id: null,
            action,
            trigger_spec: triggerSpec,
            disabled: false,
          };
          midiBindings.push(created);
          return { ...created };
        }
        case 'delete_global_midi_binding': {
          const action = String(args.action);
          const idx = midiBindings.findIndex(
            (b) => b.song_id === null && b.action === action,
          );
          if (idx >= 0) {
            midiBindings.splice(idx, 1);
          }
          return null;
        }
        case 'upsert_song_midi_override': {
          const songId = String(args.songId);
          const action = String(args.action) as PracticeAction;
          const triggerSpec =
            typeof args.triggerSpec === 'string' ? args.triggerSpec : null;
          const disabled = Boolean(args.disabled);
          const existing = midiBindings.find(
            (b) => b.song_id === songId && b.action === action,
          );
          if (existing) {
            existing.trigger_spec = disabled ? null : triggerSpec;
            existing.disabled = disabled;
            return { ...existing };
          }
          const created: MidiBindingRecord = {
            id: makeId('mb'),
            song_id: songId,
            action,
            trigger_spec: disabled ? null : triggerSpec,
            disabled,
          };
          midiBindings.push(created);
          return { ...created };
        }
        case 'reset_song_midi_override': {
          const songId = String(args.songId);
          const action = String(args.action);
          const idx = midiBindings.findIndex(
            (b) => b.song_id === songId && b.action === action,
          );
          if (idx >= 0) {
            midiBindings.splice(idx, 1);
          }
          return null;
        }
        case 'get_setting': {
          const key = String(args.key);
          return Object.prototype.hasOwnProperty.call(settings, key)
            ? settings[key]
            : null;
        }
        case 'set_setting': {
          settings[String(args.key)] = String(args.value);
          return null;
        }
        case 'delete_setting': {
          delete settings[String(args.key)];
          return null;
        }
        case 'list_settings':
          return { ...settings };

        // Audio commands
        case 'load_track_audio': {
          const track = requireTrack(String(args.trackId));
          if (offlineTrackIds.has(track.id)) {
            throw { code: 'io', message: `File not found: ${track.file_path}` };
          }
          loadedTrackId = track.id;
          isPlaying = false;
          positionMs = 0;
          return {
            track_id: track.id,
            duration_ms: TRACK_DURATION_MS,
            waveform: buildWaveform(Number(args.waveformBuckets) || 256),
            snapshot: snapshot(),
          };
        }
        case 'unload_track_audio':
          loadedTrackId = null;
          isPlaying = false;
          positionMs = 0;
          return snapshot();
        case 'sync_active_track_markers':
          return snapshot();
        case 'set_playing':
          isPlaying = Boolean(args.playing);
          return snapshot();
        case 'seek_ms':
          positionMs = Math.max(
            0,
            Math.min(TRACK_DURATION_MS, Number(args.positionMs) || 0),
          );
          return snapshot();
        case 'jump_to_checkpoint': {
          const cp = checkpoints.find(
            (item) => item.id === String(args.checkpointId),
          );
          if (cp) {
            positionMs = cp.timestamp_ms;
          }
          return snapshot();
        }
        case 'restart_checkpoint': {
          if (loadedTrackId) {
            const list = sortedTrackCheckpoints(loadedTrackId);
            const active = [...list]
              .reverse()
              .find((cp) => cp.timestamp_ms <= positionMs);
            if (active) {
              positionMs = active.timestamp_ms;
            }
          }
          return snapshot();
        }
        case 'previous_checkpoint': {
          if (loadedTrackId) {
            const list = sortedTrackCheckpoints(loadedTrackId);
            const prev = [...list]
              .reverse()
              .find((cp) => cp.timestamp_ms < positionMs);
            if (prev) {
              positionMs = prev.timestamp_ms;
            }
          }
          return snapshot();
        }
        case 'next_checkpoint': {
          if (loadedTrackId) {
            const list = sortedTrackCheckpoints(loadedTrackId);
            const next = list.find((cp) => cp.timestamp_ms > positionMs);
            if (next) {
              positionMs = next.timestamp_ms;
            }
          }
          return snapshot();
        }
        case 'get_transport_snapshot':
          return snapshot();
        case 'set_mixer':
          return null;
        case 'set_click_sound':
          return null;
        case 'list_audio_output_devices':
          return audioDevices.map((d) => ({ ...d }));
        case 'select_audio_output_device': {
          const name =
            typeof args.deviceName === 'string' && args.deviceName.length > 0
              ? args.deviceName
              : (audioDevices[0]?.name ?? 'System Output');
          return {
            device_name: name,
            sample_rate: 48_000,
            channels: 2,
          };
        }

        // MIDI commands
        case 'list_midi_ports':
          return [...midiPorts];
        case 'get_midi_status':
          return {
            status: midiStatus,
            preferred_port: midiPreferredPort,
            monitor_entries: [...midiMonitorEntries],
          };
        case 'select_midi_port': {
          const portName =
            typeof args.portName === 'string' && args.portName.length > 0
              ? args.portName
              : null;
          midiPreferredPort = portName;
          midiStatus =
            portName !== null
              ? { Connected: { port_name: portName } }
              : midiPorts.length > 0
                ? { Connected: { port_name: midiPorts[0] } }
                : 'Disconnected';
          return midiStatus;
        }
        case 'reconcile_midi_ports':
          return midiStatus;
        case 'disconnect_midi_port':
          midiPreferredPort = null;
          midiStatus = 'Disconnected';
          return midiStatus;
        case 'sync_midi_bindings':
          return null;
        case 'set_midi_chord_window':
          return null;
        case 'poll_expired_midi_actions':
          return [];
        case 'clear_pending_midi_notes':
          return null;
        default:
          throw {
            code: 'internal',
            message: `Unmocked Tauri command: ${cmd}`,
          };
      }
    };

    const tauriWindow = window as unknown as {
      isTauri: boolean;
      __TAURI_INTERNALS__: Record<string, unknown>;
      __TAURI_EVENT_PLUGIN_INTERNALS__: Record<string, unknown>;
      __PB_E2E__: PracticeBenchE2EHandle;
    };

    tauriWindow.isTauri = true;
    tauriWindow.__TAURI_INTERNALS__ = {
      invoke,
      transformCallback: (cb: (payload: unknown) => void, once = false) => {
        const id = nextCallbackId++;
        callbacks.set(id, { cb, once });
        return id;
      },
      unregisterCallback: (id: number) => {
        callbacks.delete(id);
      },
      convertFileSrc: (filePath: string, protocol = 'asset') =>
        `${protocol}://localhost/${encodeURIComponent(filePath)}`,
      metadata: {
        currentWindow: { label: 'main' },
        currentWebview: { label: 'main', windowLabel: 'main' },
      },
    };
    tauriWindow.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener,
    };
    tauriWindow.__PB_E2E__ = {
      queueOpenDialog: (result) => {
        dialogOpenQueue.push(result);
      },
      emitMidiInput: (payload) => {
        if (payload.monitor_entry) {
          midiMonitorEntries.push(payload.monitor_entry);
        }
        emitEvent('midi://input', payload);
      },
      emitMidiTopologyChanged: () => {
        emitEvent('midi://topology-changed', null);
      },
      getCallCount: (cmd) => callCounts.get(cmd) ?? 0,
    };
  }, initialSeed);
}
