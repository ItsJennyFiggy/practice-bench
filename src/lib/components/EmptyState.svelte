<script lang="ts">
  interface Props {
    isDragOver?: boolean;
    onImportAudio: () => void;
    onConfigureMidi?: () => void;
  }

  let { isDragOver = false, onImportAudio, onConfigureMidi }: Props = $props();
</script>

<div class="empty-stage">
  <section
    class="empty-dropzone"
    class:is-drag-over={isDragOver}
    aria-label="Import audio dropzone"
  >
    <div class="empty-icon" aria-hidden="true">
      <svg
        width="36"
        height="26"
        viewBox="0 0 36 26"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <line
          x1="2"
          y1="10"
          x2="2"
          y2="16"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <line
          x1="7"
          y1="6"
          x2="7"
          y2="20"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <line
          x1="12"
          y1="2"
          x2="12"
          y2="24"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <line
          x1="17"
          y1="7"
          x2="17"
          y2="19"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <line
          x1="22"
          y1="4"
          x2="22"
          y2="22"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <line
          x1="27"
          y1="8"
          x2="27"
          y2="18"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <line
          x1="32"
          y1="11"
          x2="32"
          y2="15"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
    </div>

    <h1 class="empty-title">Drop audio files to start</h1>
    <p class="empty-subtitle">FLAC, MP3, WAV, or OGG</p>

    <div class="empty-actions">
      <button type="button" class="import-primary-btn" onclick={onImportAudio}>
        <span>Import audio…</span>
        <span class="shortcut-badge tabular-nums">⌘O</span>
      </button>

      {#if onConfigureMidi}
        <button
          type="button"
          class="midi-secondary-btn"
          onclick={onConfigureMidi}
        >
          Configure MIDI
        </button>
      {/if}
    </div>
  </section>
</div>

<style>
  .empty-stage {
    flex: 1;
    min-width: 0;
    min-height: 0;
    background: var(--color-surface-canvas);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-xxl);
  }

  .empty-dropzone {
    width: 100%;
    max-width: 460px;
    background: var(--color-surface-panel);
    border: 1px dashed var(--color-border-control);
    border-radius: var(--radius-lg);
    padding: 36px 28px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    transition:
      border-color var(--motion-state-change),
      background-color var(--motion-state-change);
  }

  .empty-dropzone.is-drag-over {
    border-color: var(--color-accent-primary);
    background: var(--color-surface-elevated);
  }

  .empty-icon {
    color: var(--color-ink-subtle);
    margin-bottom: var(--space-md);
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-headline-lg-size);
    font-weight: 600;
    line-height: var(--text-headline-lg-line);
    letter-spacing: var(--text-headline-lg-tracking);
    color: var(--color-ink-primary);
  }

  .empty-subtitle {
    margin: var(--space-xs) 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-body-md-size);
    line-height: var(--text-body-md-line);
    color: var(--color-ink-muted);
  }

  .empty-actions {
    margin-top: var(--space-lg);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-sm);
  }

  .import-primary-btn {
    height: 34px;
    padding: 0 var(--space-md);
    border: 0;
    border-radius: var(--radius-md);
    background: var(--color-accent-primary);
    color: var(--color-accent-on-primary);
    font-family: var(--font-sans);
    font-size: var(--text-label-md-size);
    font-weight: 600;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-sm);
    cursor: pointer;
    transition: filter var(--motion-state-change);
  }

  .import-primary-btn:hover {
    filter: brightness(1.06);
  }

  .shortcut-badge {
    font-size: var(--text-keycap-size);
    opacity: 0.8;
  }

  .midi-secondary-btn {
    height: 34px;
    padding: 0 var(--space-md);
    border: 1px solid var(--color-border-control);
    border-radius: var(--radius-md);
    background: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color var(--motion-state-change);
  }

  .midi-secondary-btn:hover {
    background: var(--color-surface-hover);
  }
</style>
