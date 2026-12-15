<script lang="ts">
  import { tick } from 'svelte';
  import type { Song, Track } from '../api';
  import { isImeConfirmKey } from '../format';
  import { TapTempoTracker } from '../tap-tempo';
  import NumericScrubber from './NumericScrubber.svelte';

  const MAX_VISIBLE_PILLS = 3;

  interface Props {
    song: Song;
    tracks: readonly Track[];
    activeTrack: Track | null;
    offlineTrackIds: ReadonlySet<string>;
    onRenameSong: (songId: string, newTitle: string) => Promise<void> | void;
    onSelectTrack: (trackId: string) => void;
    onAddVersion: (songId: string) => void;
    onSetTrackBpm: (
      trackId: string,
      bpm: number | null,
    ) => Promise<void> | void;
    nowMs?: () => number;
  }

  let {
    song,
    tracks,
    activeTrack,
    offlineTrackIds,
    onRenameSong,
    onSelectTrack,
    onAddVersion,
    onSetTrackBpm,
    nowMs = () => performance.now(),
  }: Props = $props();

  let headerEl = $state<HTMLElement | null>(null);
  let titleBtnEl = $state<HTMLButtonElement | null>(null);
  let titleInputEl = $state<HTMLInputElement | null>(null);
  let overflowTriggerEl = $state<HTMLButtonElement | null>(null);
  let editingTitle = $state(false);
  let titleDraft = $state('');
  let overflowOpen = $state(false);
  let tapCount = $state(0);
  let suppressBlurCommit = false;
  let lastSongId: string | null = null;
  let lastTapTrackId: string | null = null;
  let tapResetTimer: ReturnType<typeof setTimeout> | null = null;

  const tapTracker = new TapTempoTracker();

  let visibleTracks = $derived.by((): readonly Track[] => {
    if (tracks.length <= MAX_VISIBLE_PILLS) {
      return tracks;
    }
    const activeIndex = activeTrack
      ? tracks.findIndex((track) => track.id === activeTrack.id)
      : -1;
    if (activeIndex >= MAX_VISIBLE_PILLS && activeTrack) {
      return [...tracks.slice(0, MAX_VISIBLE_PILLS - 1), activeTrack];
    }
    return tracks.slice(0, MAX_VISIBLE_PILLS);
  });

  let overflowTracks = $derived.by((): readonly Track[] => {
    if (tracks.length <= MAX_VISIBLE_PILLS) {
      return [];
    }
    const visibleIds = new Set(visibleTracks.map((track) => track.id));
    return tracks.filter((track) => !visibleIds.has(track.id));
  });

  async function runCallback(
    action: () => Promise<void> | void,
  ): Promise<void> {
    try {
      await action();
    } catch {
      // Parent stores capture and surface rejection errors.
    }
  }

  function clearTapResetTimer(): void {
    if (tapResetTimer !== null) {
      clearTimeout(tapResetTimer);
      tapResetTimer = null;
    }
  }

  function resetTapSequence(): void {
    clearTapResetTimer();
    tapTracker.reset();
    tapCount = 0;
  }

  $effect(() => {
    return () => {
      clearTapResetTimer();
    };
  });

  $effect(() => {
    const nextSongId = song.id;
    if (lastSongId !== null && nextSongId !== lastSongId) {
      suppressBlurCommit = true;
      editingTitle = false;
      overflowOpen = false;
    }
    lastSongId = nextSongId;
  });

  $effect(() => {
    const nextTrackId = activeTrack?.id ?? null;
    if (lastTapTrackId !== null && nextTrackId !== lastTapTrackId) {
      resetTapSequence();
    }
    lastTapTrackId = nextTrackId;
  });

  $effect(() => {
    if (overflowTracks.length === 0 && overflowOpen) {
      overflowOpen = false;
    }
  });

  $effect(() => {
    if (!overflowOpen) {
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
      if (
        el &&
        headerEl?.contains(el) &&
        el.closest('[data-version-overflow-root]')
      ) {
        return;
      }
      overflowOpen = false;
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

  async function beginTitleEdit(): Promise<void> {
    overflowOpen = false;
    suppressBlurCommit = false;
    editingTitle = true;
    titleDraft = song.title;
    await tick();
    titleInputEl?.focus();
    titleInputEl?.select();
  }

  async function commitTitle(restoreFocus = false): Promise<void> {
    if (!editingTitle || suppressBlurCommit) {
      suppressBlurCommit = false;
      return;
    }
    const targetSongId = song.id;
    const previousTitle = song.title;
    const trimmed = titleDraft.trim();
    editingTitle = false;
    const savePromise =
      trimmed.length > 0 && trimmed !== previousTitle
        ? runCallback(() => onRenameSong(targetSongId, trimmed))
        : null;
    if (restoreFocus) {
      await tick();
      titleBtnEl?.focus();
    }
    await savePromise;
  }

  function cancelTitle(restoreFocus = false): void {
    suppressBlurCommit = true;
    editingTitle = false;
    queueMicrotask(() => {
      suppressBlurCommit = false;
    });
    if (restoreFocus) {
      void tick().then(() => titleBtnEl?.focus());
    }
  }

  function handleTitleKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      void commitTitle(true);
    } else if (event.key === 'Escape') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      cancelTitle(true);
    }
  }

  async function toggleOverflow(): Promise<void> {
    overflowOpen = !overflowOpen;
    if (overflowOpen) {
      await tick();
      headerEl
        ?.querySelector<HTMLButtonElement>(
          '[data-version-menu] [role="menuitem"]',
        )
        ?.focus();
    }
  }

  function handleOverflowKeyDown(event: KeyboardEvent): void {
    const items = Array.from(
      headerEl?.querySelectorAll<HTMLButtonElement>(
        '[data-version-menu] [role="menuitem"]',
      ) ?? [],
    );
    const activeIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      overflowOpen = false;
      void tick().then(() => overflowTriggerEl?.focus());
    } else if (event.key === 'Tab') {
      overflowTriggerEl?.focus();
      overflowOpen = false;
    } else if (event.key === 'ArrowDown' && items.length > 0) {
      event.preventDefault();
      items[(activeIndex + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp' && items.length > 0) {
      event.preventDefault();
      const targetIndex =
        activeIndex < 0
          ? items.length - 1
          : (activeIndex - 1 + items.length) % items.length;
      items[targetIndex]?.focus();
    } else if (event.key === 'Home' && items.length > 0) {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End' && items.length > 0) {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  async function selectOverflowTrack(trackId: string): Promise<void> {
    overflowOpen = false;
    onSelectTrack(trackId);
    await tick();
    headerEl
      ?.querySelector<HTMLButtonElement>(
        `[data-version-pill="${CSS.escape(trackId)}"]`,
      )
      ?.focus();
  }

  function handleTapBpm(): void {
    if (!activeTrack) {
      return;
    }
    const nextBpm = tapTracker.tap(nowMs());
    tapCount = tapTracker.tapCount();
    clearTapResetTimer();
    tapResetTimer = setTimeout(() => {
      tapResetTimer = null;
      tapTracker.reset();
      tapCount = 0;
    }, 2_000);
    if (nextBpm !== null) {
      void runCallback(() => onSetTrackBpm(activeTrack.id, nextBpm));
    }
  }
</script>

{#snippet offlineBadge()}
  <svg
    class="offline-icon"
    width="12"
    height="12"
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

<section bind:this={headerEl} class="stage-header" aria-label="Song header">
  <div class="title-group">
    {#if editingTitle}
      <input
        bind:this={titleInputEl}
        type="text"
        class="title-input"
        aria-label="Song title"
        bind:value={titleDraft}
        onkeydown={handleTitleKeyDown}
        onblur={() => void commitTitle(false)}
      />
    {:else}
      <button
        bind:this={titleBtnEl}
        type="button"
        class="title-btn"
        aria-label={`Rename song ${song.title}`}
        title={song.title}
        onclick={() => void beginTitleEdit()}
      >
        <span class="title-text">{song.title}</span>
        <svg
          class="edit-icon"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <path d="M11.5 2.5L13.5 4.5L5.5 12.5H3.5V10.5L11.5 2.5Z" />
        </svg>
      </button>
    {/if}
  </div>

  <div class="versions-group" role="group" aria-label="Song versions">
    {#each visibleTracks as track (track.id)}
      {@const isActive = track.id === activeTrack?.id}
      <button
        type="button"
        class="version-pill"
        class:is-active={isActive}
        data-version-pill={track.id}
        aria-current={isActive ? 'true' : undefined}
        title={track.label}
        onclick={() => onSelectTrack(track.id)}
      >
        <span class="pill-label">{track.label}</span>
        {#if offlineTrackIds.has(track.id)}
          {@render offlineBadge()}
        {/if}
      </button>
    {/each}

    {#if overflowTracks.length > 0}
      <div class="overflow-anchor" data-version-overflow-root>
        <button
          bind:this={overflowTriggerEl}
          type="button"
          class="version-pill overflow-trigger tabular-nums"
          aria-label={`More versions (${overflowTracks.length})`}
          aria-haspopup="menu"
          aria-expanded={overflowOpen}
          onclick={() => void toggleOverflow()}
        >
          +{overflowTracks.length} ▾
        </button>

        {#if overflowOpen}
          <div
            class="overflow-menu"
            role="menu"
            tabindex="-1"
            data-version-menu
            aria-label="Additional versions"
            onkeydown={handleOverflowKeyDown}
          >
            {#each overflowTracks as track (track.id)}
              <button
                type="button"
                role="menuitem"
                class="menu-item"
                title={track.label}
                onclick={() => void selectOverflowTrack(track.id)}
              >
                <span class="menu-label">{track.label}</span>
                {#if offlineTrackIds.has(track.id)}
                  {@render offlineBadge()}
                {/if}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    <button
      type="button"
      class="add-version-btn"
      onclick={() => onAddVersion(song.id)}
    >
      + Version
    </button>
  </div>

  <div class="bpm-group">
    <span class="bpm-label">Track BPM</span>
    <NumericScrubber
      label="Track BPM"
      value={activeTrack?.default_bpm ?? null}
      min={20}
      max={300}
      step={1}
      fineStep={0.1}
      defaultValue={null}
      placeholder="—"
      disabled={!activeTrack}
      onCommit={(bpm) => {
        resetTapSequence();
        if (activeTrack) {
          void runCallback(() => onSetTrackBpm(activeTrack.id, bpm));
        }
      }}
      onClear={() => {
        resetTapSequence();
        if (activeTrack) {
          void runCallback(() => onSetTrackBpm(activeTrack.id, null));
        }
      }}
    />
    <button
      type="button"
      class="tap-btn"
      class:is-tapping={tapCount > 0}
      disabled={!activeTrack}
      onclick={handleTapBpm}
    >
      Tap
    </button>
  </div>
</section>

<style>
  .stage-header {
    min-block-size: 36px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--space-md);
    padding: var(--space-xs) var(--space-md);
    background-color: var(--color-surface-panel);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .title-group {
    min-width: 0;
    display: flex;
    align-items: center;
  }

  .title-btn {
    min-width: 0;
    max-width: 240px;
    min-block-size: 28px;
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    padding: 0 var(--space-xs);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-ink-primary);
    font-size: var(--text-headline-md-size);
    font-weight: 600;
    line-height: var(--text-headline-md-line);
    cursor: pointer;
  }

  .title-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .edit-icon {
    flex-shrink: 0;
    color: var(--color-ink-muted);
    opacity: 0.7;
  }

  .title-input {
    min-inline-size: 160px;
    min-block-size: 28px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-accent-primary);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-size: var(--text-headline-md-size);
    font-weight: 600;
    line-height: var(--text-headline-md-line);
  }

  .versions-group {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .version-pill,
  .add-version-btn,
  .tap-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    min-block-size: 28px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-control);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: var(--text-label-md-line);
    letter-spacing: var(--text-label-md-tracking);
    cursor: pointer;
  }

  .version-pill {
    max-width: 220px;
  }

  .version-pill.is-active {
    border-color: var(--color-accent-primary);
    background-color: var(--color-surface-hover);
    font-weight: 600;
  }

  .pill-label,
  .menu-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .add-version-btn {
    flex-shrink: 0;
    border-style: dashed;
    color: var(--color-ink-muted);
  }

  .overflow-anchor {
    position: relative;
    flex-shrink: 0;
  }

  .overflow-menu {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 20;
    min-width: 168px;
    max-width: 240px;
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
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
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

  .offline-icon {
    flex-shrink: 0;
    color: var(--color-accent-error);
  }

  .bpm-group {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .bpm-label {
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: var(--text-label-md-line);
    letter-spacing: var(--text-label-md-tracking);
    color: var(--color-ink-muted);
  }

  .tap-btn.is-tapping {
    border-color: var(--color-accent-primary);
  }

  .tap-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .title-btn:focus-visible .edit-icon {
    opacity: 1;
  }

  @media (hover: hover) {
    .title-btn:hover,
    .version-pill:hover,
    .add-version-btn:hover,
    .menu-item:hover,
    .tap-btn:not(:disabled):hover {
      background-color: var(--color-surface-hover);
    }

    .title-btn:hover .edit-icon {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .title-btn,
    .version-pill,
    .add-version-btn,
    .menu-item,
    .tap-btn {
      transition:
        background-color var(--motion-state-change),
        border-color var(--motion-state-change);
    }
  }
</style>
