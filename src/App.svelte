<script lang="ts">
  import { applyTheme, resolveTheme, type ThemeMode } from './lib/theme';
  let sidebarOpen = $state(true);
  let theme = $state<ThemeMode>(resolveTheme(typeof localStorage !== 'undefined' ? localStorage.getItem('pb-theme') : null));
  $effect(() => applyTheme(document.documentElement, theme, document.querySelector('meta[name="color-scheme"]')));
  function toggleTheme(): void {
    theme = theme === 'dark' ? 'light' : 'dark';
    if (typeof localStorage !== 'undefined') localStorage.setItem('pb-theme', theme);
  }
</script>
<div class="studio-shell">
  <header class="transport-dock" data-tauri-drag-region>
    <div class="dock-group">
      <button type="button" class="btn-ghost" aria-label={sidebarOpen ? 'Hide songs rail' : 'Show songs rail'} onclick={() => (sidebarOpen = !sidebarOpen)}>
        {sidebarOpen ? '◧' : '☰'}
      </button>
      <span class="tabular-nums timecode-hero" aria-label="Playback position">00:00.0</span>
    </div>
    <button type="button" class="btn-secondary" onclick={toggleTheme}>{theme === 'dark' ? 'Light paper' : 'Dark studio'}</button>
  </header>
  <div class="workspace-body">
    {#if sidebarOpen}
      <aside class="left-rail" aria-label="Songs">
        <div class="rail-header">SONGS</div>
        <p class="rail-empty">No songs yet</p>
      </aside>
    {/if}
    <main class="center-stage">
      <div class="empty-well">
        <p class="empty-title">Drop audio files to start</p>
        <p class="empty-subtitle">FLAC, MP3, or WAV</p>
      </div>
    </main>
  </div>
  <footer class="action-bar">
    <span>Ready</span>
    <span class="action-hints"><kbd class="keycap tabular-nums">⌘O</kbd> Import audio</span>
  </footer>
</div>
<style>
  .studio-shell { display: flex; flex-direction: column; height: 100vh; width: 100vw; overflow: hidden; }
  .transport-dock { height: 52px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 var(--space-md) 0 76px; background: var(--color-surface-elevated); border-bottom: 1px solid var(--color-border-subtle); }
  .dock-group, .action-hints { display: inline-flex; align-items: center; gap: var(--space-md); }
  .timecode-hero { font-size: 22px; font-weight: 600; line-height: 1.1; color: var(--color-ink-subtle); }
  .workspace-body { flex: 1; min-height: 0; display: flex; }
  .left-rail { width: 248px; flex-shrink: 0; padding: var(--space-md); background: var(--color-surface-panel); border-right: 1px solid var(--color-border-subtle); }
  .rail-header { font-size: 11px; font-weight: 600; letter-spacing: 0.04em; color: var(--color-ink-subtle); }
  .rail-empty { margin: var(--space-md) 0 0; color: var(--color-ink-muted); }
  .center-stage { flex: 1; min-width: 520px; display: flex; align-items: center; justify-content: center; padding: var(--space-xl); }
  .empty-well { display: flex; flex-direction: column; align-items: center; gap: var(--space-xs); padding: var(--space-xxl); border: 1px dashed var(--color-border-control); border-radius: var(--radius-lg); background: var(--color-surface-panel); }
  .empty-title { margin: 0; font-size: 16px; font-weight: 600; color: var(--color-ink-primary); }
  .empty-subtitle { margin: 0; font-size: 12px; color: var(--color-ink-muted); }
  .action-bar { height: 28px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 var(--space-md); font-size: 12px; color: var(--color-ink-muted); background: var(--color-surface-panel); border-top: 1px solid var(--color-border-subtle); }
  .action-hints { gap: var(--space-xs); }
  .keycap { display: inline-flex; align-items: center; justify-content: center; height: 20px; padding: 0 var(--space-xs); font-size: 11px; font-weight: 600; border-radius: var(--radius-sm); background: var(--color-surface-elevated); border: 1px solid var(--color-border-control); color: var(--color-ink-muted); }
  .btn-ghost, .btn-secondary { display: inline-flex; align-items: center; justify-content: center; border-radius: var(--radius-md); border: 1px solid var(--color-border-control); cursor: pointer; font-family: var(--font-sans); transition: background-color var(--motion-state-change); }
  .btn-ghost { height: 28px; min-width: 28px; padding: 0 var(--space-xs); background: var(--color-surface-panel); color: var(--color-ink-muted); font-size: 12px; }
  .btn-secondary { height: 32px; padding: 0 var(--space-sm); background: var(--color-surface-elevated); color: var(--color-ink-primary); font-weight: 500; }
  .btn-ghost:hover, .btn-secondary:hover { background: var(--color-surface-hover); }
</style>
