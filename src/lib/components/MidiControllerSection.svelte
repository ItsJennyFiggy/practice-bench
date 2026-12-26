<script lang="ts">
  import ChordWindowControl from './ChordWindowControl.svelte';
  import RefreshButton from './RefreshButton.svelte';
  import SelectRow from './SelectRow.svelte';

  interface Props {
    ports: readonly string[];
    connectedPort: string | null;
    preferredPort: string | null;
    chordWindowMs: number;
    loadingPorts?: boolean;
    loadingPreferredPort?: boolean;
    loadingChordWindow?: boolean;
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
    loadingPreferredPort = false,
    loadingChordWindow = false,
    onSelectPort,
    onDisconnectPort,
    onRefreshPorts,
    onChordWindowChange,
  }: Props = $props();

  let uniquePorts = $derived([...new Set(ports)]);
  let disconnectedPreferredPort = $derived(
    preferredPort !== null && !uniquePorts.includes(preferredPort)
      ? preferredPort
      : null,
  );
  let selectedPortValue = $derived(preferredPort ?? '');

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
</script>

<section
  data-section="midi"
  aria-label="MIDI controller"
  class="settings-section"
>
  <h3 class="section-header">MIDI controller</h3>

  <div class="row" aria-busy={loadingPreferredPort || undefined}>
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

  <ChordWindowControl
    value={chordWindowMs}
    loading={loadingChordWindow}
    onChange={onChordWindowChange}
  />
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
</style>
