<script lang="ts">
  interface Props {
    onImportAudio: () => void;
    onConfigureMidi?: () => void;
    isDragActive?: boolean;
  }

  let {
    onImportAudio,
    onConfigureMidi,
    isDragActive = false,
  }: Props = $props();
</script>

<div class="empty-well" class:is-drag-active={isDragActive}>
  <h1 class="empty-title">Drop audio files to start</h1>
  <p class="empty-subtitle">FLAC, MP3, or WAV</p>

  <div class="empty-actions">
    <button type="button" class="btn-primary" onclick={onImportAudio}>
      Import audio…
    </button>
    {#if onConfigureMidi}
      <button type="button" class="btn-secondary" onclick={onConfigureMidi}>
        Configure MIDI
      </button>
    {/if}
  </div>
</div>

<style>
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

  .empty-well.is-drag-active {
    border-color: var(--color-accent-primary);
    background-color: var(--color-surface-hover);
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

  .empty-actions {
    margin-top: var(--space-md);
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .btn-primary,
  .btn-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-block-size: 32px;
    padding: 0 var(--space-md);
    border-radius: var(--radius-md);
    font-size: var(--text-label-lg-size);
    font-weight: 600;
    line-height: var(--text-label-lg-line);
    cursor: pointer;
  }

  .btn-primary {
    border: 1px solid var(--color-accent-primary);
    background-color: var(--color-accent-primary);
    color: var(--color-accent-on-primary);
  }

  .btn-secondary {
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-weight: 500;
  }

  @media (hover: hover) {
    .btn-primary:hover {
      filter: brightness(1.06);
    }

    .btn-secondary:hover {
      background-color: var(--color-surface-hover);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .empty-well,
    .btn-primary,
    .btn-secondary {
      transition:
        background-color var(--motion-state-change),
        border-color var(--motion-state-change);
    }
  }
</style>
