<script lang="ts">
  import { getCurrentWebview } from '@tauri-apps/api/webview';
  import { untrack } from 'svelte';
  import {
    isAppError,
    pickAudioFiles,
    type ClickSound,
    type MixerSettings,
    type Track,
  } from './lib/api';
  import CheckpointsPanel, {
    type CheckpointAddPayload,
    type CheckpointUpdatePayload,
  } from './lib/components/CheckpointsPanel.svelte';
  import EmptyState from './lib/components/EmptyState.svelte';
  import SongsRail from './lib/components/SongsRail.svelte';
  import StageHeader from './lib/components/StageHeader.svelte';
  import TransportDock from './lib/components/TransportDock.svelte';
  import WaveformTimeline from './lib/components/WaveformTimeline.svelte';
  import { planAudioDrop, type DropTarget } from './lib/drop-routing';
  import {
    createAudioSettingsStore,
    type AudioSettingsStore,
  } from './lib/stores/audio-settings.svelte';
  import {
    createLibraryStore,
    type LibraryStore,
  } from './lib/stores/library.svelte';
  import {
    createTransportStore,
    type TransportStore,
  } from './lib/stores/transport.svelte';
  import {
    applyTheme,
    persistTheme,
    readStoredTheme,
    type ThemeMode,
  } from './lib/theme';

  export type AppDragDropEvent =
    | { type: 'enter'; paths: string[]; position: { x: number; y: number } }
    | { type: 'over'; position: { x: number; y: number } }
    | { type: 'drop'; paths: string[]; position: { x: number; y: number } }
    | { type: 'leave' };

  interface Props {
    libraryStore?: LibraryStore;
    transportStore?: TransportStore;
    audioSettingsStore?: AudioSettingsStore;
    pickFiles?: typeof pickAudioFiles;
    subscribeFileDrop?: (
      handler: (event: AppDragDropEvent) => void,
    ) => Promise<() => void>;
  }

  let {
    libraryStore,
    transportStore,
    audioSettingsStore,
    pickFiles = pickAudioFiles,
    subscribeFileDrop,
  }: Props = $props();

  const hasInjectedDeps = untrack(() =>
    Boolean(
      libraryStore || transportStore || audioSettingsStore || subscribeFileDrop,
    ),
  );
  const library = untrack(() => libraryStore) ?? createLibraryStore();
  const transport = untrack(() => transportStore) ?? createTransportStore();
  const audioSettings =
    untrack(() => audioSettingsStore) ?? createAudioSettingsStore();

  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent);

  type PendingEmptyConfirm =
    | { kind: 'delete'; songTitle: string; track: Track }
    | {
        kind: 'move';
        track: Track;
        targetSongId: string;
        targetSongTitle: string;
      }
    | null;

  let sidebarOpen = $state(true);
  let theme = $state<ThemeMode>(readStoredTheme());
  let isDragActive = $state(false);
  let hoveredDropSongId = $state<string | null>(null);
  let pendingEmptyConfirm = $state<PendingEmptyConfirm>(null);

  let activeError = $derived(
    library.error ?? transport.error ?? audioSettings.error,
  );

  let lastLoadedTrackId: string | null = null;
  let audioSyncChain: Promise<void> = Promise.resolve();

  function hasTauriRuntime(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  }

  function enqueueAudioSync(task: () => Promise<void>): void {
    audioSyncChain = audioSyncChain.then(task, task).catch(() => {});
  }

  $effect(() => {
    applyTheme(document.documentElement, theme);
  });

  $effect(() => {
    if (!hasInjectedDeps && !hasTauriRuntime()) {
      return;
    }
    let disposed = false;

    untrack(() => {
      void library.refresh().catch(() => {});
      void audioSettings
        .refreshOutputDevices()
        .then(() => {
          if (
            !disposed &&
            audioSettings.activeOutput === null &&
            audioSettings.preferredDevice === null
          ) {
            return audioSettings.selectOutputDevice(null);
          }
          return undefined;
        })
        .catch(() => {});
    });

    const handleWindowFocus = () => {
      if (!disposed) {
        void audioSettings.refreshOutputDevices().catch(() => {});
      }
    };
    window.addEventListener('focus', handleWindowFocus);
    return () => {
      disposed = true;
      window.removeEventListener('focus', handleWindowFocus);
    };
  });

  $effect(() => {
    const activeTrack = library.activeTrack;
    const isOffline = library.isActiveTrackOffline;

    if (!activeTrack || isOffline) {
      if (lastLoadedTrackId !== null || transport.hasTrack) {
        lastLoadedTrackId = null;
        enqueueAudioSync(async () => {
          await transport.unloadTrack();
        });
      }
      return;
    }

    if (activeTrack.id !== lastLoadedTrackId) {
      const nextTrackId = activeTrack.id;
      lastLoadedTrackId = nextTrackId;
      enqueueAudioSync(async () => {
        await transport.loadTrack(nextTrackId);
      });
    }
  });

  $effect(() => {
    const subscribe =
      subscribeFileDrop ??
      (hasTauriRuntime()
        ? (handler: (event: AppDragDropEvent) => void) =>
            getCurrentWebview().onDragDropEvent((raw) => {
              handler(raw.payload);
            })
        : null);

    if (!subscribe) {
      return;
    }

    let disposed = false;
    let unlisten: (() => void) | null = null;

    const resetDragState = () => {
      isDragActive = false;
      hoveredDropSongId = null;
    };

    void subscribe((payload) => {
      if (disposed) {
        return;
      }
      if (payload.type === 'leave') {
        resetDragState();
        return;
      }
      if (payload.type === 'enter' || payload.type === 'over') {
        isDragActive = true;
        hoveredDropSongId = findDropSongIdAt(payload.position);
        return;
      }
      if (payload.type === 'drop') {
        const dropTarget = resolveDropTarget(payload.position);
        resetDragState();
        void handleDroppedPaths(payload.paths, dropTarget);
      }
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    window.addEventListener('blur', resetDragState);
    return () => {
      disposed = true;
      resetDragState();
      window.removeEventListener('blur', resetDragState);
      unlisten?.();
    };
  });

  $effect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.code !== 'Space' ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const rawTarget = event.target;
      const el =
        rawTarget instanceof Element
          ? rawTarget
          : rawTarget instanceof Node
            ? rawTarget.parentElement
            : null;
      if (
        el?.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), button, summary, a, [role="button"], [role="slider"], [role="spinbutton"], [role="switch"], [role="checkbox"], [role="menu"], [role="menuitem"], [role="dialog"], [role="alertdialog"], [role="toolbar"], [role="tab"], [role="combobox"]',
        )
      ) {
        return;
      }
      if (!transport.hasTrack) {
        return;
      }
      event.preventDefault();
      void transport.togglePlayPause().catch(() => {});
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  });

  function getElementsAtPhysicalPoint(position: {
    x: number;
    y: number;
  }): Element[] {
    if (
      typeof document.elementsFromPoint !== 'function' ||
      !Number.isFinite(position.x) ||
      !Number.isFinite(position.y)
    ) {
      return [];
    }
    const scale = window.devicePixelRatio || 1;
    return document.elementsFromPoint(position.x / scale, position.y / scale);
  }

  function findDropSongIdAt(
    position: { x: number; y: number },
    elements = getElementsAtPhysicalPoint(position),
  ): string | null {
    for (const element of elements) {
      const songEl = element.closest<HTMLElement>('[data-drop-song-id]');
      if (songEl?.dataset.dropSongId) {
        return songEl.dataset.dropSongId;
      }
    }
    return null;
  }

  function resolveDropTarget(position: { x: number; y: number }): DropTarget {
    const elements = getElementsAtPhysicalPoint(position);
    const songId = findDropSongIdAt(position, elements);
    if (songId) {
      return { kind: 'song', songId };
    }
    if (
      library.activeSongId &&
      elements.some((el) => el.closest('[data-drop-stage]'))
    ) {
      return { kind: 'song', songId: library.activeSongId };
    }
    return { kind: 'library' };
  }

  async function importSongPaths(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      try {
        await library.importSong({ path });
      } catch {
        // Store captures error; continue remaining files in the batch.
      }
    }
  }

  async function addVersionPaths(
    songId: string,
    paths: readonly string[],
  ): Promise<void> {
    for (const path of paths) {
      try {
        await library.addVersion({ songId, path });
      } catch {
        // Store captures error; continue remaining files in the batch.
      }
    }
  }

  async function handleDroppedPaths(
    paths: readonly string[],
    target: DropTarget,
  ): Promise<void> {
    const plan = planAudioDrop(paths, target);
    if (plan.kind === 'none') {
      return;
    }
    if (plan.kind === 'import-songs') {
      await importSongPaths(plan.paths);
    } else {
      await addVersionPaths(plan.songId, plan.paths);
    }
  }

  function toggleTheme(): void {
    theme = theme === 'dark' ? 'light' : 'dark';
    persistTheme(theme);
  }

  function dismissError(): void {
    library.clearError();
    transport.clearError();
    audioSettings.clearError();
  }

  async function handleImportAudio(): Promise<void> {
    try {
      const paths = await pickFiles({
        multiple: true,
        title: 'Import audio files',
      });
      await importSongPaths(paths);
    } catch {
      // Dialog errors captured cleanly.
    }
  }

  async function handleAddVersion(songId: string): Promise<void> {
    try {
      const paths = await pickFiles({
        multiple: true,
        title: 'Add version audio files',
      });
      await addVersionPaths(songId, paths);
    } catch {
      // Dialog errors captured cleanly.
    }
  }

  async function handleRelinkActiveTrack(): Promise<void> {
    const track = library.activeTrack;
    if (!track) {
      return;
    }
    try {
      const [newPath] = await pickFiles({
        multiple: false,
        title: `Locate audio for ${track.label}`,
      });
      if (!newPath) {
        return;
      }
      await library.relinkTrack({ trackId: track.id, newPath });
    } catch {
      // Store surfaces error.
    }
  }

  async function handleSetTrackBpm(
    trackId: string,
    bpm: number | null,
  ): Promise<void> {
    await library.setTrackDefaultBpm(trackId, bpm);
    if (transport.trackId === trackId) {
      await transport.syncMarkers(trackId);
    }
  }

  async function handleAddCheckpoint(
    params: CheckpointAddPayload,
  ): Promise<void> {
    const track = library.activeTrack;
    if (!track) {
      return;
    }
    await library.addCheckpoint({ trackId: track.id, ...params });
    if (transport.trackId === track.id) {
      await transport.syncMarkers(track.id);
    }
  }

  async function handleUpdateCheckpoint(
    params: CheckpointUpdatePayload,
  ): Promise<void> {
    const trackId = library.activeTrack?.id ?? null;
    await library.updateCheckpoint(params);
    if (trackId && transport.trackId === trackId) {
      await transport.syncMarkers(trackId);
    }
  }

  async function handleDeleteCheckpoint(checkpointId: string): Promise<void> {
    const trackId = library.activeTrack?.id ?? null;
    await library.deleteCheckpoint(checkpointId);
    if (trackId && transport.trackId === trackId) {
      await transport.syncMarkers(trackId);
    }
  }

  async function handleDeleteTrack(trackId: string): Promise<void> {
    const track = library.tracks.find((item) => item.id === trackId);
    const songTitle =
      library.songs.find((song) => song.id === track?.song_id)?.title ??
      'this song';
    try {
      await library.deleteTrack(trackId, false);
    } catch (err) {
      if (isAppError(err) && err.code === 'last_track_guard' && track) {
        library.clearError();
        pendingEmptyConfirm = { kind: 'delete', songTitle, track };
      }
    }
  }

  async function handleMoveTrack(
    trackId: string,
    targetSongId: string,
  ): Promise<void> {
    const track = library.tracks.find((item) => item.id === trackId);
    const targetSongTitle =
      library.songs.find((song) => song.id === targetSongId)?.title ??
      'target song';
    try {
      await library.moveTrack({
        trackId,
        targetSongId,
        confirmEmptySource: false,
      });
    } catch (err) {
      if (isAppError(err) && err.code === 'last_track_guard' && track) {
        library.clearError();
        pendingEmptyConfirm = {
          kind: 'move',
          track,
          targetSongId,
          targetSongTitle,
        };
      }
    }
  }

  async function confirmEmptySongAction(): Promise<void> {
    const pending = pendingEmptyConfirm;
    pendingEmptyConfirm = null;
    if (!pending) {
      return;
    }
    try {
      if (pending.kind === 'delete') {
        await library.deleteTrack(pending.track.id, true);
      } else {
        await library.moveTrack({
          trackId: pending.track.id,
          targetSongId: pending.targetSongId,
          confirmEmptySource: true,
        });
      }
    } catch {
      // Store surfaces error.
    }
  }
