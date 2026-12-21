<script lang="ts">
  /**
   * Shared studio volume slider (0–1 range, accent progress fill) used by the
   * TransportDock volume popover and the settings modal sections. The draft /
   * commit guard against out-of-order saves stays with the caller; this
   * component only renders the controlled input.
   */
  interface Props {
    id?: string;
    label?: string;
    value: number;
    valueText: string;
    muted?: boolean;
    onInput: (next: number) => void;
  }

  let { id, label, value, valueText, muted = false, onInput }: Props = $props();
</script>

<input
  {id}
  type="range"
  min="0"
  max="1"
  step="0.01"
  class="studio-slider"
  class:is-muted={muted}
  aria-label={label}
  aria-valuetext={valueText}
  {value}
  style:--control-value={value}
  oninput={(event) => onInput(Number(event.currentTarget.value))}
/>

<style>
  .studio-slider {
    --slider-progress: calc(var(--control-value, 0.8) * 100%);
    flex: 1;
    min-width: 0;
    appearance: none;
    margin: 0;
    height: 24px;
    background: transparent;
    cursor: pointer;
  }

  .studio-slider.is-muted {
    opacity: 0.45;
  }

  .studio-slider::-webkit-slider-runnable-track {
    height: 8px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    background: linear-gradient(
      to right,
      var(--color-accent-primary) var(--slider-progress),
      var(--color-surface-canvas) var(--slider-progress)
    );
  }

  .studio-slider::-webkit-slider-thumb {
    appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -3px;
    border: 1px solid var(--color-surface-canvas);
    border-radius: var(--radius-full);
    background: var(--color-accent-primary);
  }

  .studio-slider::-moz-range-track {
    height: 8px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    background: var(--color-surface-canvas);
  }

  .studio-slider::-moz-range-progress {
    height: 8px;
    border-radius: var(--radius-xs);
    background: var(--color-accent-primary);
  }

  .studio-slider::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border: 1px solid var(--color-surface-canvas);
    border-radius: var(--radius-full);
    background: var(--color-accent-primary);
  }
</style>
