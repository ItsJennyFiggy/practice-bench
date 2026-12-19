<script lang="ts">
  import type { MidiConnectionState, PracticeAction } from '../api';
  import type { MidiLearnTarget, MidiMapScope } from '../midi-learn';
  import type { EffectiveMidiBinding } from '../stores/midi-bindings.svelte';

  export interface MidiActionDefinition {
    readonly action: PracticeAction;
    readonly label: string;
  }

  export const MAPPABLE_MIDI_ACTIONS: readonly MidiActionDefinition[] = [
    { action: 'PlayPause', label: 'Play / Pause' },
    { action: 'PrevCheckpoint', label: 'Previous checkpoint' },
    { action: 'RestartCheckpoint', label: 'Restart checkpoint' },
    { action: 'NextCheckpoint', label: 'Next checkpoint' },
  ];

  interface Props {
    activeSongId: string | null;
    activeSongTitle: string | null;
    effectiveBindings: readonly EffectiveMidiBinding[];
    armedTarget: MidiLearnTarget | null;
    ports: readonly string[];
    connectionState: MidiConnectionState;
    preferredPort: string | null;
    monitorEntries: readonly string[];
    scope?: MidiMapScope;
    onScopeChange?: (scope: MidiMapScope) => void;
    onArmAction: (action: PracticeAction, scope: MidiMapScope) => void;
    onCancelArm: () => void;
    onClearGlobal: (action: PracticeAction) => Promise<void> | void;
    onDisableForSong: (action: PracticeAction) => Promise<void> | void;
    onResetSongOverride: (action: PracticeAction) => Promise<void> | void;
    onSelectPort: (portName: string | null) => Promise<void> | void;
    onRefreshPorts?: () => Promise<void> | void;
    onClearMonitor: () => Promise<void> | void;
  }

  let {
    activeSongId,
    activeSongTitle,
    effectiveBindings,
    armedTarget,
    ports,
    connectionState,
    preferredPort,
    monitorEntries,
    scope: controlledScope,
    onScopeChange,
    onArmAction,
    onCancelArm,
    onClearGlobal,
    onDisableForSong,
    onResetSongOverride,
    onSelectPort,
    onRefreshPorts,
    onClearMonitor,
  }: Props = $props();

  let internalScope = $state<MidiMapScope>('global');

  let activeScope = $derived<MidiMapScope>(
    activeSongId === null ? 'global' : (controlledScope ?? internalScope),
  );

  let bindingByAction = $derived.by(() => {
    const map = new Map<PracticeAction, EffectiveMidiBinding>();
    for (const binding of effectiveBindings) {
      map.set(binding.action, binding);
    }
    return map;
  });

  let rows = $derived(
    MAPPABLE_MIDI_ACTIONS.map((def) => ({
      ...def,
      binding: bindingByAction.get(def.action) ?? {
        action: def.action,
        origin: 'unbound' as const,
        trigger: null,
        label: null,
        globalTrigger: null,
        globalLabel: null,
        songOverride: null,
      },
    })),
  );

  let boundCount = $derived(
    rows.filter((row) =>
      activeScope === 'global'
        ? row.binding.globalTrigger !== null
        : row.binding.trigger !== null,
    ).length,
  );

  let songOverrideCount = $derived(
    rows.filter(
      (row) =>
        row.binding.origin === 'override' || row.binding.origin === 'disabled',
    ).length,
  );

  let connectedPortName = $derived(
    typeof connectionState === 'object' &&
      connectionState !== null &&
      'Connected' in connectionState
      ? connectionState.Connected.port_name
      : null,
  );

  let uniquePorts = $derived.by(() => {
    const seen = new Set<string>();
    return ports.filter((port) => {
      if (seen.has(port)) {
        return false;
      }
      seen.add(port);
      return true;
    });
  });

  let disconnectedPreferredPort = $derived(
    preferredPort !== null && !uniquePorts.includes(preferredPort)
      ? preferredPort
      : null,
  );

  let selectedPortValue = $derived(preferredPort ?? '');

  let recentMonitorEntries = $derived(monitorEntries.slice(-2).reverse());

  function selectScope(next: MidiMapScope): void {
    if (next === 'song' && activeSongId === null) {
      return;
    }
    if (next !== activeScope && armedTarget !== null) {
      onCancelArm();
    }
    internalScope = next;
    onScopeChange?.(next);
  }

  function isRowArmed(action: PracticeAction): boolean {
    return (
      armedTarget !== null &&
      armedTarget.action === action &&
      armedTarget.scope === activeScope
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
</script>

<aside class="midi-drawer" aria-label="MIDI Mappings Inspector">
  <div class="drawer-header">
    <div class="drawer-title-row">
      <h2 class="drawer-title">MIDI MAPPINGS</h2>
      <span class="bound-count tabular-nums">{boundCount} bound</span>
    </div>

    <div class="scope-tabs" role="tablist" aria-label="Mapping scope">
      <button
        type="button"
        role="tab"
        class="scope-tab"
        class:is-selected={activeScope === 'global'}
        aria-selected={activeScope === 'global'}
        onclick={() => selectScope('global')}
      >
        Global Defaults
      </button>
      <button
        type="button"
        role="tab"
        class="scope-tab"
        class:is-selected={activeScope === 'song'}
        aria-selected={activeScope === 'song'}
        disabled={activeSongId === null}
        title={activeSongTitle ? `This Song (${activeSongTitle})` : 'This Song'}
        onclick={() => selectScope('song')}
      >
        {#if songOverrideCount > 0 && activeSongId !== null}
          <span
            class="override-dot"
            title="{songOverrideCount} active {songOverrideCount === 1
              ? 'override'
              : 'overrides'}"
            aria-hidden="true"
          ></span>
        {/if}
        <span class="scope-tab-label">
          {activeSongTitle ? `This Song (${activeSongTitle})` : 'This Song'}
        </span>
      </button>
    </div>

    <div class="device-row">
      <span
        class="device-status-dot"
        class:is-connected={connectedPortName !== null}
        title={connectedPortName
          ? `Connected to ${connectedPortName}`
          : 'No MIDI input connected'}
        aria-hidden="true"
      ></span>
      <select
        class="device-select"
        aria-label="MIDI input device"
        value={selectedPortValue}
        onfocus={() => {
          if (onRefreshPorts) {
            safeInvoke(onRefreshPorts);
          }
        }}
        onchange={(event) => {
          const raw = event.currentTarget.value;
          safeInvoke(() => onSelectPort(raw.length > 0 ? raw : null));
        }}
      >
        <option value="">
          {connectedPortName
            ? `Input: Auto (${connectedPortName})`
            : 'Input: Auto / Disconnected'}
        </option>
        {#if disconnectedPreferredPort !== null}
          <option value={disconnectedPreferredPort}>
            Input: {disconnectedPreferredPort} (Disconnected)
          </option>
        {/if}
        {#each uniquePorts as port (port)}
          <option value={port}>Input: {port}</option>
        {/each}
      </select>
    </div>
  </div>

  <ul class="mapping-list" aria-label="MIDI action bindings">
    {#each rows as row (row.action)}
      {@const armed = isRowArmed(row.action)}
      {@const globalLabel = row.binding.globalLabel}
      {@const songOrigin = row.binding.origin}
      <li
        class="mapping-row"
        class:is-armed={armed}
        class:is-override={activeScope === 'song' &&
          !armed &&
          (songOrigin === 'override' || songOrigin === 'disabled')}
        data-midi-action={row.action}
      >
        <div class="row-line-top">
          <span class="action-name">{row.label}</span>
          <div class="row-controls">
            {#if armed}
              <button type="button" class="row-text-btn" onclick={onCancelArm}>
                Cancel
              </button>
            {:else if activeScope === 'global'}
              {#if globalLabel !== null}
                <button
                  type="button"
                  class="row-text-btn"
                  aria-label="Clear global binding for {row.label}"
                  onclick={() => safeInvoke(() => onClearGlobal(row.action))}
                >
                  Clear
                </button>
              {/if}
            {:else if songOrigin === 'global'}
              <span class="origin-tag">Global</span>
              <span class="origin-sep" aria-hidden="true">·</span>
              <button
                type="button"
                class="row-text-btn"
                aria-label="Disable {row.label} for this song"
                onclick={() => safeInvoke(() => onDisableForSong(row.action))}
              >
                Disable
              </button>
            {:else if songOrigin === 'override' || songOrigin === 'disabled'}
              <span class="origin-tag">Override</span>
              <span class="origin-sep" aria-hidden="true">·</span>
              <button
                type="button"
                class="row-text-btn is-accent"
                aria-label="Reset {row.label} override"
                onclick={() =>
                  safeInvoke(() => onResetSongOverride(row.action))}
              >
                Reset
              </button>
            {/if}
          </div>
        </div>

        <div class="row-line-bottom">
          {#if armed}
            <div class="listening-pill" role="status" aria-live="polite">
              <span class="listening-dot" aria-hidden="true"></span>
              <span class="listening-text">Press key, chord, or pedal…</span>
            </div>
          {:else if activeScope === 'global'}
            {#if globalLabel !== null}
              <button
                type="button"
                class="binding-pill tabular-nums"
                aria-label="Rebind {row.label} ({globalLabel})"
                onclick={() => onArmAction(row.action, 'global')}
              >
                {globalLabel}
              </button>
            {:else}
              <button
                type="button"
                class="bind-btn tabular-nums"
                aria-label="Bind {row.label}"
                onclick={() => onArmAction(row.action, 'global')}
              >
                + Bind
              </button>
            {/if}
          {:else if songOrigin === 'disabled'}
            <button
              type="button"
              class="disabled-pill tabular-nums"
              aria-label="Bind {row.label} for this song"
              onclick={() => onArmAction(row.action, 'song')}
            >
              Disabled for song
            </button>
          {:else if row.binding.label !== null}
            <button
              type="button"
              class="binding-pill tabular-nums"
              aria-label="Rebind {row.label} for this song ({row.binding
                .label})"
              onclick={() => onArmAction(row.action, 'song')}
            >
              {row.binding.label}
            </button>
          {:else}
            <button
              type="button"
              class="bind-btn tabular-nums"
              aria-label="Bind {row.label} for this song"
              onclick={() => onArmAction(row.action, 'song')}
            >
              + Bind
            </button>
          {/if}
        </div>
      </li>
    {/each}
  </ul>

  <section class="midi-monitor" aria-label="Live MIDI Monitor">
    <div class="monitor-header">
      <div class="monitor-title-group">
        <h3 class="monitor-title">LIVE MIDI MONITOR</h3>
        <span
          class="monitor-dot"
          class:is-active={recentMonitorEntries.length > 0}
          aria-hidden="true"
        ></span>
      </div>
      <button
        type="button"
        class="monitor-clear-btn"
        disabled={monitorEntries.length === 0}
        onclick={() => safeInvoke(onClearMonitor)}
      >
        Clear
      </button>
    </div>

    <div class="monitor-entries">
      {#if recentMonitorEntries.length === 0}
        <p class="monitor-empty">Waiting for MIDI input…</p>
      {:else}
        {#each recentMonitorEntries as entry, index (`${index}:${entry}`)}
          <div class="monitor-line tabular-nums" class:is-latest={index === 0}>
            <span class="monitor-bullet" aria-hidden="true"></span>
            <span class="monitor-text">{entry}</span>
          </div>
        {/each}
      {/if}
    </div>
  </section>
</aside>

<style>
  .midi-drawer {
    width: 100%;
    height: 100%;
    min-height: 0;
    background: var(--color-surface-panel);
    border-left: 1px solid var(--color-border-subtle);
    display: flex;
    flex-direction: column;
  }

  .drawer-header {
    padding: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    flex: none;
  }

  .drawer-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  .drawer-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    line-height: var(--text-label-sm-line);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-accent-midi);
  }

  .bound-count {
    font-size: var(--text-keycap-size);
    color: var(--color-ink-muted);
  }

  .scope-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border-control);
    background: var(--color-surface-canvas);
  }

  .scope-tab {
    height: 24px;
    padding: 0 var(--space-xs);
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 0;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change),
      border-color var(--motion-state-change);
  }

  .scope-tab:hover:not(:disabled) {
    color: var(--color-ink-primary);
  }

  .scope-tab.is-selected {
    background: var(--color-surface-hover);
    border-color: var(--color-border-control);
    color: var(--color-ink-primary);
    font-weight: 600;
  }

  .scope-tab:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .scope-tab-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .override-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    background: var(--color-accent-midi);
    flex: none;
  }

  .device-row {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .device-status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-full);
    background: var(--color-ink-subtle);
    flex: none;
  }

  .device-status-dot.is-connected {
    background: var(--color-accent-step-ramp);
  }

  .device-select {
    flex: 1;
    min-width: 0;
    height: 28px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-control);
    background: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
  }

  .mapping-list {
    margin: 0;
    padding: 0;
    list-style: none;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .mapping-row {
    padding: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
    display: flex;
    flex-direction: column;
    gap: 6px;
    transition: background-color var(--motion-state-change);
  }

  .mapping-row:hover {
    background: var(--color-surface-hover);
  }

  .mapping-row.is-override {
    background: var(--color-surface-elevated);
  }

  .mapping-row.is-armed {
    background: var(--color-surface-hover);
    border-left: 2px solid var(--color-accent-midi);
    box-shadow: inset 0 0 0 1px var(--color-accent-midi);
  }

  .row-line-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  .action-name {
    font-family: var(--font-sans);
    font-size: var(--text-body-sm-size);
    font-weight: 500;
    color: var(--color-ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-controls {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .origin-tag,
  .origin-sep {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-subtle);
  }

  .row-text-btn {
    border: 0;
    background: transparent;
    padding: 0 2px;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    color: var(--color-ink-muted);
    cursor: pointer;
    line-height: 1.2;
  }

  .row-text-btn:hover {
    color: var(--color-ink-primary);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .row-text-btn.is-accent {
    color: var(--color-accent-midi);
  }

  .row-line-bottom {
    display: flex;
    align-items: center;
  }

  .binding-pill {
    height: 22px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--color-accent-midi);
    color: var(--color-accent-on-midi);
    font-size: var(--text-keycap-size);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: filter var(--motion-state-change);
  }

  .binding-pill:hover {
    filter: brightness(1.06);
  }

  .bind-btn {
    height: 22px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px dashed var(--color-accent-midi);
    background: transparent;
    color: var(--color-ink-muted);
    font-size: var(--text-keycap-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .bind-btn:hover {
    background: color-mix(in srgb, var(--color-accent-midi) 14%, transparent);
    color: var(--color-ink-primary);
  }

  .disabled-pill {
    height: 22px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent-midi);
    background: color-mix(in srgb, var(--color-accent-midi) 14%, transparent);
    color: var(--color-ink-primary);
    font-size: var(--text-keycap-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .listening-pill {
    width: 100%;
    min-height: 24px;
    padding: 2px var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent-midi);
    background: color-mix(in srgb, var(--color-accent-midi) 14%, transparent);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .listening-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    background: var(--color-accent-midi);
    flex: none;
  }

  .listening-text {
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    color: var(--color-ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .midi-monitor {
    margin-top: auto;
    flex: none;
    background: var(--color-surface-canvas);
    border-top: 1px solid var(--color-border-subtle);
    padding: var(--space-sm);
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .monitor-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  .monitor-title-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .monitor-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-ink-subtle);
  }

  .monitor-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    background: var(--color-ink-subtle);
    transition: background-color var(--motion-midi-pulse);
  }

  .monitor-dot.is-active {
    background: var(--color-accent-midi);
  }

  .monitor-clear-btn {
    border: 0;
    background: transparent;
    padding: 0 2px;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-muted);
    cursor: pointer;
  }

  .monitor-clear-btn:hover:not(:disabled) {
    color: var(--color-ink-primary);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .monitor-clear-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .monitor-entries {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 30px;
  }

  .monitor-empty {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    color: var(--color-ink-subtle);
  }

  .monitor-line {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-keycap-size);
    color: var(--color-ink-muted);
    min-width: 0;
  }

  .monitor-line.is-latest {
    color: var(--color-ink-primary);
  }

  .monitor-bullet {
    width: 5px;
    height: 5px;
    border-radius: var(--radius-full);
    background: var(--color-accent-midi);
    flex: none;
  }

  .monitor-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
