<script lang="ts">
  import { toAppError, type LibraryImportSummary } from '../api';

  interface Props {
    /**
     * Runs the export flow (save-dialog picker → export IPC). Resolves with
     * the saved file name, or null when the picker was dismissed; rejects
     * with the failure to surface inline.
     */
    onExportLibrary: () => Promise<string | null>;
    /**
     * Runs the import flow (open-dialog picker → import IPC → refreshes).
     * Resolves with the import summary, or null when the picker was
     * dismissed; rejects with the failure to surface inline.
     */
    onImportLibrary: () => Promise<LibraryImportSummary | null>;
  }

  let { onExportLibrary, onImportLibrary }: Props = $props();

  const CONFIRMATION_DISMISS_MS = 5000;

  let pending = $state<'export' | 'import' | null>(null);
  let statusKind = $state<'confirmation' | 'error' | null>(null);
  let statusText = $state('');
  let dismissTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  function clearDismissTimer(): void {
    if (dismissTimer !== null) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
  }

  function showConfirmation(message: string): void {
    if (destroyed) {
      return;
    }
    clearDismissTimer();
    statusKind = 'confirmation';
    statusText = message;
    dismissTimer = setTimeout(() => {
      dismissTimer = null;
      if (!destroyed && statusKind === 'confirmation') {
        statusKind = null;
        statusText = '';
      }
    }, CONFIRMATION_DISMISS_MS);
  }

  $effect(() => {
    return () => {
      destroyed = true;
      clearDismissTimer();
    };
  });

  function formatSummary(summary: LibraryImportSummary): string {
    const imported =
      summary.songs_imported === 1
        ? '1 song'
        : `${summary.songs_imported} songs`;
    if (summary.songs_skipped === 0) {
      return `Imported ${imported}`;
    }
    const skipped =
      summary.songs_skipped === 1
        ? '1 already in library'
        : `${summary.songs_skipped} already in library`;
    return `Imported ${imported} · skipped ${skipped}`;
  }

  async function runExport(): Promise<void> {
    if (pending !== null) {
      return;
    }
    clearDismissTimer();
    pending = 'export';
    statusKind = null;
    statusText = '';
    try {
      const fileName = await onExportLibrary();
      if (!destroyed && fileName !== null) {
        showConfirmation(`Exported to ${fileName}`);
      }
    } catch (error) {
      if (!destroyed) {
        clearDismissTimer();
        statusKind = 'error';
        statusText = `Export failed: ${toAppError(error).message}`;
      }
    } finally {
      pending = null;
    }
  }

  async function runImport(): Promise<void> {
    if (pending !== null) {
      return;
    }
    clearDismissTimer();
    pending = 'import';
    statusKind = null;
    statusText = '';
    try {
      const summary = await onImportLibrary();
      if (!destroyed && summary !== null) {
        showConfirmation(formatSummary(summary));
      }
    } catch (error) {
      if (!destroyed) {
        clearDismissTimer();
        statusKind = 'error';
        statusText = `Import failed: ${toAppError(error).message}`;
      }
    } finally {
      pending = null;
    }
  }
</script>

<section
  data-section="library"
  aria-label="Library & backups"
  class="settings-section"
  aria-busy={pending !== null}
>
  <h3 class="section-header">Library &amp; backups</h3>

  <div class="row">
    <div class="row-label-stack">
      <span class="row-label">Library Data</span>
      <span class="row-hint">
        Songs &amp; checkpoints stored locally (read-only audio files)
      </span>
    </div>
    <div class="row-controls">
      <button
        type="button"
        class="backup-btn"
        disabled={pending !== null}
        onclick={() => void runExport()}
      >
        Export library JSON…
      </button>
      <button
        type="button"
        class="backup-btn"
        disabled={pending !== null}
        onclick={() => void runImport()}
      >
        Import…
      </button>
    </div>
  </div>

  {#if statusKind !== null}
    <p
      class="backup-status"
      class:is-error={statusKind === 'error'}
      role={statusKind === 'error' ? 'alert' : 'status'}
    >
      {statusText}
    </p>
  {/if}
</section>

<style>
  .backup-btn {
    height: 28px;
    flex: none;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    cursor: pointer;
  }

  .backup-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
  }

  .backup-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .backup-status {
    margin: 0;
    padding: 0 var(--space-lg) var(--space-sm);
    font-size: var(--text-body-sm-size);
    color: var(--color-ink-muted);
  }

  .backup-status.is-error {
    color: var(--color-accent-error);
  }
</style>
