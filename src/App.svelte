<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import * as api from './lib/api';
  import type {
    Checkpoint,
    ClickSound,
    LibraryImportSummary,
    MixerSettings,
    PracticeAction,
    SiblingRelinkCandidate,
    Song,
    Track,
  } from './lib/api';
  import CheckpointsPanel, {
    type CheckpointPatch,
  } from './lib/components/CheckpointsPanel.svelte';
  import EmptyState from './lib/components/EmptyState.svelte';
  import MidiMapDrawer from './lib/components/MidiMapDrawer.svelte';
  import SongsRail from './lib/components/SongsRail.svelte';
  import SettingsModal from './lib/components/SettingsModal.svelte';
  import StageHeader from './lib/components/StageHeader.svelte';
  import TransportDock from './lib/components/TransportDock.svelte';
  import WaveformTimeline from './lib/components/WaveformTimeline.svelte';
  import {
    createDispatchFeedbackStore,
    formatDispatchEcho,
  } from './lib/dispatch-feedback.svelte';
  import { planAudioDrop, type DropTarget } from './lib/drop-routing';
  import { formatTimecode } from './lib/format';
  import { createMidiCaptureSession } from './lib/midi-capture';
  import type { MidiMapScope } from './lib/midi-learn';
  import {
    createEmptyPreviewMidiMapState,
    createPreviewFixture,
    resolvePreviewMode,
    type PreviewFixture,
    type PreviewMidiMapState,
  } from './lib/preview-fixtures';
  import { createAudioSettingsStore } from './lib/stores/audio-settings.svelte';
  import { createLibraryStore } from './lib/stores/library.svelte';
  import {
    createMidiBindingsStore,
    type EffectiveMidiBinding,
  } from './lib/stores/midi-bindings.svelte';
  import {
    createMidiStore,
    midiConnectedPortName,
  } from './lib/stores/midi.svelte';
  import { createSettingsStore } from './lib/stores/settings.svelte';
  import { createTransportStore } from './lib/stores/transport.svelte';
  import {
    applyTheme,
    persistTheme,
    readStoredTheme,
    type ThemeMode,
  } from './lib/theme';
  import {
    advanceInterpolatedPosition,
    middleTruncatePath,
  } from './lib/waveform-math';

  type PendingConfirmation =
    | {
        kind: 'delete-last-track';
        track: Track;
        songTitle: string;
      }
    | {
        kind: 'move-last-track';
        track: Track;
        sourceSongTitle: string;
        targetSongId: string;
        targetSongTitle: string;
      }
    | {
        kind: 'relink-mismatch';
        track: Track;
        newFilePath: string;
        expectedFingerprint: string;
        actualFingerprint: string;
      };

  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
  // Chord-expiry polling cadence while the MIDI listener is live: under the
  // 80ms chord window so a pending note flushes within one extra tick of its
  // window elapsing, without busy-looping IPC.
  const MIDI_EXPIRY_POLL_INTERVAL_MS = 50;
  // Ceiling for the chord-expiry poll backoff: a persistently failing poll
  // doubles its cadence up to this cap instead of spamming IPC, and a
  // successful poll restores the fast tick.
  const MIDI_EXPIRY_POLL_BACKOFF_CAP_MS = 5000;
  // Background MIDI hot-plug polling cadence: reconciles ports periodically
  // so controllers plugged in or unplugged after startup update without a
  // manual refresh, with exponential backoff up to the cap on failures.
  const MIDI_HOTPLUG_POLL_INTERVAL_MS = 2500;
  const MIDI_HOTPLUG_POLL_BACKOFF_CAP_MS = 30000;
  // Upper bound for the startup settings read before the MIDI listener starts
  // anyway: a hung `list_settings` IPC must not keep the listener from
  // starting (the pre-settings behavior listened immediately). Within the
  // bound, the listener still starts only after the persisted chord window
  // and preferred port are applied.
  const SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS = 5000;
  const previewMode =
    import.meta.env.DEV && typeof window !== 'undefined'
      ? resolvePreviewMode(window.location.search)
      : null;
  const previewFixture: PreviewFixture | null = previewMode
    ? createPreviewFixture(previewMode)
    : null;

  const library = createLibraryStore(api);
  const transport = createTransportStore(api);
  const audioSettings = createAudioSettingsStore(api);
  const midi = createMidiStore(api);
  const midiBindings = createMidiBindingsStore(api);
  const settings = createSettingsStore(api);
  const dispatchFeedback = createDispatchFeedbackStore();
  const midiCapture = createMidiCaptureSession({
    chordWindowMs: () => midi.chordWindowMs,
    onCommit: (trigger) => {
      void midiBindings.captureTrigger(trigger).catch(() => {});
    },
  });

  let sidebarOpen = $state(true);
  let theme = $state<ThemeMode>(readStoredTheme());
  let midiMapScope = $state<MidiMapScope>(
    previewFixture?.midiMap?.scope ?? 'global',
  );
  let tracksBySongId = $state<Record<string, Track[]>>(
    previewFixture ? previewFixture.tracksBySongId : {},
  );
  let offlineTrackIds = $state<Set<string>>(
    previewFixture ? new Set(previewFixture.offlineTrackIds) : new Set(),
  );
  let selectedCheckpointId = $state<string | null>(
    previewFixture ? previewFixture.activeCheckpointId : null,
  );
  let hoverTimeMs = $state<number | null>(null);
  let displayPositionMs = $state<number>(previewFixture?.positionMs ?? 0);
  let isExternalDragOverStage = $state(false);
  let externalDropSongId = $state<string | null>(null);
  let siblingRelinks = $state<{
    folder: string;
    matches: SiblingRelinkCandidate[];
  } | null>(null);
  let actionErrorMessage = $state<string | null>(null);
  let confirmation = $state<PendingConfirmation | null>(null);
  let confirmDialogEl = $state<HTMLDialogElement | null>(null);
  let settingsOpen = $state(false);
  let settingsModalEl = $state<{ open: () => void } | null>(null);
  let dialogReturnTarget: HTMLElement | null = null;
  let previewState = $state<PreviewFixture | null>(previewFixture);
  /**
   * Map Mode state preserved when a preview exits Map Mode, so re-entering
   * restores the fixture's bindings, scope, and ports instead of rebuilding
   * an empty map. Cleared once restored.
   */
  let stashedPreviewMidiMap: PreviewMidiMapState | null = null;
  let tracksSyncSeq = 0;
  let offlineSyncSeq = 0;
  let trackSelectSeq = 0;
  let audioLoadSeq = 0;
  let transportActionSeq = 0;
  // Set by the production onMount teardown; the dispatch gate reads it so no
  // transport action or dispatch feedback fires after the shell is disposed.
  let disposed = false;
  let lastLoadedAudioKey: string | null = null;
  let lastSyncedMidiSongId: string | null | undefined = undefined;
  let captureArmedTarget: unknown = undefined;
  let rafId: number | null = null;
  let lastFrameAt = 0;
  let lastPollAt = 0;

  $effect.pre(() => {
    applyTheme(document.documentElement, theme);
  });

  let songs = $derived<Song[]>(
    previewState ? [...previewState.songs] : [...library.songs],
  );
  let activeSong = $derived<Song | null>(
    previewState
      ? (previewState.songs.find((s) => s.id === previewState?.activeSongId) ??
          null)
      : library.activeSong,
  );
  let activeTracks = $derived<Track[]>(
    previewState && activeSong
      ? [...(previewState.tracksBySongId[activeSong.id] ?? [])]
      : [...library.tracks],
  );
  let activeTrack = $derived<Track | null>(
    previewState && activeSong
      ? ((previewState.tracksBySongId[activeSong.id] ?? []).find(
          (t) => t.id === previewState?.activeTrackId,
        ) ?? null)
      : library.activeTrack,
  );
  let checkpoints = $derived<Checkpoint[]>(
    previewState ? [...previewState.checkpoints] : [...library.checkpoints],
  );
  let isActiveTrackOffline = $derived(
    activeTrack !== null && offlineTrackIds.has(activeTrack.id),
  );
  let isTrackReady = $derived(
    previewState
      ? activeTrack !== null && !isActiveTrackOffline
      : activeTrack !== null &&
          !isActiveTrackOffline &&
          !transport.loading &&
          transport.trackId === activeTrack.id,
  );
  let waveform = $derived(
    previewState
      ? previewState.waveform
      : isTrackReady
        ? transport.waveform
        : null,
  );
  let isPlaying = $derived(
    previewState ? previewState.isPlaying : transport.isPlaying,
  );
  let durationMs = $derived(
    previewState
      ? previewState.durationMs
      : !isTrackReady
        ? 0
        : transport.durationMs > 0
          ? transport.durationMs
          : (transport.waveform?.duration_ms ?? 0),
  );
  let onlineSiblingTrack = $derived<Track | null>(
    activeTrack
      ? (activeTracks.find(
          (candidate) =>
            candidate.id !== activeTrack.id &&
            !offlineTrackIds.has(candidate.id),
        ) ?? null)
      : null,
  );
  let mixer = $derived<MixerSettings>(
    previewState ? previewState.mixer : audioSettings.mixer,
  );
  let clickSound = $derived<ClickSound>(
    previewState ? previewState.clickSound : audioSettings.clickSound,
  );
  let outputDevices = $derived(
    previewState
      ? [...previewState.outputDevices]
      : [...audioSettings.outputDevices],
  );
  let preferredDevice = $derived(
    previewState ? previewState.preferredDevice : audioSettings.preferredDevice,
  );
  let activeOutput = $derived(
    previewState ? previewState.activeOutput : audioSettings.activeOutput,
  );
  let previewMidiMap = $derived(previewState?.midiMap ?? null);
  let midiMapOpen = $derived(
    previewMidiMap !== null || midiBindings.mapModeActive,
  );
  let midiEffectiveBindings = $derived(
    previewMidiMap?.bindings ??
      previewState?.dispatchBindings ??
      midiBindings.effectiveBindings,
  );
  let midiArmedTarget = $derived(
    previewMidiMap ? previewMidiMap.armedTarget : midiBindings.armedTarget,
  );
  // Bottom-bar MIDI status: Map Mode reads the fixture map's connection,
  // other previews read the fixture's own connection state, and production
  // reads the midi store — so the normal-mode status block and its dispatch
  // flash stay truthful in every mode without a backend.
  let midiConnectedPort = $derived(
    previewMidiMap
      ? midiConnectedPortName(previewMidiMap.connectionState)
      : previewState
        ? midiConnectedPortName(previewState.midiConnectionState)
        : midi.connectedPort,
  );
  // Settings-modal MIDI state: preview fixtures carry their own hardware
  // fixture, production reads the midi store.
  let settingsMidiPorts = $derived(
    previewState ? [...previewState.midiPorts] : [...midi.ports],
  );
  let settingsMidiConnectedPort = $derived(
    previewState
      ? midiConnectedPortName(previewState.midiConnectionState)
      : midi.connectedPort,
  );
  let settingsMidiPreferredPort = $derived(
    previewState ? previewState.midiPreferredPort : midi.preferredPort,
  );
  let settingsChordWindowMs = $derived(
    previewState ? previewState.chordWindowMs : midi.chordWindowMs,
  );
  // Action-bar echo text for the active dispatch feedback (DESIGN.md:483):
  // the bottom bar's left slot momentarily shows the trigger instead of the
  // cursor readout, then reverts when the pulse decays.
  let dispatchEchoText = $derived(
    dispatchFeedback.current === null
      ? null
      : formatDispatchEcho(
          dispatchFeedback.current.action,
          dispatchFeedback.current.triggerLabel,
        ),
  );
  // Settings-modal practice defaults: preview fixtures carry their own
  // persisted-default fixture, production reads the settings store.
  let settingsDefaultTrackVolume = $derived(
    previewState
      ? previewState.defaultTrackVolume
      : settings.defaultTrackVolume,
  );
  let settingsDefaultCueVolume = $derived(
    previewState ? previewState.defaultCueVolume : settings.defaultCueVolume,
  );
  let midiBoundActions = $derived(
    midiEffectiveBindings
      .filter((binding) => binding.trigger !== null)
      .map((binding) => binding.action),
  );
  let midiBindingsSynced = $derived(
    !midiBindings.loading &&
      midiBindings.activeSongId === (activeSong?.id ?? null),
  );
  let midiBindingsStatus = $derived<'ready' | 'loading' | 'error'>(
    previewMidiMap !== null
      ? 'ready'
      : midiBindingsSynced
        ? 'ready'
        : !midiBindings.loading && midiBindings.error !== null
          ? 'error'
          : 'loading',
  );
  let showInspector = $derived(songs.length > 0 || midiMapOpen);
  let activeErrorMessage = $derived(
    previewState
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
    cancelArmedCapture();
    settingsOpen = true;
    settingsModalEl?.open();
  }

  // Live-session mixer handler: used by the transport dock popover sliders
  // and by the settings modal's mute toggles. The modal's default-volume
  // sliders do NOT come through here — they use handleDefaultVolumeChange
  // below (persisted defaults), so the dock stays session-only and the modal
  // sliders never silently act as a live-mixer control.
  async function handleUpdateMixer(
    patch: Partial<MixerSettings>,
  ): Promise<void> {
    if (previewState) {
      previewState = {
        ...previewState,
        mixer: { ...previewState.mixer, ...patch },
      };
      return;
    }
    await audioSettings.updateMixer(patch);
  }

  /**
   * Practice-defaults dual-write: persist first via the settings store, then
   * live-apply to the session mixer (mirroring the chord-window ordering and
   * the startup apply). A failed persist leaves the mixer untouched; a mixer
   * failure after a successful persist leaves the saved value in place to
   * apply on the next launch and surfaces via the audio-settings error state.
   */
  async function handleDefaultVolumeChange(
    patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
  ): Promise<void> {
    if (previewState) {
      previewState = {
        ...previewState,
        defaultTrackVolume:
          patch.track_volume ?? previewState.defaultTrackVolume,
        defaultCueVolume: patch.cue_volume ?? previewState.defaultCueVolume,
        mixer: { ...previewState.mixer, ...patch },
      };
      return;
    }
    if (patch.track_volume !== undefined) {
      await settings.setDefaultTrackVolume(patch.track_volume);
    }
    if (patch.cue_volume !== undefined) {
      await settings.setDefaultCueVolume(patch.cue_volume);
    }
    await audioSettings.updateMixer(patch);
  }

  async function handleSelectClickSound(sound: ClickSound): Promise<void> {
    if (previewState) {
      previewState = { ...previewState, clickSound: sound };
      return;
    }
    await audioSettings.setClickSound(sound);
  }

  async function handleSelectOutputDevice(
    deviceName: string | null,
  ): Promise<void> {
    if (previewState) {
      previewState = { ...previewState, preferredDevice: deviceName };
      return;
    }
    await audioSettings.selectOutputDevice(deviceName);
  }

  async function handleRefreshOutputDevices(): Promise<void> {
    if (!previewState) {
      await audioSettings.refreshOutputDevices();
    }
  }

  // MIDI settings handlers for the settings modal: preview fixtures mutate
  // fixture state, production goes through the midi/settings stores.
  async function handleSelectMidiPort(portName: string | null): Promise<void> {
    if (previewState) {
      previewState = {
        ...previewState,
        midiPreferredPort: portName,
        midiConnectionState: portName
          ? { Connected: { port_name: portName } }
          : 'Disconnected',
      };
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
    if (previewState) {
      previewState = {
        ...previewState,
        midiConnectionState: 'Disconnected',
        midiPreferredPort: null,
      };
      return;
    }
    await midi.disconnectPort();
    await settings.setPreferredPort(null);
  }

  async function handleRefreshMidiPorts(): Promise<void> {
    if (!previewState) {
      await refreshMidiConnection();
    }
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
    if (previewState) {
      previewState = { ...previewState, chordWindowMs: windowMs };
      return;
    }
    await settings.setChordWindowMs(windowMs);
    await midi.setChordWindow(windowMs);
  }

  function handleSelectTheme(mode: ThemeMode): void {
    theme = mode;
    persistTheme(mode);
  }

  /**
   * Library backup handlers for the settings modal's Library section. The
   * pickers live here (not in the section) so preview mode never touches
   * Tauri dialogs: in preview the handlers return fixture results, which
   * simulates the section's confirmation/summary states with zero IPC
   * (see DESIGN_DELTAS.md). A dismissed picker resolves null — a clean
   * no-op with no error surface. Post-import refreshes mirror the store's
   * own sync plus the app-level track-map/offline refreshes every other
   * library mutation performs.
   */
  async function handleExportLibrary(): Promise<string | null> {
    if (previewState) {
      return 'practice-bench-library.json';
    }
    const path = await api.pickJsonSavePath({ title: 'Export library' });
    if (path === null) {
      return null;
    }
    await library.exportLibrary(path);
    return path.split(/[/\\]/).pop() ?? path;
  }

  async function handleImportLibrary(): Promise<LibraryImportSummary | null> {
    if (previewState) {
      return { songs_imported: 2, songs_skipped: 1 };
    }
    const path = await api.pickJsonOpenPath({ title: 'Import library' });
    if (path === null) {
      return null;
    }
    const summary = await library.importLibrary(path);
    await Promise.all([syncAllSongTracks(), refreshOfflineStatus()]);
    return summary;
  }

  function exitMidiMapMode(restoreFocus = false): void {
    if (previewState) {
      if (previewState.midiMap) {
        // Mirror the production exit, which clears any armed target, while
        // preserving the fixture map for re-entry.
        stashedPreviewMidiMap = { ...previewState.midiMap, armedTarget: null };
      }
      previewState = { ...previewState, midiMap: null };
      // The preview exit returns before the production teardown below (no
      // store exit, no clear_pending_midi_notes IPC), but focus restoration
      // is backend-free and must not be dropped on this path.
      if (restoreFocus) {
        document.getElementById('midi-toggle-btn')?.focus();
      }
      return;
    }
    midiBindings.exitMapMode();
    // Map Mode input must never dispatch after exit: drop any chord-member
    // notes the runtime buffered while the map was open.
    void midi.clearPendingNotes().catch(() => {});
    if (restoreFocus) {
      document.getElementById('midi-toggle-btn')?.focus();
    }
  }

  /**
   * Hot-plug policy: every port-list refresh re-reconciles the runtime
   * connection against the preferred port — the preferred port auto-reconnects
   * when it appears, and the connection is marked disconnected when the active
   * port vanishes (Rust `PortReconcileAction` semantics). Store errors surface
   * through the midi store's own error state; each step continues regardless.
   */
  async function refreshMidiConnection(): Promise<void> {
    await midi.refreshPorts().catch(() => {});
    await midi.reconcilePorts().catch(() => {});
    await midi.refreshStatus().catch(() => {});
  }

  function toggleMidiMapMode(): void {
    if (previewState) {
      if (previewState.midiMap) {
        exitMidiMapMode(true);
        return;
      }
      previewState = {
        ...previewState,
        midiMap: stashedPreviewMidiMap ?? createEmptyPreviewMidiMapState(),
      };
      stashedPreviewMidiMap = null;
      return;
    }
    if (midiBindings.mapModeActive) {
      exitMidiMapMode(true);
      return;
    }
    midiBindings.enterMapMode();
    void refreshMidiConnection();
  }

  /** Enters Map Mode from the empty-state Configure MIDI button (never toggles it closed). */
  function handleConfigureMidi(): void {
    if (midiMapOpen) {
      return;
    }
    toggleMidiMapMode();
  }

  /**
   * Arms an action for an explicit scope, mirroring the fixture state in
   * previews and delegating to the store otherwise so the store's own
   * validation (e.g. song-scope arming with no song selected) still surfaces.
   */
  function armMidiActionInScope(
    action: PracticeAction,
    scope: MidiMapScope,
  ): void {
    if (previewState) {
      if (!previewState.midiMap) {
        return;
      }
      previewState = {
        ...previewState,
        midiMap: {
          ...previewState.midiMap,
          armedTarget:
            scope === 'song' && activeSong
              ? { scope: 'song', songId: activeSong.id, action }
              : { scope: 'global', songId: null, action },
        },
      };
      return;
    }
    if (scope === 'song') {
      midiBindings.armSongAction(action);
    } else {
      midiBindings.armGlobalAction(action);
    }
  }

  /**
   * Dock click-to-arm rule: the dock arms at the drawer's current scope
   * setting (midiMapScope), so the armed row always matches the visible
   * scope tab — Global Defaults arms globally, This Song arms for the song —
   * and the stored scope governs even while the drawer is closed. No hidden
   * arms: the dock ring, bottom banner, and drawer row always agree.
   */
  function handleDockArmMidiAction(action: PracticeAction): void {
    armMidiActionInScope(action, midiMapScope);
  }

  function handleCancelMidiArm(): void {
    if (previewState) {
      if (!previewState.midiMap) {
        return;
      }
      previewState = {
        ...previewState,
        midiMap: { ...previewState.midiMap, armedTarget: null },
      };
      return;
    }
    midiBindings.cancelArm();
  }

  /**
   * Map Mode drawer handlers. Like their settings-modal siblings, preview
   * fixtures mutate fixture state and return before any store call, so a
   * preview URL opened inside a live Tauri dev shell invokes zero real IPC
   * or persisted mutations; production delegates to the stores.
   */
  function patchPreviewMapBinding(
    action: PracticeAction,
    patch: (binding: EffectiveMidiBinding) => EffectiveMidiBinding,
  ): void {
    if (!previewState?.midiMap) {
      return;
    }
    previewState = {
      ...previewState,
      midiMap: {
        ...previewState.midiMap,
        bindings: previewState.midiMap.bindings.map((binding) =>
          binding.action === action ? patch(binding) : binding,
        ),
      },
    };
  }

  async function handleClearGlobalBinding(
    action: PracticeAction,
  ): Promise<void> {
    if (previewState) {
      patchPreviewMapBinding(action, (binding) => ({
        ...binding,
        origin: binding.origin === 'global' ? 'unbound' : binding.origin,
        trigger: binding.origin === 'global' ? null : binding.trigger,
        label: binding.origin === 'global' ? null : binding.label,
        globalTrigger: null,
        globalLabel: null,
      }));
      return;
    }
    clearAllErrors();
    await midiBindings.removeGlobalBinding(action);
  }

  async function handleDisableForSong(action: PracticeAction): Promise<void> {
    if (!activeSong) {
      return;
    }
    if (previewState) {
      const songId = activeSong.id;
      patchPreviewMapBinding(action, (binding) => ({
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
      return;
    }
    clearAllErrors();
    await midiBindings.saveSongOverride({
      songId: activeSong.id,
      action,
      disabled: true,
    });
  }

  async function handleResetSongOverride(
    action: PracticeAction,
  ): Promise<void> {
    if (!activeSong) {
      return;
    }
    if (previewState) {
      patchPreviewMapBinding(action, (binding) => ({
        ...binding,
        origin: binding.globalTrigger !== null ? 'global' : 'unbound',
        trigger: binding.globalTrigger,
        label: binding.globalLabel,
        songOverride: null,
      }));
      return;
    }
    clearAllErrors();
    await midiBindings.resetSongOverride(activeSong.id, action);
  }

  async function handleMapSelectPort(portName: string | null): Promise<void> {
    if (previewState) {
      previewState = {
        ...previewState,
        midiPreferredPort: portName,
        midiConnectionState: portName
          ? { Connected: { port_name: portName } }
          : 'Disconnected',
        midiMap: previewState.midiMap
          ? {
              ...previewState.midiMap,
              preferredPort: portName,
              connectionState: portName
                ? { Connected: { port_name: portName } }
                : 'Disconnected',
            }
          : null,
      };
      return;
    }
    clearAllErrors();
    await midi.selectPort(portName);
    // Persist the preference only after the runtime accepts the selection;
    // a failed persist surfaces via the settings store error state and
    // leaves the active connection untouched.
    await settings.setPreferredPort(portName);
  }

  async function handleMapRefreshPorts(): Promise<void> {
    if (!previewState) {
      await refreshMidiConnection();
    }
  }

  /**
   * Map Mode keys shared by the production and preview keydown handlers:
   * Escape cancels the armed target (through the same preview-aware handler
   * the rest of the Map Mode UI uses) or exits Map Mode, and Cmd/Ctrl+M
   * toggles Map Mode. Callers apply the editable-target guard clauses first.
   * Returns true when the event was consumed.
   */
  function handleMapModeKeys(event: KeyboardEvent): boolean {
    if (event.key === 'Escape' && midiMapOpen) {
      event.preventDefault();
      if (midiArmedTarget !== null) {
        handleCancelMidiArm();
      } else {
        exitMidiMapMode(true);
      }
      return true;
    }
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      !event.repeat &&
      event.key.toLowerCase() === 'm'
    ) {
      event.preventDefault();
      toggleMidiMapMode();
      return true;
    }
    return false;
  }

  async function syncAllSongTracks(): Promise<void> {
    if (previewState) {
      return;
    }
    const seq = ++tracksSyncSeq;
    const currentSongs = library.songs;
    const existing = tracksBySongId;
    const nextMap: Record<string, Track[]> = {};
    if (library.activeSongId) {
      nextMap[library.activeSongId] = [...library.tracks];
    }
    await Promise.all(
      currentSongs.map(async (song) => {
        if (song.id === library.activeSongId) {
          return;
        }
        try {
          const tracks = await api.listTracks(song.id);
          nextMap[song.id] = tracks;
        } catch {
          if (existing[song.id]) {
            nextMap[song.id] = existing[song.id];
          }
        }
      }),
    );
    if (seq === tracksSyncSeq) {
      tracksBySongId = nextMap;
    }
  }

  async function refreshOfflineStatus(): Promise<void> {
    if (previewState) {
      return;
    }
    const seq = ++offlineSyncSeq;
    try {
      const missingTracks = await api.listOfflineTracks();
      if (seq === offlineSyncSeq) {
        offlineTrackIds = new Set(missingTracks.map((track) => track.id));
      }
    } catch {
      // Ignore outside Tauri runtime.
    }
  }

  async function syncActiveTrackAudio(track: Track | null): Promise<void> {
    if (previewState) {
      return;
    }
    const seq = ++audioLoadSeq;
    transportActionSeq += 1;
    if (!track) {
      await transport.unloadTrack().catch(() => {});
      if (seq === audioLoadSeq) {
        displayPositionMs = 0;
        selectedCheckpointId = null;
      }
      return;
    }

    if (offlineTrackIds.has(track.id)) {
      await transport.unloadTrack().catch(() => {});
      if (seq === audioLoadSeq) {
        displayPositionMs = 0;
      }
      return;
    }

    try {
      await transport.loadTrack(track.id);
      if (seq === audioLoadSeq) {
        displayPositionMs = transport.positionMs;
        actionErrorMessage = null;
        if (offlineTrackIds.has(track.id)) {
          const next = new Set(offlineTrackIds);
          next.delete(track.id);
          offlineTrackIds = next;
        }
      }
    } catch (error) {
      if (seq === audioLoadSeq) {
        const appErr = api.toAppError(error);
        if (appErr.code === 'io' || appErr.code === 'not_found') {
          transport.clearError();
          const next = new Set(offlineTrackIds);
          next.add(track.id);
          offlineTrackIds = next;
          await transport.unloadTrack().catch(() => {});
          if (seq === audioLoadSeq) {
            displayPositionMs = 0;
          }
        } else {
          await transport.unloadTrack().catch(() => {});
          if (seq === audioLoadSeq) {
            displayPositionMs = 0;
            actionErrorMessage = appErr.message;
          }
        }
      }
    }
  }

  async function refreshWorkspace(
    preferredSongId?: string | null,
  ): Promise<void> {
    await refreshOfflineStatus();
    await library.refresh(preferredSongId);
    await syncAllSongTracks();
  }

  $effect(() => {
    if (previewState) {
      return;
    }
    const songId = library.activeSongId;
    const currentTracks = library.tracks;
    if (songId) {
      const existing = untrack(() => tracksBySongId);
      tracksBySongId = {
        ...existing,
        [songId]: [...currentTracks],
      };
    }
  });

  $effect(() => {
    if (previewState) {
      return;
    }
    const songId = activeSong?.id ?? null;
    if (songId === null && untrack(() => midiMapScope) !== 'global') {
      midiMapScope = 'global';
    }
    if (songId === lastSyncedMidiSongId) {
      return;
    }
    lastSyncedMidiSongId = songId;
    untrack(() => {
      void midiBindings.loadForSong(songId).catch(() => {});
    });
  });

  $effect(() => {
    const armedTarget = midiBindings.armedTarget;
    untrack(() => {
      if (armedTarget !== captureArmedTarget) {
        captureArmedTarget = armedTarget;
        midiCapture.reset();
      }
      midiCapture.setArmed(armedTarget !== null);
    });
  });

  $effect(() => {
    if (previewState) {
      return;
    }
    const matchingTrack = activeTrack;
    const offline = isActiveTrackOffline;
    const nextKey = matchingTrack
      ? `${matchingTrack.id}:${matchingTrack.file_path}:${offline}`
      : null;
    if (nextKey === lastLoadedAudioKey) {
      return;
    }
    lastLoadedAudioKey = nextKey;
    untrack(() => {
      void syncActiveTrackAudio(matchingTrack);
    });
  });

  $effect(() => {
    if (previewState) {
      return;
    }
    const currentSelected = untrack(() => selectedCheckpointId);
    if (
      checkpoints.length > 0 &&
      !checkpoints.some((cp) => cp.id === currentSelected)
    ) {
      selectedCheckpointId = checkpoints[0].id;
    } else if (checkpoints.length === 0 && currentSelected !== null) {
      selectedCheckpointId = null;
    }
  });

  $effect(() => {
    if (previewState || !isTrackReady) {
      return;
    }
    const snapshotPosition = transport.positionMs;
    if (!isPlaying) {
      displayPositionMs = snapshotPosition;
    }
  });

  $effect(() => {
    if (previewState || !isPlaying || !isTrackReady) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      return;
    }
    lastFrameAt = performance.now();
    lastPollAt = lastFrameAt;
    let cancelled = false;

    const step = (now: number) => {
      if (cancelled) {
        return;
      }
      const deltaMs = now - lastFrameAt;
      lastFrameAt = now;
      displayPositionMs = advanceInterpolatedPosition(
        displayPositionMs,
        deltaMs,
        isPlaying,
        durationMs,
      );
      if (now - lastPollAt >= 200) {
        lastPollAt = now;
        const pollSeq = transportActionSeq;
        void transport
          .syncSnapshot()
          .then((snapshot) => {
            if (!cancelled && snapshot && pollSeq === transportActionSeq) {
              displayPositionMs = snapshot.position_ms;
            }
          })
          .catch(() => {});
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  });

  $effect(() => {
    if (!confirmation || !confirmDialogEl) {
      return;
    }
    if (!confirmDialogEl.open) {
      if (typeof confirmDialogEl.showModal === 'function') {
        confirmDialogEl.showModal();
      } else {
        confirmDialogEl.setAttribute('open', '');
      }
    }
  });

  onMount(() => {
    if (previewState) {
      return;
    }
    let unlistenDrop: api.UnlistenFn | null = null;
    let lastInteractionWasKeyboard = false;
    let expiryPollTimer: ReturnType<typeof setTimeout> | null = null;
    let hotplugPollTimer: ReturnType<typeof setTimeout> | null = null;
    let hydrationStartupTimer: ReturnType<typeof setTimeout> | null = null;
    let expiryPollInFlight = false;
    let expiryPollBackoffMs = MIDI_EXPIRY_POLL_INTERVAL_MS;
    let hotplugPollBackoffMs = MIDI_HOTPLUG_POLL_INTERVAL_MS;

    const markPointerInteraction = () => {
      lastInteractionWasKeyboard = false;
    };
    const markKeyboardNav = (event: KeyboardEvent) => {
      if (
        event.key === 'Tab' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        lastInteractionWasKeyboard = true;
      }
    };

    // Chord-expiry polling runs on its own cadence, independent of playback
    // state, and reschedules itself after each poll settles: a persistent
    // failure doubles the cadence up to MIDI_EXPIRY_POLL_BACKOFF_CAP_MS
    // instead of spamming IPC at 20Hz, and a successful poll restores the
    // fast tick. At most one poll is ever in flight so a flushed pending note
    // cannot double-dispatch; teardown clears the pending timer, and the
    // dispatch gate drops any result that resolves late.
    const scheduleExpiryPoll = (): void => {
      expiryPollTimer = setTimeout(() => {
        void pollExpiredActions();
      }, expiryPollBackoffMs);
    };

    const pollExpiredActions = async (): Promise<void> => {
      if (expiryPollInFlight) {
        return;
      }
      expiryPollInFlight = true;
      try {
        await midi.pollExpiredActions(dispatchMidiActions);
        expiryPollBackoffMs = MIDI_EXPIRY_POLL_INTERVAL_MS;
      } catch {
        // Poll failures surface through the store's error state (deduplicated
        // there so one persistent failure raises one banner); back off the
        // cadence so the retry cannot spam IPC.
        expiryPollBackoffMs = Math.min(
          expiryPollBackoffMs * 2,
          MIDI_EXPIRY_POLL_BACKOFF_CAP_MS,
        );
      } finally {
        expiryPollInFlight = false;
        if (!disposed) {
          scheduleExpiryPoll();
        }
      }
    };

    // Continuous hot-plug polling reconciles MIDI ports on a slower cadence
    // than chord expiry. When the connected port changes, it refreshes the
    // available port list so Settings and Map Mode dropdowns stay current
    // without polling listMidiPorts on every idle tick.
    const scheduleHotplugPoll = (): void => {
      hotplugPollTimer = setTimeout(() => {
        void pollMidiHotplug();
      }, hotplugPollBackoffMs);
    };

    const pollMidiHotplug = async (): Promise<void> => {
      if (disposed) {
        return;
      }
      try {
        const { changed } = await midi.reconcilePortsBackground();
        hotplugPollBackoffMs = MIDI_HOTPLUG_POLL_INTERVAL_MS;
        if (!disposed && changed) {
          await midi.refreshPorts().catch(() => {});
        }
      } catch {
        hotplugPollBackoffMs = Math.min(
          hotplugPollBackoffMs * 2,
          MIDI_HOTPLUG_POLL_BACKOFF_CAP_MS,
        );
      } finally {
        if (!disposed) {
          scheduleHotplugPoll();
        }
      }
    };

    // Hydration-independent startup loads fire immediately, exactly as before
    // settings existed, so their error handling never races user actions.
    void Promise.allSettled([
      refreshWorkspace(),
      audioSettings.refreshOutputDevices(),
      audioSettings.syncDefaultOutput(),
    ]);

    // Startup ordering: persisted settings hydrate before the MIDI listener
    // starts, so the capture and dispatch paths never run on defaults when a
    // saved value exists and the read completes within the startup bound
    // (SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS). The hydrated chord window
    // applies to the runtime and the hydrated default volumes apply over the
    // factory mixer. Hydration is best-effort — missing or corrupt values
    // fall back to defaults silently, and a rejected runtime update leaves
    // the default in place without surfacing an error. The wait is bounded so
    // a hung settings read cannot keep the listener from starting: when the
    // bound elapses first, the listener starts on defaults and the persisted
    // values apply on the next launch — applying them late could override an
    // interactive choice made while the read was hung.
    void (async () => {
      const hydration = settings.hydrate();
      const hydrationTimedOut = await Promise.race([
        hydration.then(() => false),
        new Promise<true>((resolve) => {
          hydrationStartupTimer = setTimeout(
            () => resolve(true),
            SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS,
          );
        }),
      ]);
      if (hydrationStartupTimer !== null) {
        clearTimeout(hydrationStartupTimer);
        hydrationStartupTimer = null;
      }
      if (disposed) {
        return;
      }
      if (!hydrationTimedOut) {
        await midi.applyHydratedChordWindow(settings.chordWindowMs);
        if (disposed) {
          return;
        }
        // Persisted practice defaults apply over the factory mixer at
        // startup, best-effort like the chord window above.
        await audioSettings.applyHydratedDefaultVolumes(
          settings.defaultTrackVolume,
          settings.defaultCueVolume,
        );
        if (disposed) {
          return;
        }
        if (settings.preferredPort !== null) {
          // Pushing the saved preference through port selection sets the
          // runtime preference and immediately reconciles (connecting when the
          // port is present); a failure here must not abort startup.
          await midi.selectPort(settings.preferredPort).catch(() => {});
        }
      }
      if (disposed) {
        return;
      }
      const listening = midi.startListening({
        onInput: (result) => midiCapture.handleEvent(result.event),
        onActions: dispatchMidiActions,
      });
      void Promise.allSettled([refreshMidiConnection(), listening]).then(() => {
        if (disposed) {
          return;
        }
        scheduleHotplugPoll();
      });
      void listening
        .then(() => {
          if (disposed || !midi.listening) {
            return;
          }
          scheduleExpiryPoll();
        })
        .catch(() => {});
    })();

    void (async () => {
      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
          const payload = event.payload;
          if (payload.type === 'over') {
            const elements = document.elementsFromPoint(
              payload.position.x,
              payload.position.y,
            );
            const songTarget = elements
              .map((el) => el.closest<HTMLElement>('[data-drop-song-id]'))
              .find((el) => el !== null);
            externalDropSongId = songTarget?.dataset.dropSongId ?? null;
            isExternalDragOverStage = externalDropSongId === null;
          } else if (payload.type === 'leave') {
            externalDropSongId = null;
            isExternalDragOverStage = false;
          } else if (payload.type === 'drop') {
            const elements = document.elementsFromPoint(
              payload.position.x,
              payload.position.y,
            );
            const songEl = elements
              .map((el) => el.closest<HTMLElement>('[data-drop-song-id]'))
              .find((el) => el !== null);
            const target: DropTarget = songEl?.dataset.dropSongId
              ? { kind: 'song', songId: songEl.dataset.dropSongId }
              : activeSong
                ? { kind: 'song', songId: activeSong.id }
                : { kind: 'library' };
            externalDropSongId = null;
            isExternalDragOverStage = false;
            void handleFileDrop(payload.paths, target).catch(() => {});
          }
        });
        if (disposed) {
          unlisten();
        } else {
          unlistenDrop = unlisten;
        }
      } catch {
        // Ignore in plain browser / unit test environments.
      }
    })();

    const handleGlobalKeydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || confirmation) {
        return;
      }
      const el = event.target instanceof Element ? event.target : null;
      const tag = el?.tagName.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        (el instanceof HTMLElement && el.isContentEditable) ||
        Boolean(el?.closest('dialog, [role="menu"]'))
      ) {
        return;
      }
      if (handleMapModeKeys(event)) {
        return;
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'o'
      ) {
        event.preventDefault();
        void handleImportAudioDialog().catch(() => {});
        return;
      }
      if (
        !isTrackReady ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.repeat
      ) {
        return;
      }
      if (event.code === 'Space') {
        const allowNativeControl =
          Boolean(
            el?.closest(
              '[role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], a[href]',
            ),
          ) ||
          (lastInteractionWasKeyboard &&
            Boolean(el?.closest('button, [role="button"], [role="tab"]')));
        if (allowNativeControl) {
          return;
        }
        event.preventDefault();
        void handleTogglePlayPause().catch(() => {});
      } else if (event.key.toLowerCase() === 'm') {
        event.preventDefault();
        void handleAddCheckpoint().catch(() => {});
      } else if (checkpoints.length > 0 && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        void handleTransportNav('restart').catch(() => {});
      } else if (checkpoints.length > 0 && event.key === '[') {
        event.preventDefault();
        void handleTransportNav('prev').catch(() => {});
      } else if (checkpoints.length > 0 && event.key === ']') {
        event.preventDefault();
        void handleTransportNav('next').catch(() => {});
      }
    };

    window.addEventListener('pointerdown', markPointerInteraction, {
      capture: true,
    });
    window.addEventListener('keydown', markKeyboardNav, { capture: true });
    window.addEventListener('keydown', handleGlobalKeydown);
    return () => {
      disposed = true;
      dispatchFeedback.dispose();
      if (expiryPollTimer !== null) {
        clearTimeout(expiryPollTimer);
        expiryPollTimer = null;
      }
      if (hotplugPollTimer !== null) {
        clearTimeout(hotplugPollTimer);
        hotplugPollTimer = null;
      }
      if (hydrationStartupTimer !== null) {
        clearTimeout(hydrationStartupTimer);
        hydrationStartupTimer = null;
      }
      unlistenDrop?.();
      midi.stopListening();
      midiCapture.dispose();
      window.removeEventListener('pointerdown', markPointerInteraction, {
        capture: true,
      });
      window.removeEventListener('keydown', markKeyboardNav, { capture: true });
      window.removeEventListener('keydown', handleGlobalKeydown);
    };
  });

  onMount(() => {
    if (!previewState) {
      return;
    }
    if (previewState.initialSettingsOpen) {
      openSettings();
    }
    // The production onMount above skips preview fixtures entirely, so the
    // Map Mode keys are registered here with the same guard clauses and the
    // shared preview-aware handler; every other shortcut stays
    // production-only because it drives the backend.
    // Dev-only probe hook for the Active MIDI Trigger feedback
    // (DESIGN.md:483): keys 1–4 route the four dispatchable actions through
    // the real normal-mode dispatch path so the pulse, status-dot flash, and
    // action-bar echo are verifiable in a plain browser with zero IPC.
    const PREVIEW_DISPATCH_KEYS: Record<string, PracticeAction> = {
      '1': 'PlayPause',
      '2': 'PrevCheckpoint',
      '3': 'RestartCheckpoint',
      '4': 'NextCheckpoint',
    };
    const handlePreviewKeydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || confirmation) {
        return;
      }
      const el = event.target instanceof Element ? event.target : null;
      const tag = el?.tagName.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        (el instanceof HTMLElement && el.isContentEditable) ||
        Boolean(el?.closest('dialog, [role="menu"]'))
      ) {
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
  });

  async function handleFileDrop(
    paths: string[],
    target: DropTarget,
  ): Promise<void> {
    const plan = planAudioDrop(paths, target);
    if (plan.kind === 'none') {
      return;
    }
    clearAllErrors();
    try {
      if (plan.kind === 'import-songs') {
        for (const path of plan.paths) {
          await library.importSong({ path });
        }
      } else if (plan.kind === 'add-versions') {
        for (const path of plan.paths) {
          await library.addVersion({ songId: plan.songId, path });
        }
      }
    } catch (error) {
      recordUnexpectedError(error);
    } finally {
      await syncAllSongTracks();
      await refreshOfflineStatus();
    }
  }

  async function handleImportAudioDialog(songId?: string): Promise<void> {
    if (previewState) {
      return;
    }
    try {
      const paths = await api.pickAudioFiles({
        multiple: true,
        title: songId ? 'Add audio versions' : 'Import audio files',
      });
      if (paths.length === 0) {
        return;
      }
      const target: DropTarget = songId
        ? { kind: 'song', songId }
        : { kind: 'library' };
      await handleFileDrop(paths, target);
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  function findTrackById(trackId: string): Track | null {
    for (const songTracks of Object.values(tracksBySongId)) {
      const found = songTracks.find((t) => t.id === trackId);
      if (found) {
        return found;
      }
    }
    return null;
  }

  async function handleSelectTrack(trackId: string): Promise<void> {
    if (previewState) {
      previewState = { ...previewState, activeTrackId: trackId };
      return;
    }
    const seq = ++trackSelectSeq;
    const track = findTrackById(trackId);
    if (!track) {
      return;
    }
    clearAllErrors();
    try {
      if (track.song_id === library.activeSongId) {
        await library.selectTrack(track.id);
      } else {
        cancelArmedCapture();
        await api.setActiveTrack(track.song_id, track.id);
        if (seq !== trackSelectSeq) {
          return;
        }
        await library.refresh(track.song_id);
      }
      if (seq === trackSelectSeq) {
        await syncAllSongTracks();
      }
    } catch (error) {
      if (seq === trackSelectSeq) {
        recordUnexpectedError(error);
      }
    }
  }

  /**
   * Cancels any armed MIDI target and abandons pending capture input the
   * moment the song selection changes or Settings opens, so no binding
   * commits across either transition. Preview fixtures clear their own armed
   * target and return before any store call; production disarms the store and
   * the capture session synchronously (the device listener keeps running for
   * the live monitor).
   */
  function cancelArmedCapture(): void {
    if (previewState) {
      if (!previewState.midiMap) {
        return;
      }
      previewState = {
        ...previewState,
        midiMap: { ...previewState.midiMap, armedTarget: null },
      };
      return;
    }
    midiBindings.cancelArm();
    midiCapture.reset();
    midiCapture.setArmed(false);
  }

  async function handleSelectSong(songId: string): Promise<void> {
    if (previewState) {
      const song = previewState.songs.find((s) => s.id === songId);
      const tracks = previewState.tracksBySongId[songId] ?? [];
      const songChanged = songId !== previewState.activeSongId;
      previewState = {
        ...previewState,
        activeSongId: songId,
        activeTrackId: song?.active_track_id ?? tracks[0]?.id ?? null,
        // Product decision: armed bindings cancel immediately on song switch.
        midiMap:
          songChanged && previewState.midiMap
            ? { ...previewState.midiMap, armedTarget: null }
            : previewState.midiMap,
      };
      return;
    }
    if (songId !== library.activeSongId) {
      cancelArmedCapture();
    }
    const seq = ++trackSelectSeq;
    clearAllErrors();
    try {
      await library.selectSong(songId);
      if (seq === trackSelectSeq) {
        await syncAllSongTracks();
      }
    } catch (error) {
      if (seq === trackSelectSeq) {
        recordUnexpectedError(error);
      }
    }
  }

  function openConfirmation(next: PendingConfirmation): void {
    dialogReturnTarget =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    confirmation = next;
  }

  async function handleMoveTrack(
    trackId: string,
    targetSongId: string,
  ): Promise<void> {
    if (previewState) {
      return;
    }
    clearAllErrors();
    const track = findTrackById(trackId);
    const sourceSong = songs.find((s) => s.id === track?.song_id) ?? null;
    const targetSong = songs.find((s) => s.id === targetSongId) ?? null;
    try {
      await library.moveTrack({
        trackId,
        targetSongId,
        confirmEmptySource: false,
      });
      await syncAllSongTracks();
    } catch (error) {
      const appErr = api.toAppError(error);
      if (appErr.code === 'last_track_guard' && track) {
        library.clearError();
        openConfirmation({
          kind: 'move-last-track',
          track,
          sourceSongTitle: sourceSong?.title ?? 'this song',
          targetSongId,
          targetSongTitle: targetSong?.title ?? 'the target song',
        });
      } else {
        recordUnexpectedError(error);
      }
    }
  }

  async function handleDeleteTrack(trackId: string): Promise<void> {
    if (previewState) {
      return;
    }
    clearAllErrors();
    const track = findTrackById(trackId);
    const song = songs.find((s) => s.id === track?.song_id) ?? null;
    try {
      await library.deleteTrack(trackId, false);
      await syncAllSongTracks();
    } catch (error) {
      const appErr = api.toAppError(error);
      if (appErr.code === 'last_track_guard' && track) {
        library.clearError();
        openConfirmation({
          kind: 'delete-last-track',
          track,
          songTitle: song?.title ?? 'this song',
        });
      } else {
        recordUnexpectedError(error);
      }
    }
  }

  async function handleDeleteSong(songId: string): Promise<void> {
    if (previewState) {
      return;
    }
    if (songId === library.activeSongId) {
      cancelArmedCapture();
    }
    clearAllErrors();
    try {
      await library.deleteSong(songId);
      await syncAllSongTracks();
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleChangeTrackBpm(
    trackId: string,
    bpm: number | null,
  ): Promise<void> {
    if (previewState) {
      return;
    }
    clearAllErrors();
    try {
      await library.setTrackDefaultBpm(trackId, bpm);
      await syncAllSongTracks();
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleSelectCheckpoint(cp: Checkpoint): Promise<void> {
    selectedCheckpointId = cp.id;
    if (previewState) {
      previewState = {
        ...previewState,
        activeCheckpointId: cp.id,
        positionMs: cp.timestamp_ms,
      };
      return;
    }
    if (!isTrackReady) {
      return;
    }
    const seq = ++transportActionSeq;
    try {
      const snap = await transport.jumpToCheckpoint(cp.id);
      if (snap && seq === transportActionSeq) {
        displayPositionMs = snap.position_ms;
      }
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleTransportNav(
    kind: 'prev' | 'restart' | 'next',
  ): Promise<void> {
    if (!isTrackReady || checkpoints.length === 0) {
      return;
    }
    if (previewState) {
      const sorted = [...previewState.checkpoints].sort(
        (a, b) => a.timestamp_ms - b.timestamp_ms,
      );
      const currentIdx = Math.max(
        0,
        sorted.findIndex((cp) => cp.id === selectedCheckpointId),
      );
      const targetIdx =
        kind === 'prev'
          ? Math.max(0, currentIdx - 1)
          : kind === 'next'
            ? Math.min(sorted.length - 1, currentIdx + 1)
            : currentIdx;
      const target = sorted[targetIdx];
      if (target) {
        selectedCheckpointId = target.id;
        previewState = {
          ...previewState,
          activeCheckpointId: target.id,
          positionMs: target.timestamp_ms,
        };
      }
      return;
    }
    const seq = ++transportActionSeq;
    try {
      const snap =
        kind === 'prev'
          ? await transport.previousCheckpoint()
          : kind === 'next'
            ? await transport.nextCheckpoint()
            : await transport.restartCheckpoint();
      if (snap && seq === transportActionSeq) {
        displayPositionMs = snap.position_ms;
      }
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleAddCheckpoint(): Promise<void> {
    if (!activeTrack || previewState) {
      return;
    }
    clearAllErrors();
    try {
      const count = checkpoints.length + 1;
      const created = await library.addCheckpoint({
        trackId: activeTrack.id,
        name: `Checkpoint ${count}`,
        timestampMs: Math.max(0, Math.round(displayPositionMs)),
        bpmOverride: null,
        countInBeats: 4,
        cueDuringPlayback: false,
      });
      selectedCheckpointId = created.id;
      await transport.syncMarkers(activeTrack.id);
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleUpdateCheckpoint(
    checkpointId: string,
    patch: CheckpointPatch,
  ): Promise<void> {
    if (previewState) {
      return;
    }
    clearAllErrors();
    try {
      const updated = await library.updateCheckpoint({
        checkpointId,
        name: patch.name,
        timestampMs: patch.timestampMs,
        bpmOverride: patch.bpmOverride,
        countInBeats: patch.countInBeats,
        cueDuringPlayback: patch.cueDuringPlayback,
      });
      await transport.syncMarkers(updated.track_id);
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleDeleteCheckpoint(checkpointId: string): Promise<void> {
    if (previewState) {
      return;
    }
    clearAllErrors();
    const trackId = activeTrack?.id ?? null;
    try {
      await library.deleteCheckpoint(checkpointId);
      if (trackId) {
        await transport.syncMarkers(trackId);
      }
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleTogglePlayPause(): Promise<void> {
    if (!isTrackReady) {
      return;
    }
    if (previewState) {
      previewState = { ...previewState, isPlaying: !previewState.isPlaying };
      return;
    }
    const seq = ++transportActionSeq;
    try {
      const snap = await transport.togglePlayPause();
      if (snap && seq === transportActionSeq) {
        displayPositionMs = snap.position_ms;
      }
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  /**
   * Mirror of the transport handlers' own availability guards
   * (handleTogglePlayPause requires a ready track; handleTransportNav also
   * requires checkpoints to exist). Dispatch feedback fires only when the
   * routed action will actually be handled, so guarded or unavailable
   * triggers — no active track, disabled controls — never pulse.
   */
  function isMidiActionAvailable(action: PracticeAction): boolean {
    switch (action) {
      case 'PlayPause':
        return isTrackReady;
      case 'PrevCheckpoint':
      case 'RestartCheckpoint':
      case 'NextCheckpoint':
        return isTrackReady && checkpoints.length > 0;
      default:
        return false;
    }
  }

  /** Fires the Active MIDI Trigger feedback (DESIGN.md:483) for a dispatched action. */
  function fireDispatchFeedback(action: PracticeAction): void {
    const binding = midiEffectiveBindings.find((b) => b.action === action);
    dispatchFeedback.fire(action, binding?.label ?? null);
  }

  // Normal-mode dispatch: only the four actions with existing transport
  // semantics route to the shared App handlers (which own the track-ready
  // and offline guards); the rest stay wire-format-pinned. Gated at callback
  // time so Map Mode capture owns the input (midiMapOpen is the preview-aware
  // derived, identical to the store flag in production), any open modal —
  // the settings dialog or a confirmation dialog — keeps transport actions
  // inert (matching the keyboard shortcut gate at handleGlobalKeydown), and
  // nothing dispatches after teardown. The device listener itself keeps
  // running while a modal is open, so the live monitor still appends raw
  // input; opening Settings separately cancels any armed learn capture
  // synchronously (cancelArmedCapture), so no binding commits while that
  // modal is open. Available routed actions also fire the Active MIDI
  // Trigger feedback (DESIGN.md:483).
  const dispatchMidiActions = (actions: readonly PracticeAction[]): void => {
    if (disposed || midiMapOpen || confirmation || settingsOpen) {
      return;
    }
    for (const action of actions) {
      if (isMidiActionAvailable(action)) {
        fireDispatchFeedback(action);
      }
      switch (action) {
        case 'PlayPause':
          void handleTogglePlayPause().catch(() => {});
          break;
        case 'PrevCheckpoint':
          void handleTransportNav('prev').catch(() => {});
          break;
        case 'RestartCheckpoint':
          void handleTransportNav('restart').catch(() => {});
          break;
        case 'NextCheckpoint':
          void handleTransportNav('next').catch(() => {});
          break;
        case 'PreviousTrack':
        case 'NextTrack':
        case 'LoopToggle':
        case 'MetronomeToggle':
          // Wire-format-pinned: semantics do not exist yet, intentionally
          // not dispatched.
          break;
        default: {
          // Fail-closed exhaustiveness check: a future PracticeAction
          // variant not handled above fails compilation here rather than
          // being silently dropped at runtime.
          const exhaustive: never = action;
          void exhaustive;
        }
      }
    }
  };

  async function handleSeek(targetMs: number): Promise<void> {
    if (!isTrackReady) {
      return;
    }
    if (previewState) {
      previewState = { ...previewState, positionMs: targetMs };
      displayPositionMs = targetMs;
      return;
    }
    const seq = ++transportActionSeq;
    try {
      const snap = await transport.seekMs(targetMs);
      if (snap && seq === transportActionSeq) {
        displayPositionMs = snap.position_ms;
      }
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  async function handleRetryOffline(): Promise<void> {
    if (previewState || !activeTrack) {
      return;
    }
    clearAllErrors();
    await refreshOfflineStatus();
  }

  async function handleRelocateActiveTrack(): Promise<void> {
    if (previewState || !activeTrack) {
      return;
    }
    clearAllErrors();
    let pickedPath = '';
    try {
      const paths = await api.pickAudioFiles({
        multiple: false,
        title: `Relocate "${activeTrack.label}"`,
      });
      const chosen = paths[0];
      if (!chosen) {
        return;
      }
      pickedPath = chosen;
      await finishRelink(activeTrack, chosen, false);
    } catch (error) {
      const appErr = api.toAppError(error);
      if (appErr.code === 'fingerprint_mismatch' && pickedPath) {
        library.clearError();
        const expected = activeTrack.fingerprint;
        openConfirmation({
          kind: 'relink-mismatch',
          track: activeTrack,
          newFilePath: pickedPath,
          expectedFingerprint: expected.slice(0, 12),
          actualFingerprint: appErr.message,
        });
      } else {
        recordUnexpectedError(error);
      }
    }
  }

  async function finishRelink(
    track: Track,
    newPath: string,
    allowFingerprintMismatch: boolean,
  ): Promise<void> {
    await library.relinkTrack({
      trackId: track.id,
      newPath,
      allowFingerprintMismatch,
    });
    await Promise.all([syncAllSongTracks(), refreshOfflineStatus()]);
    const sep = Math.max(newPath.lastIndexOf('/'), newPath.lastIndexOf('\\'));
    if (sep > 0) {
      const folder = newPath.slice(0, sep);
      try {
        const matches = await api.discoverSiblingRelinks(folder, track.id);
        if (matches.length > 0) {
          siblingRelinks = { folder, matches };
        }
      } catch {
        // Optional sibling scan errors must not hide a completed relink.
      }
    }
  }

  async function handleConfirmDialogSubmit(): Promise<void> {
    const pending = confirmation;
    closeConfirmationDialog();
    if (!pending) {
      return;
    }
    clearAllErrors();
    try {
      if (pending.kind === 'delete-last-track') {
        await library.deleteTrack(pending.track.id, true);
        await syncAllSongTracks();
      } else if (pending.kind === 'move-last-track') {
        await library.moveTrack({
          trackId: pending.track.id,
          targetSongId: pending.targetSongId,
          confirmEmptySource: true,
        });
        await syncAllSongTracks();
      } else if (pending.kind === 'relink-mismatch') {
        await finishRelink(pending.track, pending.newFilePath, true);
      }
    } catch (error) {
      recordUnexpectedError(error);
    }
  }

  function closeConfirmationDialog(): void {
    confirmation = null;
    if (confirmDialogEl) {
      confirmDialogEl.returnValue = '';
      if (confirmDialogEl.open) {
        if (typeof confirmDialogEl.close === 'function') {
          confirmDialogEl.close();
        } else {
          confirmDialogEl.removeAttribute('open');
        }
      }
    }
    if (dialogReturnTarget?.isConnected) {
      dialogReturnTarget.focus();
    } else {
      const fallback = document.querySelector<HTMLElement>(
        '#songs-rail button, .center-stage button',
      );
      fallback?.focus();
    }
    dialogReturnTarget = null;
  }
</script>

<div class="app-shell">
  <TransportDock
    hasTrack={isTrackReady}
    {isPlaying}
    positionMs={previewState ? previewState.positionMs : displayPositionMs}
    hasCheckpoints={checkpoints.length > 0}
    {sidebarOpen}
    {mixer}
    {clickSound}
    {outputDevices}
    {preferredDevice}
    {activeOutput}
    {midiMapOpen}
    showMidiMap={previewState === null ||
      previewMidiMap !== null ||
      previewState.mode === 'midi-map'}
    {midiBoundActions}
    midiArmedAction={midiArmedTarget?.action ?? null}
    midiDispatchPulse={dispatchFeedback.current}
    {settingsOpen}
    initialVolumeOpen={previewState?.initialVolumeOpen ?? false}
    onToggleSidebar={() => {
      sidebarOpen = !sidebarOpen;
    }}
    onTogglePlayPause={() => void handleTogglePlayPause().catch(() => {})}
    onPreviousCheckpoint={() => void handleTransportNav('prev').catch(() => {})}
    onRestartCheckpoint={() =>
      void handleTransportNav('restart').catch(() => {})}
    onNextCheckpoint={() => void handleTransportNav('next').catch(() => {})}
    onUpdateMixer={handleUpdateMixer}
    onSelectClickSound={handleSelectClickSound}
    onSelectOutputDevice={handleSelectOutputDevice}
    onRefreshOutputDevices={handleRefreshOutputDevices}
    onToggleMidiMap={toggleMidiMapMode}
    onOpenSettings={openSettings}
    onArmMidiAction={handleDockArmMidiAction}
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
        onclick={() => exitMidiMapMode(true)}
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
          onSelectSong={(id) => void handleSelectSong(id).catch(() => {})}
          onSelectTrack={(id) => void handleSelectTrack(id).catch(() => {})}
          onRenameSong={async (id, title) => {
            if (previewState) {
              previewState = {
                ...previewState,
                songs: previewState.songs.map((song) =>
                  song.id === id ? { ...song, title } : song,
                ),
              };
              return;
            }
            clearAllErrors();
            try {
              await library.renameSong(id, title);
              await syncAllSongTracks();
            } catch (error) {
              recordUnexpectedError(error);
            }
          }}
          onRenameTrack={async (id, label) => {
            if (previewState) {
              const nextMap = { ...previewState.tracksBySongId };
              for (const [songId, list] of Object.entries(nextMap)) {
                nextMap[songId] = list.map((track) =>
                  track.id === id ? { ...track, label } : track,
                );
              }
              previewState = { ...previewState, tracksBySongId: nextMap };
              return;
            }
            clearAllErrors();
            try {
              await library.renameTrack(id, label);
              await syncAllSongTracks();
            } catch (error) {
              recordUnexpectedError(error);
            }
          }}
          onAddVersion={(id) =>
            void handleImportAudioDialog(id).catch(() => {})}
          onMoveTrack={handleMoveTrack}
          onDeleteTrack={handleDeleteTrack}
          onDeleteSong={handleDeleteSong}
          onRevealInFinder={(path) => {
            if (previewState) {
              return;
            }
            void api
              .revealInFinder(path)
              .catch((error) => recordUnexpectedError(error));
          }}
          onImportAudio={() => void handleImportAudioDialog().catch(() => {})}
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
          onImportAudio={() => void handleImportAudioDialog().catch(() => {})}
          onConfigureMidi={handleConfigureMidi}
        />
      {:else}
        <StageHeader
          song={activeSong}
          tracks={activeTracks}
          {activeTrack}
          {offlineTrackIds}
          onSelectTrack={(id) => void handleSelectTrack(id).catch(() => {})}
          onRenameTrack={async (id, label) => {
            if (previewState) {
              const nextMap = { ...previewState.tracksBySongId };
              for (const [songId, list] of Object.entries(nextMap)) {
                nextMap[songId] = list.map((track) =>
                  track.id === id ? { ...track, label } : track,
                );
              }
              previewState = { ...previewState, tracksBySongId: nextMap };
              return;
            }
            clearAllErrors();
            try {
              await library.renameTrack(id, label);
              await syncAllSongTracks();
            } catch (error) {
              recordUnexpectedError(error);
            }
          }}
          onAddVersion={(id) =>
            void handleImportAudioDialog(id).catch(() => {})}
          onDeleteTrack={handleDeleteTrack}
          onRevealInFinder={(path) => {
            if (previewState) {
              return;
            }
            void api
              .revealInFinder(path)
              .catch((error) => recordUnexpectedError(error));
          }}
          onChangeTrackBpm={handleChangeTrackBpm}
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
                  onclick={() => void handleSelectTrack(onlineSiblingTrack.id)}
                >
                  Switch to {onlineSiblingTrack.label}
                </button>
              {/if}
              <button
                type="button"
                class="offline-retry-btn"
                onclick={() => void handleRetryOffline()}
              >
                Retry
              </button>
              <button
                type="button"
                class="offline-relocate-btn"
                onclick={() => void handleRelocateActiveTrack()}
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
                onclick={async () => {
                  const batch = siblingRelinks;
                  if (!batch) {
                    return;
                  }
                  clearAllErrors();
                  const remaining: SiblingRelinkCandidate[] = [];
                  try {
                    for (const match of batch.matches) {
                      try {
                        await library.relinkTrack({
                          trackId: match.track_id,
                          newPath: match.matched_path,
                          allowFingerprintMismatch: false,
                        });
                      } catch (error) {
                        remaining.push(match);
                        recordUnexpectedError(error);
                      }
                    }
                    siblingRelinks =
                      remaining.length > 0
                        ? { folder: batch.folder, matches: remaining }
                        : null;
                  } finally {
                    await Promise.all([
                      syncAllSongTracks(),
                      refreshOfflineStatus(),
                    ]);
                  }
                }}
              >
                Relink all
              </button>
              <button
                type="button"
                class="relink-dismiss-btn"
                onclick={() => {
                  siblingRelinks = null;
                }}
              >
                Dismiss
              </button>
            </div>
          </div>
        {/if}

        <WaveformTimeline
          trackId={activeTrack?.id ?? null}
          {waveform}
          positionMs={previewState
            ? previewState.positionMs
            : displayPositionMs}
          {durationMs}
          {checkpoints}
          activeCheckpointId={selectedCheckpointId}
          trackDefaultBpm={activeTrack?.default_bpm ?? null}
          isOffline={isActiveTrackOffline}
          {theme}
          onSeek={(ms) => void handleSeek(ms)}
          onSelectCheckpoint={(cp) => void handleSelectCheckpoint(cp)}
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
            ports={previewMidiMap?.ports ?? midi.ports}
            connectionState={previewMidiMap?.connectionState ?? midi.status}
            preferredPort={previewMidiMap?.preferredPort ?? midi.preferredPort}
            monitorEntries={previewMidiMap?.monitorEntries ??
              midi.monitorEntries}
            scope={midiMapScope}
            onScopeChange={(next) => {
              midiMapScope = next;
            }}
            onArmAction={armMidiActionInScope}
            onCancelArm={handleCancelMidiArm}
            onClearGlobal={handleClearGlobalBinding}
            onDisableForSong={handleDisableForSong}
            onResetSongOverride={handleResetSongOverride}
            onSelectPort={handleMapSelectPort}
            onRefreshPorts={handleMapRefreshPorts}
          />
        {:else}
          <CheckpointsPanel
            {checkpoints}
            activeCheckpointId={selectedCheckpointId}
            hasActiveTrack={activeTrack !== null}
            {durationMs}
            trackDefaultBpm={activeTrack?.default_bpm ?? null}
            onSelectCheckpoint={(cp) => void handleSelectCheckpoint(cp)}
            onAddCheckpoint={handleAddCheckpoint}
            onUpdateCheckpoint={handleUpdateCheckpoint}
            onDeleteCheckpoint={handleDeleteCheckpoint}
          />
        {/if}
      </div>
    {/if}
  </div>

  <footer class="bottom-bar">
    <div class="bottom-left">
      {#if midiMapOpen}
        <span class="midi-mode-status">
          <span class="midi-mode-status-dot" aria-hidden="true"></span>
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
          <span class="offline-status-dot" aria-hidden="true"></span>
          <span>File unreachable — checkpoints preserved</span>
        </span>
      {:else if dispatchEchoText !== null}
        <!-- Active MIDI Trigger echo (DESIGN.md:483): the left slot
             momentarily shows the trigger instead of the cursor readout. -->
        <span class="cursor-readout tabular-nums">{dispatchEchoText}</span>
      {:else}
        <span id="bottom-cursor-readout" class="cursor-readout tabular-nums">
          {#if activeTrack}
            Cursor {formatTimecode(
              hoverTimeMs ??
                (previewState ? previewState.positionMs : displayPositionMs),
            )}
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
            class="bottom-output-dot"
            class:is-midi-connected={midiConnectedPort !== null}
            aria-hidden="true"
          ></span>
          <span class="bottom-output-name tabular-nums">
            {midiConnectedPort ?? 'No MIDI input'}
          </span>
        {:else}
          <span
            class="bottom-output-dot"
            class:is-connected={activeOutput !== null}
            aria-hidden="true"
          ></span>
          <span class="bottom-output-name tabular-nums">
            {activeOutput?.device_name ?? preferredDevice ?? 'System default'}
          </span>
        {/if}
      </div>

      {#if !midiMapOpen && midiConnectedPort !== null}
        <!-- Normal-mode MIDI status (DESIGN.md:448 live MIDI device status).
             The dot is keyed on the feedback sequence so a retrigger
             re-fires the dispatch flash (DESIGN.md:483). -->
        <div class="bottom-output bottom-midi-status">
          {#key dispatchFeedback.current?.seq ?? 0}
            <span
              class="bottom-output-dot is-midi-connected"
              class:is-dispatch-pulsing={dispatchFeedback.current !== null}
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
    {mixer}
    {clickSound}
    {outputDevices}
    {preferredDevice}
    {activeOutput}
    loadingDevices={previewState === null && audioSettings.loadingDevices}
    midiPorts={settingsMidiPorts}
    midiConnectedPort={settingsMidiConnectedPort}
    midiPreferredPort={settingsMidiPreferredPort}
    chordWindowMs={settingsChordWindowMs}
    loadingMidiPorts={previewState === null && midi.loadingPorts}
    defaultTrackVolume={settingsDefaultTrackVolume}
    defaultCueVolume={settingsDefaultCueVolume}
    {theme}
    onUpdateMixer={handleUpdateMixer}
    onDefaultVolumeChange={handleDefaultVolumeChange}
    onSelectClickSound={handleSelectClickSound}
    onSelectOutputDevice={handleSelectOutputDevice}
    onRefreshOutputDevices={handleRefreshOutputDevices}
    onSelectMidiPort={handleSelectMidiPort}
    onDisconnectMidiPort={handleDisconnectMidiPort}
    onRefreshMidiPorts={handleRefreshMidiPorts}
    onChordWindowChange={handleChordWindowChange}
    onSelectTheme={handleSelectTheme}
    onExportLibrary={handleExportLibrary}
    onImportLibrary={handleImportLibrary}
    onClose={() => {
      settingsOpen = false;
    }}
  />

  <dialog
    bind:this={confirmDialogEl}
    class="confirm-dialog"
    aria-labelledby="confirm-dialog-title"
    onclose={() => {
      confirmation = null;
    }}
    oncancel={(event) => {
      event.preventDefault();
      closeConfirmationDialog();
    }}
  >
    {#if confirmation}
      <h1 id="confirm-dialog-title" class="dialog-title">
        {#if confirmation.kind === 'delete-last-track'}
          Remove "{confirmation.track.label}" and delete "{confirmation.songTitle}"?
        {:else if confirmation.kind === 'move-last-track'}
          Move "{confirmation.track.label}" to "{confirmation.targetSongTitle}"?
        {:else}
          Relink with a different audio file?
        {/if}
      </h1>
      <p class="dialog-body">
        {#if confirmation.kind === 'delete-last-track'}
          This is the only version in "{confirmation.songTitle}". Removing it
          will delete the empty song from your library without touching the
          audio file on disk.
        {:else if confirmation.kind === 'move-last-track'}
          This is the only version in "{confirmation.sourceSongTitle}". Moving
          it will delete the empty song "{confirmation.sourceSongTitle}".
        {:else}
          The selected file's audio fingerprint ({confirmation.expectedFingerprint}…)
          differs ({confirmation.actualFingerprint}). Relinking keeps existing
          checkpoints aligned to timestamps.
        {/if}
      </p>
      <div class="dialog-actions">
        <!-- svelte-ignore a11y_autofocus -->
        <button
          type="button"
          class="dialog-cancel-btn"
          autofocus
          onclick={closeConfirmationDialog}
        >
          Cancel
        </button>
        <button
          type="button"
          class="dialog-confirm-btn"
          onclick={() => void handleConfirmDialogSubmit()}
        >
          {#if confirmation.kind === 'delete-last-track'}
            Remove and delete song
          {:else if confirmation.kind === 'move-last-track'}
            Move and delete empty song
          {:else}
            Relink anyway
          {/if}
        </button>
      </div>
    {/if}
  </dialog>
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

  .offline-status-dot,
  .midi-mode-status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-full);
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

  .bottom-output-dot {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: var(--radius-full);
    background: var(--color-ink-subtle);
  }

  .bottom-output-dot.is-connected {
    background: var(--color-accent-step-ramp);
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
   * dispatch (DESIGN.md:483). The base rule carries the static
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

  .confirm-dialog[open] {
    max-width: 420px;
    max-height: calc(100dvh - 32px);
    width: calc(100% - 32px);
    overflow-y: auto;
    padding: var(--space-lg);
    border-radius: var(--radius-lg);
    border: 1px solid var(--color-border-strong);
    background: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    box-shadow: var(--shadow-popover);
    overscroll-behavior: contain;
  }

  .confirm-dialog::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }

  :global(:root[data-theme='light']) .confirm-dialog::backdrop {
    background: rgba(22, 24, 28, 0.35);
  }

  .dialog-title {
    margin: 0 0 var(--space-sm);
    font-size: var(--text-headline-md-size);
    font-weight: 600;
    color: var(--color-ink-primary);
    overflow-wrap: anywhere;
  }

  .dialog-body {
    margin: 0 0 var(--space-lg);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-md-line);
    color: var(--color-ink-muted);
    overflow-wrap: anywhere;
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-sm);
  }

  .dialog-cancel-btn,
  .dialog-confirm-btn {
    height: 30px;
    padding: 0 var(--space-md);
    border-radius: var(--radius-sm);
    font-size: var(--text-label-md-size);
    cursor: pointer;
  }

  .dialog-cancel-btn {
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-primary);
  }

  .dialog-confirm-btn {
    border: 0;
    background: var(--color-accent-error);
    color: var(--color-accent-on-error);
    font-weight: 600;
  }
</style>
