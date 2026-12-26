<script lang="ts">
  import { tick } from 'svelte';
  import type { Song, Track } from '../api';
  import { formatCodecLabel, isImeConfirmKey } from '../format';
  import { createTrackDragController } from '../track-drag.svelte';
  import ActionMenu from './ActionMenu.svelte';

  interface Props {
    songs: Song[];
    tracksBySongId: Record<string, Track[]>;
    activeSongId: string | null;
    activeTrackId: string | null;
    offlineTrackIds?: ReadonlySet<string>;
    externalDropSongId?: string | null;
    isLibraryDropTarget?: boolean;
    recentlyUpdatedSongId?: string | null;
    onSelectSong: (songId: string) => void;
    onSelectTrack: (trackId: string) => void;
    onRenameSong: (songId: string, title: string) => Promise<void> | void;
    onRenameTrack: (trackId: string, label: string) => Promise<void> | void;
    onAddVersion: (songId: string) => void;
    onMoveTrack: (
      trackId: string,
      targetSongId: string,
    ) => Promise<void> | void;
    onDeleteTrack: (trackId: string) => Promise<void> | void;
    onDeleteSong: (songId: string) => Promise<void> | void;
    onRevealInFinder: (filePath: string) => void;
    onImportAudio: () => void;
  }

  let {
    songs,
    tracksBySongId,
    activeSongId,
    activeTrackId,
    offlineTrackIds = new Set<string>(),
    externalDropSongId = null,
    isLibraryDropTarget = false,
    recentlyUpdatedSongId = null,
    onSelectSong,
    onSelectTrack,
    onRenameSong,
    onRenameTrack,
    onAddVersion,
    onMoveTrack,
    onDeleteTrack,
    onDeleteSong,
    onRevealInFinder,
    onImportAudio,
  }: Props = $props();

  let filterQuery = $state('');
  let expandedOverrides = $state<Record<string, boolean>>({});
  let editingTarget = $state<{
    kind: 'song' | 'track';
    id: string;
    initial: string;
  } | null>(null);
  let renameDraft = $state('');
  let openMenu = $state<{
    kind: 'song' | 'track';
    id: string;
    pickingMoveTarget: boolean;
    focusFirstItem: boolean;
  } | null>(null);

  let navEl = $state<HTMLElement | null>(null);
  let renameInputEl = $state<HTMLInputElement | null>(null);
  let actionMenuEl = $state<ActionMenu | null>(null);
  let menuTriggerEl = $state<HTMLButtonElement | null>(null);
  let previousActiveSongId: string | null = null;
  let suppressRenameBlur = false;

  const trackDrag = createTrackDragController({
    onMoveTrack: (trackId, targetSongId) =>
      safeInvoke(() => onMoveTrack(trackId, targetSongId)),
  });

  let normalizedQuery = $derived(filterQuery.trim().toLowerCase());

  let filteredSongs = $derived.by(() => {
    if (normalizedQuery.length === 0) {
      return songs;
    }
    return songs.filter((song) => {
      if (song.title.toLowerCase().includes(normalizedQuery)) {
        return true;
      }
      const tracks = tracksBySongId[song.id] ?? [];
      return tracks.some((track) =>
        track.label.toLowerCase().includes(normalizedQuery),
      );
    });
  });

  $effect(() => {
    const songIds = new Set(songs.map((song) => song.id));
    const trackIds = new Set(
      Object.values(tracksBySongId)
        .flat()
        .map((track) => track.id),
    );

    if (activeSongId !== previousActiveSongId) {
      previousActiveSongId = activeSongId;
      if (activeSongId && activeSongId in expandedOverrides) {
        const { [activeSongId]: _, ...rest } = expandedOverrides;
        expandedOverrides = rest;
      }
    }

    const pruned = Object.fromEntries(
      Object.entries(expandedOverrides).filter(([id]) => songIds.has(id)),
    );
    if (Object.keys(pruned).length !== Object.keys(expandedOverrides).length) {
      expandedOverrides = pruned;
    }

    if (
      openMenu &&
      ((openMenu.kind === 'song' && !songIds.has(openMenu.id)) ||
        (openMenu.kind === 'track' && !trackIds.has(openMenu.id)))
    ) {
      openMenu = null;
      menuTriggerEl = null;
    }
  });

  function isSongExpanded(songId: string): boolean {
    if (normalizedQuery.length > 0) {
      return true;
    }
    if (songId in expandedOverrides) {
      return expandedOverrides[songId];
    }
    return songId === activeSongId;
  }

  function handleSongRowClick(event: MouseEvent, song: Song): void {
    if (editingTarget?.kind === 'song' && editingTarget.id === song.id) {
      return;
    }
    if (event.detail > 1) {
      return;
    }
    if (song.id === activeSongId) {
      if (normalizedQuery.length > 0) {
        return;
      }
      expandedOverrides = {
        ...expandedOverrides,
        [song.id]: !isSongExpanded(song.id),
      };
      return;
    }
    expandedOverrides = {
      ...expandedOverrides,
      [song.id]: true,
    };
    onSelectSong(song.id);
  }

  function safeInvoke(fn: () => Promise<void> | void): void {
    try {
      const result = fn();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // Errors are surfaced by the store/caller.
    }
  }

  async function restoreRowFocus(
    kind: 'song' | 'track',
    id: string,
  ): Promise<void> {
    await tick();
    const selector =
      kind === 'song'
        ? `[data-song-toggle-id="${id}"]`
        : `[data-track-select-id="${id}"]`;
    navEl?.querySelector<HTMLButtonElement>(selector)?.focus();
  }

  async function startRename(
    kind: 'song' | 'track',
    id: string,
    initial: string,
  ): Promise<void> {
    closeMenu();
    suppressRenameBlur = false;
    renameDraft = initial;
    editingTarget = { kind, id, initial };
    await tick();
    renameInputEl?.focus();
    renameInputEl?.select();
  }

  async function commitRename(restoreFocusAfter = false): Promise<void> {
    if (!editingTarget || suppressRenameBlur) {
      return;
    }
    const target = editingTarget;
    const trimmed = renameDraft.trim();
    editingTarget = null;
    if (trimmed.length > 0 && trimmed !== target.initial) {
      if (target.kind === 'song') {
        safeInvoke(() => onRenameSong(target.id, trimmed));
      } else {
        safeInvoke(() => onRenameTrack(target.id, trimmed));
      }
    }
    if (restoreFocusAfter) {
      await restoreRowFocus(target.kind, target.id);
    }
  }

  async function cancelRename(): Promise<void> {
    const target = editingTarget;
    suppressRenameBlur = true;
    editingTarget = null;
    if (target) {
      await restoreRowFocus(target.kind, target.id);
    }
  }

  function handleRenameKeydown(event: KeyboardEvent): void {
    if (isImeConfirmKey(event)) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      void commitRename(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      void cancelRename();
    }
  }

  function toggleMenu(
    kind: 'song' | 'track',
    id: string,
    triggerEl: HTMLButtonElement,
    focusFirstItem: boolean,
  ): void {
    if (openMenu?.kind === kind && openMenu.id === id) {
      closeMenu();
      return;
    }
    menuTriggerEl = triggerEl;
    openMenu = {
      kind,
      id,
      pickingMoveTarget: false,
      focusFirstItem,
    };
  }

  function openContextMenu(
    event: MouseEvent,
    kind: 'song' | 'track',
    id: string,
  ): void {
    if (
      (editingTarget?.kind === kind && editingTarget.id === id) ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    event.preventDefault();
    const rowEl = event.currentTarget as HTMLElement;
    const triggerEl = rowEl.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="menu"]',
    );
    if (!triggerEl) {
      return;
    }
    if (openMenu?.kind === kind && openMenu.id === id) {
      return;
    }
    toggleMenu(kind, id, triggerEl, false);
  }

  function closeMenu(): void {
    openMenu = null;
    menuTriggerEl = null;
  }

  async function setPickingMoveTarget(picking: boolean): Promise<void> {
    if (!openMenu) {
      return;
    }
    openMenu = {
      ...openMenu,
      pickingMoveTarget: picking,
    };
    await actionMenuEl?.focusFirst();
  }

  function handleTrackPointerDown(event: PointerEvent, track: Track): void {
    if (editingTarget?.kind === 'track' && editingTarget.id === track.id) {
      return;
    }
    trackDrag.start(event, track);
  }

  $effect(() => {
    return () => {
      trackDrag.dispose();
    };
  });
