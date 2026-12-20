<script lang="ts">
  /**
   * Shared refresh icon button used by the settings modal sections (audio
   * output devices, MIDI input ports). Fires the caller's re-scan action;
   * errors surface through the store/caller.
   */
  interface Props {
    label: string;
    disabled?: boolean;
    onRefresh: () => void;
  }

  let { label, disabled = false, onRefresh }: Props = $props();
</script>

<button
  type="button"
  class="icon-btn"
  aria-label={label}
  title={label}
  {disabled}
  onclick={onRefresh}
>
  <svg
    width="13"
    height="13"
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M13.5 8A5.5 5.5 0 1 1 11.2 3.8"
      stroke="currentColor"
      stroke-width="1.35"
      stroke-linecap="round"
    />
    <path
      d="M13.5 1.75V4.5H10.75"
      stroke="currentColor"
      stroke-width="1.35"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</button>

<style>
  .icon-btn {
    width: 28px;
    height: 28px;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    cursor: pointer;
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .icon-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
