<script lang="ts" generics="T extends string">
  /**
   * Shared segmented button group (single-select) used by the TransportDock
   * volume popover (click sound) and the settings modal sections (click
   * sound, appearance theme). Renders one button per option with
   * `aria-pressed` conveying the selection.
   */
  interface Option {
    value: T;
    label: string;
  }

  interface Props {
    options: readonly Option[];
    value: T;
    onSelect: (value: T) => void;
    label: string;
    width?: number;
  }

  let { options, value, onSelect, label, width }: Props = $props();
</script>

<div
  class="segmented"
  role="group"
  aria-label={label}
  style:width={width !== undefined ? `${width}px` : undefined}
  style:grid-template-columns="repeat({options.length}, minmax(0, 1fr))"
>
  {#each options as option (option.value)}
    {@const selected = value === option.value}
    <button
      type="button"
      class="segment-btn"
      class:is-selected={selected}
      aria-pressed={selected}
      onclick={() => onSelect(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: grid;
    gap: 2px;
    padding: 2px;
    flex: none;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
  }

  .segment-btn {
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    cursor: pointer;
  }

  .segment-btn:hover {
    color: var(--color-ink-primary);
  }

  .segment-btn.is-selected {
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 14%,
      transparent
    );
    border-color: var(--color-accent-primary);
    color: var(--color-accent-primary);
    font-weight: 600;
  }
</style>
