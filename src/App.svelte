<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import * as api from './lib/api';
  import type {
    Checkpoint,
    ClickSound,
    LoopBounds,
    LoopSettings,
    MixerSettings,
    PlaybackDspParams,
    SpeedRampConfig,
    SpeedRampSnapshot,
    Track,
  } from './lib/api';
  import CheckpointsPanel from './lib/components/CheckpointsPanel.svelte';
  import ConfirmDialog from './lib/components/ConfirmDialog.svelte';
  import EmptyState from './lib/components/EmptyState.svelte';
  import MidiMapDrawer from './lib/components/MidiMapDrawer.svelte';
  import SongsRail from './lib/components/SongsRail.svelte';
  import SettingsModal from './lib/components/SettingsModal.svelte';
  import SpeedRampPanel from './lib/components/SpeedRampPanel.svelte';
  import StageHeader from './lib/components/StageHeader.svelte';
  import TransportDock from './lib/components/TransportDock.svelte';
  import WaveformTimeline from './lib/components/WaveformTimeline.svelte';
  import { formatTimecode } from './lib/format';
  import { installGlobalKeyboardShortcuts } from './lib/keyboard-shortcuts';
  import {
    clampLoopBounds,
    clampLoopSettings,
    clampSpeedRampConfig,
    DEFAULT_LOOP_SETTINGS,
    DEFAULT_SPEED_RAMP_CONFIG,
    formatLoopStatusReadout,
    isDefaultLoopSettings,
    isDefaultSpeedRampConfig,
    MIN_LOOP_SPAN_MS,
    resolveActiveCheckpointBaseBpm,
    resolveLoopBpm,
    resolveTrackLoopBounds,
    resolveTrackLoopSettings,
    resolveTrackSpeedRampConfig,
  } from './lib/loop-contract';
  import { createMidiSessionController } from './lib/midi-session-controller.svelte';
  import { installNativeFileDrop } from './lib/native-file-drop';
  import {
    clampPlaybackDsp,
    DEFAULT_PLAYBACK_DSP,
    DEFAULT_TEMPO_RATIO,
    isDefaultPlaybackDsp,
    resolveTrackDsp,
  } from './lib/playback-dsp';
  import { createPlaybackController } from './lib/playback-controller.svelte';
  import { createWorkspaceController } from './lib/workspace-controller.svelte';
  import {
    createPreviewSession,
    type PreviewSession,
  } from './lib/preview-session.svelte';
  import { resolvePreviewMode } from './lib/preview-fixtures';
  import { createAudioSettingsStore } from './lib/stores/audio-settings.svelte';
  import { createLibraryStore } from './lib/stores/library.svelte';
  import { createMidiBindingsStore } from './lib/stores/midi-bindings.svelte';
  import { createMidiStore } from './lib/stores/midi.svelte';
  import {
    createSettingsStore,
    DEFAULT_SETTINGS_LOADING,
    type SettingFieldMap,
  } from './lib/stores/settings.svelte';
  import {
    DEFAULT_WAVEFORM_WHEEL_MODE,
    type WaveformWheelMode,
  } from './lib/settings-contract';
  import { createTransportStore } from './lib/stores/transport.svelte';
  import {
    applyTheme,
    persistTheme,
    readStoredTheme,
    type ThemeMode,
  } from './lib/theme';
  import { middleTruncatePath } from './lib/waveform-math';

  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
  const previewMode =
    import.meta.env.DEV && typeof window !== 'undefined'
      ? resolvePreviewMode(window.location.search)
      : null;
  const preview: PreviewSession | null = previewMode
    ? createPreviewSession(previewMode)
    : null;

  const library = createLibraryStore(api);
  const transport = createTransportStore(api);
  const audioSettings = createAudioSettingsStore(api);
  const midi = createMidiStore(api);
  const midiBindings = createMidiBindingsStore(api);
  const settings = createSettingsStore(api);

  let sidebarOpen = $state(true);
  let theme = $state<ThemeMode>(readStoredTheme());
  let hoverTimeMs = $state<number | null>(null);
  let isExternalDragOverStage = $state(false);
  let isExternalDragOverLibrary = $state(false);
  let externalDropSongId = $state<string | null>(null);
  let actionErrorMessage = $state<string | null>(null);
  let settingsOpen = $state(false);
  let settingsModalEl = $state<{ open: () => void } | null>(null);

  $effect.pre(() => {
    applyTheme(document.documentElement, theme);
  });

  const workspace = createWorkspaceController({
    api,
    library,
    transport,
    preview,
    getDisplayPositionMs: () => playback.displayPositionMs,
    setSelectedCheckpointId: (id) => {
      playback.setSelectedCheckpointId(id);
    },
    onBeforeSongChange: () => {
      midiSession.cancelArmedCapture();
    },
    clearAllErrors,
    recordUnexpectedError,
  });
  workspace.start();

  let songs = $derived(workspace.songs);
  let tracksBySongId = $derived(workspace.tracksBySongId);
  let offlineTrackIds = $derived(workspace.offlineTrackIds);
  let activeSong = $derived(workspace.activeSong);
  let activeTracks = $derived(workspace.activeTracks);
  let activeTrack = $derived(workspace.activeTrack);
  let checkpoints = $derived(workspace.checkpoints);
  let siblingRelinks = $derived(workspace.siblingRelinks);
  let confirmation = $derived(workspace.confirmation);
  let onlineSiblingTrack = $derived(workspace.onlineSiblingTrack);

  const playback = createPlaybackController({
    transport,
    preview,
    getActiveTrack: () => activeTrack,
    getCheckpoints: () => checkpoints,
    isTrackOffline: (trackId) => library.offlineTrackIds.has(trackId),
    markTrackOffline: (track) => {
      library.markTrackOffline(track);
    },
    markTrackOnline: (trackId) => {
      library.markTrackOnline(trackId);
    },
    clearActionError: () => {
      actionErrorMessage = null;
    },
    setActionError: (message) => {
      actionErrorMessage = message;
    },
    recordUnexpectedError,
  });
  playback.start();

  const midiSession = createMidiSessionController({
    midi,
    midiBindings,
    settings,
    audioSettings,
    preview,
    getActiveSongId: () => activeSong?.id ?? null,
    getActiveTrack: () => activeTrack,
    isTrackReady: () => isTrackReady,
    hasCheckpoints: () => checkpoints.length > 0,
    hasLoopBounds: () => loopBounds !== null,
    isDispatchBlocked: () => confirmation !== null || settingsOpen,
    onTogglePlayPause: () => playback.handleTogglePlayPause(),
    onTransportNav: (kind) => playback.handleTransportNav(kind),
    onToggleLoop: () => handleToggleLoop(),
    clearAllErrors,
  });
  midiSession.startEffects();
  onDestroy(() => {
    trackVolumeSyncSeq += 1;
    dspSyncSeq += 1;
    loopSyncSeq += 1;
    rampSyncSeq += 1;
    workspace.dispose();
    playback.dispose();
    midiSession.dispose();
  });

  let selectedCheckpointId = $derived(playback.selectedCheckpointId);
  let isActiveTrackOffline = $derived(playback.isActiveTrackOffline);
  let isTrackReady = $derived(playback.isTrackReady);
  let waveform = $derived(playback.waveform);
  let isPlaying = $derived(playback.isPlaying);
  let positionMs = $derived(playback.positionMs);
  let transportBaseBpm = $derived(
    activeTrack
      ? resolveActiveCheckpointBaseBpm(
          positionMs,
          activeTrack.default_bpm,
          checkpoints.filter((cp) => cp.track_id === activeTrack.id),
        )
      : null,
  );
  let durationMs = $derived(playback.durationMs);
  let loopBounds = $derived<LoopBounds | null>(
    preview ? preview.loopBounds : transport.loopBounds,
  );
  let loopEnabled = $derived(
    preview ? preview.loopEnabled : transport.loopEnabled,
  );
  let loopSettings = $derived<LoopSettings>(
    preview ? preview.loopSettings : transport.loopSettings,
  );
  let speedRamp = $derived<SpeedRampSnapshot>(
    preview ? preview.speedRamp : transport.speedRamp,
  );
  // Read-only Loop BPM for the settings popover, mirroring the Rust
  // resolve_loop_bpm chain: checkpoint override at/before A, then track
  // default, then 120.
  let loopBpm = $derived(
    loopBounds
      ? resolveLoopBpm(
          loopBounds.start_ms,
          activeTrack?.default_bpm ?? null,
          checkpoints,
        )
      : (activeTrack?.default_bpm ?? 120),
  );
  let mixer = $derived<MixerSettings>(
    preview ? preview.mixer : audioSettings.mixer,
  );
  let clickSound = $derived<ClickSound>(
    preview ? preview.clickSound : audioSettings.clickSound,
  );
  let outputDevices = $derived(
    preview ? preview.outputDevices : [...audioSettings.outputDevices],
  );
  let preferredDevice = $derived(
    preview ? preview.preferredDevice : audioSettings.preferredDevice,
  );
  let activeOutput = $derived(
    preview ? preview.activeOutput : audioSettings.activeOutput,
  );
  let midiMapOpen = $derived(midiSession.midiMapOpen);
  let midiEffectiveBindings = $derived(midiSession.effectiveBindings);
  let midiArmedTarget = $derived(midiSession.armedTarget);
  let midiConnectedPort = $derived(midiSession.connectedPort);
  let dispatchEchoText = $derived(midiSession.dispatchEchoText);
  let midiBoundActions = $derived(midiSession.boundActions);
  let midiBindingsStatus = $derived(midiSession.bindingsStatus);
  // Settings-modal MIDI state: preview fixtures carry their own hardware
  // fixture, production reads the midi store.
  let settingsMidiPorts = $derived(
    preview ? preview.midiPorts : [...midi.ports],
  );
  let settingsMidiConnectedPort = $derived(
    preview ? preview.settingsMidiConnectedPort : midi.connectedPort,
  );
  let settingsMidiPreferredPort = $derived(
    preview ? preview.midiPreferredPort : midi.preferredPort,
  );
  let settingsChordWindowMs = $derived(
    preview ? preview.chordWindowMs : midi.chordWindowMs,
  );
  // Settings-modal practice defaults: preview fixtures carry their own
  // persisted-default fixture, production reads the settings store.
  let settingsDefaultTrackVolume = $derived(
    preview ? preview.defaultTrackVolume : settings.defaultTrackVolume,
  );
  let settingsDefaultCueVolume = $derived(
    preview ? preview.defaultCueVolume : settings.defaultCueVolume,
  );
  let settingsLoading = $derived<Readonly<SettingFieldMap<boolean>>>(
    preview ? DEFAULT_SETTINGS_LOADING : settings.loading,
  );
  // Beat-grid overlay visibility: a visual-only persisted preference. Preview
  // fixtures carry no settings store, so preview mode keeps a local copy to
  // keep the toggle live.
  let previewBeatGridVisible = $state(false);
  let beatGridVisible = $derived(
    preview ? previewBeatGridVisible : settings.waveformBeatGridVisible,
  );
  let previewWaveformWheelMode = $state<WaveformWheelMode>(
    DEFAULT_WAVEFORM_WHEEL_MODE,
  );
  let waveformWheelMode = $derived<WaveformWheelMode>(
    preview ? previewWaveformWheelMode : settings.waveformWheelMode,
  );
  let showInspector = $derived(songs.length > 0 || midiMapOpen);
  let activeErrorMessage = $derived(
    preview
      ? null
      : (actionErrorMessage ??
          library.error?.message ??
          transport.error?.message ??
          audioSettings.error?.message ??
          midi.error?.message ??
          midiBindings.error?.message ??
          settings.error?.message ??
          null),
  );

  function clearAllErrors(): void {
    actionErrorMessage = null;
    library.clearError();
    transport.clearError();
    audioSettings.clearError();
    midi.clearError();
    midiBindings.clearError();
    settings.clearError();
  }

  function recordUnexpectedError(error: unknown): void {
    if (
      !library.error &&
      !transport.error &&
      !audioSettings.error &&
      !midi.error &&
      !midiBindings.error &&
      !settings.error
    ) {
      actionErrorMessage = api.toAppError(error).message;
    }
  }

  /**
   * Opening Settings cancels any armed MIDI capture synchronously — the store
   * arm, the pending chord buffer, and the capture session's armed flag — so
   * no binding can commit while the modal is open. The device listener keeps
   * running; only capture is cancelled, so the live monitor stays up.
   */
  function openSettings(): void {
    midiSession.cancelArmedCapture();
    settingsOpen = true;
    settingsModalEl?.open();
  }

  interface PendingTrackOverride {
    desired: number | null;
    inFlight: boolean;
    hasQueued: boolean;
    queuedValue: number | null;
    promise: Promise<Track | null>;
  }

  let lastSyncedTrackId: string | null = null;
  let trackVolumeSyncSeq = 0;
  const pendingTrackOverrideWrites = new Map<string, PendingTrackOverride>();
  let pendingTrackOverrides = $state<Record<string, number | null>>({});

  let hasTrackVolumeOverride = $derived.by((): boolean => {
    if (activeTrack === null) {
      return false;
    }
    if (!preview && Object.hasOwn(pendingTrackOverrides, activeTrack.id)) {
      return pendingTrackOverrides[activeTrack.id] !== null;
    }
    return activeTrack.volume_override !== null;
  });

  function setPendingTrackOverride(
    trackId: string,
    volumeOverride: number | null,
  ): void {
    pendingTrackOverrides = {
      ...pendingTrackOverrides,
      [trackId]: volumeOverride,
    };
  }

  function clearPendingTrackOverride(trackId: string): void {
    if (!Object.hasOwn(pendingTrackOverrides, trackId)) {
      return;
    }
    const { [trackId]: _removed, ...rest } = pendingTrackOverrides;
    pendingTrackOverrides = rest;
  }

  function effectiveTrackVolume(track: Track | null): number {
    if (!track) {
      return settings.defaultTrackVolume;
    }
    const pending = pendingTrackOverrideWrites.get(track.id);
    const override = pending ? pending.desired : track.volume_override;
    return override ?? settings.defaultTrackVolume;
  }

  /**
   * Persists a track's volume override while coalescing rapid in-flight slider
   * edits: the first write starts immediately and any newer values arriving
   * while it is in flight overwrite a single pending slot drained once the
   * current write settles. Keeping `desired` updated synchronously also lets
   * `t1 -> t2 -> t1` switches apply the pending override instead of stale state.
   */
  function persistTrackVolumeOverride(
    trackId: string,
    volumeOverride: number | null,
  ): Promise<Track | null> {
    const existing = pendingTrackOverrideWrites.get(trackId);
    if (existing?.inFlight) {
      existing.desired = volumeOverride;
      existing.hasQueued = true;
      existing.queuedValue = volumeOverride;
      setPendingTrackOverride(trackId, volumeOverride);
      return existing.promise;
    }
    const entry: PendingTrackOverride = {
      desired: volumeOverride,
      inFlight: true,
      hasQueued: false,
      queuedValue: null,
      promise: Promise.resolve(null),
    };
    pendingTrackOverrideWrites.set(trackId, entry);
    setPendingTrackOverride(trackId, volumeOverride);
    entry.promise = (async () => {
      let nextToSend = volumeOverride;
      let lastResult: Track | null = null;
      try {
        while (true) {
          try {
            lastResult = await workspace.handleSetTrackVolumeOverride(
              trackId,
              nextToSend,
            );
          } catch (error) {
            if (!entry.hasQueued) {
              throw error;
            }
          }
          if (!entry.hasQueued) {
            return lastResult;
          }
          nextToSend = entry.queuedValue;
          entry.hasQueued = false;
        }
      } finally {
        entry.inFlight = false;
        if (pendingTrackOverrideWrites.get(trackId) === entry) {
          pendingTrackOverrideWrites.delete(trackId);
          clearPendingTrackOverride(trackId);
        }
      }
    })();
    return entry.promise;
  }

  interface PendingTrackDsp {
    desired: PlaybackDspParams;
    inFlight: boolean;
    hasQueued: boolean;
    queuedValue: PlaybackDspParams;
    promise: Promise<Track | null>;
  }

  let lastSyncedDspTrackId: string | null = null;
  let hydratedDspTrackId = $state<string | null>(null);
  let dspSyncSeq = 0;
  const pendingTrackDspWrites = new Map<string, PendingTrackDsp>();
  let pendingTrackDsp = $state<Record<string, PlaybackDspParams>>({});
  let pendingTrackTempo = $state<Record<string, number>>({});

  let activeDsp = $derived.by((): PlaybackDspParams => {
    if (!activeTrack) {
      return DEFAULT_PLAYBACK_DSP;
    }
    if (!preview && Object.hasOwn(pendingTrackDsp, activeTrack.id)) {
      return pendingTrackDsp[activeTrack.id];
    }
    return resolveTrackDsp(activeTrack);
  });

  // Live Speed Ramp adjusts engine tempo without overwriting persisted track
  // tempo_ratio, so prefer the hydrated transport tempo when no manual tempo
  // edit is pending.
  let displayTempoRatio = $derived.by((): number => {
    if (!activeTrack) {
      return DEFAULT_TEMPO_RATIO;
    }
    if (preview) {
      return preview.tempoRatio;
    }
    if (Object.hasOwn(pendingTrackTempo, activeTrack.id)) {
      return pendingTrackTempo[activeTrack.id];
    }
    if (
      transport.trackId === activeTrack.id &&
      hydratedDspTrackId === activeTrack.id
    ) {
      return transport.tempoRatio;
    }
    return resolveTrackDsp(activeTrack).tempo_ratio;
  });

  function setPendingTrackDsp(
    trackId: string,
    params: PlaybackDspParams,
    updatesTempo: boolean,
  ): void {
    pendingTrackDsp = {
      ...pendingTrackDsp,
      [trackId]: params,
    };
    if (updatesTempo) {
      pendingTrackTempo = {
        ...pendingTrackTempo,
        [trackId]: params.tempo_ratio,
      };
    }
  }

  function clearPendingTrackDsp(trackId: string): void {
    if (Object.hasOwn(pendingTrackDsp, trackId)) {
      const { [trackId]: _removed, ...rest } = pendingTrackDsp;
      pendingTrackDsp = rest;
    }
    if (Object.hasOwn(pendingTrackTempo, trackId)) {
      const { [trackId]: _removedTempo, ...restTempo } = pendingTrackTempo;
      pendingTrackTempo = restTempo;
    }
  }

  function effectiveTrackDsp(track: Track | null): PlaybackDspParams {
    if (!track) {
      return { ...DEFAULT_PLAYBACK_DSP };
    }
    const pending = pendingTrackDspWrites.get(track.id);
    return pending ? pending.desired : resolveTrackDsp(track);
  }

  function toPersistedTrackDsp(
    trackId: string,
    params: PlaybackDspParams,
  ): {
    trackId: string;
    tempoRatio: number | null;
    pitchSemitones: number | null;
    fineTuneCents: number | null;
  } {
    if (isDefaultPlaybackDsp(params)) {
      return {
        trackId,
        tempoRatio: null,
        pitchSemitones: null,
        fineTuneCents: null,
      };
    }
    return {
      trackId,
      tempoRatio: params.tempo_ratio,
      pitchSemitones: params.pitch_semitones,
      fineTuneCents: params.fine_tune_cents,
    };
  }

  function persistTrackDsp(
    trackId: string,
    params: PlaybackDspParams,
    updatesTempo = true,
  ): Promise<Track | null> {
    const existing = pendingTrackDspWrites.get(trackId);
    if (existing?.inFlight) {
      existing.desired = params;
      existing.hasQueued = true;
      existing.queuedValue = params;
      setPendingTrackDsp(trackId, params, updatesTempo);
      return existing.promise;
    }
    const entry: PendingTrackDsp = {
      desired: params,
      inFlight: true,
      hasQueued: false,
      queuedValue: params,
      promise: Promise.resolve(null),
    };
    pendingTrackDspWrites.set(trackId, entry);
    setPendingTrackDsp(trackId, params, updatesTempo);
    entry.promise = (async () => {
      let nextToSend = params;
      let lastResult: Track | null = null;
      try {
        while (true) {
          try {
            lastResult = await workspace.handleUpdateTrackDsp(
              toPersistedTrackDsp(trackId, nextToSend),
            );
          } catch (error) {
            if (!entry.hasQueued) {
              throw error;
            }
          }
          if (!entry.hasQueued) {
            return lastResult;
          }
          nextToSend = entry.queuedValue;
          entry.hasQueued = false;
        }
      } finally {
        entry.inFlight = false;
        if (pendingTrackDspWrites.get(trackId) === entry) {
          pendingTrackDspWrites.delete(trackId);
          clearPendingTrackDsp(trackId);
        }
      }
    })();
    return entry.promise;
  }

  $effect(() => {
    if (preview) {
      return;
    }
    const track = activeTrack;
    const nextTrackId = track?.id ?? null;
    if (nextTrackId === lastSyncedDspTrackId) {
      return;
    }
    lastSyncedDspTrackId = nextTrackId;
    hydratedDspTrackId = null;
    const seq = ++dspSyncSeq;
    untrack(() => {
      void transport
        .applyPlaybackDsp(
          () => {
            const current = activeTrack;
            const target =
              current && current.id === nextTrackId ? current : track;
            return effectiveTrackDsp(target);
          },
          () => seq === dspSyncSeq,
        )
        .then((snapshot) => {
          if (snapshot !== null && seq === dspSyncSeq) {
            hydratedDspTrackId = nextTrackId;
          }
        })
        .catch(() => {});
    });
  });

  async function handleUpdatePlaybackDsp(
    params: PlaybackDspParams,
  ): Promise<void> {
    const clamped = clampPlaybackDsp(params);
    const targetTrackId = activeTrack?.id ?? null;
    if (preview) {
      if (targetTrackId !== null) {
        await workspace.handleUpdateTrackDsp(
          toPersistedTrackDsp(targetTrackId, clamped),
        );
      }
      return;
    }
    const seq = ++dspSyncSeq;
    const wasHydrated =
      targetTrackId !== null && hydratedDspTrackId === targetTrackId;
    hydratedDspTrackId = null;
    const applyDsp = async (): Promise<void> => {
      try {
        await transport.setPlaybackDsp(clamped);
      } catch (error) {
        if (wasHydrated && seq === dspSyncSeq && targetTrackId !== null) {
          hydratedDspTrackId = targetTrackId;
        }
        throw error;
      }
      if (seq === dspSyncSeq && targetTrackId !== null) {
        hydratedDspTrackId = targetTrackId;
      }
    };
    const ops: Promise<unknown>[] = [applyDsp()];
    if (targetTrackId !== null) {
      ops.push(persistTrackDsp(targetTrackId, clamped, true));
    }
    await Promise.all(ops);
  }

  /**
   * Updates pitch/fine-tune while preserving live Speed Ramp tempo in the
   * audio engine and persisted tempo_ratio on the track record.
   */
  async function handleUpdatePitch(
    pitchSemitones: number,
    fineTuneCents: number,
  ): Promise<void> {
    const targetTrackId = activeTrack?.id ?? null;
    const nextPersisted = clampPlaybackDsp({
      tempo_ratio: activeDsp.tempo_ratio,
      pitch_semitones: pitchSemitones,
      fine_tune_cents: fineTuneCents,
    });
    if (preview) {
      if (targetTrackId !== null) {
        preview.setTrackPitch(
          targetTrackId,
          nextPersisted.pitch_semitones,
          nextPersisted.fine_tune_cents,
        );
      }
      return;
    }
    const nextLive = clampPlaybackDsp({
      tempo_ratio: displayTempoRatio,
      pitch_semitones: pitchSemitones,
      fine_tune_cents: fineTuneCents,
    });
    const seq = ++dspSyncSeq;
    const ops: Promise<unknown>[] = [
      transport.setPlaybackDsp(nextLive).then((snapshot) => {
        if (
          targetTrackId !== null &&
          snapshot.track_id === activeTrack?.id &&
          seq === dspSyncSeq
        ) {
          hydratedDspTrackId = targetTrackId;
        }
      }),
    ];
    if (targetTrackId !== null) {
      ops.push(persistTrackDsp(targetTrackId, nextPersisted, false));
    }
    await Promise.all(ops);
  }

  // --- Loop A–B state, persistence, and hydration ---

  interface LoopState {
    bounds: LoopBounds | null;
    settings: LoopSettings;
  }

  interface PendingTrackLoop {
    desired: LoopState;
    inFlight: boolean;
    hasQueued: boolean;
    queuedValue: LoopState;
    promise: Promise<Track | null>;
  }

  let lastSyncedLoopTrackId: string | null = null;
  let loopSyncSeq = 0;
  const pendingTrackLoopWrites = new Map<string, PendingTrackLoop>();

  function toPersistedTrackLoop(
    trackId: string,
    state: LoopState,
  ): {
    trackId: string;
    startMs: number | null;
    endMs: number | null;
    settings: LoopSettings | null;
  } {
    return {
      trackId,
      startMs: state.bounds?.start_ms ?? null,
      endMs: state.bounds?.end_ms ?? null,
      // Null settings columns represent contract defaults, mirroring the
      // DSP persistence convention.
      settings: isDefaultLoopSettings(state.settings) ? null : state.settings,
    };
  }

  function effectiveTrackLoop(track: Track | null): LoopState {
    if (!track) {
      return { bounds: null, settings: { ...DEFAULT_LOOP_SETTINGS } };
    }
    const pending = pendingTrackLoopWrites.get(track.id);
    if (pending) {
      return pending.desired;
    }
    return {
      bounds: resolveTrackLoopBounds(track),
      settings: resolveTrackLoopSettings(track),
    };
  }

  /**
   * The live loop state, preferring a coalesced in-flight write's desired
   * value so rapid edits never persist a stale half-state (the
   * `update_track_loop` command overwrites all loop columns per call).
   */
  function currentLoopState(): LoopState {
    const track = activeTrack;
    if (track && !preview) {
      const pending = pendingTrackLoopWrites.get(track.id);
      if (pending) {
        return pending.desired;
      }
    }
    return preview
      ? { bounds: preview.loopBounds, settings: preview.loopSettings }
      : {
          bounds: transport.loopBounds,
          settings: transport.loopSettings,
        };
  }

  /**
   * Persists a track's complete loop state while coalescing rapid edits: the
   * first write starts immediately and newer states arriving while it is in
   * flight overwrite a single pending slot drained once the current write
   * settles (mirroring the volume-override and DSP write coalescers).
   */
  function persistTrackLoop(
    trackId: string,
    state: LoopState,
  ): Promise<Track | null> {
    const existing = pendingTrackLoopWrites.get(trackId);
    if (existing?.inFlight) {
      existing.desired = state;
      existing.hasQueued = true;
      existing.queuedValue = state;
      return existing.promise;
    }
    const entry: PendingTrackLoop = {
      desired: state,
      inFlight: true,
      hasQueued: false,
      queuedValue: state,
      promise: Promise.resolve(null),
    };
    pendingTrackLoopWrites.set(trackId, entry);
    entry.promise = (async () => {
      let nextToSend = state;
      let lastResult: Track | null = null;
      try {
        while (true) {
          try {
            lastResult = await workspace.handleUpdateTrackLoop(
              toPersistedTrackLoop(trackId, nextToSend),
            );
          } catch (error) {
            if (!entry.hasQueued) {
              throw error;
            }
          }
          if (!entry.hasQueued) {
            return lastResult;
          }
          nextToSend = entry.queuedValue;
          entry.hasQueued = false;
        }
      } finally {
        entry.inFlight = false;
        if (pendingTrackLoopWrites.get(trackId) === entry) {
          pendingTrackLoopWrites.delete(trackId);
        }
      }
    })();
    return entry.promise;
  }

  /**
   * Hydrates the loaded track's persisted loop bounds and settings into the
   * audio session once its audio finishes loading (the session clears loop
   * bounds on every load). Keyed on the transport's loaded track id rather
   * than the library selection so the push never races the audio load, and
   * guarded by `loopSyncSeq` against stale track switches. The loop always
   * hydrates disabled — enabled state is session-only, never persisted.
   */
  $effect(() => {
    if (preview) {
      return;
    }
    const track = activeTrack;
    const loadedTrackId =
      track !== null && transport.trackId === track.id ? track.id : null;
    if (loadedTrackId === lastSyncedLoopTrackId) {
      return;
    }
    lastSyncedLoopTrackId = loadedTrackId;
    if (loadedTrackId === null) {
      return;
    }
    const seq = ++loopSyncSeq;
    untrack(() => {
      void transport
        .applyLoopState(
          () => {
            const current = activeTrack;
            const target =
              current && current.id === loadedTrackId ? current : track;
            return effectiveTrackLoop(target);
          },
          () => seq === loopSyncSeq,
        )
        .catch(() => {});
    });
  });

  /**
   * Sets loop bounds from any caller (waveform badge drag, checkpoint Loop
   * section, I/O keys). Never starts playback and only enables Loop A–B when
   * explicitly requested via `options.enable` (checkpoint Loop section).
   */
  async function handleSetLoopBounds(
    startMs: number,
    endMs: number,
    options?: { enable?: boolean },
  ): Promise<void> {
    const clamped = clampLoopBounds(startMs, endMs, durationMs);
    if (!clamped) {
      return;
    }
    const enable = options?.enable ?? false;
    const targetTrackId = activeTrack?.id ?? null;
    const next: LoopState = {
      bounds: clamped,
      settings: currentLoopState().settings,
    };
    if (preview) {
      preview.setLoopBounds(clamped.start_ms, clamped.end_ms);
      if (enable && !preview.loopEnabled) {
        preview.setLoopEnabled(true);
      }
      if (targetTrackId !== null) {
        await workspace.handleUpdateTrackLoop(
          toPersistedTrackLoop(targetTrackId, next),
        );
      }
      return;
    }
    const seq = ++loopSyncSeq;
    const persistPromise =
      targetTrackId !== null ? persistTrackLoop(targetTrackId, next) : null;
    if (enable) {
      // Rust rejects set_loop_config(true) when loop_bounds is None, so wait
      // for the bounds update to succeed before enabling. Re-check seq so a
      // track switch, toggle, or clear during the await cannot be overridden.
      // Pass both promises to Promise.all synchronously so a persistence
      // rejection while setLoopBounds is still pending cannot go unhandled.
      const applyBoundsAndEnable = async (): Promise<void> => {
        await transport.setLoopBounds(clamped.start_ms, clamped.end_ms);
        if (seq === loopSyncSeq && !transport.loopEnabled) {
          await transport.setLoopConfig(true);
        }
      };
      const ops: Promise<unknown>[] = [applyBoundsAndEnable()];
      if (persistPromise) {
        ops.push(persistPromise);
      }
      await Promise.all(ops);
      return;
    }
    const ops: Promise<unknown>[] = [
      transport.setLoopBounds(clamped.start_ms, clamped.end_ms),
    ];
    if (persistPromise) {
      ops.push(persistPromise);
    }
    await Promise.all(ops);
  }

  /**
   * Loops a checkpoint section: sets A–B bounds and enables Loop A–B if off,
   * without auto-starting playback.
   */
  function handleLoopSection(startMs: number, endMs: number): Promise<void> {
    return handleSetLoopBounds(startMs, endMs, { enable: true });
  }

  async function handleClearLoopBounds(): Promise<void> {
    const targetTrackId = activeTrack?.id ?? null;
    const next: LoopState = {
      bounds: null,
      settings: currentLoopState().settings,
    };
    if (preview) {
      preview.clearLoopBounds();
      if (targetTrackId !== null) {
        await workspace.handleUpdateTrackLoop(
          toPersistedTrackLoop(targetTrackId, next),
        );
      }
      return;
    }
    loopSyncSeq += 1;
    const ops: Promise<unknown>[] = [transport.clearLoopBounds()];
    if (targetTrackId !== null) {
      ops.push(persistTrackLoop(targetTrackId, next));
    }
    await Promise.all(ops);
  }

  /**
   * Toggles the loop on/off (dock split-button, L key, MIDI LoopToggle).
   * Enabling requires existing bounds; disabling preserves them ghosted.
   * Enabled state is session-only and never persisted or auto-started.
   */
  async function handleToggleLoop(): Promise<void> {
    if (currentLoopState().bounds === null) {
      return;
    }
    if (preview) {
      preview.setLoopEnabled(!preview.loopEnabled);
      return;
    }
    loopSyncSeq += 1;
    await transport.setLoopConfig(!transport.loopEnabled);
  }

  async function handleUpdateLoopSettings(
    settings: LoopSettings,
  ): Promise<void> {
    const clamped = clampLoopSettings(settings);
    const targetTrackId = activeTrack?.id ?? null;
    const next: LoopState = {
      bounds: currentLoopState().bounds,
      settings: clamped,
    };
    if (preview) {
      preview.updateLoopSettings(clamped);
      if (targetTrackId !== null) {
        await workspace.handleUpdateTrackLoop(
          toPersistedTrackLoop(targetTrackId, next),
        );
      }
      return;
    }
    loopSyncSeq += 1;
    const ops: Promise<unknown>[] = [
      transport.setLoopConfig(transport.loopEnabled, clamped),
    ];
    if (targetTrackId !== null) {
      ops.push(persistTrackLoop(targetTrackId, next));
    }
    await Promise.all(ops);
  }

  /**
   * I/O keys: I sets A to the playhead (preserving B when the span stays
   * valid, otherwise moving B to keep the minimum span), O sets B
   * symmetrically. With no existing bounds, I loops to the track end and O
   * loops from the track start. Invalid spans are a no-op.
   */
  function handleSetLoopPoint(point: 'a' | 'b'): void {
    const duration = durationMs;
    if (!Number.isFinite(duration) || duration < MIN_LOOP_SPAN_MS) {
      return;
    }
    const position = Math.max(0, Math.min(duration, Math.round(positionMs)));
    const bounds = currentLoopState().bounds;
    let candidate: { start: number; end: number };
    if (point === 'a') {
      if (bounds && position <= bounds.end_ms - MIN_LOOP_SPAN_MS) {
        candidate = { start: position, end: bounds.end_ms };
      } else if (bounds) {
        candidate = { start: position, end: position + MIN_LOOP_SPAN_MS };
      } else {
        candidate = { start: position, end: duration };
      }
    } else {
      if (bounds && position >= bounds.start_ms + MIN_LOOP_SPAN_MS) {
        candidate = { start: bounds.start_ms, end: position };
      } else if (bounds) {
        candidate = { start: position - MIN_LOOP_SPAN_MS, end: position };
      } else {
        candidate = { start: 0, end: position };
      }
    }
    const clamped = clampLoopBounds(candidate.start, candidate.end, duration);
    if (!clamped) {
      return;
    }
    void handleSetLoopBounds(clamped.start_ms, clamped.end_ms).catch(() => {});
  }

  // --- Speed Ramp state, persistence, and hydration ---

  interface PendingTrackSpeedRamp {
    desired: SpeedRampConfig | null;
    inFlight: boolean;
    hasQueued: boolean;
    queuedValue: SpeedRampConfig | null;
    promise: Promise<Track | null>;
  }

  let lastSyncedRampTrackId: string | null = null;
  let rampSyncSeq = 0;
  const pendingTrackRampWrites = new Map<string, PendingTrackSpeedRamp>();
  let pendingTrackRamp = $state<Record<string, SpeedRampConfig>>({});

  let displayedSpeedRamp = $derived.by((): SpeedRampSnapshot => {
    if (preview || !activeTrack) {
      return speedRamp;
    }
    if (!Object.hasOwn(pendingTrackRamp, activeTrack.id)) {
      return speedRamp;
    }
    return {
      ...speedRamp,
      config: pendingTrackRamp[activeTrack.id],
    };
  });

  function setPendingTrackRamp(trackId: string, config: SpeedRampConfig): void {
    pendingTrackRamp = {
      ...pendingTrackRamp,
      [trackId]: config,
    };
  }

  function clearPendingTrackRamp(trackId: string): void {
    if (!Object.hasOwn(pendingTrackRamp, trackId)) {
      return;
    }
    const { [trackId]: _removed, ...rest } = pendingTrackRamp;
    pendingTrackRamp = rest;
  }

  function effectiveTrackSpeedRampConfig(track: Track | null): SpeedRampConfig {
    if (!track) {
      return { ...DEFAULT_SPEED_RAMP_CONFIG };
    }
    const pending = pendingTrackRampWrites.get(track.id);
    if (pending) {
      return pending.desired ?? { ...DEFAULT_SPEED_RAMP_CONFIG };
    }
    return resolveTrackSpeedRampConfig(track);
  }

  /**
   * Persists a track's Speed Ramp configuration while coalescing rapid edits
   * (mirroring the volume-override, DSP, and loop write coalescers).
   */
  function persistTrackSpeedRamp(
    trackId: string,
    config: SpeedRampConfig | null,
  ): Promise<Track | null> {
    const resolvedConfig = config ?? { ...DEFAULT_SPEED_RAMP_CONFIG };
    const existing = pendingTrackRampWrites.get(trackId);
    if (existing?.inFlight) {
      existing.desired = config;
      existing.hasQueued = true;
      existing.queuedValue = config;
      setPendingTrackRamp(trackId, resolvedConfig);
      return existing.promise;
    }
    const entry: PendingTrackSpeedRamp = {
      desired: config,
      inFlight: true,
      hasQueued: false,
      queuedValue: null,
      promise: Promise.resolve(null),
    };
    pendingTrackRampWrites.set(trackId, entry);
    setPendingTrackRamp(trackId, resolvedConfig);
    entry.promise = (async () => {
      let nextToSend = config;
      let lastResult: Track | null = null;
      try {
        while (true) {
          try {
            lastResult = await workspace.handleUpdateTrackSpeedRamp(
              trackId,
              nextToSend,
            );
          } catch (error) {
            if (!entry.hasQueued) {
              throw error;
            }
          }
          if (!entry.hasQueued) {
            return lastResult;
          }
          nextToSend = entry.queuedValue;
          entry.hasQueued = false;
        }
      } finally {
        entry.inFlight = false;
        if (pendingTrackRampWrites.get(trackId) === entry) {
          pendingTrackRampWrites.delete(trackId);
          clearPendingTrackRamp(trackId);
        }
      }
    })();
    return entry.promise;
  }

  /**
   * Hydrates the loaded track's persisted Speed Ramp config into the audio
   * session once its audio finishes loading. Always hydrates disarmed because
   * enabled state is session-only, never persisted.
   */
  $effect(() => {
    if (preview) {
      return;
    }
    const track = activeTrack;
    const loadedTrackId =
      track !== null && transport.trackId === track.id ? track.id : null;
    if (loadedTrackId === lastSyncedRampTrackId) {
      return;
    }
    lastSyncedRampTrackId = loadedTrackId;
    if (loadedTrackId === null) {
      return;
    }
    const seq = ++rampSyncSeq;
    untrack(() => {
      void transport
        .applySpeedRampState(
          () => {
            const current = activeTrack;
            const target =
              current && current.id === loadedTrackId ? current : track;
            return effectiveTrackSpeedRampConfig(target);
          },
          () => seq === rampSyncSeq,
        )
        .catch(() => {});
    });
  });

  async function handleToggleSpeedRamp(): Promise<void> {
    if (preview) {
      if (!isTrackReady && !preview.speedRamp.enabled) {
        return;
      }
      preview.setSpeedRampEnabled(!preview.speedRamp.enabled);
      return;
    }
    if (!isTrackReady && !transport.speedRamp.enabled) {
      return;
    }
    const targetTrackId = activeTrack?.id ?? null;
    const seq = dspSyncSeq;
    rampSyncSeq += 1;
    const snapshot = transport.speedRamp.enabled
      ? await transport.setSpeedRamp({ enabled: false })
      : await transport.setSpeedRamp({
          enabled: true,
          config: effectiveTrackSpeedRampConfig(activeTrack),
        });
    if (
      targetTrackId !== null &&
      snapshot.track_id === activeTrack?.id &&
      seq === dspSyncSeq
    ) {
      hydratedDspTrackId = targetTrackId;
    }
  }

  async function handleUpdateSpeedRampConfig(
    config: SpeedRampConfig,
  ): Promise<void> {
    const clamped = clampSpeedRampConfig(config);
    const persisted = isDefaultSpeedRampConfig(clamped) ? null : clamped;
    const targetTrackId = activeTrack?.id ?? null;
    if (preview) {
      preview.updateSpeedRampConfig(clamped);
      if (targetTrackId !== null) {
        await workspace.handleUpdateTrackSpeedRamp(targetTrackId, persisted);
      }
      return;
    }
    const seq = dspSyncSeq;
    rampSyncSeq += 1;
    const ops: Promise<unknown>[] = [
      transport
        .setSpeedRamp({
          enabled: transport.speedRamp.enabled,
          config: clamped,
        })
        .then((snapshot) => {
          if (
            targetTrackId !== null &&
            snapshot.track_id === activeTrack?.id &&
            seq === dspSyncSeq
          ) {
            hydratedDspTrackId = targetTrackId;
          }
        }),
    ];
    if (targetTrackId !== null) {
      ops.push(persistTrackSpeedRamp(targetTrackId, persisted));
    }
    await Promise.all(ops);
  }

  // Whenever the active track changes, synchronize live track gain to
  // `track.volume_override ?? settings.defaultTrackVolume` so the previous
  // track's live gain never leaks onto the newly loaded track. Reading
  // `settings.defaultTrackVolume` inside `untrack` preserves the Settings
  // invariant that editing Practice defaults never alters mid-session volume.
  $effect(() => {
    if (preview) {
      return;
    }
    const track = activeTrack;
    const nextTrackId = track?.id ?? null;
    if (nextTrackId === lastSyncedTrackId) {
      return;
    }
    lastSyncedTrackId = nextTrackId;
    const seq = ++trackVolumeSyncSeq;
    untrack(() => {
      void audioSettings.applyTrackVolume(
        () => {
          const current = activeTrack;
          const target =
            current && current.id === nextTrackId ? current : track;
          return effectiveTrackVolume(target);
        },
        () => seq === trackVolumeSyncSeq,
      );
    });
  });

  // Live-session mixer handler: used exclusively by the transport dock
  // Volume & Output popover (track/cue volume sliders and mute toggles).
  // Adjusting Track volume while a track is active persists a per-track
  // volume override without overwriting persisted Practice defaults.
  async function handleUpdateMixer(
    patch: Partial<MixerSettings>,
  ): Promise<void> {
    if (preview) {
      preview.updateMixer(patch);
      if (patch.track_volume !== undefined && activeTrack) {
        preview.setTrackVolumeOverride(activeTrack.id, patch.track_volume);
      }
      return;
    }
    const targetTrackId =
      patch.track_volume !== undefined ? (activeTrack?.id ?? null) : null;
    if (patch.track_volume !== undefined) {
      trackVolumeSyncSeq += 1;
    }
    const ops: Promise<unknown>[] = [audioSettings.updateMixer(patch)];
    if (targetTrackId !== null && patch.track_volume !== undefined) {
      ops.push(persistTrackVolumeOverride(targetTrackId, patch.track_volume));
    }
    await Promise.all(ops);
  }

  async function handleResetTrackVolumeOverride(): Promise<void> {
    if (preview) {
      if (activeTrack) {
        preview.setTrackVolumeOverride(activeTrack.id, null);
      }
      preview.updateMixer({ track_volume: preview.defaultTrackVolume });
      return;
    }
    const targetTrackId = activeTrack?.id ?? null;
    const nextTrack = settings.defaultTrackVolume;
    trackVolumeSyncSeq += 1;
    const ops: Promise<unknown>[] = [
      audioSettings.updateMixer({ track_volume: nextTrack }),
    ];
    if (targetTrackId !== null) {
      ops.push(persistTrackVolumeOverride(targetTrackId, null));
    }
    await Promise.all(ops);
  }

  async function handleResetVolumesToDefaults(): Promise<void> {
    if (preview) {
      if (activeTrack && activeTrack.volume_override !== null) {
        preview.setTrackVolumeOverride(activeTrack.id, null);
      }
      preview.updateMixer({
        track_volume: preview.defaultTrackVolume,
        cue_volume: preview.defaultCueVolume,
      });
      return;
    }
    const targetTrack = activeTrack;
    const nextTrack = settings.defaultTrackVolume;
    const nextCue = settings.defaultCueVolume;
    const shouldClearOverride =
      targetTrack !== null &&
      (targetTrack.volume_override !== null ||
        pendingTrackOverrideWrites.has(targetTrack.id));
    trackVolumeSyncSeq += 1;
    const ops: Promise<unknown>[] = [
      audioSettings.updateMixer({
        track_volume: nextTrack,
        cue_volume: nextCue,
      }),
    ];
    if (shouldClearOverride) {
      ops.push(persistTrackVolumeOverride(targetTrack.id, null));
    }
    await Promise.all(ops);
  }

  /**
   * Practice-defaults persistence handler: saves default track/cue volumes
   * for future launches via the settings store without altering active live
   * session mixer levels or mute state.
   */
  async function handleDefaultVolumeChange(
    patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
  ): Promise<void> {
    if (preview) {
      preview.updateDefaultVolume(patch);
      return;
    }
    if (patch.track_volume !== undefined) {
      await settings.setDefaultTrackVolume(patch.track_volume);
    }
    if (patch.cue_volume !== undefined) {
      await settings.setDefaultCueVolume(patch.cue_volume);
    }
  }

  /**
   * Beat-grid overlay toggle: persists the visual-only preference via the
   * settings store. Write failures surface through the store's error state,
   * which feeds the active error strip.
   */
  function handleToggleBeatGrid(visible: boolean): void {
    if (preview) {
      previewBeatGridVisible = visible;
      return;
    }
    void settings.setWaveformBeatGridVisible(visible).catch(() => {});
  }

  /**
   * Waveform vertical-wheel mode: persists `'zoom'` or `'pan'` via the
   * settings store. Write failures surface through the store's error state,
   * which feeds the active error strip.
   */
  async function handleWaveformWheelModeChange(
    mode: WaveformWheelMode,
  ): Promise<void> {
    if (preview) {
      previewWaveformWheelMode = mode;
      return;
    }
    await settings.setWaveformWheelMode(mode);
  }

  async function handleSelectClickSound(sound: ClickSound): Promise<void> {
    if (preview) {
      preview.selectClickSound(sound);
      return;
    }
    await audioSettings.setClickSound(sound);
  }

  async function handleSelectOutputDevice(
    deviceName: string | null,
  ): Promise<void> {
    if (preview) {
      preview.selectOutputDevice(deviceName);
      return;
    }
    await audioSettings.selectOutputDevice(deviceName);
  }

  function handleRevealInFinder(path: string): void {
    if (preview) {
      return;
    }
    clearAllErrors();
    void api.revealInFinder(path).catch((error) => {
      recordUnexpectedError(error);
    });
  }

  // MIDI settings handlers for the settings modal: preview sessions mutate
  // fixture state, production goes through the midi/settings stores.
  async function handleSelectMidiPort(portName: string | null): Promise<void> {
    if (preview) {
      preview.selectMidiPort(portName);
      return;
    }
    await midi.selectPort(portName);
    // Persist the preference only after the runtime accepts the selection;
    // a failed persist surfaces via the settings store error state and
    // leaves the active connection untouched.
    await settings.setPreferredPort(portName);
  }

  /**
   * Explicit disconnect policy: drop the live session, latch a
   * user-initiated disconnect in the Rust bridge, and clear the runtime's
   * preferred-port pin (the Rust disconnect command resets it to none),
   * then clear the saved preference so the next launch does not re-pin the
   * port. While the latch holds, reconcile triggers (modal refresh, Map
   * Mode entry, mount, hot-plug return) stay disconnected for the rest of
   * the session; an explicit port selection clears the latch and sets a
   * fresh pin. Persist-only-after-runtime-accepts: a failed disconnect
   * leaves the saved preference untouched.
   */
  async function handleDisconnectMidiPort(): Promise<void> {
    if (preview) {
      preview.disconnectMidiPort();
      return;
    }
    await midi.disconnectPort();
    await settings.setPreferredPort(null);
  }

  /**
   * Chord-window dual-write: persist first via the settings store, then
   * apply to the runtime (mirroring the startup ordering). A failed persist
   * leaves the runtime untouched; a runtime failure after a successful
   * persist leaves the saved value in place to apply on the next launch,
   * surfaces via the midi store error state, and keeps the previous window
   * live in the meantime.
   */
  async function handleChordWindowChange(windowMs: number): Promise<void> {
    if (preview) {
      preview.setChordWindowMs(windowMs);
      return;
    }
    await settings.setChordWindowMs(windowMs);
    await midi.setChordWindow(windowMs);
  }

  function handleSelectTheme(mode: ThemeMode): void {
    theme = mode;
    persistTheme(mode);
  }

  onMount(() => {
    if (preview) {
      return;
    }

    // Hydration-independent startup loads fire immediately, exactly as before
    // settings existed, so their error handling never races user actions.
    void Promise.allSettled([
      workspace.refreshWorkspace(),
      audioSettings.refreshOutputDevices(),
      audioSettings.syncDefaultOutput(),
    ]);

    let audioOutputUnlisten: api.UnlistenFn | null = null;
    let audioListenerDisposed = false;
    void api
      .onAudioOutputChanged((info) => {
        if (audioListenerDisposed) {
          return;
        }
        void audioSettings.handleOutputChanged(info);
      })
      .then((unlisten) => {
        if (audioListenerDisposed) {
          unlisten();
          return;
        }
        audioOutputUnlisten = unlisten;
      })
      .catch(() => {});

    midiSession.startSession();

    const uninstallFileDrop = installNativeFileDrop({
      getActiveSongId: () => activeSong?.id ?? null,
      onHoverChange: ({ songId, overStage, overLibraryRail }) => {
        externalDropSongId = songId;
        isExternalDragOverStage = overStage;
        isExternalDragOverLibrary = overLibraryRail;
      },
      onDrop: (paths, target) => {
        void workspace.handleFileDrop(paths, target).catch(() => {});
      },
    });

    const uninstallShortcuts = installGlobalKeyboardShortcuts({
      isBlocked: () => confirmation !== null,
      isTrackReady: () => isTrackReady,
      hasCheckpoints: () => checkpoints.length > 0,
      onMapModeKey: midiSession.handleMapModeKeys,
      onImportAudio: () => {
        void workspace.handleImportAudioDialog().catch(() => {});
      },
      onTogglePlayPause: () => {
        void handleTogglePlayPause().catch(() => {});
      },
      onAddCheckpoint: () => {
        void workspace.handleAddCheckpoint().catch(() => {});
      },
      onRestartCheckpoint: () => {
        void handleTransportNav('restart').catch(() => {});
      },
      onPreviousCheckpoint: () => {
        void handleTransportNav('prev').catch(() => {});
      },
      onNextCheckpoint: () => {
        void handleTransportNav('next').catch(() => {});
      },
      onSetLoopPoint: (point) => {
        handleSetLoopPoint(point);
      },
      onToggleLoop: () => {
        void handleToggleLoop().catch(() => {});
      },
    });

    return () => {
      audioListenerDisposed = true;
      audioOutputUnlisten?.();
      audioOutputUnlisten = null;
      uninstallFileDrop();
      uninstallShortcuts();
    };
  });

  onMount(() => {
    if (!preview) {
      return;
    }
    return preview.mount({
      openSettings,
      handleMapModeKeys: midiSession.handleMapModeKeys,
      dispatchFeedback: midiSession.dispatchFeedback,
      dispatchMidiActions: midiSession.dispatchMidiActions,
      isBlocked: () => confirmation !== null,
    });
  });

  function handleSelectCheckpoint(cp: Checkpoint): Promise<void> {
    return playback.handleSelectCheckpoint(cp);
  }

  function handleTransportNav(
    kind: 'prev' | 'restart' | 'next',
  ): Promise<void> {
    return playback.handleTransportNav(kind);
  }

  function handleTogglePlayPause(): Promise<void> {
    return playback.handleTogglePlayPause();
  }

  function handleSeek(targetMs: number): Promise<void> {
    return playback.handleSeek(targetMs);
  }
