<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { Checkpoint } from '../api';
  import {
    DEFAULT_CHECKPOINT_NAME,
    formatTimecode,
    isImeConfirmKey,
    parseTimecodeMs,
  } from '../format';
  import { MIN_LOOP_SPAN_MS } from '../loop-contract';
  import { TapTempoTracker } from '../tap-tempo';
  import NumericScrubber from './NumericScrubber.svelte';

  const CUE_TOOLTIP =
    'Plays audible beats right before continuous playback reaches this checkpoint; leave off for rubato or tempo changes';
  const MAX_COUNT_IN_BEATS = 64;

  export interface CheckpointPatch {
    name: string;
    timestampMs: number;
    bpmOverride: number | null;
    countInBeats: number;
    cueDuringPlayback: boolean;
  }

  interface Props {
    checkpoints: Checkpoint[];
    activeCheckpointId: string | null;
    hasActiveTrack?: boolean;
    durationMs?: number | null;
    trackDefaultBpm?: number | null;
    beatGridVisible?: boolean;
    onSelectCheckpoint: (checkpoint: Checkpoint) => void;
    onAddCheckpoint: () => Promise<void> | void;
    onUpdateCheckpoint: (
      checkpointId: string,
      patch: CheckpointPatch,
    ) => Promise<void> | void;
    onDeleteCheckpoint: (checkpointId: string) => Promise<void> | void;
    onToggleBeatGrid?: (visible: boolean) => void;
    onLoopSection?: (startMs: number, endMs: number) => void;
  }

  let {
    checkpoints,
    activeCheckpointId,
    hasActiveTrack = true,
    durationMs = null,
    trackDefaultBpm = null,
    beatGridVisible = false,
    onSelectCheckpoint,
    onAddCheckpoint,
    onUpdateCheckpoint,
    onDeleteCheckpoint,
    onToggleBeatGrid,
    onLoopSection,
  }: Props = $props();

  const tapTempo = new TapTempoTracker();

  let expandedId = $state<string | null>(null);
  let nameDraft = $state('');
  let bpmScrubberContainer = $state<HTMLElement | null>(null);
  let previousExpandedId: string | null = null;
  let previousActiveId: string | null = null;
  let suppressNameBlur = false;
  let selectDefaultOnMouseUp = false;
  let inFlightPatches: Record<string, Partial<CheckpointPatch>> = {};

  $effect(() => {
    const stillExists =
      expandedId !== null && checkpoints.some((cp) => cp.id === expandedId);
    if (!stillExists) {
      expandedId = null;
    }

    if (activeCheckpointId === null) {
      previousActiveId = null;
      return;
    }

    if (
      activeCheckpointId !== previousActiveId &&
      checkpoints.some((cp) => cp.id === activeCheckpointId)
    ) {
      previousActiveId = activeCheckpointId;
      expandedId = activeCheckpointId;
    }
  });

  $effect(() => {
    const currentExpandedId = expandedId;
    if (currentExpandedId === previousExpandedId) {
      return;
    }
    previousExpandedId = currentExpandedId;
    tapTempo.reset();
    suppressNameBlur = false;
    const current = untrack(() =>
      checkpoints.find((cp) => cp.id === currentExpandedId),
    );
    nameDraft = current ? current.name : '';
  });

  $effect(() => {
    if (!expandedId) {
      return;
    }
    const current = checkpoints.find((cp) => cp.id === expandedId);
    if (
      current &&
      document.activeElement?.getAttribute('aria-label') !== 'Checkpoint name'
    ) {
      nameDraft = current.name;
    }
  });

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

  function submitPatch(
    cp: Checkpoint,
    overrides: Partial<CheckpointPatch>,
  ): void {
    const mergedOverrides = {
      ...(inFlightPatches[cp.id] ?? {}),
      ...overrides,
    };
    inFlightPatches[cp.id] = mergedOverrides;
    const patch: CheckpointPatch = {
      name: mergedOverrides.name ?? cp.name,
      timestampMs: mergedOverrides.timestampMs ?? cp.timestamp_ms,
      bpmOverride:
        mergedOverrides.bpmOverride !== undefined
          ? mergedOverrides.bpmOverride
          : cp.bpm_override,
      countInBeats: mergedOverrides.countInBeats ?? cp.count_in_beats,
      cueDuringPlayback:
        mergedOverrides.cueDuringPlayback ?? cp.cue_during_playback,
    };
    try {
      const result = onUpdateCheckpoint(cp.id, patch);
      if (result && typeof (result as Promise<void>).finally === 'function') {
        void (result as Promise<void>)
          .catch(() => {})
          .finally(() => {
            if (inFlightPatches[cp.id] === mergedOverrides) {
              delete inFlightPatches[cp.id];
            }
          });
      } else {
        delete inFlightPatches[cp.id];
      }
    } catch {
      delete inFlightPatches[cp.id];
    }
  }

  function handleRowClick(cp: Checkpoint): void {
    if (cp.id !== activeCheckpointId) {
      expandedId = cp.id;
      onSelectCheckpoint(cp);
      return;
    }
    expandedId = expandedId === cp.id ? null : cp.id;
  }

  /**
   * Loop section bounds for a checkpoint: from its timestamp to the next
   * checkpoint (or the track end when last). Returns null when the span
   * would be shorter than the minimum loop span, disabling the action.
   */
  function loopSectionBounds(
    cp: Checkpoint,
  ): { startMs: number; endMs: number } | null {
    const startMs = cp.timestamp_ms;
    let endMs: number | null = null;
    for (const other of checkpoints) {
      if (
        other.timestamp_ms > startMs &&
        (endMs === null || other.timestamp_ms < endMs)
      ) {
        endMs = other.timestamp_ms;
      }
    }
    if (endMs === null) {
      if (durationMs === null || durationMs <= startMs) {
        return null;
      }
      endMs = durationMs;
    }
    if (endMs - startMs < MIN_LOOP_SPAN_MS) {
      return null;
    }
    return { startMs, endMs };
  }

  function handleLoopSection(cp: Checkpoint): void {
    const bounds = loopSectionBounds(cp);
    if (!bounds || !onLoopSection) {
      return;
    }
    onLoopSection(bounds.startMs, bounds.endMs);
  }

  function isUneditedDefaultName(cp: Checkpoint): boolean {
    return (
      cp.name === DEFAULT_CHECKPOINT_NAME &&
      nameDraft === DEFAULT_CHECKPOINT_NAME
    );
  }

  function handleNamePointerDown(event: PointerEvent, cp: Checkpoint): void {
    selectDefaultOnMouseUp =
      event.button === 0 &&
      document.activeElement !== event.currentTarget &&
      isUneditedDefaultName(cp);
  }

  function handleNameFocus(event: FocusEvent, cp: Checkpoint): void {
    if (isUneditedDefaultName(cp)) {
      (event.currentTarget as HTMLInputElement).select();
    }
  }

  function handleNameMouseUp(event: MouseEvent): void {
    if (selectDefaultOnMouseUp) {
      selectDefaultOnMouseUp = false;
      event.preventDefault();
    }
  }

  function commitName(cp: Checkpoint): void {
    selectDefaultOnMouseUp = false;
    if (suppressNameBlur) {
      return;
    }
    const trimmed = nameDraft.trim();
    if (trimmed.length === 0) {
      nameDraft = cp.name;
      return;
    }
    if (trimmed !== cp.name) {
      submitPatch(cp, { name: trimmed });
    }
  }

  function handleNameKeydown(event: KeyboardEvent, cp: Checkpoint): void {
    if (isImeConfirmKey(event)) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      commitName(cp);
      suppressNameBlur = true;
      (event.currentTarget as HTMLInputElement).blur();
      suppressNameBlur = false;
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      nameDraft = cp.name;
      suppressNameBlur = true;
      (event.currentTarget as HTMLInputElement).blur();
      suppressNameBlur = false;
    }
  }

  function handleTapBpm(cp: Checkpoint): void {
    const bpm = tapTempo.tap(Date.now());
    if (bpm !== null) {
      submitPatch(cp, { bpmOverride: bpm });
    }
  }

  function formatCountInBeats(beats: number): string {
    if (beats <= 0) {
      return 'Off';
    }
    return `${beats} ${beats === 1 ? 'beat' : 'beats'}`;
  }

  function parseCountInBeats(raw: string): number | null {
    const normalized = raw.trim().toLowerCase();
    if (normalized === '' || normalized === 'off') {
      return 0;
    }
    const match = normalized.match(/^(\d+)(?:\s*beats?)?$/);
    if (!match) {
      return null;
    }
    return Number.parseInt(match[1], 10);
  }
