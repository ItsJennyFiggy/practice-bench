import type {
  AudioOutputDeviceInfo,
  AudioStreamInfo,
  Checkpoint,
  ClickSound,
  LoopBounds,
  LoopSettings,
  MixerSettings,
  PracticeAction,
  Song,
  SpeedRampConfig,
  SpeedRampSnapshot,
  Track,
  WaveformOverview,
} from './api';
import { isEditableTarget } from './keyboard-shortcuts';
import {
  autoSnapLoopBounds,
  buildSpeedRampSnapshot,
  clampSpeedRampConfig,
} from './loop-contract';
import { DEFAULT_TEMPO_RATIO } from './playback-dsp';
import type { MidiLearnTarget, MidiMapScope } from './midi-learn';
import {
  createEmptyPreviewMidiMapState,
  createPreviewFixture,
  type PreviewFixture,
  type PreviewMidiMapState,
  type PreviewMode,
} from './preview-fixtures';
import type { EffectiveMidiBinding } from './stores/midi-bindings.svelte';
import { midiConnectedPortName } from './stores/midi.svelte';

const PREVIEW_DISPATCH_KEYS: Record<string, PracticeAction> = {
  '1': 'PlayPause',
  '2': 'PrevCheckpoint',
  '3': 'RestartCheckpoint',
  '4': 'NextCheckpoint',
};

export interface PreviewMountOptions {
  openSettings: () => void;
  handleMapModeKeys: (event: KeyboardEvent) => boolean;
  dispatchFeedback: { dispose: () => void };
  dispatchMidiActions: (actions: readonly PracticeAction[]) => void;
  isBlocked?: () => boolean;
}

/**
 * Reactive Svelte 5 session backing browser-only `?preview=...` modes with
 * zero backend IPC. Owns all preview fixture state, mutations, Map Mode
 * stash/restore, and preview keyboard lifecycle.
 */
export class PreviewSession {
  readonly #mode: PreviewMode;
  #state: PreviewFixture;
  /**
   * Session-only live tempo ratio driven by Speed Ramp so preview mode mirrors
   * the audio engine without mutating the persisted track `tempo_ratio`.
   */
  #liveTempoRatio = $state<number | null>(null);
  /**
   * Map Mode state preserved when a preview exits Map Mode, so re-entering
   * restores the fixture's bindings, scope, and ports instead of rebuilding
   * an empty map. Cleared once restored.
   */
  #stashedMidiMap: PreviewMidiMapState | null = null;