</script>

<div class="app-shell">
  <TransportDock
    hasTrack={isTrackReady}
    {isPlaying}
    {positionMs}
    hasCheckpoints={checkpoints.length > 0}
    {sidebarOpen}
    {mixer}
    defaultTrackVolume={settingsDefaultTrackVolume}
    defaultCueVolume={settingsDefaultCueVolume}
    loadingDefaults={settingsLoading.defaultTrackVolume ||
      settingsLoading.defaultCueVolume}
    activeTrackId={activeTrack?.id ?? null}
    {hasTrackVolumeOverride}
    baseBpm={transportBaseBpm}
    tempoRatio={displayTempoRatio}
    pitchSemitones={activeDsp.pitch_semitones}
    fineTuneCents={activeDsp.fine_tune_cents}
    {loopBounds}
    {loopEnabled}
    {loopSettings}
    {loopBpm}
    speedRampEnabled={speedRamp.enabled}
    speedRampCurrentPass={speedRamp.current_pass}
    speedRampTotalPasses={speedRamp.total_passes}
    {clickSound}
    {outputDevices}
    {preferredDevice}
    {activeOutput}
    {midiMapOpen}
    showMidiMap={preview === null || preview.showMidiMap}
    {midiBoundActions}
    midiArmedAction={midiArmedTarget?.action ?? null}
    midiDispatchPulse={midiSession.dispatchFeedback.current}
    {settingsOpen}
    initialVolumeOpen={preview?.initialVolumeOpen ?? false}
    onToggleSidebar={() => {
      sidebarOpen = !sidebarOpen;
    }}
    onTogglePlayPause={() => void handleTogglePlayPause().catch(() => {})}
    onPreviousCheckpoint={() => void handleTransportNav('prev').catch(() => {})}
    onRestartCheckpoint={() =>
      void handleTransportNav('restart').catch(() => {})}
    onNextCheckpoint={() => void handleTransportNav('next').catch(() => {})}
    onUpdateMixer={handleUpdateMixer}
    onResetTrackVolumeOverride={handleResetTrackVolumeOverride}
    onResetToDefaults={handleResetVolumesToDefaults}
    onUpdatePlaybackDsp={handleUpdatePlaybackDsp}
    onUpdatePitch={handleUpdatePitch}
    onToggleLoop={() => void handleToggleLoop().catch(() => {})}
    onUpdateLoopSettings={handleUpdateLoopSettings}
    onClearLoopBounds={handleClearLoopBounds}
    onToggleSpeedRamp={() => void handleToggleSpeedRamp().catch(() => {})}
    onSelectClickSound={handleSelectClickSound}
    onSelectOutputDevice={handleSelectOutputDevice}
    onRefreshOutputDevices={preview
      ? () => {}
      : () => audioSettings.refreshOutputDevices()}
    onToggleMidiMap={midiSession.toggleMidiMapMode}
    onOpenSettings={openSettings}
    onArmMidiAction={midiSession.handleDockArmMidiAction}
  />

  {#if midiMapOpen}
    <div class="midi-map-banner" role="region" aria-label="MIDI Map Mode">
      <div class="midi-map-banner-left">
        <span class="midi-map-banner-dot" aria-hidden="true"></span>
        <span class="midi-map-banner-title">MIDI MAP MODE</span>
        <span class="midi-map-banner-copy">
          {#if midiArmedTarget}
            Press a MIDI key, chord, or pedal to bind.
          {:else}
            Click any highlighted control or action row to bind
          {/if}
        </span>
      </div>
      <button
        type="button"
        class="midi-map-done-btn"
        onclick={() => midiSession.exitMidiMapMode(true)}
      >
        <span class="midi-map-done-pill">Done (Esc)</span>
      </button>
    </div>
  {/if}

  <div
    class="workspace-grid"
    class:is-rail-collapsed={!sidebarOpen}
    class:is-empty={!showInspector}
  >
    {#if sidebarOpen}
      <div id="songs-rail" class="rail-pane">
        <SongsRail
          {songs}
          {tracksBySongId}
          activeSongId={activeSong?.id ?? null}
          activeTrackId={activeTrack?.id ?? null}
          {offlineTrackIds}
          {externalDropSongId}
          isLibraryDropTarget={isExternalDragOverLibrary}
          recentlyUpdatedSongId={workspace.recentlyUpdatedSongId}
          onSelectSong={(id) =>
            void workspace.handleSelectSong(id).catch(() => {})}
          onSelectTrack={(id) =>
            void workspace.handleSelectTrack(id).catch(() => {})}
          onRenameSong={(id, title) => workspace.handleRenameSong(id, title)}
          onRenameTrack={(id, label) => workspace.handleRenameTrack(id, label)}
          onAddVersion={(id) =>
            void workspace.handleImportAudioDialog(id).catch(() => {})}
          onMoveTrack={(trackId, targetSongId) =>
            workspace.handleMoveTrack(trackId, targetSongId)}
          onDeleteTrack={(trackId) => workspace.handleDeleteTrack(trackId)}
          onDeleteSong={(songId) => workspace.handleDeleteSong(songId)}
          onRevealInFinder={handleRevealInFinder}
          onImportAudio={() =>
            void workspace.handleImportAudioDialog().catch(() => {})}
        />
      </div>
    {/if}

    <main class="center-stage">
      {#if activeErrorMessage}
        <div role="status" class="error-strip">
          <span>{activeErrorMessage}</span>
          <button
            type="button"
            class="relink-dismiss-btn"
            onclick={clearAllErrors}
          >
            Dismiss
          </button>
        </div>
      {/if}

      {#if songs.length === 0 || !activeSong}
        <EmptyState
          isDragOver={isExternalDragOverStage}
          onImportAudio={() =>
            void workspace.handleImportAudioDialog().catch(() => {})}
          onConfigureMidi={midiSession.handleConfigureMidi}
        />
      {:else}
        <StageHeader
          song={activeSong}
          tracks={activeTracks}
          {activeTrack}
          {offlineTrackIds}
          onSelectTrack={(id) =>
            void workspace.handleSelectTrack(id).catch(() => {})}
          onRenameTrack={(id, label) => workspace.handleRenameTrack(id, label)}
          onAddVersion={(id) =>
            void workspace.handleImportAudioDialog(id).catch(() => {})}
          onDeleteTrack={(trackId) => workspace.handleDeleteTrack(trackId)}
          onRevealInFinder={handleRevealInFinder}
          onChangeTrackBpm={(trackId, bpm) =>
            workspace.handleChangeTrackBpm(trackId, bpm)}
        />

        {#if isActiveTrackOffline && activeTrack}
          <div role="alert" class="offline-banner">
            <div class="offline-banner-info">
              <svg
                class="offline-banner-icon"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 2L14.5 13.5H1.5L8 2Z"
                  stroke="currentColor"
                  stroke-width="1.45"
                  stroke-linejoin="round"
                />
                <path
                  d="M8 6.2V9.5"
                  stroke="currentColor"
                  stroke-width="1.45"
                  stroke-linecap="round"
                />
                <circle cx="8" cy="11.6" r="0.8" fill="currentColor" />
              </svg>
              <p class="offline-banner-text" title={activeTrack.file_path}>
                <span class="offline-banner-label">Audio file offline:</span>
                <span class="offline-banner-path tabular-nums">
                  {middleTruncatePath(activeTrack.file_path, 52)}
                </span>
              </p>
            </div>

            <div class="offline-banner-actions">
              {#if onlineSiblingTrack}
                <button
                  type="button"
                  class="offline-switch-link"
                  title="Switch to {onlineSiblingTrack.label}"
                  onclick={() =>
                    void workspace.handleSelectTrack(onlineSiblingTrack.id)}
                >
                  Switch to {onlineSiblingTrack.label}
                </button>
              {/if}
              <button
                type="button"
                class="offline-retry-btn"
                onclick={() => void workspace.handleRetryOffline()}
              >
                Retry
              </button>
              <button
                type="button"
                class="offline-relocate-btn"
                onclick={() => void workspace.handleRelocateActiveTrack()}
              >
                Relocate file…
              </button>
            </div>
          </div>
        {/if}

        {#if siblingRelinks}
          <div role="status" class="relink-toast">
            <span>
              Found {siblingRelinks.matches.length} other missing
              {siblingRelinks.matches.length === 1 ? 'file' : 'files'} in this folder.
            </span>
            <div class="relink-toast-actions">
              <button
                type="button"
                class="relink-all-btn"
                onclick={() => void workspace.handleRelinkAllSiblings()}
              >
                Relink all
              </button>
              <button
                type="button"
                class="relink-dismiss-btn"
                onclick={() => workspace.dismissSiblingRelinks()}
              >
                Dismiss
              </button>
            </div>
          </div>
        {/if}

        <WaveformTimeline
          trackId={activeTrack?.id ?? null}
          {waveform}
          {positionMs}
          {durationMs}
          {checkpoints}
          activeCheckpointId={selectedCheckpointId}
          trackDefaultBpm={activeTrack?.default_bpm ?? null}
          isOffline={isActiveTrackOffline}
          {theme}
          {beatGridVisible}
          wheelMode={waveformWheelMode}
          {loopBounds}
          {loopEnabled}
          onUpdateLoopBounds={(startMs, endMs) =>
            void handleSetLoopBounds(startMs, endMs).catch(() => {})}
          onSeek={(ms) => void handleSeek(ms)}
          onSelectCheckpoint={(cp) => void handleSelectCheckpoint(cp)}
          onUpdateCheckpoint={(checkpointId, patch) =>
            workspace.handleUpdateCheckpoint(checkpointId, patch)}
          onHoverTimeChange={(ms) => {
            hoverTimeMs = ms;
          }}
        />
      {/if}
    </main>

    {#if showInspector}
      <div class="inspector-pane">
        {#if midiMapOpen}
          <MidiMapDrawer
            activeSongId={activeSong?.id ?? null}
            activeSongTitle={activeSong?.title ?? null}
            effectiveBindings={midiEffectiveBindings}
            bindingsStatus={midiBindingsStatus}
            armedTarget={midiArmedTarget}
            ports={preview?.midiMap?.ports ?? midi.ports}
            connectionState={preview?.midiMap?.connectionState ?? midi.status}
            preferredPort={preview?.midiMap?.preferredPort ??
              midi.preferredPort}
            monitorEntries={preview?.midiMap?.monitorEntries ??
              midi.monitorEntries}
            scope={midiSession.midiMapScope}
            onScopeChange={(next) => {
              midiSession.midiMapScope = next;
            }}
            onArmAction={midiSession.armMidiActionInScope}
            onCancelArm={midiSession.handleCancelMidiArm}
            onClearGlobal={midiSession.handleClearGlobalBinding}
            onDisableForSong={midiSession.handleDisableForSong}
            onResetSongOverride={midiSession.handleResetSongOverride}
            onSelectPort={midiSession.handleMapSelectPort}
            onRefreshPorts={preview
              ? () => {}
              : midiSession.refreshMidiConnection}
          />
        {:else}
          <CheckpointsPanel
            {checkpoints}
            activeCheckpointId={selectedCheckpointId}
            hasActiveTrack={activeTrack !== null}
            {durationMs}
            trackDefaultBpm={activeTrack?.default_bpm ?? null}
            {beatGridVisible}
            onSelectCheckpoint={(cp) => void handleSelectCheckpoint(cp)}
            onAddCheckpoint={() => workspace.handleAddCheckpoint()}
            onUpdateCheckpoint={(checkpointId, patch) =>
              workspace.handleUpdateCheckpoint(checkpointId, patch)}
            onDeleteCheckpoint={(checkpointId) =>
              workspace.handleDeleteCheckpoint(checkpointId)}
            onToggleBeatGrid={handleToggleBeatGrid}
            onLoopSection={isTrackReady
              ? (startMs, endMs) =>
                  void handleLoopSection(startMs, endMs).catch(() => {})
              : undefined}
          />
          {#if speedRamp.enabled}
            <SpeedRampPanel
              snapshot={displayedSpeedRamp}
              disabled={!isTrackReady}
              {isPlaying}
              onUpdateConfig={(config) =>
                void handleUpdateSpeedRampConfig(config).catch(() => {})}
              onClose={() => {
                if (speedRamp.enabled) {
                  void handleToggleSpeedRamp().catch(() => {});
                }
              }}
            />
          {/if}
        {/if}
      </div>
    {/if}
  </div>

  <footer class="bottom-bar">
    <div class="bottom-left">
      {#if midiMapOpen}
        <span class="midi-mode-status">
          <span class="status-dot midi-mode-status-dot" aria-hidden="true"
          ></span>
          <span>
            {#if midiArmedTarget}
              Listening for MIDI input — press Esc to cancel
            {:else}
              MIDI Map Mode — press Esc to exit
            {/if}
          </span>
        </span>
      {:else if isActiveTrackOffline}
        <span class="offline-status">
          <span class="status-dot offline-status-dot" aria-hidden="true"></span>
          <span>File unreachable — checkpoints preserved</span>
        </span>
      {:else if dispatchEchoText !== null}
        <!-- Active MIDI Trigger echo (DESIGN.md — Active MIDI Trigger): the left slot
             momentarily shows the trigger instead of the cursor readout. -->
        <span class="cursor-readout tabular-nums">{dispatchEchoText}</span>
      {:else}
        <span id="bottom-cursor-readout" class="cursor-readout tabular-nums">
          {#if activeTrack}
            Cursor {formatTimecode(
              hoverTimeMs ?? positionMs,
            )}{#if loopBounds !== null}{'  ·  '}{formatLoopStatusReadout(
                loopBounds,
              )}{/if}
          {:else}
            Ready
          {/if}
        </span>
      {/if}
    </div>

    <div class="bottom-right">
      <div class="keycap-hints">
        {#if midiMapOpen}
          <span class="keycap-hint tabular-nums">
            <kbd class="keycap">Esc</kbd>
            <span>Exit MIDI Map</span>
          </span>
        {:else}
          <span class="keycap-hint tabular-nums">
            <kbd class="keycap">{isMac ? '⌘O' : 'Ctrl+O'}</kbd>
            <span>Import</span>
          </span>
          {#if isTrackReady}
            <span class="keycap-hint tabular-nums">
              <kbd class="keycap">Space</kbd>
              <span>Play</span>
            </span>
            <span class="keycap-hint tabular-nums">
              <kbd class="keycap">M</kbd>
              <span>Checkpoint</span>
            </span>
            <span class="keycap-hint tabular-nums">
              <kbd class="keycap">R</kbd>
              <span>Restart</span>
            </span>
            <span class="keycap-hint tabular-nums">
              <kbd class="keycap">[ / ]</kbd>
              <span>Checkpoints</span>
            </span>
          {/if}
        {/if}
      </div>

      <div class="bottom-output">
        {#if midiMapOpen}
          <span
            class="status-dot bottom-output-dot"
            class:is-midi-connected={midiConnectedPort !== null}
            aria-hidden="true"
          ></span>
          <span class="bottom-output-name tabular-nums">
            {midiConnectedPort ?? 'No MIDI input'}
          </span>
        {:else}
          <span
            class="status-dot bottom-output-dot"
            class:is-connected={activeOutput !== null}
            aria-hidden="true"
          ></span>
          <span class="bottom-output-name tabular-nums">
            {activeOutput?.device_name ?? preferredDevice ?? 'System default'}
          </span>
        {/if}
      </div>

      {#if !midiMapOpen && midiConnectedPort !== null}
        <!-- Normal-mode MIDI status (DESIGN.md — Layout, Bottom Contextual Action Bar).
             The dot is keyed on the feedback sequence so a retrigger
             re-fires the dispatch flash (DESIGN.md — Active MIDI Trigger). -->
        <div class="bottom-output bottom-midi-status">
          {#key midiSession.dispatchFeedback.current?.seq ?? 0}
            <span
              class="status-dot bottom-output-dot is-midi-connected"
              class:is-dispatch-pulsing={midiSession.dispatchFeedback
                .current !== null}
              aria-hidden="true"
            ></span>
          {/key}
          <span class="bottom-output-name tabular-nums">
            {midiConnectedPort}
          </span>
        </div>
      {/if}
    </div>
  </footer>

  <SettingsModal
    bind:this={settingsModalEl}
    {clickSound}
    {outputDevices}
    {preferredDevice}
    {activeOutput}
    loadingDevices={preview === null && audioSettings.loadingDevices}
    midiPorts={settingsMidiPorts}
    midiConnectedPort={settingsMidiConnectedPort}
    midiPreferredPort={settingsMidiPreferredPort}
    chordWindowMs={settingsChordWindowMs}
    loadingMidiPorts={preview === null && midi.loadingPorts}
    defaultTrackVolume={settingsDefaultTrackVolume}
    defaultCueVolume={settingsDefaultCueVolume}
    {waveformWheelMode}
    {settingsLoading}
    {theme}
    onDefaultVolumeChange={handleDefaultVolumeChange}
    onWaveformWheelModeChange={handleWaveformWheelModeChange}
    onSelectClickSound={handleSelectClickSound}
    onSelectOutputDevice={handleSelectOutputDevice}
    onRefreshOutputDevices={preview
      ? () => {}
      : () => audioSettings.refreshOutputDevices()}
    onSelectMidiPort={handleSelectMidiPort}
    onDisconnectMidiPort={handleDisconnectMidiPort}
    onRefreshMidiPorts={preview ? () => {} : midiSession.refreshMidiConnection}
    onChordWindowChange={handleChordWindowChange}
    onSelectTheme={handleSelectTheme}
    onExportLibrary={() => workspace.handleExportLibrary()}
    onImportLibrary={() => workspace.handleImportLibrary()}
    onClose={() => {
      settingsOpen = false;
    }}
  />

  <ConfirmDialog
    {confirmation}
    onCancel={workspace.cancelConfirmation}
    onConfirm={(pending) => workspace.handleConfirmDialogSubmit(pending)}
  />
</div>

<style>
  .app-shell {
    height: 100%;
    width: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--color-surface-canvas);
    color: var(--color-ink-primary);
  }

  .midi-map-banner {
    height: 24px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    padding: 0 var(--space-md);
    background: var(--color-surface-midi-banner);
    border-bottom: 1px solid var(--color-border-midi-banner);
  }

  .midi-map-banner-left {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    min-width: 0;
    overflow: hidden;
  }

  .midi-map-banner-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    background: var(--color-accent-midi);
    flex: none;
  }

  .midi-map-banner-title {
    font-family: var(--font-mono);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-ink-primary);
    flex: none;
  }

  .midi-map-banner-copy {
    font-family: var(--font-mono);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .midi-map-done-btn {
    height: 24px;
    min-width: 24px;
    padding: 3px 0;
    border: 0;
    background: transparent;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    cursor: pointer;
  }

  .midi-map-done-pill {
    height: 18px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-accent-midi);
    background: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-family: var(--font-mono);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
  }

  .midi-map-done-btn:hover .midi-map-done-pill {
    background: var(--color-surface-hover);
  }

  .workspace-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 248px minmax(0, 1fr) 280px;
    grid-template-rows: minmax(0, 1fr);
  }

  .workspace-grid.is-empty {
    grid-template-columns: 248px minmax(0, 1fr);
  }

  .workspace-grid.is-rail-collapsed {
    grid-template-columns: minmax(0, 1fr) 280px;
  }

  .workspace-grid.is-rail-collapsed.is-empty {
    grid-template-columns: minmax(0, 1fr);
  }

  .rail-pane,
  .inspector-pane {
    min-height: 0;
    height: 100%;
  }

  .inspector-pane {
    display: flex;
    flex-direction: column;
  }

  .center-stage {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--color-surface-canvas);
  }

  .offline-banner {
    height: 40px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-md);
    gap: var(--space-sm);
    background: color-mix(
      in srgb,
      var(--color-accent-error) 14%,
      var(--color-surface-canvas)
    );
    border-bottom: 1px solid
      color-mix(in srgb, var(--color-accent-error) 45%, transparent);
  }

  .offline-banner-info {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    min-width: 0;
  }

  .offline-banner-icon {
    color: var(--color-accent-error);
    flex: none;
  }

  .offline-banner-text {
    margin: 0;
    font-size: var(--text-body-sm-size);
    color: var(--color-ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .offline-banner-label {
    font-weight: 500;
    color: var(--color-accent-error);
  }

  .offline-banner-path {
    margin-left: var(--space-xs);
    font-size: var(--text-keycap-size);
    color: var(--color-ink-primary);
    user-select: text;
    -webkit-user-select: text;
  }

  .offline-banner-actions {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    flex: none;
  }

  .offline-switch-link {
    border: 0;
    background: transparent;
    padding: 0;
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-muted);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .offline-switch-link:hover {
    color: var(--color-ink-primary);
  }

  .offline-retry-btn {
    height: 26px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-primary);
    font-size: var(--text-label-sm-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .offline-retry-btn:hover {
    background: var(--color-surface-hover);
  }

  .offline-relocate-btn {
    height: 26px;
    padding: 0 var(--space-sm);
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--color-accent-error);
    color: var(--color-accent-on-error);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .relink-toast,
  .error-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px var(--space-md);
    font-size: var(--text-body-sm-size);
    border-bottom: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
  }

  .error-strip {
    color: var(--color-accent-error);
  }

  .relink-toast-actions {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .relink-all-btn,
  .relink-dismiss-btn {
    height: 24px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-primary);
    font-size: var(--text-label-sm-size);
    cursor: pointer;
  }

  .bottom-bar {
    height: 28px;
    flex: none;
    background: var(--color-surface-panel);
    border-top: 1px solid var(--color-border-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    padding: 0 var(--space-md);
  }

  .bottom-left {
    min-width: 0;
    overflow: hidden;
  }

  .cursor-readout {
    display: block;
    font-size: var(--text-keycap-size);
    color: var(--color-ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .offline-status,
  .midi-mode-status {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    max-width: 100%;
    font-size: var(--text-keycap-size);
    color: var(--color-ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .offline-status-dot {
    background: var(--color-accent-error);
  }

  .midi-mode-status-dot {
    background: var(--color-accent-midi);
  }

  .bottom-right {
    display: flex;
    align-items: center;
    gap: var(--space-lg);
    min-width: 0;
  }

  .keycap-hints {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .keycap-hint {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    flex-shrink: 0;
    font-size: var(--text-keycap-size);
    color: var(--color-ink-muted);
  }

  .keycap {
    padding: 1px 4px;
    border-radius: var(--radius-xs);
    background: var(--color-surface-elevated);
    border: 1px solid var(--color-border-subtle);
    color: var(--color-ink-primary);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
  }

  .bottom-output {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    max-width: 240px;
    min-width: 0;
    padding-left: var(--space-sm);
    border-left: 1px solid var(--color-border-subtle);
  }

  .bottom-output-dot.is-midi-connected {
    background: var(--color-accent-midi);
  }

  .bottom-output-name {
    font-size: var(--text-keycap-size);
    color: var(--color-ink-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bottom-midi-status {
    max-width: 200px;
  }

  /*
   * Brief violet flash on the bottom MIDI status dot during a normal-mode
   * dispatch (DESIGN.md — Active MIDI Trigger). The base rule carries the static
   * high-contrast halo; the animation fades it out, and
   * prefers-reduced-motion kills the animation so the static halo is the
   * alternative rather than motion — mirroring the dock's armed-ring
   * pattern.
   */
  .bottom-output-dot.is-dispatch-pulsing {
    box-shadow: 0 0 0 2px var(--color-accent-midi);
    animation: midi-dispatch-dot-flash var(--motion-midi-pulse) forwards;
  }

  @keyframes midi-dispatch-dot-flash {
    from {
      box-shadow: 0 0 0 2px var(--color-accent-midi);
      filter: brightness(1.35);
    }
    to {
      box-shadow: 0 0 0 2px transparent;
      filter: brightness(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bottom-output-dot.is-dispatch-pulsing {
      animation: none;
    }
  }
</style>
