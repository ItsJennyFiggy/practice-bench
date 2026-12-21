<script lang="ts">
  /**
   * Shared mute toggle used by the TransportDock volume popover (icon
   * variant, accessible name switches between mute/unmute) and the settings
   * modal sections (text variant, constant visible label with `aria-pressed`
   * conveying state per the WAI-ARIA toggle-button pattern).
   */
  interface Props {
    muted: boolean;
    label: string;
    unmuteLabel?: string;
    icon?: boolean;
    onToggle: () => void;
  }

  let {
    muted,
    label,
    unmuteLabel = label,
    icon = false,
    onToggle,
  }: Props = $props();
</script>

<button
  type="button"
  class="mute-btn"
  class:is-icon={icon}
  class:is-muted={muted}
  aria-pressed={muted}
  aria-label={icon ? (muted ? unmuteLabel : label) : undefined}
  onclick={onToggle}
>
  {#if icon}
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 6.25H5.75L9.25 3.25V12.75L5.75 9.75H3V6.25Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
      {#if muted}
        <path
          d="M11.25 6L14 10M14 6L11.25 10"
          stroke="currentColor"
          stroke-width="1.35"
          stroke-linecap="round"
        />
      {:else}
        <path
          d="M11.5 5.75C12.2 6.4 12.6 7.15 12.6 8C12.6 8.85 12.2 9.6 11.5 10.25"
          stroke="currentColor"
          stroke-width="1.35"
          stroke-linecap="round"
        />
      {/if}
    </svg>
  {:else}
    {label}
  {/if}
</button>

<style>
  .mute-btn {
    height: 24px;
    flex: none;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    cursor: pointer;
  }

  .mute-btn.is-icon {
    width: 24px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .mute-btn.is-muted {
    border-color: var(--color-accent-error);
    color: var(--color-accent-error);
  }
</style>
