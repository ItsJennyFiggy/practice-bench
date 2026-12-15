<script lang="ts">
  import { tick } from 'svelte';
  import type { Song, Track } from '../api';
  import { isImeConfirmKey } from '../format';

  const TRACK_DRAG_MIME = 'application/x-practice-bench-track';

  interface Props {
    songs: readonly Song[];
    activeSongId: string | null;
    tracks: readonly Track[];
    activeTrackId: string | null;
    offlineSongIds: ReadonlySet<string>;
    offlineTrackIds: ReadonlySet<string>;
    hoveredDropSongId?: string | null;
    onSelectSong: (songId: string) => void;
    onSelectTrack: (trackId: string) => void;
    onRenameSong: (songId: string, newTitle: string) => Promise<void> | void;
    onRenameTrack: (trackId: string, newLabel: string) => Promise<void> | void;
    onAddVersion: (songId: string) => void;
    onMoveTrack: (
      trackId: string,
      targetSongId: string,
    ) => Promise<void> | void;
    onDeleteSong: (songId: string) => Promise<void> | void;
    onDeleteTrack: (trackId: string) => Promise<void> | void;
    onImportAudio: () => void;
  }

  let {
    songs,
    activeSongId,
    tracks,
    activeTrackId,
    offlineSongIds,
    offlineTrackIds,
    hoveredDropSongId = null,
    onSelectSong,
    onSelectTrack,
    onRenameSong,
    onRenameTrack,
    onAddVersion,
    onMoveTrack,
    onDeleteSong,
    onDeleteTrack,
    onImportAudio,
  }: Props = $props();

  type OpenMenu =
    | { kind: 'song'; id: string }
    | { kind: 'track'; id: string; showingMoveTargets: boolean }
    | null;

  type EditingTarget =
    | { kind: 'song'; id: string; original: string }
    | { kind: 'track'; id: string; original: string }
    | null;

  let railEl = $state<HTMLElement | null>(null);
  let renameInputEl = $state<HTMLInputElement | null>(null);
  let openMenu = $state<OpenMenu>(null);
  let editing = $state<EditingTarget>(null);
  let renameDraft = $state('');
  let draggedTrack = $state<{ id: string; songId: string } | null>(null);
  let dragTargetSongId = $state<string | null>(null);
  let suppressBlurCommit = false;

  async function runCallback(
    action: () => Promise<void> | void,
  ): Promise<void> {
    try {
      await action();
    } catch {
      // Parent stores capture and surface rejection errors.
    }
  }

  $effect(() => {
    if (
      draggedTrack &&
      !tracks.some((track) => track.id === draggedTrack?.id)
    ) {
      draggedTrack = null;
      dragTargetSongId = null;
    }
  });

  $effect(() => {
    if (
      openMenu &&
      ((openMenu.kind === 'song' &&
        !songs.some((song) => song.id === openMenu?.id)) ||
        (openMenu.kind === 'track' &&
          !tracks.some((track) => track.id === openMenu?.id)))
    ) {
      openMenu = null;
    }
    if (
      editing &&
      ((editing.kind === 'song' &&
        !songs.some((song) => song.id === editing?.id)) ||
        (editing.kind === 'track' &&
          !tracks.some((track) => track.id === editing?.id)))
    ) {
      suppressBlurCommit = true;
      editing = null;
    }
  });

  $effect(() => {
    if (!draggedTrack) {
      return;
    }
    const clearDrag = () => {
      draggedTrack = null;
      dragTargetSongId = null;
    };
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('drop', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('drop', clearDrag);
    };
  });

  $effect(() => {
    if (!openMenu) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const rawTarget = event.target;
      const el =
        rawTarget instanceof Element
          ? rawTarget
          : rawTarget instanceof Node
            ? rawTarget.parentElement
            : null;
      if (el && railEl?.contains(el) && el.closest('[data-rail-menu-root]')) {
        return;
      }
      openMenu = null;
    };
    window.addEventListener('pointerdown', handlePointerDown, {
      capture: true,
    });
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, {
        capture: true,
      });
    };
  });

  async function focusRowSelect(
    kind: 'song' | 'track',
    id: string,
  ): Promise<void> {
    await tick();
    railEl
      ?.querySelector<HTMLButtonElement>(
        `[data-row-select="${kind}:${CSS.escape(id)}"]`,
      )
      ?.focus();
  }

  async function openRowMenu(next: Exclude<OpenMenu, null>): Promise<void> {
    if (editing) {
      suppressBlurCommit = true;
      editing = null;
    }
    openMenu = next;
    await tick();
    railEl
      ?.querySelector<HTMLButtonElement>('[data-rail-menu] [role="menuitem"]')
      ?.focus();
  }

  function closeMenuAndRestoreFocus(kind: 'song' | 'track', id: string): void {
    openMenu = null;
    void tick().then(() => {
      railEl
        ?.querySelector<HTMLButtonElement>(
          `[data-menu-trigger="${kind}:${CSS.escape(id)}"]`,
        )
        ?.focus();
    });
  }

  function handleMenuKeyDown(
    event: KeyboardEvent,
    kind: 'song' | 'track',
    id: string,
  ): void {
    const items = Array.from(
      railEl?.querySelectorAll<HTMLButtonElement>(
        '[data-rail-menu] [role="menuitem"]',
      ) ?? [],
    );
    const activeIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenuAndRestoreFocus(kind, id);
    } else if (event.key === 'Tab') {
      openMenu = null;
    } else if (event.key === 'ArrowDown' && items.length > 0) {
      event.preventDefault();
      items[(activeIndex + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp' && items.length > 0) {
      event.preventDefault();
      items[(activeIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home' && items.length > 0) {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End' && items.length > 0) {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  async function beginRename(
    target: NonNullable<EditingTarget>,
  ): Promise<void> {
    openMenu = null;
    suppressBlurCommit = false;
    editing = target;
    renameDraft = target.original;
    await tick();
    renameInputEl?.focus();
    renameInputEl?.select();
  }

  async function commitRename(restoreFocus = false): Promise<void> {
    if (!editing || suppressBlurCommit) {
      suppressBlurCommit = false;
      return;
    }
    const current = editing;
    const trimmed = renameDraft.trim();
    editing = null;
    const savePromise =
      trimmed.length > 0 && trimmed !== current.original
        ? runCallback(() =>
            current.kind === 'song'
              ? onRenameSong(current.id, trimmed)
              : onRenameTrack(current.id, trimmed),
          )
        : null;
    if (restoreFocus) {
      await focusRowSelect(current.kind, current.id);
    }
    await savePromise;
  }

  function cancelRename(restoreFocus = false): void {
    const current = editing;
    suppressBlurCommit = true;
    editing = null;
    queueMicrotask(() => {
      suppressBlurCommit = false;
    });
    if (restoreFocus && current) {
      void focusRowSelect(current.kind, current.id);
    }
  }

  function handleRenameKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      void commitRename(true);
    } else if (event.key === 'Escape') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      cancelRename(true);
    }
  }

  function handleTrackDragStart(event: DragEvent, track: Track): void {
    if (editing) {
      cancelRename();
    }
    openMenu = null;
    draggedTrack = { id: track.id, songId: track.song_id };
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(TRACK_DRAG_MIME, track.id);
      event.dataTransfer.setData('text/plain', track.label);
    }
  }

  function canDropOnSong(event: DragEvent, songId: string): string | null {
    const transferTrackId = event.dataTransfer?.getData(TRACK_DRAG_MIME);
    const trackId = transferTrackId || draggedTrack?.id || null;
    if (!trackId) {
      return null;
    }
    const sourceSongId =
      draggedTrack?.songId ??
      tracks.find((candidate) => candidate.id === trackId)?.song_id ??
      null;
    return sourceSongId === songId ? null : trackId;
  }

  function handleSongDragOver(event: DragEvent, songId: string): void {
    if (!canDropOnSong(event, songId)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    dragTargetSongId = songId;
  }

  function handleSongDragLeave(event: DragEvent, songId: string): void {
    if (
      event.relatedTarget instanceof Node &&
      (event.currentTarget as HTMLElement).contains(event.relatedTarget)
    ) {
      return;
    }
    if (dragTargetSongId === songId) {
      dragTargetSongId = null;
    }
  }

  async function handleSongDrop(
    event: DragEvent,
    songId: string,
  ): Promise<void> {
    const trackId = canDropOnSong(event, songId);
    dragTargetSongId = null;
    draggedTrack = null;
    if (!trackId) {
      return;
    }
    event.preventDefault();
    await runCallback(() => onMoveTrack(trackId, songId));
  }
</script>

{#snippet offlineBadge(size: number)}
  <svg
    class="offline-icon"
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    role="img"
    aria-label="Audio file offline"
  >
    <title>Audio file offline</title>
    <path d="M8 2L14.5 13.5H1.5L8 2Z" stroke-linejoin="round" />
    <line x1="8" y1="6.5" x2="8" y2="9.5" />
    <circle cx="8" cy="11.5" r="0.6" fill="currentColor" />
  </svg>
{/snippet}

<aside bind:this={railEl} id="songs-rail" class="left-rail" aria-label="Songs">
  <div class="rail-header-row">
    <h2 id="songs-heading" class="rail-heading">SONGS</h2>
    <button
      type="button"
      class="icon-btn"
      aria-label="Import audio"
      title="Import audio…"
      onclick={onImportAudio}
    >
      +
    </button>
  </div>

  {#if songs.length === 0}
    <p class="rail-empty">No songs yet</p>
  {:else}
    <ul class="song-list" aria-labelledby="songs-heading">
      {#each songs as song (song.id)}
        {@const isActiveSong = song.id === activeSongId}
        {@const isSongOffline = offlineSongIds.has(song.id)}
        {@const isDropHighlighted =
          dragTargetSongId === song.id || hoveredDropSongId === song.id}

        <li
          class="song-group"
          class:is-drop-target={isDropHighlighted}
          data-drop-song-id={song.id}
          ondragover={(e) => handleSongDragOver(e, song.id)}
          ondragleave={(e) => handleSongDragLeave(e, song.id)}
          ondrop={(e) => void handleSongDrop(e, song.id)}
        >
          <div class="row-shell song-row" class:is-active={isActiveSong}>
            {#if editing?.kind === 'song' && editing.id === song.id}
              <input
                bind:this={renameInputEl}
                type="text"
                class="rename-input"
                aria-label="Song title"
                bind:value={renameDraft}
                onkeydown={handleRenameKeyDown}
                onblur={() => void commitRename(false)}
              />
            {:else}
              <button
                type="button"
                class="row-select"
                data-row-select={`song:${song.id}`}
                aria-current={isActiveSong ? 'true' : undefined}
                onclick={() => onSelectSong(song.id)}
                ondblclick={() =>
                  void beginRename({
                    kind: 'song',
                    id: song.id,
                    original: song.title,
                  })}
              >
                <span class="row-title">{song.title}</span>
                {#if isSongOffline}
                  {@render offlineBadge(13)}
                {/if}
              </button>

              <div class="menu-anchor" data-rail-menu-root>
                <button
                  type="button"
                  class="more-btn"
                  data-menu-trigger={`song:${song.id}`}
                  aria-label={`Actions for ${song.title}`}
                  aria-haspopup="menu"
                  aria-expanded={openMenu?.kind === 'song' &&
                    openMenu.id === song.id}
                  onclick={() =>
                    openMenu?.kind === 'song' && openMenu.id === song.id
                      ? (openMenu = null)
                      : void openRowMenu({ kind: 'song', id: song.id })}
                >
                  ⋯
                </button>

                {#if openMenu?.kind === 'song' && openMenu.id === song.id}
                  <div
                    class="menu-popover"
                    role="menu"
                    tabindex="-1"
                    data-rail-menu
                    aria-label={`${song.title} actions`}
                    onkeydown={(e) => handleMenuKeyDown(e, 'song', song.id)}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      class="menu-item"
                      onclick={() =>
                        void beginRename({
                          kind: 'song',
                          id: song.id,
                          original: song.title,
                        })}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="menu-item"
                      onclick={() => {
                        openMenu = null;
                        onAddVersion(song.id);
                      }}
                    >
                      Add version…
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="menu-item is-danger"
                      onclick={() => {
                        openMenu = null;
                        void runCallback(() => onDeleteSong(song.id));
                      }}
                    >
                      Delete song
                    </button>
                  </div>
                {/if}
              </div>
            {/if}
          </div>

          {#if isActiveSong && tracks.length > 0}
            {@const otherSongs = songs.filter((s) => s.id !== song.id)}
            <ul class="version-list" aria-label={`Versions of ${song.title}`}>
              {#each tracks as track (track.id)}
                {@const isActiveTrack = track.id === activeTrackId}
                {@const isTrackOffline = offlineTrackIds.has(track.id)}

                <li
                  class="row-shell version-row"
                  class:is-active={isActiveTrack}
                >
                  {#if editing?.kind === 'track' && editing.id === track.id}
                    <input
                      bind:this={renameInputEl}
                      type="text"
                      class="rename-input"
                      aria-label="Version label"
                      bind:value={renameDraft}
                      onkeydown={handleRenameKeyDown}
                      onblur={() => void commitRename(false)}
                    />
                  {:else}
                    <button
                      type="button"
                      class="row-select version-select"
                      data-row-select={`track:${track.id}`}
                      draggable="true"
                      aria-current={isActiveTrack ? 'true' : undefined}
                      ondragstart={(e) => handleTrackDragStart(e, track)}
                      ondragend={() => {
                        draggedTrack = null;
                        dragTargetSongId = null;
                      }}
                      onclick={() => onSelectTrack(track.id)}
                      ondblclick={() =>
                        void beginRename({
                          kind: 'track',
                          id: track.id,
                          original: track.label,
                        })}
                    >
                      <span class="row-title">{track.label}</span>
                      {#if isTrackOffline}
                        {@render offlineBadge(12)}
                      {/if}
                    </button>

                    <div class="menu-anchor" data-rail-menu-root>
                      <button
                        type="button"
                        class="more-btn"
                        data-menu-trigger={`track:${track.id}`}
                        aria-label={`Actions for ${track.label}`}
                        aria-haspopup="menu"
                        aria-expanded={openMenu?.kind === 'track' &&
                          openMenu.id === track.id}
                        onclick={() =>
                          openMenu?.kind === 'track' && openMenu.id === track.id
                            ? (openMenu = null)
                            : void openRowMenu({
                                kind: 'track',
                                id: track.id,
                                showingMoveTargets: false,
                              })}
                      >
                        ⋯
                      </button>

                      {#if openMenu?.kind === 'track' && openMenu.id === track.id}
                        <div
                          class="menu-popover"
                          role="menu"
                          tabindex="-1"
                          data-rail-menu
                          aria-label={`${track.label} actions`}
                          onkeydown={(e) =>
                            handleMenuKeyDown(e, 'track', track.id)}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            class="menu-item"
                            onclick={() =>
                              void beginRename({
                                kind: 'track',
                                id: track.id,
                                original: track.label,
                              })}
                          >
                            Rename
                          </button>

                          {#if otherSongs.length > 0}
                            <button
                              type="button"
                              role="menuitem"
                              class="menu-item"
                              aria-expanded={openMenu.showingMoveTargets}
                              onclick={() => {
                                if (openMenu?.kind === 'track') {
                                  openMenu = {
                                    ...openMenu,
                                    showingMoveTargets:
                                      !openMenu.showingMoveTargets,
                                  };
                                }
                              }}
                            >
                              Move to song…
                            </button>
                            {#if openMenu.showingMoveTargets}
                              <div
                                class="move-targets"
                                role="group"
                                aria-label="Target songs"
                              >
                                {#each otherSongs as targetSong (targetSong.id)}
                                  <button
                                    type="button"
                                    role="menuitem"
                                    class="menu-item is-nested"
                                    onclick={() => {
                                      openMenu = null;
                                      void runCallback(() =>
                                        onMoveTrack(track.id, targetSong.id),
                                      );
                                    }}
                                  >
                                    {targetSong.title}
                                  </button>
                                {/each}
                              </div>
                            {/if}
                          {/if}

                          <button
                            type="button"
                            role="menuitem"
                            class="menu-item is-danger"
                            onclick={() => {
                              openMenu = null;
                              void runCallback(() => onDeleteTrack(track.id));
                            }}
                          >
                            Remove version
                          </button>
                        </div>
                      {/if}
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</aside>

<style>
  .left-rail {
    width: 248px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: var(--space-md);
    background-color: var(--color-surface-panel);
    border-right: 1px solid var(--color-border-subtle);
  }

  .rail-header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-sm);
  }

  .rail-heading {
    margin: 0;
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    line-height: var(--text-label-sm-line);
    letter-spacing: var(--text-label-sm-tracking);
    color: var(--color-ink-subtle);
  }

  .icon-btn,
  .more-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-inline-size: 24px;
    min-block-size: 24px;
    padding: 0 var(--space-xs);
    border-radius: var(--radius-md);
    cursor: pointer;
  }

  .icon-btn {
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-md-size);
    line-height: var(--text-label-md-line);
  }

  .more-btn {
    flex-shrink: 0;
    border: 0;
    background: transparent;
    color: var(--color-ink-muted);
    font-size: var(--text-label-md-size);
    line-height: var(--text-label-md-line);
  }

  .rail-empty {
    margin: var(--space-sm) 0 0;
    color: var(--color-ink-muted);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    letter-spacing: var(--text-body-sm-tracking);
  }

  .song-list,
  .version-list {
    list-style: none;
    margin: 0;
    padding: 2px;
  }

  .song-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-xxs);
  }

  .song-group {
    border-radius: var(--radius-md);
    border: 1px solid transparent;
  }

  .song-group.is-drop-target {
    border-color: var(--color-accent-primary);
    background-color: var(--color-surface-hover);
  }

  .row-shell {
    display: flex;
    align-items: center;
    gap: var(--space-xxs);
    border-radius: var(--radius-md);
    border-left: 2px solid transparent;
  }

  .song-row.is-active,
  .version-row.is-active {
    background-color: var(--color-surface-elevated);
    border-left-color: var(--color-accent-primary);
  }

  .version-list {
    padding-left: var(--space-md);
    margin-top: var(--space-xxs);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row-select {
    flex: 1;
    min-width: 0;
    min-block-size: 32px;
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-xs) var(--space-sm);
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-ink-primary);
    font-size: var(--text-body-md-size);
    line-height: var(--text-body-md-line);
    text-align: left;
    cursor: pointer;
  }

  .version-select {
    min-block-size: 28px;
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    letter-spacing: var(--text-body-sm-tracking);
    color: var(--color-ink-muted);
  }

  .version-row.is-active .version-select {
    color: var(--color-ink-primary);
    font-weight: 500;
  }

  .row-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .offline-icon {
    flex-shrink: 0;
    color: var(--color-accent-error);
  }

  .rename-input {
    flex: 1;
    min-width: 0;
    min-block-size: 28px;
    padding: 2px var(--space-sm);
    border: 1px solid var(--color-accent-primary);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
  }

  .menu-anchor {
    position: relative;
    flex-shrink: 0;
  }

  .menu-popover {
    position: absolute;
    top: calc(100% + 2px);
    right: 0;
    z-index: 20;
    min-width: 152px;
    padding: var(--space-xs);
    display: flex;
    flex-direction: column;
    gap: 2px;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-lg);
    background-color: var(--color-surface-elevated);
    box-shadow: var(--shadow-popover);
  }

  .menu-item {
    width: 100%;
    min-block-size: 26px;
    padding: var(--space-xs) var(--space-sm);
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-ink-primary);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    letter-spacing: var(--text-body-sm-tracking);
    text-align: left;
    cursor: pointer;
  }

  .menu-item.is-nested {
    padding-left: var(--space-lg);
    color: var(--color-ink-muted);
  }

  .menu-item.is-danger {
    color: var(--color-accent-error);
  }

  .move-targets {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-left: 1px solid var(--color-border-subtle);
    margin-left: var(--space-sm);
  }

  @media (hover: hover) {
    .icon-btn:hover,
    .row-select:hover,
    .more-btn:hover,
    .menu-item:hover {
      background-color: var(--color-surface-hover);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .row-shell,
    .row-select,
    .song-group,
    .icon-btn,
    .more-btn,
    .menu-item {
      transition: background-color var(--motion-state-change);
    }
  }
</style>
