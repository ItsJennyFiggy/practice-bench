<script lang="ts">
  import { tick } from 'svelte';
  import type { Song, Track } from '../api';
  import { formatCodecLabel, isImeConfirmKey } from '../format';
  import { TapTempoTracker } from '../tap-tempo';
  import NumericScrubber from './NumericScrubber.svelte';

  const MAX_VISIBLE_TABS = 3;

  interface Props {
    song: Song;
    tracks: Track[];
    activeTrack: Track | null;
    offlineTrackIds?: ReadonlySet<string>;
    onSelectTrack: (trackId: string) => void;
    onRenameTrack: (trackId: string, label: string) => Promise<void> | void;
    onAddVersion: (songId: string) => void;
    onDeleteTrack: (trackId: string) => Promise<void> | void;
    onRevealInFinder: (filePath: string) => void;
    onChangeTrackBpm: (
      trackId: string,
      bpm: number | null,
    ) => Promise<void> | void;
  }

  let {
    song,
    tracks,
    activeTrack,
    offlineTrackIds = new Set<string>(),
    onSelectTrack,
    onRenameTrack,
    onAddVersion,
    onDeleteTrack,
    onRevealInFinder,
    onChangeTrackBpm,
  }: Props = $props();

  const tapTempo = new TapTempoTracker();

  let openMenu = $state<{
    kind: 'version' | 'overflow';
    top: number;
    left: number;
  } | null>(null);
  let renamingActiveTrack = $state(false);
  let renameDraft = $state('');
  let suppressRenameBlur = false;

  let tablistEl = $state<HTMLElement | null>(null);
  let renameInputEl = $state<HTMLInputElement | null>(null);
  let menuContainerEl = $state<HTMLElement | null>(null);
  let versionMenuTriggerEl = $state<HTMLButtonElement | null>(null);
  let overflowMenuTriggerEl = $state<HTMLButtonElement | null>(null);

  let matchedActiveTrack = $derived(
    activeTrack && tracks.some((track) => track.id === activeTrack.id)
      ? activeTrack
      : null,
  );

  let tabPartition = $derived.by(() => {
    if (tracks.length <= MAX_VISIBLE_TABS) {
      return { visible: tracks, overflow: [] as Track[] };
    }
    const visible = tracks.slice(0, MAX_VISIBLE_TABS);
    if (
      matchedActiveTrack &&
      !visible.some((track) => track.id === matchedActiveTrack.id)
    ) {
      visible[MAX_VISIBLE_TABS - 1] = matchedActiveTrack;
    }
    const visibleIds = new Set(visible.map((track) => track.id));
    return {
      visible,
      overflow: tracks.filter((track) => !visibleIds.has(track.id)),
    };
  });

  $effect(() => {
    void matchedActiveTrack?.id;
    tapTempo.reset();
    renamingActiveTrack = false;
    openMenu = null;
  });

  $effect(() => {
    if (!openMenu) {
      return;
    }
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        menuContainerEl?.contains(target) ||
        versionMenuTriggerEl?.contains(target) ||
        overflowMenuTriggerEl?.contains(target)
      ) {
        return;
      }
      openMenu = null;
    };
    const handleResize = () => {
      openMenu = null;
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('resize', handleResize);
    };
  });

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

  function activeTriggerFor(
    kind: 'version' | 'overflow',
  ): HTMLButtonElement | null {
    return kind === 'version' ? versionMenuTriggerEl : overflowMenuTriggerEl;
  }

  async function toggleMenu(
    kind: 'version' | 'overflow',
    triggerEl: HTMLButtonElement,
    focusFirstItem: boolean,
  ): Promise<void> {
    if (openMenu?.kind === kind) {
      openMenu = null;
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const menuWidth = 176;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - menuWidth - 8, rect.left),
    );
    openMenu = {
      kind,
      top: Math.min(window.innerHeight - 16, rect.bottom + 4),
      left,
    };
    await tick();
    if (focusFirstItem) {
      menuContainerEl
        ?.querySelector<HTMLButtonElement>(
          'button[role="menuitem"]:not(:disabled)',
        )
        ?.focus();
    } else {
      menuContainerEl?.focus({ preventScroll: true });
    }
  }

  function closeMenu(restoreFocus: boolean): void {
    const kind = openMenu?.kind ?? null;
    openMenu = null;
    if (restoreFocus && kind) {
      activeTriggerFor(kind)?.focus();
    }
  }

  function handleMenuKeydown(event: KeyboardEvent): void {
    if (!menuContainerEl) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      openMenu = null;
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const items = Array.from(
      menuContainerEl.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ),
    );
    if (items.length === 0) {
      return;
    }
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex = 0;
    if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    } else if (event.key === 'ArrowDown') {
      nextIndex = current < 0 ? 0 : (current + 1) % items.length;
    } else {
      nextIndex = current <= 0 ? items.length - 1 : current - 1;
    }
    event.preventDefault();
    items[nextIndex]?.focus();
  }

  function handleTabKeydown(event: KeyboardEvent): void {
    if (!tablistEl) {
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const tabs = Array.from(
      tablistEl.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    );
    if (tabs.length === 0) {
      return;
    }
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) {
      return;
    }
    let nextIndex = current;
    if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    } else if (event.key === 'ArrowRight') {
      nextIndex = (current + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (current - 1 + tabs.length) % tabs.length;
    }
    event.preventDefault();
    tabs[nextIndex]?.focus();
  }

  async function startVersionRename(): Promise<void> {
    if (!matchedActiveTrack) {
      return;
    }
    openMenu = null;
    suppressRenameBlur = false;
    renameDraft = matchedActiveTrack.label;
    renamingActiveTrack = true;
    await tick();
    renameInputEl?.focus();
    renameInputEl?.select();
  }

  async function commitVersionRename(restoreFocusAfter = false): Promise<void> {
    if (!renamingActiveTrack || suppressRenameBlur || !matchedActiveTrack) {
      return;
    }
    const targetTrack = matchedActiveTrack;
    const trimmed = renameDraft.trim();
    renamingActiveTrack = false;
    if (trimmed.length > 0 && trimmed !== targetTrack.label) {
      safeInvoke(() => onRenameTrack(targetTrack.id, trimmed));
    }
    if (restoreFocusAfter) {
      await tick();
      tablistEl
        ?.querySelector<HTMLButtonElement>(
          'button[role="tab"][aria-selected="true"]',
        )
        ?.focus();
    }
  }

  async function cancelVersionRename(): Promise<void> {
    suppressRenameBlur = true;
    renamingActiveTrack = false;
    await tick();
    tablistEl
      ?.querySelector<HTMLButtonElement>(
        'button[role="tab"][aria-selected="true"]',
      )
      ?.focus();
  }

  function handleRenameKeydown(event: KeyboardEvent): void {
    if (isImeConfirmKey(event)) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      void commitVersionRename(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      void cancelVersionRename();
    }
  }

  function handleTapTempo(): void {
    if (!matchedActiveTrack) {
      return;
    }
    const bpm = tapTempo.tap(Date.now());
    if (bpm !== null) {
      const targetId = matchedActiveTrack.id;
      safeInvoke(() => onChangeTrackBpm(targetId, bpm));
    }
  }