  get songs(): Song[] {
    return [...this.#state.songs];
  }
  get tracksBySongId(): Record<string, Track[]> {
    return this.#state.tracksBySongId;
  }
  get activeSong(): Song | null {
    return (
      this.#state.songs.find((s) => s.id === this.#state.activeSongId) ?? null
    );
  }
  get activeTracks(): Track[] {
    return this.activeSong
      ? [...(this.#state.tracksBySongId[this.activeSong.id] ?? [])]
      : [];
  }
  get activeTrack(): Track | null {
    return this.activeSong
      ? ((this.#state.tracksBySongId[this.activeSong.id] ?? []).find(
          (t) => t.id === this.#state.activeTrackId,
        ) ?? null)
      : null;
  }
  get offlineTrackIds(): Set<string> {
    return new Set(this.#state.offlineTrackIds);
  }
  get checkpoints(): Checkpoint[] {
    return [...this.#state.checkpoints];
  }
  get selectedCheckpointId(): string | null {
    return this.#state.activeCheckpointId;
  }
  get isActiveTrackOffline(): boolean {
    return (
      this.activeTrack !== null && this.offlineTrackIds.has(this.activeTrack.id)
    );
  }
  get isTrackReady(): boolean {
    return this.activeTrack !== null && !this.isActiveTrackOffline;
  }
  get waveform(): WaveformOverview | null {
    return this.#state.waveform;
  }
  get isPlaying(): boolean {
    return this.#state.isPlaying;
  }
  get positionMs(): number {
    return this.#state.positionMs;
  }
  get durationMs(): number {
    return this.#state.durationMs;
  }
  get loopBounds(): LoopBounds | null {
    return this.#state.loopBounds;
  }
  get loopEnabled(): boolean {
    return this.#state.loopEnabled;
  }
  get loopSettings(): LoopSettings {
    return this.#state.loopSettings;
  }
  get speedRamp(): SpeedRampSnapshot {
    return this.#state.speedRamp;
  }
  get tempoRatio(): number {
    return (
      this.#liveTempoRatio ??
      this.activeTrack?.tempo_ratio ??
      DEFAULT_TEMPO_RATIO
    );
  }
  get mixer(): MixerSettings {
    return this.#state.mixer;
  }
  get clickSound(): ClickSound {
    return this.#state.clickSound;
  }
  get outputDevices(): AudioOutputDeviceInfo[] {
    return [...this.#state.outputDevices];
  }
  get preferredDevice(): string | null {
    return this.#state.preferredDevice;
  }
  get activeOutput(): AudioStreamInfo | null {
    return this.#state.activeOutput;
  }
  get midiMap(): PreviewMidiMapState | null {
    return this.#state.midiMap;
  }
  get midiMapOpen(): boolean {
    return this.#state.midiMap !== null;
  }
  get midiEffectiveBindings(): EffectiveMidiBinding[] | null {
    return (
      this.#state.midiMap?.bindings ?? this.#state.dispatchBindings ?? null
    );
  }
  get midiArmedTarget(): MidiLearnTarget | null {
    return this.#state.midiMap?.armedTarget ?? null;
  }
  get midiConnectedPort(): string | null {
    return this.#state.midiMap
      ? midiConnectedPortName(this.#state.midiMap.connectionState)
      : midiConnectedPortName(this.#state.midiConnectionState);
  }
  get settingsMidiConnectedPort(): string | null {
    return midiConnectedPortName(this.#state.midiConnectionState);
  }
  get midiPorts(): string[] {
    return [...this.#state.midiPorts];
  }
  get midiPreferredPort(): string | null {
    return this.#state.midiPreferredPort;
  }
  get chordWindowMs(): number {
    return this.#state.chordWindowMs;
  }
  get defaultTrackVolume(): number {
    return this.#state.defaultTrackVolume;
  }
  get defaultCueVolume(): number {
    return this.#state.defaultCueVolume;
  }
  get midiBindingsStatus(): 'ready' | null {
    return this.#state.midiMap !== null ? 'ready' : null;
  }
  get showMidiMap(): boolean {
    return this.#mode === 'midi-map' || this.#state.midiMap !== null;
  }
  get initialVolumeOpen(): boolean {
    return this.#state.initialVolumeOpen;
  }

  constructor(mode: PreviewMode) {
    this.#mode = mode;
    this.#state = $state.raw<PreviewFixture>(createPreviewFixture(mode));
  }

  #patchMapBinding(
    action: PracticeAction,
    patch: (binding: EffectiveMidiBinding) => EffectiveMidiBinding,
  ): void {
    if (!this.#state.midiMap) {
      return;
    }
    this.#state = {
      ...this.#state,
      midiMap: {
        ...this.#state.midiMap,
        bindings: this.#state.midiMap.bindings.map((binding) =>
          binding.action === action ? patch(binding) : binding,
        ),
      },
    };
  }

  updateMixer(patch: Partial<MixerSettings>): void {
    this.#state = {
      ...this.#state,
      mixer: { ...this.#state.mixer, ...patch },
    };
  }

  updateDefaultVolume(
    patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
  ): void {
    this.#state = {
      ...this.#state,
      defaultTrackVolume: patch.track_volume ?? this.#state.defaultTrackVolume,
      defaultCueVolume: patch.cue_volume ?? this.#state.defaultCueVolume,
    };
  }

  selectClickSound(sound: ClickSound): void {
    this.#state = { ...this.#state, clickSound: sound };
  }

  selectOutputDevice(deviceName: string | null): void {
    this.#state = { ...this.#state, preferredDevice: deviceName };
  }

  selectMidiPort(portName: string | null): void {
    this.#state = {
      ...this.#state,
      midiPreferredPort: portName,
      midiConnectionState: portName
        ? { Connected: { port_name: portName } }
        : 'Disconnected',
    };
  }

  disconnectMidiPort(): void {
    this.#state = {
      ...this.#state,
      midiConnectionState: 'Disconnected',
      midiPreferredPort: null,
    };
  }

  setChordWindowMs(windowMs: number): void {
    this.#state = { ...this.#state, chordWindowMs: windowMs };
  }

  exitMidiMapMode(restoreFocus = false): void {
    if (this.#state.midiMap) {
      // Mirror the production exit, which clears any armed target, while
      // preserving the fixture map for re-entry.
      this.#stashedMidiMap = { ...this.#state.midiMap, armedTarget: null };
    }
    this.#state = { ...this.#state, midiMap: null };
    if (restoreFocus) {
      document.getElementById('midi-toggle-btn')?.focus();
    }
  }

  toggleMidiMapMode(): void {
    if (this.#state.midiMap) {
      this.exitMidiMapMode(true);
      return;
    }
    this.#state = {
      ...this.#state,
      midiMap: this.#stashedMidiMap ?? createEmptyPreviewMidiMapState(),
    };
    this.#stashedMidiMap = null;
  }

  armMidiAction(action: PracticeAction, scope: MidiMapScope): void {
    if (!this.#state.midiMap) {
      return;
    }
    this.#state = {
      ...this.#state,
      midiMap: {
        ...this.#state.midiMap,
        armedTarget:
          scope === 'song' && this.activeSong
            ? { scope: 'song', songId: this.activeSong.id, action }
            : { scope: 'global', songId: null, action },
      },
    };
  }

  cancelMidiArm(): void {
    if (!this.#state.midiMap) {
      return;
    }
    this.#state = {
      ...this.#state,
      midiMap: { ...this.#state.midiMap, armedTarget: null },
    };
  }

  clearGlobalBinding(action: PracticeAction): void {
    this.#patchMapBinding(action, (binding) => ({
      ...binding,
      origin: binding.origin === 'global' ? 'unbound' : binding.origin,
      trigger: binding.origin === 'global' ? null : binding.trigger,
      label: binding.origin === 'global' ? null : binding.label,
      globalTrigger: null,
      globalLabel: null,
    }));
  }

  disableForSong(action: PracticeAction): void {
    if (!this.activeSong) {
      return;
    }
    const songId = this.activeSong.id;
    this.#patchMapBinding(action, (binding) => ({
      ...binding,
      origin: 'disabled',
      trigger: null,
      label: null,
      songOverride: {
        id: `preview-override-${action}`,
        song_id: songId,
        action,
        trigger_spec: null,
        disabled: true,
      },
    }));
  }

  resetSongOverride(action: PracticeAction): void {
    if (!this.activeSong) {
      return;
    }
    this.#patchMapBinding(action, (binding) => ({
      ...binding,
      origin: binding.globalTrigger !== null ? 'global' : 'unbound',
      trigger: binding.globalTrigger,
      label: binding.globalLabel,
      songOverride: null,
    }));
  }

  selectMapPort(portName: string | null): void {
    const connectionState = portName
      ? { Connected: { port_name: portName } }
      : 'Disconnected';
    this.#state = {
      ...this.#state,
      midiPreferredPort: portName,
      midiConnectionState: connectionState,
      midiMap: this.#state.midiMap
        ? {
            ...this.#state.midiMap,
            preferredPort: portName,
            connectionState,
          }
        : null,
    };
  }

  selectSong(songId: string): void {
    const song = this.#state.songs.find((s) => s.id === songId);
    const tracks = this.#state.tracksBySongId[songId] ?? [];
    const nextTrackId = song?.active_track_id ?? tracks[0]?.id ?? null;
    const nextTrack = tracks.find((t) => t.id === nextTrackId) ?? null;
    const songChanged = songId !== this.#state.activeSongId;
    if (nextTrackId !== this.#state.activeTrackId) {
      this.#liveTempoRatio = null;
    }
    this.#state = {
      ...this.#state,
      activeSongId: songId,
      activeTrackId: nextTrackId,
      mixer: {
        ...this.#state.mixer,
        track_volume:
          nextTrack?.volume_override ?? this.#state.defaultTrackVolume,
      },
      // Product decision: armed bindings cancel immediately on song switch.
      midiMap:
        songChanged && this.#state.midiMap
          ? { ...this.#state.midiMap, armedTarget: null }
          : this.#state.midiMap,
    };
  }

  selectTrack(trackId: string): void {
    let nextTrack: Track | null = null;
    for (const list of Object.values(this.#state.tracksBySongId)) {
      const found = list.find((t) => t.id === trackId);
      if (found) {
        nextTrack = found;
        break;
      }
    }
    if (trackId !== this.#state.activeTrackId) {
      this.#liveTempoRatio = null;
    }
    this.#state = {
      ...this.#state,
      activeTrackId: trackId,
      mixer: {
        ...this.#state.mixer,
        track_volume:
          nextTrack?.volume_override ?? this.#state.defaultTrackVolume,
      },
    };
  }

  setTrackVolumeOverride(trackId: string, volumeOverride: number | null): void {
    const nextMap: Record<string, Track[]> = {};
    for (const [songId, list] of Object.entries(this.#state.tracksBySongId)) {
      nextMap[songId] = list.map((track) =>
        track.id === trackId
          ? { ...track, volume_override: volumeOverride }
          : track,
      );
    }
    this.#state = { ...this.#state, tracksBySongId: nextMap };
  }

  setTrackDsp(
    trackId: string,
    dsp: Pick<Track, 'tempo_ratio' | 'pitch_semitones' | 'fine_tune_cents'>,
  ): void {
    const nextMap: Record<string, Track[]> = {};
    for (const [songId, list] of Object.entries(this.#state.tracksBySongId)) {
      nextMap[songId] = list.map((track) =>
        track.id === trackId ? { ...track, ...dsp } : track,
      );
    }
    if (trackId === this.#state.activeTrackId) {
      this.#liveTempoRatio = null;
    }
    this.#state = { ...this.#state, tracksBySongId: nextMap };
  }

  setTrackPitch(
    trackId: string,
    pitchSemitones: number,
    fineTuneCents: number,
  ): void {
    const nextMap: Record<string, Track[]> = {};
    for (const [songId, list] of Object.entries(this.#state.tracksBySongId)) {
      nextMap[songId] = list.map((track) =>
        track.id === trackId
          ? {
              ...track,
              pitch_semitones: pitchSemitones,
              fine_tune_cents: fineTuneCents,
            }
          : track,
      );
    }
    this.#state = { ...this.#state, tracksBySongId: nextMap };
  }

  setLoopBounds(startMs: number, endMs: number): void {
    this.#state = {
      ...this.#state,
      loopBounds: { start_ms: startMs, end_ms: endMs },
    };
  }

  clearLoopBounds(): void {
    this.#state = {
      ...this.#state,
      loopBounds: null,
      loopEnabled: false,
      speedRamp: buildSpeedRampSnapshot(this.#state.speedRamp.config, {
        enabled: false,
      }),
    };
  }

  setLoopEnabled(enabled: boolean): void {
    const nextEnabled = enabled && this.#state.loopBounds !== null;
    this.#state = {
      ...this.#state,
      loopEnabled: nextEnabled,
      speedRamp: nextEnabled
        ? this.#state.speedRamp
        : buildSpeedRampSnapshot(this.#state.speedRamp.config, {
            enabled: false,
          }),
    };
  }

  updateLoopSettings(settings: LoopSettings): void {
    this.#state = { ...this.#state, loopSettings: settings };
  }

  setSpeedRampEnabled(enabled: boolean): void {
    const config = this.#state.speedRamp.config;
    if (!enabled) {
      this.#state = {
        ...this.#state,
        speedRamp: buildSpeedRampSnapshot(config, { enabled: false }),
      };
      return;
    }
    let nextBounds = this.#state.loopBounds;
    if (nextBounds === null) {
      const snapped = autoSnapLoopBounds(
        this.#state.positionMs,
        this.#state.durationMs,
        this.#state.checkpoints,
      );
      if (snapped === null) {
        return;
      }
      nextBounds = snapped;
    }
    this.#liveTempoRatio = config.start_ratio;
    this.#state = {
      ...this.#state,
      loopBounds: nextBounds,
      loopEnabled: true,
      speedRamp: buildSpeedRampSnapshot(config, { enabled: true }),
    };
  }

  updateSpeedRampConfig(config: SpeedRampConfig): void {
    const clamped = clampSpeedRampConfig(config);
    if (this.#state.speedRamp.enabled) {
      this.#liveTempoRatio = clamped.start_ratio;
    }
    this.#state = {
      ...this.#state,
      speedRamp: buildSpeedRampSnapshot(clamped, {
        enabled: this.#state.speedRamp.enabled,
      }),
    };
  }

  setTrackSpeedRamp(trackId: string, config: SpeedRampConfig | null): void {
    const nextMap: Record<string, Track[]> = {};
    for (const [songId, list] of Object.entries(this.#state.tracksBySongId)) {
      nextMap[songId] = list.map((track) =>
        track.id === trackId
          ? {
              ...track,
              ramp_start_ratio: config?.start_ratio ?? null,
              ramp_target_ratio: config?.target_ratio ?? null,
              ramp_step_ratio: config?.step_ratio ?? null,
              ramp_repeats_per_step: config?.repeats_per_step ?? null,
              ramp_bump_mode: config?.bump_mode ?? null,
              ramp_completion_mode: config?.completion_mode ?? null,
            }
          : track,
      );
    }
    this.#state = { ...this.#state, tracksBySongId: nextMap };
  }

  setTrackLoop(
    trackId: string,
    startMs: number | null,
    endMs: number | null,
    settings: LoopSettings | null,
  ): void {
    const nextMap: Record<string, Track[]> = {};
    for (const [songId, list] of Object.entries(this.#state.tracksBySongId)) {
      nextMap[songId] = list.map((track) =>
        track.id === trackId
          ? {
              ...track,
              loop_start_ms: startMs,
              loop_end_ms: endMs,
              loop_repeat_mode: settings?.repeat_mode ?? null,
              loop_gap_ms: settings?.gap_ms ?? null,
              loop_count_in_beats: settings?.count_in_beats ?? null,
            }
          : track,
      );
    }
    this.#state = { ...this.#state, tracksBySongId: nextMap };
  }

  renameSong(id: string, title: string): void {
    this.#state = {
      ...this.#state,
      songs: this.#state.songs.map((song) =>
        song.id === id ? { ...song, title } : song,
      ),
    };
  }

  renameTrack(id: string, label: string): void {
    const nextMap: Record<string, Track[]> = {};
    for (const [songId, list] of Object.entries(this.#state.tracksBySongId)) {
      nextMap[songId] = list.map((track) =>
        track.id === id ? { ...track, label } : track,
      );
    }
    this.#state = { ...this.#state, tracksBySongId: nextMap };
  }

  #speedRampAfterSeek(targetMs: number): SpeedRampSnapshot {
    if (
      this.#state.loopEnabled &&
      this.#state.loopBounds !== null &&
      targetMs > this.#state.loopBounds.end_ms &&
      this.#state.speedRamp.enabled
    ) {
      return buildSpeedRampSnapshot(this.#state.speedRamp.config, {
        enabled: false,
      });
    }
    return this.#state.speedRamp;
  }

  selectCheckpoint(cp: Checkpoint): void {
    this.#state = {
      ...this.#state,
      activeCheckpointId: cp.id,
      positionMs: cp.timestamp_ms,
      speedRamp: this.#speedRampAfterSeek(cp.timestamp_ms),
    };
  }

  transportNav(kind: 'prev' | 'restart' | 'next'): void {
    const sorted = [...this.#state.checkpoints].sort(
      (a, b) => a.timestamp_ms - b.timestamp_ms,
    );
    const currentIdx = Math.max(
      0,
      sorted.findIndex((cp) => cp.id === this.#state.activeCheckpointId),
    );
    const targetIdx =
      kind === 'prev'
        ? Math.max(0, currentIdx - 1)
        : kind === 'next'
          ? Math.min(sorted.length - 1, currentIdx + 1)
          : currentIdx;
    const target = sorted[targetIdx];
    if (target) {
      this.#state = {
        ...this.#state,
        activeCheckpointId: target.id,
        positionMs: target.timestamp_ms,
        speedRamp: this.#speedRampAfterSeek(target.timestamp_ms),
      };
    }
  }

  togglePlayPause(): void {
    this.#state = { ...this.#state, isPlaying: !this.#state.isPlaying };
  }

  seek(targetMs: number): void {
    this.#state = {
      ...this.#state,
      positionMs: targetMs,
      speedRamp: this.#speedRampAfterSeek(targetMs),
    };
  }

  /**
   * Registers preview-mode lifecycle hooks: opens the settings modal when
   * requested by the fixture and wires Map Mode plus keys 1–4 simulated MIDI
   * dispatch feedback. Returns the cleanup function for `onMount`.
   */
  mount({
    openSettings,
    handleMapModeKeys,
    dispatchFeedback,
    dispatchMidiActions,
    isBlocked,
  }: PreviewMountOptions): () => void {
    if (this.#state.initialSettingsOpen) {
      openSettings();
    }
    const handlePreviewKeydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isBlocked?.()) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (handleMapModeKeys(event)) {
        return;
      }
      const simulatedAction = PREVIEW_DISPATCH_KEYS[event.key];
      if (simulatedAction !== undefined) {
        event.preventDefault();
        dispatchMidiActions([simulatedAction]);
      }
    };
    window.addEventListener('keydown', handlePreviewKeydown);
    return () => {
      dispatchFeedback.dispose();
      window.removeEventListener('keydown', handlePreviewKeydown);
    };
  }
}

export function createPreviewSession(mode: PreviewMode): PreviewSession {
  return new PreviewSession(mode);
}
