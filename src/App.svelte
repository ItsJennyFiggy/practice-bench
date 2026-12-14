<script lang="ts">
  import {
    applyTheme,
    persistTheme,
    readStoredTheme,
    type ThemeMode,
  } from './lib/theme';

  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent);

  let sidebarOpen = $state(true);
  let theme = $state<ThemeMode>(readStoredTheme());

  $effect(() => {
    applyTheme(document.documentElement, theme);
  });

  function toggleTheme(): void {
    theme = theme === 'dark' ? 'light' : 'dark';
    persistTheme(theme);
  }
</script>

<div class="studio-shell">
  <header class="transport-dock" data-tauri-drag-region>
    <div class="dock-left" data-tauri-drag-region>
      <div
        class="rail-chrome"
        class:rail-open={sidebarOpen}
        class:is-mac={isMac}
        data-tauri-drag-region
      >
        <button
          type="button"
          class="btn-ghost"
          aria-label="Toggle songs rail"
          aria-expanded={sidebarOpen}
          aria-controls={sidebarOpen ? 'songs-rail' : undefined}
          onclick={() => (sidebarOpen = !sidebarOpen)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
            <line x1="6" y1="2.5" x2="6" y2="13.5" />
          </svg>
        </button>
      </div>
      <span class="tabular-nums timecode-hero">
        <span class="sr-only">Playback position: </span>00:00.0
      </span>
    </div>

    <div class="dock-right">
      <button
        type="button"
        class="btn-secondary"
        aria-label={theme === 'dark'
          ? 'Switch to light paper theme'
          : 'Switch to dark studio theme'}
        onclick={toggleTheme}
      >
        {theme === 'dark' ? 'Light paper' : 'Dark studio'}
      </button>
    </div>
  </header>

  <div class="workspace-body">
    {#if sidebarOpen}
      <aside id="songs-rail" class="left-rail" aria-labelledby="songs-heading">
        <h2 id="songs-heading" class="rail-header">SONGS</h2>
        <p class="rail-empty">No songs yet</p>
      </aside>
    {/if}

    <main class="center-stage">
      <div class="empty-well">
        <h1 class="empty-title">Drop audio files to start</h1>
        <p class="empty-subtitle">FLAC, MP3, or WAV</p>
      </div>
    </main>
  </div>

  <footer class="action-bar">
    <span>Ready</span>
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

  .transport-dock {
    height: 52px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-right: var(--space-md);
    background-color: var(--color-surface-elevated);
    border-bottom: 1px solid var(--color-border-subtle);
    box-shadow: var(--shadow-elevated);
    user-select: none;
    -webkit-user-select: none;
  }

  .dock-left,
  .dock-right {
    display: flex;
    align-items: center;
    gap: var(--space-md);
  }

  .rail-chrome {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    height: 100%;
    padding: 0 var(--space-md);
  }

  .rail-chrome.is-mac {
    padding-left: 80px;
  }

  .rail-chrome.rail-open {
    width: 248px;
    flex-shrink: 0;
    border-right: 1px solid var(--color-border-subtle);
  }

  .timecode-hero {
    font-size: var(--text-timecode-hero-size);
    font-weight: 600;
    line-height: var(--text-timecode-hero-line);
    letter-spacing: var(--text-timecode-hero-tracking);
    color: var(--color-ink-subtle);
  }

  .workspace-body {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .left-rail {
    width: 248px;
    flex-shrink: 0;
    padding: var(--space-md);
    background-color: var(--color-surface-panel);
    border-right: 1px solid var(--color-border-subtle);
  }

  .rail-header {
    margin: 0;
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    line-height: var(--text-label-sm-line);
    letter-spacing: var(--text-label-sm-tracking);
    color: var(--color-ink-subtle);
  }

  .rail-empty {
    margin: var(--space-md) 0 0;
    color: var(--color-ink-muted);
  }

  .center-stage {
    flex: 1;
    min-width: 520px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-xl);
  }

  .empty-well {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-xxl);
    border: 1px dashed var(--color-border-control);
    border-radius: var(--radius-lg);
    background-color: var(--color-surface-panel);
  }

  .empty-title {
    margin: 0;
    font-size: var(--text-headline-lg-size);
    font-weight: 600;
    line-height: var(--text-headline-lg-line);
    letter-spacing: var(--text-headline-lg-tracking);
    color: var(--color-ink-primary);
  }

  .empty-subtitle {
    margin: 0;
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    letter-spacing: var(--text-body-sm-tracking);
    color: var(--color-ink-muted);
  }

  .action-bar {
    height: 28px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    padding: 0 var(--space-md);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    color: var(--color-ink-muted);
    background-color: var(--color-surface-panel);
    border-top: 1px solid var(--color-border-subtle);
  }

  .btn-ghost,
  .btn-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border-control);
    cursor: pointer;
    transition: background-color var(--motion-state-change);
  }

  .btn-ghost {
    height: 28px;
    min-width: 28px;
    padding: 0 var(--space-xs);
    background-color: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: var(--text-label-md-line);
    letter-spacing: var(--text-label-md-tracking);
  }

  .btn-secondary {
    height: 32px;
    padding: 0 var(--space-sm);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-lg-size);
    font-weight: 500;
    line-height: var(--text-label-lg-line);
  }

  .btn-ghost:hover,
  .btn-secondary:hover {
    background-color: var(--color-surface-hover);
  }
</style>
