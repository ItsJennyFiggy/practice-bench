<script lang="ts">
  import type { Track } from '../api';

  export type PendingConfirmation =
    | {
        kind: 'delete-last-track';
        track: Track;
        songTitle: string;
      }
    | {
        kind: 'move-last-track';
        track: Track;
        sourceSongTitle: string;
        targetSongId: string;
        targetSongTitle: string;
      }
    | {
        kind: 'relink-mismatch';
        track: Track;
        newFilePath: string;
        expectedFingerprint: string;
        actualFingerprint: string;
      };

  interface Props {
    confirmation: PendingConfirmation | null;
    onCancel: () => void;
    onConfirm: (pending: PendingConfirmation) => void | Promise<void>;
  }

  let { confirmation, onCancel, onConfirm }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let returnTarget: HTMLElement | null = null;
  let closingProgrammatically = false;

  function closeDialogAndRestoreFocus(): void {
    if (dialogEl) {
      dialogEl.returnValue = '';
      if (dialogEl.open) {
        if (typeof dialogEl.close === 'function') {
          closingProgrammatically = true;
          dialogEl.close();
        } else {
          dialogEl.removeAttribute('open');
        }
      }
    }

    if (returnTarget?.isConnected) {
      returnTarget.focus();
    } else {
      const fallback = document.querySelector<HTMLElement>(
        '#songs-rail button, .center-stage button',
      );
      fallback?.focus();
    }
    returnTarget = null;
  }

  function handleCancel(): void {
    closeDialogAndRestoreFocus();
    onCancel();
  }

  function handleConfirm(): void {
    const pending = confirmation;
    closeDialogAndRestoreFocus();
    if (pending) {
      void onConfirm(pending);
    }
  }

  $effect(() => {
    if (!dialogEl) {
      return;
    }
    if (confirmation) {
      if (!dialogEl.open) {
        closingProgrammatically = false;
        returnTarget =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        if (typeof dialogEl.showModal === 'function') {
          dialogEl.showModal();
        } else {
          dialogEl.setAttribute('open', '');
        }
      }
    } else if (dialogEl.open) {
      closeDialogAndRestoreFocus();
    }
  });
</script>

<dialog
  bind:this={dialogEl}
  class="confirm-dialog"
  aria-labelledby="confirm-dialog-title"
  onclose={() => {
    if (closingProgrammatically) {
      closingProgrammatically = false;
      return;
    }
    if (confirmation !== null) {
      handleCancel();
    }
  }}
  oncancel={(event) => {
    event.preventDefault();
    handleCancel();
  }}
>
  {#if confirmation}
    <h1 id="confirm-dialog-title" class="dialog-title">
      {#if confirmation.kind === 'delete-last-track'}
        Remove "{confirmation.track.label}" and delete "{confirmation.songTitle}"?
      {:else if confirmation.kind === 'move-last-track'}
        Move "{confirmation.track.label}" to "{confirmation.targetSongTitle}"?
      {:else}
        Relink with a different audio file?
      {/if}
    </h1>
    <p class="dialog-body">
      {#if confirmation.kind === 'delete-last-track'}
        This is the only version in "{confirmation.songTitle}". Removing it will
        delete the empty song from your library without touching the audio file
        on disk.
      {:else if confirmation.kind === 'move-last-track'}
        This is the only version in "{confirmation.sourceSongTitle}". Moving it
        will delete the empty song "{confirmation.sourceSongTitle}".
      {:else}
        The selected file's audio fingerprint ({confirmation.expectedFingerprint}…)
        differs ({confirmation.actualFingerprint}). Relinking keeps existing
        checkpoints aligned to timestamps.
      {/if}
    </p>
    <div class="dialog-actions">
      <!-- svelte-ignore a11y_autofocus -->
      <button
        type="button"
        class="dialog-cancel-btn"
        autofocus
        onclick={handleCancel}
      >
        Cancel
      </button>
      <button type="button" class="dialog-confirm-btn" onclick={handleConfirm}>
        {#if confirmation.kind === 'delete-last-track'}
          Remove and delete song
        {:else if confirmation.kind === 'move-last-track'}
          Move and delete empty song
        {:else}
          Relink anyway
        {/if}
      </button>
    </div>
  {/if}
</dialog>

<style>
  .confirm-dialog[open] {
    max-width: 420px;
    max-height: calc(100dvh - 32px);
    width: calc(100% - 32px);
    overflow-y: auto;
    padding: var(--space-lg);
    border-radius: var(--radius-lg);
    border: 1px solid var(--color-border-strong);
    background: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    box-shadow: var(--shadow-popover);
    overscroll-behavior: contain;
  }

  .confirm-dialog::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }

  :global(:root[data-theme='light']) .confirm-dialog::backdrop {
    background: rgba(22, 24, 28, 0.35);
  }

  .dialog-title {
    margin: 0 0 var(--space-sm);
    font-size: var(--text-headline-md-size);
    font-weight: 600;
    color: var(--color-ink-primary);
    overflow-wrap: anywhere;
  }

  .dialog-body {
    margin: 0 0 var(--space-lg);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-md-line);
    color: var(--color-ink-muted);
    overflow-wrap: anywhere;
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-sm);
  }

  .dialog-cancel-btn,
  .dialog-confirm-btn {
    height: 30px;
    padding: 0 var(--space-md);
    border-radius: var(--radius-sm);
    font-size: var(--text-label-md-size);
    cursor: pointer;
  }

  .dialog-cancel-btn {
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-primary);
  }

  .dialog-confirm-btn {
    border: 0;
    background: var(--color-accent-error);
    color: var(--color-accent-on-error);
    font-weight: 600;
  }
</style>