</script>

<div class="studio-shell">
  <TransportDock
    {sidebarOpen}
    {theme}
    {isMac}
    hasTrack={transport.hasTrack}
    isPlaying={transport.isPlaying}
    positionMs={transport.positionMs}
    durationMs={transport.durationMs}
    mixer={audioSettings.mixer}
    clickSound={audioSettings.clickSound}
    outputDevices={audioSettings.outputDevices}
    preferredDevice={audioSettings.preferredDevice}
    activeOutput={audioSettings.activeOutput}
    loadingDevices={audioSettings.loadingDevices}
    onToggleSidebar={() => (sidebarOpen = !sidebarOpen)}
    onToggleTheme={toggleTheme}
    onTogglePlay={async () => {
      await transport.togglePlayPause();
    }}
    onPreviousCheckpoint={async () => {
      await transport.previousCheckpoint();
    }}
    onRestartCheckpoint={async () => {
      await transport.restartCheckpoint();
    }}
    onNextCheckpoint={async () => {
      await transport.nextCheckpoint();
    }}
    onUpdateMixer={async (patch: Partial<MixerSettings>) => {
      await audioSettings.updateMixer(patch);
    }}
    onSetClickSound={async (sound: ClickSound) => {
      await audioSettings.setClickSound(sound);
    }}
    onSelectOutputDevice={async (deviceName: string | null) => {
      await audioSettings.selectOutputDevice(deviceName);
    }}
    onRefreshOutputDevices={async () => {
      await audioSettings.refreshOutputDevices();
    }}
  />

  {#if activeError}
    <div class="banner error-banner" role="alert">
      <span>{activeError.message}</span>
      <button type="button" class="banner-btn" onclick={dismissError}>
        Dismiss
      </button>
    </div>
  {/if}

  {#if pendingEmptyConfirm}
    <div
      class="banner confirm-banner"
      role="alertdialog"
      aria-label="Confirm empty song removal"
    >
      <span>
        {#if pendingEmptyConfirm.kind === 'delete'}
          Remove the last version and delete "{pendingEmptyConfirm.songTitle}"?
        {:else}
          Move "{pendingEmptyConfirm.track.label}" to "{pendingEmptyConfirm.targetSongTitle}"
          and delete the empty song?
        {/if}
      </span>
      <div class="banner-actions">
        <button
          type="button"
          class="banner-btn is-danger"
          onclick={() => void confirmEmptySongAction()}
        >
          Confirm
        </button>
        <button
          type="button"
          class="banner-btn"
          onclick={() => (pendingEmptyConfirm = null)}
        >
          Cancel
        </button>
      </div>
    </div>
  {/if}

  <div class="workspace-body">
    {#if sidebarOpen}
      <SongsRail
        songs={library.songs}
        activeSongId={library.activeSongId}
        tracks={library.tracks}
        activeTrackId={library.activeTrack?.id ?? null}
        offlineSongIds={library.offlineSongIds}
        offlineTrackIds={library.offlineTrackIds}
        {hoveredDropSongId}
        onSelectSong={(songId) => {
          void library.selectSong(songId).catch(() => {});
        }}
        onSelectTrack={(trackId) => {
          void library.selectTrack(trackId).catch(() => {});
        }}
        onRenameSong={async (songId, newTitle) => {
          await library.renameSong(songId, newTitle);
        }}
        onRenameTrack={async (trackId, newLabel) => {
          await library.renameTrack(trackId, newLabel);
        }}
        onAddVersion={(songId) => void handleAddVersion(songId)}
        onMoveTrack={handleMoveTrack}
        onDeleteSong={async (songId) => {
          await library.deleteSong(songId);
        }}
        onDeleteTrack={handleDeleteTrack}
        onImportAudio={() => void handleImportAudio()}
      />
    {/if}

    <main class="center-stage" data-drop-stage="true">
      {#if library.activeSong}
        <StageHeader
          song={library.activeSong}
          tracks={library.tracks}
          activeTrack={library.activeTrack}
          offlineTrackIds={library.offlineTrackIds}
          onRenameSong={async (songId, newTitle) => {
            await library.renameSong(songId, newTitle);
          }}
          onSelectTrack={(trackId) => {
            void library.selectTrack(trackId).catch(() => {});
          }}
          onAddVersion={(songId) => void handleAddVersion(songId)}
          onSetTrackBpm={handleSetTrackBpm}
        />

        {#if library.isActiveTrackOffline && library.activeTrack}
          <div class="stage-surface">
            <div class="stage-card offline-card">
              <h2 class="stage-card-title">Audio file offline</h2>
              <p class="stage-card-path">{library.activeTrack.file_path}</p>
              <button
                type="button"
                class="relink-btn"
                onclick={() => void handleRelinkActiveTrack()}
              >
                Relink audio file…
              </button>
            </div>
          </div>
        {:else if transport.loading}
          <div class="stage-surface">
            <div class="stage-card">
              <p class="stage-status">Decoding audio…</p>
            </div>
          </div>
        {:else if transport.hasTrack}
          <WaveformTimeline
            waveform={transport.waveform}
            durationMs={transport.durationMs}
            positionMs={transport.positionMs}
            isPlaying={transport.isPlaying}
            activeCountIn={transport.activeCountIn}
            checkpoints={library.checkpoints}
            trackDefaultBpm={library.activeTrack?.default_bpm ?? null}
            onSeek={async (positionMs) => {
              await transport.seekMs(positionMs);
            }}
            onJumpToCheckpoint={async (checkpointId) => {
              await transport.jumpToCheckpoint(checkpointId);
            }}
            onSyncSnapshot={async () => {
              await transport.syncSnapshot();
            }}
          />
        {:else}
          <div class="stage-surface">
            <div class="stage-card">
              <p class="stage-status">Select a version to load audio</p>
            </div>
          </div>
        {/if}
      {:else}
        <div class="empty-stage">
          <EmptyState
            onImportAudio={() => void handleImportAudio()}
            {isDragActive}
          />
        </div>
      {/if}
    </main>

    {#if library.activeSong}
      <CheckpointsPanel
        checkpoints={library.checkpoints}
        activeTrack={library.activeTrack}
        currentPositionMs={transport.positionMs}
        durationMs={transport.durationMs}
        onAddCheckpoint={handleAddCheckpoint}
        onUpdateCheckpoint={handleUpdateCheckpoint}
        onDeleteCheckpoint={handleDeleteCheckpoint}
        onJumpToCheckpoint={async (checkpointId) => {
          await transport.jumpToCheckpoint(checkpointId);
        }}
      />
    {/if}
  </div>

  <footer class="action-bar">
    <div class="bar-group">
      {#if transport.hasTrack}
        <span class="shortcut-hint">
          <kbd class="keycap">Space</kbd> Play/Pause
        </span>
      {:else}
        <span>Ready</span>
      {/if}
    </div>

    <div class="bar-group tabular-nums">
      {#if audioSettings.activeOutput}
        <span>{audioSettings.activeOutput.device_name}</span>
      {/if}
      <span>
        {library.songs.length}
        {library.songs.length === 1 ? 'song' : 'songs'}
      </span>
    </div>
  </footer>
</div>

<style>
  .studio-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
  }

  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    padding: var(--space-xs) var(--space-md);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .error-banner {
    background-color: var(--color-surface-elevated);
    color: var(--color-accent-error);
  }

  .confirm-banner {
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
  }

  .banner-actions {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .banner-btn,
  .relink-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-md);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: var(--text-label-md-line);
    letter-spacing: var(--text-label-md-tracking);
    cursor: pointer;
  }

  .banner-btn {
    min-block-size: 24px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-panel);
    color: var(--color-ink-primary);
  }

  .banner-btn.is-danger {
    border-color: var(--color-accent-error);
    color: var(--color-accent-error);
  }

  .workspace-body {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .center-stage {
    flex: 1;
    min-width: 400px;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background-color: var(--color-surface-canvas);
  }

  .stage-surface,
  .empty-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-xl);
  }

  .stage-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-xl);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-lg);
    background-color: var(--color-surface-panel);
  }

  .stage-card-title {
    margin: 0;
    font-size: var(--text-headline-lg-size);
    font-weight: 600;
    line-height: var(--text-headline-lg-line);
    letter-spacing: var(--text-headline-lg-tracking);
    color: var(--color-accent-error);
  }

  .stage-card-path,
  .stage-status {
    margin: 0;
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    color: var(--color-ink-muted);
  }

  .relink-btn {
    min-block-size: 32px;
    padding: 0 var(--space-md);
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
  }

  .action-bar {
    height: 28px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-md);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    color: var(--color-ink-muted);
    background-color: var(--color-surface-panel);
    border-top: 1px solid var(--color-border-subtle);
  }

  .bar-group {
    display: flex;
    align-items: center;
    gap: var(--space-md);
  }

  .shortcut-hint {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .keycap {
    padding: var(--space-xxs) var(--space-xs);
    border: 1px solid var(--color-border-control);
    border-radius: var(--radius-sm);
    background-color: var(--color-surface-elevated);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    font-weight: 600;
    font-feature-settings:
      'tnum' 1,
      'zero' 1;
    line-height: var(--text-keycap-line);
    letter-spacing: var(--text-keycap-tracking);
  }

  @media (hover: hover) {
    .banner-btn:hover,
    .relink-btn:hover {
      background-color: var(--color-surface-hover);
    }
  }
</style>
