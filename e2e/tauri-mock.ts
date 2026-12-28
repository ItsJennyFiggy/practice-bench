import type { Page } from '@playwright/test';
import type {
  AudioOutputDeviceInfo,
  Checkpoint,
  LoopBounds,
  LoopRepeatMode,
  LoopSettings,
  MidiBindingRecord,
  MidiConnectionState,
  MidiIngestResult,
  PracticeAction,
  RampCompletionMode,
  Song,
  SpeedRampConfig,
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
    let tempoRatio = 1.0;
    let pitchSemitones = 0;
    let fineTuneCents = 0;
    let loopBounds: LoopBounds | null = null;
    let loopEnabled = false;
    let loopSettings: LoopSettings = {
      repeat_mode: 'seamless',
      gap_ms: 1500,
      count_in_beats: 4,
    };
    let rampEnabled = false;
    let rampConfig: SpeedRampConfig = {
      start_ratio: 0.7,
      target_ratio: 1.0,
      step_ratio: 0.05,
      repeats_per_step: 2,
      bump_mode: 'count_in',
      completion_mode: 'hold_tempo',
    };

    const makeId = (prefix: string): string => `${prefix}-${nextEntityId++}`;

    const basename = (filePath: string): string => {
      const parts = filePath.split(/[\\/]/);
      return parts[parts.length - 1] || filePath;
    };

    const stripExt = (fileName: string): string =>
      fileName.replace(/\.[^.]+$/, '') || fileName;

    const totalRampSteps = (cfg: SpeedRampConfig): number =>
      Math.floor(
        Math.max(0, cfg.target_ratio - cfg.start_ratio - 1e-9) / cfg.step_ratio,
      ) + 2;

    const applyLoopSeekPolicy = (): void => {
      if (loopEnabled && loopBounds && positionMs > loopBounds.end_ms) {
        rampEnabled = false;
      }
    };

    const snapshot = (): TransportSnapshot => {
      const steps = totalRampSteps(rampConfig);
      const passes = steps * rampConfig.repeats_per_step;
      return {
        track_id: loadedTrackId,
        is_playing: isPlaying,
        position_ms: positionMs,
        duration_ms: loadedTrackId ? TRACK_DURATION_MS : 0,
        active_count_in: [],
        tempo_ratio: tempoRatio,
        pitch_semitones: pitchSemitones,
        fine_tune_cents: fineTuneCents,
        loop_state: {
          bounds: loopBounds ? { ...loopBounds } : null,
          enabled: loopEnabled,
          settings: { ...loopSettings },
        },
        speed_ramp: {
          enabled: rampEnabled,
          config: { ...rampConfig },
          current_pass: rampEnabled ? 1 : 0,
          total_passes: passes,
          current_step_index: 0,
          total_steps: steps,
          repeats_completed_in_step: 0,
          active_tempo_ratio: rampConfig.start_ratio,
          next_tempo_ratio:
            steps > 1
              ? Math.min(
                  rampConfig.target_ratio,
                  rampConfig.start_ratio + rampConfig.step_ratio,
                )
              : null,
          completed: false,
        },
      };
    };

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

    // Bounded-validation helpers mirroring the Rust domain rules in
    // src-tauri/src/library/store.rs, src-tauri/src/library/checkpoints.rs,
    // src-tauri/src/midi/matcher.rs, and src-tauri/src/midi/runtime.rs so the
    // mock rejects the same out-of-range and non-finite inputs the real
    // backend rejects instead of silently accepting them.
    const MAX_COUNT_IN_BEATS = 64;
    const MIN_CHORD_WINDOW_MS = 0;
    const MAX_CHORD_WINDOW_MS = 500;
    const MIN_TEMPO_RATIO = 0.3;
    const MAX_TEMPO_RATIO = 1.5;
    const MIN_PITCH_SEMITONES = -12;
    const MAX_PITCH_SEMITONES = 12;
    const MIN_FINE_TUNE_CENTS = -50;
    const MAX_FINE_TUNE_CENTS = 50;
    const MIN_LOOP_SPAN_MS = 500;
    const MIN_LOOP_GAP_MS = 500;
    const MAX_LOOP_GAP_MS = 5_000;
    const MIN_LOOP_COUNT_IN_BEATS = 1;
    const MAX_LOOP_COUNT_IN_BEATS = 16;
    const MIN_RAMP_STEP_RATIO = 0.01;
    const MAX_RAMP_STEP_RATIO = 0.5;
    const MIN_REPEATS_PER_STEP = 1;
    const MAX_REPEATS_PER_STEP = 20;
    const VALID_LOOP_REPEAT_MODES = new Set<string>([
      'seamless',
      'gap',
      'count_in',
    ]);
    const VALID_RAMP_COMPLETION_MODES = new Set<string>([
      'hold_tempo',
      'stop_playback',
      'restart_cycle',
    ]);

    const invalidInput = (message: string): never => {
      throw { code: 'invalid_input', message };
    };

    const normalizeNonEmpty = (value: unknown, blankMsg: string): string => {
      const trimmed = String(value).trim();
      if (trimmed.length === 0) {
        return invalidInput(blankMsg);
      }
      return trimmed;
    };

    const resolveOptionalName = (
      raw: unknown,
      fallback: string,
      blankMsg: string,
    ): string => {
      if (raw === undefined || raw === null) {
        return fallback;
      }
      return normalizeNonEmpty(raw, blankMsg);
    };

    const validateBpm = (raw: unknown): number | null => {
      if (raw === null || raw === undefined) {
        return null;
      }
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
        return invalidInput('BPM must be positive and finite');
      }
      return raw;
    };

    const validateVolumeOverride = (raw: unknown): number | null => {
      if (raw === null || raw === undefined) {
        return null;
      }
      if (
        typeof raw !== 'number' ||
        !Number.isFinite(raw) ||
        raw < 0 ||
        raw > 1
      ) {
        return invalidInput('volume override must be between 0.0 and 1.0');
      }
      return Object.is(raw, -0) ? 0 : raw;
    };

    const validateOptionalTempoRatio = (raw: unknown): number | null => {
      if (raw === null || raw === undefined) {
        return null;
      }
      if (
        typeof raw !== 'number' ||
        !Number.isFinite(raw) ||
        raw < MIN_TEMPO_RATIO ||
        raw > MAX_TEMPO_RATIO
      ) {
        return invalidInput(
          'tempo ratio must be finite and between 0.3 and 1.5',
        );
      }
      return raw;
    };

    const validateOptionalPitchSemitones = (raw: unknown): number | null => {
      if (raw === null || raw === undefined) {
        return null;
      }
      if (
        typeof raw !== 'number' ||
        !Number.isInteger(raw) ||
        raw < MIN_PITCH_SEMITONES ||
        raw > MAX_PITCH_SEMITONES
      ) {
        return invalidInput('pitch semitones must be between -12 and 12');
      }
      return raw;
    };

    const validateOptionalFineTuneCents = (raw: unknown): number | null => {
      if (raw === null || raw === undefined) {
        return null;
      }
      if (
        typeof raw !== 'number' ||
        !Number.isInteger(raw) ||
        raw < MIN_FINE_TUNE_CENTS ||
        raw > MAX_FINE_TUNE_CENTS
      ) {
        return invalidInput('fine tune cents must be between -50 and 50');
      }
      return raw;
    };

    const validateCountInBeats = (raw: unknown): number => {
      if (
        typeof raw !== 'number' ||
        !Number.isInteger(raw) ||
        raw < 0 ||
        raw > MAX_COUNT_IN_BEATS
      ) {
        return invalidInput('count-in beats must be between 0 and 64');
      }
      return raw;
    };

    const validateTimestampMs = (raw: unknown): number => {
      if (
        typeof raw !== 'number' ||
        !Number.isFinite(raw) ||
        !Number.isInteger(raw) ||
        raw < 0
      ) {
        return invalidInput('timestamp must be a non-negative finite integer');
      }
      return raw;
    };

    const validateChordWindowMs = (raw: unknown): number => {
      if (
        typeof raw !== 'number' ||
        !Number.isInteger(raw) ||
        raw < MIN_CHORD_WINDOW_MS ||
        raw > MAX_CHORD_WINDOW_MS
      ) {
        return invalidInput(
          `MIDI chord window ${String(raw)} ms is outside the supported range ${MIN_CHORD_WINDOW_MS}..=${MAX_CHORD_WINDOW_MS} ms`,
        );
      }
      return raw;
    };

    const validateOptionalLoopBounds = (
      rawStart: unknown,
      rawEnd: unknown,
    ): [number | null, number | null] => {
      const hasStart = rawStart !== null && rawStart !== undefined;
      const hasEnd = rawEnd !== null && rawEnd !== undefined;
      if (!hasStart && !hasEnd) {
        return [null, null];
      }
      if (!hasStart || !hasEnd) {
        return invalidInput(
          'loop start and end must both be provided or both omitted',
        );
      }
      const startMs = validateTimestampMs(rawStart);
      const endMs = validateTimestampMs(rawEnd);
      if (endMs <= startMs || endMs - startMs < MIN_LOOP_SPAN_MS) {
        return invalidInput('loop span must be at least 500 ms');
      }
      return [startMs, endMs];
    };

    const validateOptionalLoopSettings = (
      raw: unknown,
    ): LoopSettings | null => {
      if (raw === null || raw === undefined) {
        return null;
      }
      if (typeof raw !== 'object' || Array.isArray(raw)) {
        return invalidInput('invalid loop settings');
      }
      const s = raw as Record<string, unknown>;
      if (
        typeof s.repeat_mode !== 'string' ||
        !VALID_LOOP_REPEAT_MODES.has(s.repeat_mode)
      ) {
        return invalidInput('invalid loop repeat mode');
      }
      if (
        typeof s.gap_ms !== 'number' ||
        !Number.isInteger(s.gap_ms) ||
        s.gap_ms < MIN_LOOP_GAP_MS ||
        s.gap_ms > MAX_LOOP_GAP_MS
      ) {
        return invalidInput('loop gap must be between 500 and 5000 ms');
      }
      if (
        typeof s.count_in_beats !== 'number' ||
        !Number.isInteger(s.count_in_beats) ||
        s.count_in_beats < MIN_LOOP_COUNT_IN_BEATS ||
        s.count_in_beats > MAX_LOOP_COUNT_IN_BEATS
      ) {
        return invalidInput('loop count-in beats must be between 1 and 16');
      }
      return {
        repeat_mode: s.repeat_mode as LoopRepeatMode,
        gap_ms: s.gap_ms,
        count_in_beats: s.count_in_beats,
      };
    };

    const validateOptionalSpeedRampConfig = (
      raw: unknown,
    ): SpeedRampConfig | null => {
      if (raw === null || raw === undefined) {
        return null;
      }
      if (typeof raw !== 'object' || Array.isArray(raw)) {
        return invalidInput('invalid speed ramp config');
      }
      const c = raw as Record<string, unknown>;
      if (
        typeof c.start_ratio !== 'number' ||
        !Number.isFinite(c.start_ratio) ||
        c.start_ratio < MIN_TEMPO_RATIO ||
        c.start_ratio > MAX_TEMPO_RATIO
      ) {
        return invalidInput(
          'speed ramp start ratio must be finite and between 0.3 and 1.5',
        );
      }
      if (
        typeof c.target_ratio !== 'number' ||
        !Number.isFinite(c.target_ratio) ||
        c.target_ratio < MIN_TEMPO_RATIO ||
        c.target_ratio > MAX_TEMPO_RATIO
      ) {
        return invalidInput(
          'speed ramp target ratio must be finite and between 0.3 and 1.5',
        );
      }
      if (c.start_ratio >= c.target_ratio) {
        return invalidInput(
          'speed ramp start ratio must be less than target ratio',
        );
      }
      if (
        typeof c.step_ratio !== 'number' ||
        !Number.isFinite(c.step_ratio) ||
        c.step_ratio < MIN_RAMP_STEP_RATIO ||
        c.step_ratio > MAX_RAMP_STEP_RATIO
      ) {
        return invalidInput(
          'speed ramp step ratio must be finite and between 0.01 and 0.5',
        );
      }
      if (
        typeof c.repeats_per_step !== 'number' ||
        !Number.isInteger(c.repeats_per_step) ||
        c.repeats_per_step < MIN_REPEATS_PER_STEP ||
        c.repeats_per_step > MAX_REPEATS_PER_STEP
      ) {
        return invalidInput(
          'speed ramp repeats per step must be between 1 and 20',
        );
      }
      if (
        typeof c.bump_mode !== 'string' ||
        !VALID_LOOP_REPEAT_MODES.has(c.bump_mode)
      ) {
        return invalidInput('invalid speed ramp bump mode');
      }
      if (
        typeof c.completion_mode !== 'string' ||
        !VALID_RAMP_COMPLETION_MODES.has(c.completion_mode)
      ) {
        return invalidInput('invalid speed ramp completion mode');
      }
      return {
        start_ratio: c.start_ratio,
        target_ratio: c.target_ratio,
        step_ratio: c.step_ratio,
        repeats_per_step: c.repeats_per_step,
        bump_mode: c.bump_mode as LoopRepeatMode,
        completion_mode: c.completion_mode as RampCompletionMode,
      };
    };

    const isMidiByte = (value: unknown): value is number =>
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= 127;

    const validateTriggerSpec = (spec: unknown): string => {
      const text = String(spec);
      const reject = (): never =>
        invalidInput(`invalid MIDI trigger spec: ${text}`);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return reject();
      }
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        return reject();
      }
      const record = parsed as Record<string, unknown>;
      const keys = Object.keys(record);
      if (keys.length !== 1) {
        return reject();
      }
      const key = keys[0];
      if (key === 'Note') {
        if (!isMidiByte(record.Note)) {
          return reject();
        }
        return text;
      }
      if (key === 'Chord') {
        const notes = record.Chord;
        if (!Array.isArray(notes) || !notes.every(isMidiByte)) {
          return reject();
        }
        const unique = [...new Set(notes as number[])].sort((a, b) => a - b);
        if (unique.length < 2) {
          return reject();
        }
        return text;
      }
      if (key === 'ControlChange') {
        const cc = record.ControlChange;
        if (typeof cc !== 'object' || cc === null || Array.isArray(cc)) {
          return reject();
        }
        const ccRecord = cc as Record<string, unknown>;
        if (Object.keys(ccRecord).length !== 2) {
          return reject();
        }
        const { controller, threshold } = ccRecord;
        if (
          !isMidiByte(controller) ||
          !isMidiByte(threshold) ||
          (threshold as number) < 1
        ) {
          return reject();
        }
        return text;
      }
      if (key === 'PedalCombo') {
        const combo = record.PedalCombo;
        if (
          typeof combo !== 'object' ||
          combo === null ||
          Array.isArray(combo)
        ) {
          return reject();
        }
        const comboRecord = combo as Record<string, unknown>;
        if (Object.keys(comboRecord).length !== 3) {
          return reject();
        }
        const { controller, threshold, notes } = comboRecord;
        if (
          !isMidiByte(controller) ||
          !isMidiByte(threshold) ||
          (threshold as number) < 1 ||
          !Array.isArray(notes) ||
          notes.length === 0 ||
          !notes.every(isMidiByte)
        ) {
          return reject();
        }
        return text;
      }
      return reject();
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
          const title = resolveOptionalName(
            args.title,
            name,
            'song title cannot be empty',
          );
          const label = resolveOptionalName(
            args.label,
            'Original',
            'track label cannot be empty',
          );
          const defaultBpm = validateBpm(args.defaultBpm);
          const now = Date.now();
          const songId = makeId('song');
          const trackId = makeId('track');
          const song: Song = {
            id: songId,
            title,
            active_track_id: trackId,
            created_at: now,
            updated_at: now,
          };
          const track: Track = {
            id: trackId,
            song_id: songId,
            label,
            file_path: filePath,
            file_size: 1_024_000,
            fingerprint: `fp-${trackId}`,
            default_bpm: defaultBpm,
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
          const label = resolveOptionalName(
            args.label,
            stripExt(basename(filePath)),
            'track label cannot be empty',
          );
          const defaultBpm = validateBpm(args.defaultBpm);
          const existing = tracks.filter((t) => t.song_id === song.id);
          const now = Date.now();
          const trackId = makeId('track');
          const track: Track = {
            id: trackId,
            song_id: song.id,
            label,
            file_path: filePath,
            file_size: 1_024_000,
            fingerprint: `fp-${trackId}`,
            default_bpm: defaultBpm,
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
          song.title = normalizeNonEmpty(
            args.newTitle,
            'song title cannot be empty',
          );
          song.updated_at = Date.now();
          return { ...song };
        }
        case 'rename_track': {
          const track = requireTrack(String(args.trackId));
          track.label = normalizeNonEmpty(
            args.newLabel,
            'track label cannot be empty',
          );
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'set_track_default_bpm': {
          const track = requireTrack(String(args.trackId));
          track.default_bpm = validateBpm(args.defaultBpm);
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'set_track_volume_override': {
          const normalized = validateVolumeOverride(args.volumeOverride);
          const track = requireTrack(String(args.trackId));
          track.volume_override = normalized;
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'update_track_dsp': {
          const tempoRatioVal = validateOptionalTempoRatio(args.tempoRatio);
          const pitchSemitonesVal = validateOptionalPitchSemitones(
            args.pitchSemitones,
          );
          const fineTuneCentsVal = validateOptionalFineTuneCents(
            args.fineTuneCents,
          );
          const track = requireTrack(String(args.trackId));
          track.tempo_ratio = tempoRatioVal;
          track.pitch_semitones = pitchSemitonesVal;
          track.fine_tune_cents = fineTuneCentsVal;
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'update_track_loop': {
          const [startMs, endMs] = validateOptionalLoopBounds(
            args.startMs,
            args.endMs,
          );
          const settingsVal = validateOptionalLoopSettings(args.settings);
          const track = requireTrack(String(args.trackId));
          track.loop_start_ms = startMs;
          track.loop_end_ms = endMs;
          track.loop_repeat_mode = settingsVal?.repeat_mode ?? null;
          track.loop_gap_ms = settingsVal?.gap_ms ?? null;
          track.loop_count_in_beats = settingsVal?.count_in_beats ?? null;
          track.updated_at = Date.now();
          return { ...track };
        }
        case 'update_track_speed_ramp': {
          const configVal = validateOptionalSpeedRampConfig(args.config);
          const track = requireTrack(String(args.trackId));
          track.ramp_start_ratio = configVal?.start_ratio ?? null;
          track.ramp_target_ratio = configVal?.target_ratio ?? null;
          track.ramp_step_ratio = configVal?.step_ratio ?? null;
          track.ramp_repeats_per_step = configVal?.repeats_per_step ?? null;
          track.ramp_bump_mode = configVal?.bump_mode ?? null;
          track.ramp_completion_mode = configVal?.completion_mode ?? null;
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
            name: normalizeNonEmpty(
              args.name,
              'checkpoint name cannot be empty',
            ),
            timestamp_ms: validateTimestampMs(args.timestampMs),
            bpm_override: validateBpm(args.bpmOverride),
            count_in_beats: validateCountInBeats(args.countInBeats),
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
          const name = normalizeNonEmpty(
            args.name,
            'checkpoint name cannot be empty',
          );
          const timestampMs = validateTimestampMs(args.timestampMs);
          const bpmOverride = validateBpm(args.bpmOverride);
          const countInBeats = validateCountInBeats(args.countInBeats);
          const cueDuringPlayback = Boolean(args.cueDuringPlayback);
          cp.name = name;
          cp.timestamp_ms = timestampMs;
          cp.bpm_override = bpmOverride;
          cp.count_in_beats = countInBeats;
          cp.cue_during_playback = cueDuringPlayback;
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
          const triggerSpec = validateTriggerSpec(args.triggerSpec);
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
          const disabled = Boolean(args.disabled);
          const hasSpec =
            args.triggerSpec !== null && args.triggerSpec !== undefined;
          const triggerSpec = hasSpec
            ? validateTriggerSpec(args.triggerSpec)
            : null;
          if (disabled && hasSpec) {
            return invalidInput(
              'disabled MIDI override cannot specify a trigger',
            );
          }
          if (!disabled && !hasSpec) {
            return invalidInput('MIDI trigger specification cannot be empty');
          }
          const existing = midiBindings.find(
            (b) => b.song_id === songId && b.action === action,
          );
          if (existing) {
            existing.trigger_spec = triggerSpec;
            existing.disabled = disabled;
            return { ...existing };
          }
          const created: MidiBindingRecord = {
            id: makeId('mb'),
            song_id: songId,
            action,
            trigger_spec: triggerSpec,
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
          loopBounds = null;
          loopEnabled = false;
          rampEnabled = false;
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
          loopBounds = null;
          loopEnabled = false;
          rampEnabled = false;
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
          applyLoopSeekPolicy();
          return snapshot();
        case 'jump_to_checkpoint': {
          const cp = checkpoints.find(
            (item) => item.id === String(args.checkpointId),
          );
          if (cp) {
            positionMs = cp.timestamp_ms;
            applyLoopSeekPolicy();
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
              applyLoopSeekPolicy();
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
              applyLoopSeekPolicy();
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
              applyLoopSeekPolicy();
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
        case 'set_playback_dsp': {
          const p = (args.params ?? {}) as Record<string, unknown>;
          if (
            typeof p.tempo_ratio !== 'number' ||
            !Number.isFinite(p.tempo_ratio) ||
            p.tempo_ratio < 0.3 ||
            p.tempo_ratio > 1.5
          ) {
            return invalidInput('tempo ratio out of range');
          }
          if (
            typeof p.pitch_semitones !== 'number' ||
            !Number.isInteger(p.pitch_semitones) ||
            p.pitch_semitones < -12 ||
            p.pitch_semitones > 12
          ) {
            return invalidInput('pitch semitones out of range');
          }
          if (
            typeof p.fine_tune_cents !== 'number' ||
            !Number.isInteger(p.fine_tune_cents) ||
            p.fine_tune_cents < -50 ||
            p.fine_tune_cents > 50
          ) {
            return invalidInput('fine tune cents out of range');
          }
          tempoRatio = p.tempo_ratio;
          pitchSemitones = p.pitch_semitones;
          fineTuneCents = p.fine_tune_cents;
          return snapshot();
        }
        case 'set_loop_bounds': {
          if (!loadedTrackId) {
            return invalidInput('no track loaded');
          }
          const startMs = validateTimestampMs(args.startMs);
          const endMs = validateTimestampMs(args.endMs);
          if (endMs > TRACK_DURATION_MS || endMs - startMs < 500) {
            return invalidInput('invalid loop bounds');
          }
          loopBounds = { start_ms: startMs, end_ms: endMs };
          return snapshot();
        }
        case 'clear_loop_bounds':
          loopBounds = null;
          loopEnabled = false;
          rampEnabled = false;
          return snapshot();
        case 'set_loop_config': {
          const enabled = Boolean(args.enabled);
          if (args.settings !== null && args.settings !== undefined) {
            const s = args.settings as Record<string, unknown>;
            if (
              typeof s.gap_ms !== 'number' ||
              !Number.isInteger(s.gap_ms) ||
              s.gap_ms < 500 ||
              s.gap_ms > 5000 ||
              typeof s.count_in_beats !== 'number' ||
              !Number.isInteger(s.count_in_beats) ||
              s.count_in_beats < 1 ||
              s.count_in_beats > 16
            ) {
              return invalidInput('invalid loop settings');
            }
            loopSettings = {
              repeat_mode: s.repeat_mode as LoopRepeatMode,
              gap_ms: s.gap_ms,
              count_in_beats: s.count_in_beats,
            };
          }
          if (enabled && (!loadedTrackId || !loopBounds)) {
            return invalidInput('loop bounds must be set before enabling loop');
          }
          loopEnabled = enabled;
          if (!enabled) {
            rampEnabled = false;
          }
          return snapshot();
        }
        case 'set_speed_ramp': {
          const enabled = Boolean(args.enabled);
          if (args.config !== null && args.config !== undefined) {
            const c = args.config as Record<string, unknown>;
            if (
              typeof c.start_ratio !== 'number' ||
              !Number.isFinite(c.start_ratio) ||
              typeof c.target_ratio !== 'number' ||
              !Number.isFinite(c.target_ratio) ||
              c.start_ratio < 0.3 ||
              c.target_ratio > 1.5 ||
              c.start_ratio >= c.target_ratio ||
              typeof c.step_ratio !== 'number' ||
              !Number.isFinite(c.step_ratio) ||
              c.step_ratio < 0.01 ||
              c.step_ratio > 0.5 ||
              typeof c.repeats_per_step !== 'number' ||
              !Number.isInteger(c.repeats_per_step) ||
              c.repeats_per_step < 1 ||
              c.repeats_per_step > 20
            ) {
              return invalidInput('invalid speed ramp config');
            }
            rampConfig = {
              start_ratio: c.start_ratio,
              target_ratio: c.target_ratio,
              step_ratio: c.step_ratio,
              repeats_per_step: c.repeats_per_step,
              bump_mode: c.bump_mode as LoopRepeatMode,
              completion_mode: c.completion_mode as RampCompletionMode,
            };
          }
          if (enabled) {
            if (!loadedTrackId) {
              return invalidInput('no track loaded');
            }
            if (!loopBounds) {
              loopBounds = { start_ms: 0, end_ms: TRACK_DURATION_MS };
            }
            loopEnabled = true;
            rampEnabled = true;
            tempoRatio = rampConfig.start_ratio;
          } else {
            rampEnabled = false;
          }
          return snapshot();
        }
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
          validateChordWindowMs(args.windowMs);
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
      getCallCount: (cmd) => callCounts.get(cmd) ?? 0,
    };
  }, initialSeed);
}
