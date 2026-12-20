<script lang="ts">
  import {
    MAX_CHORD_WINDOW_MS,
    MIN_CHORD_WINDOW_MS,
  } from '../settings-contract';
  import NumericScrubber from './NumericScrubber.svelte';
  import RefreshButton from './RefreshButton.svelte';
  import SelectRow from './SelectRow.svelte';

  const CHORD_WINDOW_STEP_MS = 10;
  const CHORD_WINDOW_FINE_STEP_MS = 1;

  interface Props {
    ports: readonly string[];
    connectedPort: string | null;
    preferredPort: string | null;
    chordWindowMs: number;
    loadingPorts?: boolean;
    onSelectPort: (portName: string | null) => Promise<void> | void;
    onDisconnectPort: () => Promise<void> | void;
    onRefreshPorts: () => Promise<void> | void;
    onChordWindowChange: (windowMs: number) => Promise<void> | void;
  }

  let {
    ports,
    connectedPort,
    preferredPort,
    chordWindowMs,
    loadingPorts = false,
    onSelectPort,
    onDisconnectPort,
    onRefreshPorts,
    onChordWindowChange,
  }: Props = $props();

  let draftChordWindowMs = $state<number | null>(null);
  let effectiveChordWindowMs = $derived(draftChordWindowMs ?? chordWindowMs);

  let uniquePorts = $derived([...new Set(ports)]);
  let disconnectedPreferredPort = $derived(
    preferredPort !== null && !uniquePorts.includes(preferredPort)
      ? preferredPort
      : null,
  );
  let selectedPortValue = $derived(preferredPort ?? '');

  function clampChordWindow(value: number): number {
    return Math.max(
      MIN_CHORD_WINDOW_MS,
      Math.min(MAX_CHORD_WINDOW_MS, Math.round(value)),
    );
  }

  function safeInvoke(fn: () => Promise<void> | void): void {
    try {
      const result = fn();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // Errors are surfaced by the store/caller.
    }
  }

  async function commitChordWindow(next: number): Promise<void> {
    const clamped = clampChordWindow(next);
    draftChordWindowMs = clamped;
    try {
      await onChordWindowChange(clamped);
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftChordWindowMs === clamped) {
        draftChordWindowMs = null;
      }
    }
  }

  function stepChordWindow(direction: -1 | 1, fine: boolean): void {
    const delta =
      direction * (fine ? CHORD_WINDOW_FINE_STEP_MS : CHORD_WINDOW_STEP_MS);
    const next = clampChordWindow(effectiveChordWindowMs + delta);
    if (next !== effectiveChordWindowMs) {
      void commitChordWindow(next);
    }
  }
</script>

<section
  data-section="midi"
  aria-label="MIDI controller"
  class="settings-section"
>
  <h3 class="section-header">MIDI controller</h3>

  <div class="row">
    <label class="row-label" for="settings-midi-port-select">
      Input port
    </label>
    <div class="row-controls">
      <SelectRow
        connected={connectedPort !== null}
        id="settings-midi-port-select"
        value={selectedPortValue}
        onChange={(raw) =>
          safeInvoke(() => onSelectPort(raw.length > 0 ? raw : null))}
      >
        {#snippet children()}
          <option value="">
            {connectedPort !== null
              ? `Auto (${connectedPort})`
              : 'Auto / Disconnected'}
          </option>
          {#if disconnectedPreferredPort !== null}
            <option value={disconnectedPreferredPort}>
              {disconnectedPreferredPort} (Disconnected)
            </option>
          {/if}
          {#each uniquePorts as port (port)}
            <option value={port}>{port}</option>
          {/each}
        {/snippet}
        {#snippet trailing()}
          <RefreshButton
            label="Refresh MIDI ports"
            disabled={loadingPorts}
            onRefresh={() => safeInvoke(onRefreshPorts)}
          />
        {/snippet}
      </SelectRow>
    </div>
  </div>

  <div class="row">
    <span class="row-label">Connection</span>
    <div class="row-controls">
      <span class="row-value tabular-nums">
        {connectedPort ?? 'Disconnected'}
      </span>
      {#if connectedPort !== null}
        <button
          type="button"
          class="disconnect-btn"
          onclick={() => safeInvoke(onDisconnectPort)}
        >
          Disconnect
        </button>
      {/if}
    </div>
  </div>

  <div class="row">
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
          value={effectiveChordWindowMs}
          min={MIN_CHORD_WINDOW_MS}
          max={MAX_CHORD_WINDOW_MS}
          step={CHORD_WINDOW_STEP_MS}
          fineStep={CHORD_WINDOW_FINE_STEP_MS}
          formatValue={(ms) => `${ms} ms`}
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
</section>

<style>
  .disconnect-btn {
    height: 24px;
    flex: none;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    cursor: pointer;
  }

  .disconnect-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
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