</script>

<aside class="checkpoints-panel" aria-label="Checkpoints">
  <div class="panel-header">
    <span class="panel-title">CHECKPOINTS</span>
    <button
      id="add-checkpoint-btn"
      type="button"
      class="add-cp-btn"
      disabled={!hasActiveTrack}
      onclick={() => safeInvoke(() => onAddCheckpoint())}
    >
      <span class="add-cp-plus" aria-hidden="true">+</span>
      <span>Add</span>
    </button>
  </div>

  <div class="beat-grid-row">
    <span class="beat-grid-label">Show beat grid on waveform</span>
    <button
      type="button"
      role="switch"
      class="beat-grid-switch"
      class:is-on={beatGridVisible}
      aria-checked={beatGridVisible}
      aria-label="Show beat grid on waveform"
      onclick={() => onToggleBeatGrid?.(!beatGridVisible)}
    >
      <span>{beatGridVisible ? 'On' : 'Off'}</span>
      <span
        class="beat-grid-indicator"
        class:is-on={beatGridVisible}
        aria-hidden="true"
      ></span>
    </button>
  </div>

  {#if checkpoints.length === 0}
    <div class="panel-empty">
      <p class="panel-empty-text">
        {hasActiveTrack
          ? 'No checkpoints yet'
          : 'Select a track to add checkpoints'}
      </p>
    </div>
  {:else}
    <ul id="checkpoint-list" class="checkpoint-list">
      {#each checkpoints as cp, index (cp.id)}
        {@const isActive = cp.id === activeCheckpointId}
        {@const isExpanded = expandedId === cp.id}
        {@const hasMetaChips =
          cp.bpm_override !== null ||
          cp.count_in_beats > 0 ||
          cp.cue_during_playback}
        {@const maxTimestamp = Math.max(
          durationMs ?? 3_600_000,
          cp.timestamp_ms,
        )}

        <li class="checkpoint-item" class:is-active={isActive}>
          <button
            type="button"
            class="checkpoint-row-btn"
            aria-current={isActive ? 'true' : undefined}
            aria-expanded={isExpanded}
            onclick={() => handleRowClick(cp)}
          >
            <div class="checkpoint-row-top">
              <span class="checkpoint-name-group">
                <span
                  class="checkpoint-badge tabular-nums"
                  class:is-active={isActive}
                >
                  {index + 1}
                </span>
                <span class="checkpoint-name">{cp.name}</span>
              </span>
              <span
                class="checkpoint-time tabular-nums"
                class:is-active={isActive}
              >
                {formatTimecode(cp.timestamp_ms)}
              </span>
            </div>

            {#if hasMetaChips && !isExpanded}
              <div class="checkpoint-chips">
                {#if cp.bpm_override !== null}
                  <span class="cp-chip tabular-nums">
                    {cp.bpm_override} BPM
                  </span>
                {/if}
                {#if cp.count_in_beats > 0}
                  <span class="cp-chip tabular-nums">
                    {cp.count_in_beats}
                    {cp.count_in_beats === 1 ? 'beat' : 'beats'}
                  </span>
                {/if}
                {#if cp.cue_during_playback}
                  <span class="cp-chip is-cue" title={CUE_TOOLTIP}>
                    Cue during playback
                  </span>
                {/if}
              </div>
            {/if}
          </button>

          {#if isExpanded}
            {@const sectionBounds = loopSectionBounds(cp)}
            <div class="checkpoint-editor">
              <label class="editor-field">
                <span class="editor-label">Name</span>
                <input
                  type="text"
                  class="editor-text-input"
                  aria-label="Checkpoint name"
                  bind:value={nameDraft}
                  onpointerdown={(event) => handleNamePointerDown(event, cp)}
                  onfocus={(event) => handleNameFocus(event, cp)}
                  onmouseup={handleNameMouseUp}
                  onkeydown={(event) => handleNameKeydown(event, cp)}
                  onblur={() => commitName(cp)}
                />
              </label>

              <div class="editor-grid">
                <div class="editor-field">
                  <span class="editor-label">Timestamp</span>
                  <div class="editor-scrubber">
                    {#key cp.id}
                      <NumericScrubber
                        label="Timestamp"
                        value={cp.timestamp_ms}
                        min={0}
                        max={maxTimestamp}
                        step={100}
                        fineStep={10}
                        formatValue={(v) => formatTimecode(v)}
                        parseValue={parseTimecodeMs}
                        onCommit={(timestampMs) =>
                          submitPatch(cp, {
                            timestampMs: Math.round(timestampMs),
                          })}
                      />
                    {/key}
                  </div>
                </div>

                <div class="editor-field">
                  <span class="editor-label">BPM</span>
                  <div class="bpm-row">
                    <div
                      class="editor-scrubber is-flex"
                      bind:this={bpmScrubberContainer}
                    >
                      {#key cp.id}
                        <NumericScrubber
                          label="Checkpoint BPM"
                          value={cp.bpm_override}
                          min={20}
                          max={300}
                          step={1}
                          fineStep={0.5}
                          defaultValue={trackDefaultBpm ?? 120}
                          clearOnZero
                          placeholder={trackDefaultBpm
                            ? String(trackDefaultBpm)
                            : '—'}
                          formatValue={(v) =>
                            Number.isInteger(v) ? String(v) : v.toFixed(1)}
                          onCommit={(bpmOverride) =>
                            submitPatch(cp, { bpmOverride })}
                          onClear={cp.bpm_override !== null
                            ? () => submitPatch(cp, { bpmOverride: null })
                            : undefined}
                        />
                      {/key}
                    </div>
                    {#if cp.bpm_override !== null}
                      <button
                        type="button"
                        class="editor-clear-btn"
                        aria-label="Clear BPM override"
                        title="Reset to track default BPM"
                        onclick={() => {
                          submitPatch(cp, { bpmOverride: null });
                          void tick().then(() => {
                            bpmScrubberContainer
                              ?.querySelector<HTMLButtonElement>(
                                'button[role="spinbutton"]',
                              )
                              ?.focus();
                          });
                        }}
                      >
                        ×
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="editor-tap-btn"
                      onclick={() => handleTapBpm(cp)}
                    >
                      Tap
                    </button>
                  </div>
                </div>

                <div class="editor-field">
                  <span class="editor-label">Count-in</span>
                  <div class="editor-scrubber">
                    {#key cp.id}
                      <NumericScrubber
                        label="Count-in"
                        value={cp.count_in_beats}
                        min={0}
                        max={MAX_COUNT_IN_BEATS}
                        step={1}
                        fineStep={1}
                        defaultValue={0}
                        inputMode="numeric"
                        formatValue={formatCountInBeats}
                        formatEditValue={(v) => String(v)}
                        parseValue={parseCountInBeats}
                        onCommit={(beats) =>
                          submitPatch(cp, { countInBeats: Math.round(beats) })}
                        onClear={cp.count_in_beats > 0
                          ? () => submitPatch(cp, { countInBeats: 0 })
                          : undefined}
                      />
                    {/key}
                  </div>
                </div>

                <div class="editor-field">
                  <span class="editor-label">Cue during playback</span>
                  <button
                    type="button"
                    role="switch"
                    class="cue-switch-btn"
                    class:is-on={cp.cue_during_playback}
                    aria-checked={cp.cue_during_playback}
                    aria-label="Cue during playback"
                    title={CUE_TOOLTIP}
                    onclick={() =>
                      submitPatch(cp, {
                        cueDuringPlayback: !cp.cue_during_playback,
                      })}
                  >
                    <span>{cp.cue_during_playback ? 'On' : 'Off'}</span>
                    <span
                      class="cue-dot"
                      class:is-on={cp.cue_during_playback}
                      aria-hidden="true"
                    ></span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                class="loop-section-btn"
                disabled={sectionBounds === null || !onLoopSection}
                title={!onLoopSection
                  ? 'Audio unavailable while offline'
                  : sectionBounds
                    ? `Loop ${formatTimecode(sectionBounds.startMs)} – ${formatTimecode(sectionBounds.endMs)}`
                    : 'Section is shorter than the minimum loop span'}
                onclick={() => handleLoopSection(cp)}
              >
                Loop section
              </button>

              <button
                type="button"
                class="delete-cp-btn"
                onclick={() => safeInvoke(() => onDeleteCheckpoint(cp.id))}
              >
                Delete checkpoint
              </button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</aside>

<style>
  .checkpoints-panel {
    background: var(--color-surface-panel);
    border-left: 1px solid var(--color-border-subtle);
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
    flex: none;
  }

  .panel-title {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-ink-subtle);
  }

  /* Panel-level beat-grid toggle: deliberately distinct from the per-checkpoint
     Cue during playback switch (neutral tones + square indicator vs amber +
     round dot) so the global view preference never reads as a checkpoint field. */
  .beat-grid-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    padding: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
    flex: none;
  }

  .beat-grid-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-md-size);
    line-height: var(--text-label-md-line);
    color: var(--color-ink-muted);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .beat-grid-switch {
    min-width: 56px;
    height: 24px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-canvas);
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    flex: none;
    cursor: pointer;
    transition:
      border-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .beat-grid-switch.is-on {
    border-color: var(--color-border-strong);
    color: var(--color-ink-primary);
  }

  .beat-grid-switch:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .beat-grid-indicator {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-xs);
    background: var(--color-ink-subtle);
  }

  .beat-grid-indicator.is-on {
    background: var(--color-ink-primary);
  }

  .add-cp-btn {
    height: 24px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .add-cp-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .add-cp-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .add-cp-plus {
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
  }

  .panel-empty {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-md);
    text-align: center;
  }

  .panel-empty-text {
    margin: 0;
    font-size: var(--text-body-sm-size);
    color: var(--color-ink-subtle);
  }

  .checkpoint-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .checkpoint-item:not(:last-child) {
    border-bottom: 1px solid var(--color-border-hairline);
  }

  .checkpoint-item.is-active {
    background: var(--color-surface-hover);
    border-left: 2px solid var(--color-accent-primary);
  }

  .checkpoint-row-btn {
    width: 100%;
    border: 0;
    background: transparent;
    padding: var(--space-sm);
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-state-change);
  }

  .checkpoint-row-btn:focus-visible {
    outline-offset: -2px;
  }

  .checkpoint-item:not(.is-active) .checkpoint-row-btn:hover {
    background: var(--color-surface-hover);
  }

  .checkpoint-row-top {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
  }

  .checkpoint-name-group {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    min-width: 0;
  }

  .checkpoint-badge {
    width: 16px;
    height: 16px;
    flex: none;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-size: var(--text-keycap-size);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .checkpoint-badge.is-active {
    border-color: var(--color-accent-primary);
    background: var(--color-accent-primary);
    color: var(--color-accent-on-primary);
    font-weight: 700;
  }

  .checkpoint-name {
    font-family: var(--font-sans);
    font-size: var(--text-body-md-size);
    line-height: var(--text-body-md-line);
    color: var(--color-ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .checkpoint-time {
    font-size: var(--text-keycap-size);
    color: var(--color-ink-muted);
    flex: none;
  }

  .checkpoint-time.is-active {
    color: var(--color-ink-primary);
  }

  .checkpoint-chips {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    padding-left: 20px;
    flex-wrap: wrap;
  }

  .cp-chip {
    background: var(--color-surface-elevated);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    line-height: 1.2;
    padding: 2px 6px;
  }

  .cp-chip.is-cue {
    font-family: var(--font-sans);
    color: var(--color-accent-primary);
  }

  .checkpoint-editor {
    padding: var(--space-xs) var(--space-sm) var(--space-sm);
    border-top: 1px solid var(--color-border-subtle);
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .editor-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-xs);
  }

  .editor-field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .editor-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .editor-text-input {
    width: 100%;
    height: 28px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-body-sm-size);
  }

  .bpm-row {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .editor-scrubber {
    display: inline-flex;
    width: 100%;
  }

  .editor-scrubber.is-flex {
    flex: 1;
    min-width: 0;
  }

  .bpm-row .editor-scrubber :global(.scrubber),
  .bpm-row .editor-scrubber :global(.scrubber-input) {
    min-inline-size: 0;
    padding: 0 var(--space-xs);
  }

  .editor-clear-btn {
    width: 24px;
    height: 28px;
    padding: 0;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-timecode-compact-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .editor-clear-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .editor-scrubber :global(.scrubber-wrap),
  .editor-scrubber :global(.scrubber),
  .editor-scrubber :global(.scrubber-input) {
    width: 100%;
    min-block-size: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    font-size: var(--text-keycap-size);
    text-align: left;
    font-weight: 400;
  }

  .editor-tap-btn {
    height: 28px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    flex: none;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .editor-tap-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .cue-switch-btn {
    width: 100%;
    height: 28px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-canvas);
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    display: flex;
    align-items: center;
    justify-content: space-between;
    cursor: pointer;
  }

  .cue-switch-btn.is-on {
    border-color: var(--color-accent-primary);
    color: var(--color-accent-primary);
  }

  .cue-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-full);
    background: var(--color-ink-subtle);
  }

  .cue-dot.is-on {
    background: var(--color-accent-primary);
  }

  .delete-cp-btn {
    width: 100%;
    height: 26px;
    margin-top: 2px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-elevated);
    color: var(--color-accent-error);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color var(--motion-state-change);
  }

  .delete-cp-btn:hover {
    background: var(--color-surface-hover);
  }

  .loop-section-btn {
    width: 100%;
    height: 26px;
    margin-top: 2px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent-loop);
    background: transparent;
    color: var(--color-accent-loop);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color var(--motion-state-change);
  }

  .loop-section-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent-loop) 12%, transparent);
  }

  .loop-section-btn:disabled {
    border-color: var(--color-border-subtle);
    color: var(--color-ink-subtle);
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