</script>

<header class="stage-header" aria-label="Song header">
  <div class="stage-header-left">
    <h2 class="stage-song-title" title={song.title}>{song.title}</h2>
    <span class="stage-divider" aria-hidden="true"></span>

    <div
      bind:this={tablistEl}
      class="version-tablist"
      role="tablist"
      aria-label="Song versions"
      tabindex="-1"
      onkeydown={handleTabKeydown}
    >
      {#each tabPartition.visible as track, index (track.id)}
        {@const isActive = track.id === matchedActiveTrack?.id}
        {@const codec = formatCodecLabel(track.file_path)}
        {@const isOffline = offlineTrackIds.has(track.id)}
        {@const fullLabel = `${track.label} · ${codec}`}
        {@const isRovingFocus =
          isActive || (!matchedActiveTrack && index === 0)}

        {#if isActive}
          <div class="version-pill is-active" role="none">
            {#if renamingActiveTrack}
              <input
                bind:this={renameInputEl}
                type="text"
                class="version-rename-input"
                aria-label="Rename active version"
                bind:value={renameDraft}
                onkeydown={handleRenameKeydown}
                onblur={() => {
                  void commitVersionRename(false);
                }}
              />
            {:else}
              <button
                type="button"
                role="tab"
                class="version-tab-btn is-active"
                aria-selected="true"
                tabindex={isRovingFocus ? 0 : -1}
                title={fullLabel}
                onclick={() => onSelectTrack(track.id)}
              >
                <span class="version-tab-label">{fullLabel}</span>
                {#if isOffline}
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
                    <circle cx="8" cy="11.6" r="0.75" fill="currentColor" />
                  </svg>
                {/if}
              </button>

              <button
                bind:this={versionMenuTriggerEl}
                type="button"
                class="version-menu-btn"
                aria-label="Actions for active version {track.label}"
                aria-haspopup="menu"
                aria-expanded={openMenu?.kind === 'version'}
                onclick={(event) =>
                  void toggleMenu(
                    'version',
                    event.currentTarget,
                    event.detail === 0,
                  )}
              >
                ⋯
              </button>
            {/if}
          </div>
        {:else}
          <button
            type="button"
            role="tab"
            class="version-tab-standalone"
            aria-selected="false"
            tabindex={isRovingFocus ? 0 : -1}
            title={fullLabel}
            onclick={() => onSelectTrack(track.id)}
          >
            <span class="version-tab-label">{fullLabel}</span>
            {#if isOffline}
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
                <circle cx="8" cy="11.6" r="0.75" fill="currentColor" />
              </svg>
            {/if}
          </button>
        {/if}
      {/each}
    </div>

    {#if tabPartition.overflow.length > 0}
      <button
        bind:this={overflowMenuTriggerEl}
        type="button"
        class="version-overflow-btn tabular-nums"
        aria-label="{tabPartition.overflow.length} more versions"
        aria-haspopup="menu"
        aria-expanded={openMenu?.kind === 'overflow'}
        onclick={(event) =>
          void toggleMenu('overflow', event.currentTarget, event.detail === 0)}
      >
        +{tabPartition.overflow.length} ▾
      </button>
    {/if}

    <button
      type="button"
      class="add-version-btn"
      onclick={() => onAddVersion(song.id)}
    >
      + Version
    </button>
  </div>

  {#if openMenu?.kind === 'version' && matchedActiveTrack}
    <div
      bind:this={menuContainerEl}
      class="stage-menu"
      role="menu"
      tabindex="-1"
      aria-label="Active version actions"
      style:top="{openMenu.top}px"
      style:left="{openMenu.left}px"
      onkeydown={handleMenuKeydown}
    >
      <button
        type="button"
        role="menuitem"
        class="stage-menu-item"
        onclick={() => void startVersionRename()}
      >
        Rename version
      </button>
      <button
        type="button"
        role="menuitem"
        class="stage-menu-item"
        onclick={() => {
          const path = matchedActiveTrack.file_path;
          openMenu = null;
          onRevealInFinder(path);
        }}
      >
        Reveal in Finder
      </button>
      <hr class="stage-menu-sep" aria-hidden="true" />
      <button
        type="button"
        role="menuitem"
        class="stage-menu-item is-danger"
        onclick={() => {
          const targetId = matchedActiveTrack.id;
          openMenu = null;
          safeInvoke(() => onDeleteTrack(targetId));
        }}
      >
        Remove version
      </button>
    </div>
  {:else if openMenu?.kind === 'overflow'}
    <div
      bind:this={menuContainerEl}
      class="stage-menu"
      role="menu"
      tabindex="-1"
      aria-label="More versions"
      style:top="{openMenu.top}px"
      style:left="{openMenu.left}px"
      onkeydown={handleMenuKeydown}
    >
      {#each tabPartition.overflow as track (track.id)}
        <button
          type="button"
          role="menuitem"
          class="stage-menu-item is-overflow-option"
          onclick={() => {
            openMenu = null;
            onSelectTrack(track.id);
          }}
        >
          <span class="overflow-option-text">
            {track.label} · {formatCodecLabel(track.file_path)}
          </span>
          {#if offlineTrackIds.has(track.id)}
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
              <circle cx="8" cy="11.6" r="0.75" fill="currentColor" />
            </svg>
          {/if}
        </button>
      {/each}
    </div>
  {/if}

  <div class="stage-header-right">
    <span class="track-bpm-label">Track BPM</span>
    <div class="bpm-scrubber">
      {#key matchedActiveTrack?.id ?? 'none'}
        <NumericScrubber
          label="Track BPM"
          value={matchedActiveTrack?.default_bpm ?? null}
          min={20}
          max={300}
          step={1}
          fineStep={0.5}
          defaultValue={120}
          placeholder="—"
          formatValue={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
          disabled={!matchedActiveTrack}
          onCommit={(bpm) => {
            if (matchedActiveTrack) {
              const targetId = matchedActiveTrack.id;
              safeInvoke(() => onChangeTrackBpm(targetId, bpm));
            }
          }}
          onClear={matchedActiveTrack != null &&
          matchedActiveTrack.default_bpm !== null
            ? () => {
                if (matchedActiveTrack) {
                  const targetId = matchedActiveTrack.id;
                  safeInvoke(() => onChangeTrackBpm(targetId, null));
                }
              }
            : undefined}
        />
      {/key}
    </div>
    <button
      type="button"
      class="tap-tempo-btn"
      disabled={!matchedActiveTrack}
      onclick={handleTapTempo}
    >
      Tap
    </button>
  </div>
</header>

<style>
  .stage-header {
    height: 36px;
    flex: none;
    background: var(--color-surface-panel);
    border-bottom: 1px solid var(--color-border-subtle);
    display: flex;
    user-select: none;
    -webkit-user-select: none;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-md);
    gap: var(--space-sm);
  }

  .stage-header-left {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    min-width: 0;
    flex: 1;
  }

  .stage-song-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: 15px;
    line-height: 1;
    font-weight: 600;
    color: var(--color-ink-primary);
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: none;
  }

  .stage-divider {
    width: 1px;
    height: 16px;
    background: var(--color-border-subtle);
    flex: none;
  }

  .version-tablist {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    min-width: 0;
  }

  .version-pill {
    position: relative;
    height: 24px;
    max-width: 220px;
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent-primary);
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 14%,
      transparent
    );
    color: var(--color-accent-primary);
    padding: 0 4px 0 var(--space-sm);
    gap: 4px;
    min-width: 0;
  }

  .version-tab-btn {
    border: 0;
    background: transparent;
    color: inherit;
    height: 100%;
    padding: 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: var(--text-label-sm-line);
    min-width: 0;
    cursor: pointer;
  }

  .version-tab-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .version-tab-standalone {
    height: 24px;
    max-width: 220px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: var(--text-label-sm-line);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .version-tab-standalone:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .version-menu-btn {
    width: 18px;
    height: 18px;
    border: 0;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-accent-primary);
    font-family: var(--font-mono);
    font-size: var(--text-label-sm-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    flex: none;
    cursor: pointer;
    opacity: 0.78;
  }

  .version-pill:hover .version-menu-btn,
  .version-pill:focus-within .version-menu-btn {
    opacity: 1;
  }

  .version-menu-btn:hover {
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 20%,
      transparent
    );
  }

  .version-rename-input {
    height: 18px;
    min-width: 110px;
    padding: 0 4px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-accent-primary);
    background: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
  }

  .offline-triangle {
    color: var(--color-accent-error);
    flex: none;
  }

  .version-overflow-btn {
    height: 24px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    cursor: pointer;
  }

  .version-overflow-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .add-version-btn {
    height: 24px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px dashed var(--color-border-subtle);
    background: transparent;
    color: var(--color-ink-subtle);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    line-height: 1;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    cursor: pointer;
    transition:
      color var(--motion-state-change),
      border-color var(--motion-state-change);
  }

  .add-version-btn:hover {
    color: var(--color-ink-primary);
    border-color: var(--color-ink-muted);
  }

  .stage-menu {
    position: fixed;
    z-index: 40;
    min-width: 164px;
    max-height: 220px;
    overflow-y: auto;
    padding: 4px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--color-border-strong);
    background: var(--color-surface-elevated);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .stage-menu-item {
    width: 100%;
    text-align: left;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-label-md-size);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .stage-menu-item.is-overflow-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  .overflow-option-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .stage-menu-item:hover,
  .stage-menu-item:focus-visible {
    background: var(--color-surface-hover);
  }

  .stage-menu-item.is-danger {
    color: var(--color-accent-error);
  }

  .stage-menu-sep {
    border: 0;
    border-top: 1px solid var(--color-border-subtle);
    margin: 3px 4px;
  }

  .stage-header-right {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    flex: none;
  }

  .track-bpm-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-subtle);
    white-space: nowrap;
  }

  .bpm-scrubber {
    display: inline-flex;
    align-items: center;
  }

  .bpm-scrubber :global(.scrubber),
  .bpm-scrubber :global(.scrubber-input) {
    min-block-size: 24px;
    height: 24px;
    min-inline-size: 44px;
    padding: 0 6px;
    border-radius: var(--radius-sm);
    font-size: var(--text-keycap-size);
  }

  .tap-tempo-btn {
    height: 24px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .tap-tempo-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .tap-tempo-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
