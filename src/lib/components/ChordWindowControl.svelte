<script lang="ts">
  import {
    MAX_CHORD_WINDOW_MS,
    MIN_CHORD_WINDOW_MS,
  } from '../settings-contract';
  import NumericScrubber from './NumericScrubber.svelte';

  const CHORD_WINDOW_STEP_MS = 10;
  const CHORD_WINDOW_FINE_STEP_MS = 1;

  interface Props {
    value: number;
    loading?: boolean;
    onChange: (windowMs: number) => Promise<void> | void;
  }

  let { value, loading = false, onChange }: Props = $props();

  let draftWindowMs = $state<number | null>(null);
  let effectiveWindowMs = $derived(draftWindowMs ?? value);

  function clampChordWindow(next: number): number {
    return Math.max(
      MIN_CHORD_WINDOW_MS,
      Math.min(MAX_CHORD_WINDOW_MS, Math.round(next)),
    );
  }

  async function commitChordWindow(next: number): Promise<void> {
    const clamped = clampChordWindow(next);
    draftWindowMs = clamped;
    try {
      await onChange(clamped);
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftWindowMs === clamped) {
        draftWindowMs = null;
      }
    }
  }

  function stepChordWindow(direction: -1 | 1, fine: boolean): void {
    const delta =
      direction * (fine ? CHORD_WINDOW_FINE_STEP_MS : CHORD_WINDOW_STEP_MS);
    const next = clampChordWindow(effectiveWindowMs + delta);
    if (next !== effectiveWindowMs) {
      void commitChordWindow(next);
    }
  }
</script>

<div class="row chord-window-row" aria-busy={loading || undefined}>
  <div class="row-label-stack">
    <span class="row-label" id="settings-chord-window-label">
      Chord window
    </span>
    <span class="row-hint">
      Notes pressed within this window trigger as a single chord (e.g. A0 +
      B♭0).
    </span>
  </div>
  <div class="row-controls">
    <div
      class="stepper"
      role="group"
      aria-labelledby="settings-chord-window-label"
    >
      <button
        type="button"
        class="stepper-btn"
        aria-label="Decrease chord window"
        onclick={(event) => stepChordWindow(-1, event.shiftKey)}
      >
        −
      </button>
      <NumericScrubber
        value={effectiveWindowMs}
        min={MIN_CHORD_WINDOW_MS}
        max={MAX_CHORD_WINDOW_MS}
        step={CHORD_WINDOW_STEP_MS}
        fineStep={CHORD_WINDOW_FINE_STEP_MS}
        formatValue={(ms) => `${ms} ms`}
        formatEditValue={(ms) => String(ms)}
        label="Chord window milliseconds"
        onCommit={(next) => void commitChordWindow(next)}
      />
      <button
        type="button"
        class="stepper-btn"
        aria-label="Increase chord window"
        onclick={(event) => stepChordWindow(1, event.shiftKey)}
      >
        +
      </button>
    </div>
  </div>
</div>

<style>
  .chord-window-row {
    align-items: flex-start;
  }

  .stepper {
    display: inline-flex;
    align-items: stretch;
    height: 28px;
    flex: none;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--color-surface-panel);
  }

  .stepper-btn {
    width: 28px;
    flex: none;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-body-md-size);
    line-height: 1;
    cursor: pointer;
  }

  .stepper-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .stepper-btn:first-child {
    border-right: 1px solid var(--color-border-subtle);
  }

  .stepper-btn:last-child {
    border-left: 1px solid var(--color-border-subtle);
  }

  /* The scrubber sits flush inside the stepper group (export's attached
     −/value/+ control); its own border and minimum block size are removed
     only within this container. */
  .stepper :global(.scrubber-wrap) {
    display: inline-flex;
    align-items: stretch;
  }

  .stepper :global(.scrubber),
  .stepper :global(.scrubber-input) {
    min-inline-size: 64px;
    min-block-size: 0;
    height: auto;
    border: 0;
    border-radius: 0;
    background: transparent;
    font-size: var(--text-keycap-size);
  }
</style>
