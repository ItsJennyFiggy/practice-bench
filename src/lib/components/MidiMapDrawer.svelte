<script lang="ts">
  import { tick } from 'svelte';
  import type { MidiConnectionState, PracticeAction } from '../api';
  import type { MidiLearnTarget, MidiMapScope } from '../midi-learn';
  import type { EffectiveMidiBinding } from '../stores/midi-bindings.svelte';

  interface MidiActionDefinition {
    readonly action: PracticeAction;
    readonly label: string;
  }

  const MAPPABLE_MIDI_ACTIONS: readonly MidiActionDefinition[] = [
    { action: 'PlayPause', label: 'Play / Pause' },
    { action: 'PrevCheckpoint', label: 'Previous checkpoint' },
    { action: 'RestartCheckpoint', label: 'Restart checkpoint' },
    { action: 'NextCheckpoint', label: 'Next checkpoint' },
  ];

  const PORT_REFRESH_THROTTLE_MS = 2000;

  interface Props {
    activeSongId: string | null;
    activeSongTitle: string | null;
    effectiveBindings: readonly EffectiveMidiBinding[];
    bindingsStatus?: 'ready' | 'loading' | 'error';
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
    bindingsStatus = 'ready',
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
  let drawerEl = $state<HTMLElement | null>(null);
  let globalTabEl = $state<HTMLButtonElement | null>(null);
  let songTabEl = $state<HTMLButtonElement | null>(null);
  let lastArmedTarget: MidiLearnTarget | null = null;
  let lastPortRefreshAt = -Infinity;

  let activeScope = $derived<MidiMapScope>(
    activeSongId === null ? 'global' : (controlledScope ?? internalScope),
  );

  let isSongScopePending = $derived(
    activeScope === 'song' && bindingsStatus === 'loading',
  );
  let isSongScopeError = $derived(
    activeScope === 'song' && bindingsStatus === 'error',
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
    bindingsStatus === 'ready'
      ? rows.filter(
          (row) =>
            row.binding.origin === 'override' ||
            row.binding.origin === 'disabled',
        ).length
      : 0,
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

  $effect(() => {
    const current = armedTarget;
    const scope = activeScope;
    const prev = lastArmedTarget;
    lastArmedTarget = current;

    if (current !== null && current.scope === scope) {
      void tick().then(() => {
        const cancelBtn = drawerEl?.querySelector<HTMLButtonElement>(
          `[data-midi-action="${current.action}"] .row-cancel-btn`,
        );
        cancelBtn?.focus();
      });
    } else if (current === null && prev !== null && prev.scope === scope) {
      const activeEl = document.activeElement;
      const isOnScopeTab = activeEl?.getAttribute('role') === 'tab';
      const focusWasLostOrInDrawer =
        activeEl === null ||
        activeEl === document.body ||
        Boolean(drawerEl?.contains(activeEl));
      if (focusWasLostOrInDrawer && !isOnScopeTab) {
        void tick().then(() => {
          const triggerBtn = drawerEl?.querySelector<HTMLButtonElement>(
            `[data-midi-action="${prev.action}"] .row-trigger-btn`,
          );
          triggerBtn?.focus();
        });
      }
    }
  });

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

  function focusScopeTab(scope: MidiMapScope): void {
    if (scope === 'song') {
      songTabEl?.focus();
    } else {
      globalTabEl?.focus();
    }
  }

  function handleScopeTabKeydown(event: KeyboardEvent): void {
    const enabledScopes: MidiMapScope[] =
      activeSongId === null ? ['global'] : ['global', 'song'];
    const currentIndex = Math.max(0, enabledScopes.indexOf(activeScope));
    let nextScope: MidiMapScope | null = null;

    if (event.key === 'ArrowRight') {
      nextScope = enabledScopes[(currentIndex + 1) % enabledScopes.length];
    } else if (event.key === 'ArrowLeft') {
      nextScope =
        enabledScopes[
          (currentIndex - 1 + enabledScopes.length) % enabledScopes.length
        ];
    } else if (event.key === 'Home') {
      nextScope = enabledScopes[0];
    } else if (event.key === 'End') {
      nextScope = enabledScopes[enabledScopes.length - 1];
    }

    if (nextScope !== null) {
      event.preventDefault();
      selectScope(nextScope);
      focusScopeTab(nextScope);
    }
  }

  function handlePortSelectFocus(): void {
    if (!onRefreshPorts) {
      return;
    }
    const now = Date.now();
    if (now - lastPortRefreshAt < PORT_REFRESH_THROTTLE_MS) {
      return;
    }
    lastPortRefreshAt = now;
    safeInvoke(onRefreshPorts);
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

<aside
  bind:this={drawerEl}
  class="midi-drawer"
  aria-label="MIDI Mappings Inspector"
>
  <div class="drawer-header">
    <div class="drawer-title-row">
      <h2 class="drawer-title">MIDI MAPPINGS</h2>
      {#if isSongScopePending}
        <span class="bound-count tabular-nums">Loading…</span>
      {:else if !isSongScopeError}
        <span class="bound-count tabular-nums">{boundCount} bound</span>
      {/if}
    </div>

    <div class="scope-tabs" role="tablist" aria-label="Mapping scope">
      <button
        bind:this={globalTabEl}
        id="midi-scope-tab-global"
        type="button"
        role="tab"
        class="scope-tab"
        class:is-selected={activeScope === 'global'}
        aria-selected={activeScope === 'global'}
        aria-controls="midi-scope-panel"
        tabindex={activeScope === 'global' ? 0 : -1}
        onclick={() => selectScope('global')}
        onkeydown={handleScopeTabKeydown}
      >
        Global Defaults
      </button>
      <button
        bind:this={songTabEl}
        id="midi-scope-tab-song"
        type="button"
        role="tab"
        class="scope-tab"
        class:is-selected={activeScope === 'song'}
        aria-selected={activeScope === 'song'}
        aria-controls="midi-scope-panel"
        tabindex={activeScope === 'song' ? 0 : -1}
        disabled={activeSongId === null}
        title={activeSongTitle ? `This Song (${activeSongTitle})` : 'This Song'}
        onclick={() => selectScope('song')}
        onkeydown={handleScopeTabKeydown}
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
        onfocus={handlePortSelectFocus}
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

  <div
    id="midi-scope-panel"
    class="mapping-panel"
    role="tabpanel"
    aria-labelledby={activeScope === 'global'
      ? 'midi-scope-tab-global'
      : 'midi-scope-tab-song'}
  >
    {#if isSongScopePending}
      <div class="mapping-status" role="status" aria-live="polite">
        Loading bindings…
      </div>
    {:else if isSongScopeError}
      <div class="mapping-status is-error" role="status" aria-live="polite">
        Unable to load bindings for this song.
      </div>
    {:else}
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
                  <button
                    type="button"
                    class="row-text-btn row-cancel-btn"
                    onclick={onCancelArm}
                  >
                    Cancel
                  </button>
                {:else if activeScope === 'global'}
                  {#if globalLabel !== null}
                    <button
                      type="button"
                      class="row-text-btn"
                      aria-label="Clear global binding for {row.label}"
                      onclick={() =>
                        safeInvoke(() => onClearGlobal(row.action))}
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
                    onclick={() =>
                      safeInvoke(() => onDisableForSong(row.action))}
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
                  <span class="listening-text">
                    Press key, chord, or pedal…
                  </span>
                </div>
              {:else if activeScope === 'global'}
                {#if globalLabel !== null}
                  <button
                    type="button"
                    class="binding-pill row-trigger-btn tabular-nums"
                    aria-label="Rebind {row.label} ({globalLabel})"
                    onclick={() => onArmAction(row.action, 'global')}
                  >
                    {globalLabel}
                  </button>
                {:else}
                  <button
                    type="button"
                    class="bind-btn row-trigger-btn tabular-nums"
                    aria-label="Bind {row.label}"
                    onclick={() => onArmAction(row.action, 'global')}
                  >
                    + Bind
                  </button>
                {/if}
              {:else if songOrigin === 'disabled'}
                <button
                  type="button"
                  class="disabled-pill row-trigger-btn tabular-nums"
                  aria-label="Bind {row.label} for this song"
                  onclick={() => onArmAction(row.action, 'song')}
                >
                  Disabled for song
                </button>
              {:else if row.binding.label !== null}
                <button
                  type="button"
                  class="binding-pill row-trigger-btn tabular-nums"
                  aria-label="Rebind {row.label} for this song ({row.binding
                    .label})"
                  onclick={() => onArmAction(row.action, 'song')}
                >
                  {row.binding.label}
                </button>
              {:else}
                <button
                  type="button"
                  class="bind-btn row-trigger-btn tabular-nums"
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
    {/if}
  </div>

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

    <div
      class="monitor-entries"
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
    >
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

  .mapping-panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .mapping-status {
    padding: var(--space-md) var(--space-sm);
    font-family: var(--font-sans);
    font-size: var(--text-body-sm-size);
    color: var(--color-ink-muted);
  }

  .mapping-status.is-error {
    color: var(--color-accent-error);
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
    min-height: 24px;
    min-width: 24px;
    padding: 0 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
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
    min-height: 24px;
    height: 24px;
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
    min-height: 24px;
    height: 24px;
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
    min-height: 24px;
    height: 24px;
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
    min-height: 24px;
    min-width: 24px;
    padding: 0 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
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