</script>

<aside
  class="songs-rail"
  class:is-dragging={trackDrag.state?.active ?? false}
  class:is-library-drop-target={isLibraryDropTarget}
  data-drop-library
  aria-label={songs.length === 0 ? 'Songs' : 'Songs and Versions'}
>
  <div class="rail-search-wrap">
    <label class="rail-search-field" class:is-disabled={songs.length === 0}>
      <span class="sr-only">Filter songs</span>
      <svg
        class="rail-search-icon"
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="7"
          cy="7"
          r="4.75"
          stroke="currentColor"
          stroke-width="1.35"
        />
        <path
          d="M10.75 10.75L14 14"
          stroke="currentColor"
          stroke-width="1.35"
          stroke-linecap="round"
        />
      </svg>
      <input
        id="song-filter-input"
        type="search"
        bind:value={filterQuery}
        disabled={songs.length === 0}
        placeholder="Filter songs…"
        class="rail-search-input"
      />
    </label>
  </div>

  <div class="rail-section-header">
    <span class="rail-section-title">SONGS</span>
    <span class="rail-section-count tabular-nums">{filteredSongs.length}</span>
  </div>

  {#if songs.length === 0}
    <div class="rail-empty">
      <p class="rail-empty-title">No songs yet</p>
    </div>
  {:else if filteredSongs.length === 0}
    <div class="rail-empty">
      <p class="rail-empty-title">No matching songs</p>
      <button
        type="button"
        class="rail-clear-filter"
        onclick={() => {
          filterQuery = '';
        }}
      >
        Clear filter
      </button>
    </div>
  {:else}
    <nav
      bind:this={navEl}
      class="rail-nav"
      aria-label="Song library"
      onscroll={() => {
        if (openMenu) {
          closeMenu();
        }
      }}
    >
      <ul id="song-list" class="song-list">
        {#each filteredSongs as song (song.id)}
          {@const songTracks = tracksBySongId[song.id] ?? []}
          {@const expanded = isSongExpanded(song.id)}
          {@const isSelectedSong = song.id === activeSongId}
          {@const songMenuOpen =
            openMenu?.kind === 'song' && openMenu.id === song.id}
          {@const isPointerDropTarget =
            trackDrag.state?.active === true &&
            trackDrag.state.targetSongId === song.id}
          {@const isExternalDropTarget = externalDropSongId === song.id}
          {@const isRecentlyUpdated = recentlyUpdatedSongId === song.id}
          {@const songHasOffline = songTracks.some((track) =>
            offlineTrackIds.has(track.id),
          )}

          <li
            class="song-group"
            class:is-drop-target={isPointerDropTarget || isExternalDropTarget}
            class:is-recently-updated={isRecentlyUpdated}
            data-drop-song-id={song.id}
          >
            <div
              class="song-row"
              class:is-active-song={isSelectedSong}
              role="group"
              aria-label={song.title}
              oncontextmenu={(event) => openContextMenu(event, 'song', song.id)}
            >
              {#if editingTarget?.kind === 'song' && editingTarget.id === song.id}
                <input
                  bind:this={renameInputEl}
                  type="text"
                  class="inline-rename-input"
                  aria-label="Rename song"
                  bind:value={renameDraft}
                  onkeydown={handleRenameKeydown}
                  onblur={() => {
                    void commitRename(false);
                  }}
                />
              {:else}
                <button
                  type="button"
                  data-song-toggle-id={song.id}
                  class="song-toggle-btn"
                  aria-expanded={expanded}
                  onclick={(event) => handleSongRowClick(event, song)}
                  ondblclick={() =>
                    void startRename('song', song.id, song.title)}
                >
                  <svg
                    class="song-chevron"
                    class:is-expanded={expanded}
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 4L10 8L6 12"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  <span class="song-title">{song.title}</span>
                </button>
              {/if}

              <div class="song-row-meta">
                <div
                  class="row-actions"
                  class:is-visible={isSelectedSong || songMenuOpen}
                >
                  <button
                    type="button"
                    class="rail-icon-btn"
                    aria-label="Add version to {song.title}"
                    title="Add audio version"
                    onclick={() => onAddVersion(song.id)}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    class="rail-icon-btn"
                    aria-label="Song actions for {song.title}"
                    aria-haspopup="menu"
                    aria-expanded={songMenuOpen}
                    onclick={(event) =>
                      toggleMenu(
                        'song',
                        song.id,
                        event.currentTarget,
                        event.detail === 0,
                      )}
                  >
                    ⋯
                  </button>
                </div>
                {#if songHasOffline && !expanded}
                  <svg
                    class="offline-triangle"
                    width="12"
                    height="12"
                    viewBox="0 0 16 16"
                    fill="none"
                    role="img"
                    aria-label="Contains offline audio"
                  >
                    <title>Contains offline audio</title>
                    <path
                      d="M8 2L14.5 13.5H1.5L8 2Z"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linejoin="round"
                    />
                    <path
                      d="M8 6.2V9.5"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                    />
                    <circle cx="8" cy="11.6" r="0.75" fill="currentColor" />
                  </svg>
                {/if}
                <span class="song-count tabular-nums">{songTracks.length}</span>
              </div>

              {#if songMenuOpen && openMenu}
                <ActionMenu
                  bind:this={actionMenuEl}
                  label="Actions for {song.title}"
                  triggerEl={menuTriggerEl}
                  align="right"
                  focusFirstItem={openMenu.focusFirstItem}
                  onClose={closeMenu}
                >
                  <button
                    type="button"
                    role="menuitem"
                    class="action-menu-item"
                    onclick={() =>
                      void startRename('song', song.id, song.title)}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    class="action-menu-item"
                    onclick={() => {
                      closeMenu();
                      onAddVersion(song.id);
                    }}
                  >
                    Add version
                  </button>
                  <hr class="action-menu-sep" aria-hidden="true" />
                  <button
                    type="button"
                    role="menuitem"
                    class="action-menu-item is-danger"
                    onclick={() => {
                      closeMenu();
                      safeInvoke(() => onDeleteSong(song.id));
                    }}
                  >
                    Delete song
                  </button>
                </ActionMenu>
              {/if}
            </div>

            {#if expanded}
              <ul class="version-list">
                {#each songTracks as track (track.id)}
                  {@const isActiveTrack = track.id === activeTrackId}
                  {@const trackOffline = offlineTrackIds.has(track.id)}
                  {@const codec = formatCodecLabel(track.file_path)}
                  {@const trackMenuOpen =
                    openMenu?.kind === 'track' && openMenu.id === track.id}
                  {@const targetSongs = songs.filter(
                    (candidate) => candidate.id !== track.song_id,
                  )}

                  <li class="version-item">
                    <div
                      class="version-row"
                      class:is-active={isActiveTrack}
                      class:is-dragging-source={trackDrag.state?.active &&
                        trackDrag.state.track.id === track.id}
                      role="group"
                      aria-label={track.label}
                      oncontextmenu={(event) =>
                        openContextMenu(event, 'track', track.id)}
                    >
                      {#if editingTarget?.kind === 'track' && editingTarget.id === track.id}
                        <input
                          bind:this={renameInputEl}
                          type="text"
                          class="inline-rename-input"
                          aria-label="Rename version"
                          bind:value={renameDraft}
                          onkeydown={handleRenameKeydown}
                          onblur={() => {
                            void commitRename(false);
                          }}
                        />
                      {:else}
                        <button
                          type="button"
                          data-track-select-id={track.id}
                          class="version-select-btn"
                          aria-current={isActiveTrack ? 'true' : undefined}
                          onpointerdown={(event) =>
                            handleTrackPointerDown(event, track)}
                          onclick={() => {
                            if (trackDrag.consumeSuppressedClick()) {
                              return;
                            }
                            onSelectTrack(track.id);
                          }}
                          ondblclick={() =>
                            void startRename('track', track.id, track.label)}
                        >
                          <span class="version-label">{track.label}</span>
                          <span class="version-badges">
                            <span
                              class="version-codec tabular-nums"
                              class:is-active={isActiveTrack}
                            >
                              {codec}
                            </span>
                            {#if trackOffline}
                              <svg
                                class="offline-triangle"
                                width="12"
                                height="12"
                                viewBox="0 0 16 16"
                                fill="none"
                                role="img"
                                aria-label="Audio file offline"
                              >
                                <title>Audio file offline</title>
                                <path
                                  d="M8 2L14.5 13.5H1.5L8 2Z"
                                  stroke="currentColor"
                                  stroke-width="1.4"
                                  stroke-linejoin="round"
                                />
                                <path
                                  d="M8 6.2V9.5"
                                  stroke="currentColor"
                                  stroke-width="1.4"
                                  stroke-linecap="round"
                                />
                                <circle
                                  cx="8"
                                  cy="11.6"
                                  r="0.75"
                                  fill="currentColor"
                                />
                              </svg>
                            {/if}
                          </span>
                        </button>
                      {/if}

                      <div class="row-actions" class:is-visible={trackMenuOpen}>
                        <button
                          type="button"
                          class="rail-icon-btn"
                          aria-label="Version actions for {track.label}"
                          aria-haspopup="menu"
                          aria-expanded={trackMenuOpen}
                          onclick={(event) =>
                            toggleMenu(
                              'track',
                              track.id,
                              event.currentTarget,
                              event.detail === 0,
                            )}
                        >
                          ⋯
                        </button>
                      </div>

                      {#if trackMenuOpen && openMenu}
                        <ActionMenu
                          bind:this={actionMenuEl}
                          label="Actions for {track.label}"
                          triggerEl={menuTriggerEl}
                          align="right"
                          focusFirstItem={openMenu.focusFirstItem}
                          onClose={closeMenu}
                        >
                          {#if openMenu.pickingMoveTarget}
                            <button
                              type="button"
                              role="menuitem"
                              class="action-menu-item is-back"
                              onclick={() => void setPickingMoveTarget(false)}
                            >
                              ‹ Back
                            </button>
                            <hr class="action-menu-sep" aria-hidden="true" />
                            {#each targetSongs as targetSong (targetSong.id)}
                              <button
                                type="button"
                                role="menuitem"
                                class="action-menu-item"
                                title={targetSong.title}
                                onclick={() => {
                                  closeMenu();
                                  safeInvoke(() =>
                                    onMoveTrack(track.id, targetSong.id),
                                  );
                                }}
                              >
                                {targetSong.title}
                              </button>
                            {/each}
                          {:else}
                            <button
                              type="button"
                              role="menuitem"
                              class="action-menu-item"
                              onclick={() =>
                                void startRename(
                                  'track',
                                  track.id,
                                  track.label,
                                )}
                            >
                              Rename
                            </button>
                            {#if targetSongs.length > 0}
                              <button
                                type="button"
                                role="menuitem"
                                class="action-menu-item"
                                onclick={() => void setPickingMoveTarget(true)}
                              >
                                Move to song…
                              </button>
                            {/if}
                            <button
                              type="button"
                              role="menuitem"
                              class="action-menu-item"
                              onclick={() => {
                                closeMenu();
                                onRevealInFinder(track.file_path);
                              }}
                            >
                              Reveal in Finder
                            </button>
                            <hr class="action-menu-sep" aria-hidden="true" />
                            <button
                              type="button"
                              role="menuitem"
                              class="action-menu-item is-danger"
                              onclick={() => {
                                closeMenu();
                                safeInvoke(() => onDeleteTrack(track.id));
                              }}
                            >
                              Remove
                            </button>
                          {/if}
                        </ActionMenu>
                      {/if}
                    </div>
                  </li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ul>
    </nav>
  {/if}

  <div class="rail-footer">
    <button
      type="button"
      class="rail-import-btn"
      class:is-empty={songs.length === 0}
      onclick={onImportAudio}
    >
      <span class="rail-import-plus" aria-hidden="true">+</span>
      <span>Import audio</span>
    </button>
  </div>

  {#if trackDrag.state?.active}
    <div
      class="drag-ghost"
      style:left="{trackDrag.state.x + 12}px"
      style:top="{trackDrag.state.y + 12}px"
      aria-hidden="true"
    >
      {trackDrag.state.track.label}
    </div>
  {/if}
</aside>

<style>
  .songs-rail {
    background: var(--color-surface-panel);
    border-right: 1px solid var(--color-border-subtle);
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    position: relative;
  }

  .songs-rail.is-dragging {
    cursor: grabbing;
    user-select: none;
    -webkit-user-select: none;
  }

  .songs-rail.is-library-drop-target {
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 6%,
      var(--color-surface-panel)
    );
    outline: 1px dashed var(--color-accent-primary);
    outline-offset: -2px;
  }

  .rail-search-wrap {
    padding: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .rail-search-field {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
  }

  .rail-search-field.is-disabled {
    opacity: 0.55;
  }

  .rail-search-icon {
    position: absolute;
    left: 8px;
    color: var(--color-ink-subtle);
    pointer-events: none;
  }

  .rail-search-input {
    width: 100%;
    height: 28px;
    background: var(--color-surface-canvas);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-body-md-size);
    line-height: var(--text-body-md-line);
    padding: 0 var(--space-sm) 0 28px;
  }

  .rail-search-input::placeholder {
    color: var(--color-ink-subtle);
  }

  .rail-search-input:disabled {
    color: var(--color-ink-subtle);
    border-color: var(--color-border-subtle);
    cursor: not-allowed;
  }

  .rail-section-header {
    padding: var(--space-sm) var(--space-sm) var(--space-xs);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .rail-section-title {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-ink-subtle);
  }

  .rail-section-count {
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    color: var(--color-ink-subtle);
  }

  .rail-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 0 var(--space-md);
    text-align: center;
  }

  .rail-empty-title {
    margin: 0;
    font-size: var(--text-body-md-size);
    font-weight: 500;
    color: var(--color-ink-muted);
  }

  .rail-clear-filter {
    margin-top: var(--space-sm);
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-size: var(--text-label-md-size);
    cursor: pointer;
  }

  .rail-clear-filter:hover {
    color: var(--color-ink-primary);
    background: var(--color-surface-hover);
  }

  .rail-nav {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .song-list,
  .version-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .song-group.is-drop-target > .song-row {
    background: var(--color-surface-hover);
    outline: 1px dashed var(--color-accent-primary);
    outline-offset: -1px;
  }

  .song-group.is-recently-updated > .song-row {
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 12%,
      var(--color-surface-panel)
    );
    box-shadow: inset 2px 0 0 var(--color-accent-primary);
    animation: song-version-flash 1.8s ease-out forwards;
  }

  .song-group.is-recently-updated > .song-row .song-count {
    color: var(--color-ink-primary);
    font-weight: 600;
  }

  @keyframes song-version-flash {
    0% {
      background: color-mix(
        in srgb,
        var(--color-accent-primary) 22%,
        var(--color-surface-panel)
      );
      box-shadow: inset 2px 0 0 var(--color-accent-primary);
    }
    100% {
      background: transparent;
      box-shadow: inset 2px 0 0 transparent;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .song-group.is-recently-updated > .song-row {
      animation: none;
    }
  }

  .song-row,
  .version-row {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 32px;
    padding: 0 var(--space-sm);
    transition: background-color var(--motion-state-change);
  }

  .song-row:hover,
  .version-row:hover {
    background: var(--color-surface-hover);
  }

  .version-row {
    padding-left: 24px;
    gap: var(--space-xs);
  }

  .version-row.is-active {
    background: var(--color-surface-hover);
    border-left: 2px solid var(--color-accent-primary);
    padding-left: 22px;
  }

  .version-row.is-dragging-source {
    opacity: 0.45;
  }

  .song-toggle-btn,
  .version-select-btn {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    background: transparent;
    padding: 0;
    display: flex;
    align-items: center;
    text-align: left;
    cursor: pointer;
    color: var(--color-ink-muted);
    user-select: none;
    -webkit-user-select: none;
  }

  .song-toggle-btn {
    gap: var(--space-xs);
  }

  .song-row.is-active-song .song-toggle-btn,
  .version-row.is-active .version-select-btn {
    color: var(--color-ink-primary);
  }

  .version-select-btn {
    justify-content: space-between;
    gap: var(--space-sm);
  }

  .song-chevron {
    flex: none;
    color: var(--color-ink-subtle);
    transition: transform var(--motion-state-change);
  }

  .song-chevron.is-expanded {
    transform: rotate(90deg);
    color: var(--color-ink-muted);
  }

  .song-title,
  .version-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-body-md-size);
    line-height: var(--text-body-md-line);
  }

  .song-row-meta {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    flex: none;
  }

  .row-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-state-change);
  }

  .song-row:hover .row-actions,
  .song-row:focus-within .row-actions,
  .version-row:hover .row-actions,
  .version-row:focus-within .row-actions,
  .row-actions.is-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .rail-icon-btn {
    width: 20px;
    height: 20px;
    border: 0;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-ink-subtle);
    font-family: var(--font-mono);
    font-size: var(--text-timecode-compact-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    padding: 0;
  }

  .rail-icon-btn:hover {
    color: var(--color-ink-primary);
    background: var(--color-surface-elevated);
  }

  .song-count {
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    color: var(--color-ink-subtle);
    min-width: 10px;
    text-align: right;
  }

  .version-badges {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .version-codec {
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    color: var(--color-ink-subtle);
  }

  .version-codec.is-active {
    color: var(--color-accent-primary);
  }

  .offline-triangle {
    color: var(--color-accent-error);
    flex: none;
  }

  .inline-rename-input {
    flex: 1;
    min-width: 0;
    height: 24px;
    padding: 0 6px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent-primary);
    background: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-body-md-size);
  }

  .rail-footer {
    padding: var(--space-sm);
    border-top: 1px solid var(--color-border-subtle);
    margin-top: auto;
  }

  .rail-import-btn {
    width: 100%;
    height: 30px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    padding: 0 var(--space-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .rail-import-btn.is-empty {
    border-color: var(--color-border-control);
    border-radius: var(--radius-md);
    color: var(--color-ink-primary);
  }

  .rail-import-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .rail-import-plus {
    font-family: var(--font-mono);
    font-size: var(--text-timecode-compact-size);
    line-height: 1;
  }

  .drag-ghost {
    position: fixed;
    z-index: 60;
    pointer-events: none;
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent-primary);
    background: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-md-size);
    box-shadow: var(--shadow-popover);
    white-space: nowrap;
  }
</style>
