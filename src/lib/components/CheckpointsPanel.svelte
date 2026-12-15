<script lang="ts">
  import { tick } from 'svelte';
  import type { Checkpoint, Track } from '../api';
  import { formatTimecode, isImeConfirmKey, parseTimecodeMs } from '../format';
  import NumericScrubber from './NumericScrubber.svelte';

  const COUNT_IN_OPTIONS = [0, 2, 4, 8] as const;
  const CUE_DURING_PLAYBACK_TOOLTIP =
    'Plays audible beats right before continuous playback reaches this checkpoint; leave off for rubato or tempo changes';

  export interface CheckpointAddPayload {
    name: string;
    timestampMs: number;
    bpmOverride: number | null;
    countInBeats: number;
    cueDuringPlayback: boolean;
  }

  export interface CheckpointUpdatePayload extends CheckpointAddPayload {
    checkpointId: string;
  }

  interface Props {
    checkpoints: readonly Checkpoint[];
    activeTrack: Track | null;
    currentPositionMs: number;
    durationMs: number;
    disabled?: boolean;
    onAddCheckpoint: (params: CheckpointAddPayload) => Promise<void> | void;
    onUpdateCheckpoint: (
      params: CheckpointUpdatePayload,
    ) => Promise<void> | void;
    onDeleteCheckpoint: (checkpointId: string) => Promise<void> | void;
    onJumpToCheckpoint: (checkpointId: string) => Promise<void> | void;
  }

  let {
    checkpoints,
    activeTrack,
    currentPositionMs,
    durationMs,
    disabled = false,
    onAddCheckpoint,
    onUpdateCheckpoint,
    onDeleteCheckpoint,
    onJumpToCheckpoint,
  }: Props = $props();

  let panelEl = $state<HTMLElement | null>(null);
  let editingNameId = $state<string | null>(null);
  let nameDraft = $state('');
  let suppressNameBlur = false;

  async function runCallback(
    action: () => Promise<void> | void,
  ): Promise<void> {
    try {
      await action();
    } catch {
      // Parent stores capture and surface rejection errors.
    }
  }

  function resetEditingName(): void {
    suppressNameBlur = true;
    editingNameId = null;
    queueMicrotask(() => {
      suppressNameBlur = false;
    });
  }

  $effect(() => {
    if (disabled && editingNameId !== null) {
      resetEditingName();
    }
  });

  $effect(() => {
    if (
      editingNameId &&
      !checkpoints.some((checkpoint) => checkpoint.id === editingNameId)
    ) {
      resetEditingName();
    }
  });

  function patchCheckpoint(
    checkpoint: Checkpoint,
    patch: Partial<CheckpointAddPayload>,
  ): void {
    if (disabled || !checkpoints.some((item) => item.id === checkpoint.id)) {
      return;
    }
    void runCallback(() =>
      onUpdateCheckpoint({
        checkpointId: checkpoint.id,
        name: patch.name ?? checkpoint.name,
        timestampMs: patch.timestampMs ?? checkpoint.timestamp_ms,
        bpmOverride:
          patch.bpmOverride !== undefined
            ? patch.bpmOverride
            : checkpoint.bpm_override,
        countInBeats: patch.countInBeats ?? checkpoint.count_in_beats,
        cueDuringPlayback:
          patch.cueDuringPlayback ?? checkpoint.cue_during_playback,
      }),
    );
  }

  function handleAddCheckpoint(): void {
    if (!activeTrack || disabled) {
      return;
    }
    const timestampMs = Math.max(0, Math.round(currentPositionMs));
    void runCallback(() =>
      onAddCheckpoint({
        name: `Checkpoint ${checkpoints.length + 1}`,
        timestampMs,
        bpmOverride: null,
        countInBeats: 4,
        cueDuringPlayback: false,
      }),
    );
  }

  function beginNameFocus(checkpoint: Checkpoint): void {
    if (disabled) {
      return;
    }
    suppressNameBlur = false;
    editingNameId = checkpoint.id;
    nameDraft = checkpoint.name;
  }

  function commitNameEdit(
    checkpoint: Checkpoint,
    input: HTMLInputElement | null,
    blurAfter = false,
  ): void {
    if (
      disabled ||
      suppressNameBlur ||
      editingNameId !== checkpoint.id ||
      !checkpoints.some((item) => item.id === checkpoint.id)
    ) {
      suppressNameBlur = false;
      return;
    }
    const trimmed = nameDraft.trim();
    editingNameId = null;
    if (trimmed.length > 0 && trimmed !== checkpoint.name) {
      patchCheckpoint(checkpoint, { name: trimmed });
    }
    if (blurAfter && input) {
      suppressNameBlur = true;
      void tick().then(() => {
        input.blur();
        suppressNameBlur = false;
      });
    }
  }

  function cancelNameEdit(
    checkpoint: Checkpoint,
    input: HTMLInputElement | null,
  ): void {
    resetEditingName();
    nameDraft = checkpoint.name;
    if (input) {
      input.value = checkpoint.name;
      input.blur();
    }
  }

  function handleNameKeyDown(
    event: KeyboardEvent,
    checkpoint: Checkpoint,
  ): void {
    const input = event.currentTarget as HTMLInputElement;
    if (event.key === 'Enter') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      commitNameEdit(checkpoint, input, true);
    } else if (event.key === 'Escape') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      cancelNameEdit(checkpoint, input);
    }
  }

  async function handleDeleteCheckpoint(
    checkpointId: string,
    index: number,
  ): Promise<void> {
    if (disabled) {
      return;
    }
    await runCallback(() => onDeleteCheckpoint(checkpointId));
    await tick();
    const summaries = panelEl?.querySelectorAll<HTMLElement>(
      'summary.checkpoint-summary',
    );
    if (summaries && summaries.length > 0) {
      const targetIndex = Math.min(index, summaries.length - 1);
      summaries[targetIndex]?.focus();
    } else {
      panelEl
        ?.querySelector<HTMLButtonElement>('button.add-checkpoint-btn')
        ?.focus();
    }
  }
</script>

<aside bind:this={panelEl} class="checkpoints-panel" aria-label="Checkpoints">
  <div class="panel-header">
    <h2 id="checkpoints-heading" class="panel-heading">CHECKPOINTS</h2>
    <button
      type="button"
      class="add-checkpoint-btn"
      disabled={!activeTrack || disabled}
      onclick={handleAddCheckpoint}
    >
      + Add checkpoint
    </button>
  </div>

  {#if !activeTrack || checkpoints.length === 0}
    <p class="panel-empty">
      {activeTrack ? 'No checkpoints yet' : 'Select a version'}
    </p>
  {:else}
    <ul class="checkpoint-list" aria-labelledby="checkpoints-heading">
      {#each checkpoints as cp, index (cp.id)}
        <li class="checkpoint-card">
          <details class="checkpoint-details">
            <summary class="checkpoint-summary">
              <svg
                class="chevron-icon"
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                aria-hidden="true"
              >
                <path
                  d="M6 3.5L10.5 8L6 12.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span class="cp-title">{cp.name}</span>
              <span class="cp-time tabular-nums">
                {formatTimecode(cp.timestamp_ms)}
              </span>
            </summary>

            <div class="checkpoint-body">
              <div class="field-row">
                <label class="field-label" for={`cp-name-${cp.id}`}>
                  Name
                </label>
                <input
                  id={`cp-name-${cp.id}`}
                  type="text"
                  class="text-input"
                  value={editingNameId === cp.id ? nameDraft : cp.name}
                  {disabled}
                  onfocus={() => beginNameFocus(cp)}
                  oninput={(e) => {
                    if (editingNameId !== cp.id) {
                      editingNameId = cp.id;
                    }
                    nameDraft = (e.currentTarget as HTMLInputElement).value;
                  }}
                  onkeydown={(e) => handleNameKeyDown(e, cp)}
                  onblur={(e) =>
                    commitNameEdit(cp, e.currentTarget as HTMLInputElement)}
                />
              </div>

              <div class="field-grid">
                <div class="field-row">
                  <span class="field-label">Timestamp</span>
                  <NumericScrubber
                    label={`Timestamp for ${cp.name}`}
                    value={cp.timestamp_ms}
                    min={0}
                    max={Math.max(
                      0,
                      Number.isFinite(durationMs) ? durationMs : 0,
                      cp.timestamp_ms,
                    )}
                    step={100}
                    fineStep={100}
                    inputMode="text"
                    formatValue={formatTimecode}
                    parseValue={parseTimecodeMs}
                    {disabled}
                    onCommit={(timestampMs) =>
                      patchCheckpoint(cp, { timestampMs })}
                  />
                </div>

                <div class="field-row">
                  <span class="field-label">BPM override</span>
                  <NumericScrubber
                    label={`BPM override for ${cp.name}`}
                    value={cp.bpm_override}
                    min={20}
                    max={300}
                    step={1}
                    fineStep={0.1}
                    defaultValue={null}
                    placeholder={activeTrack.default_bpm != null
                      ? `${activeTrack.default_bpm} (track)`
                      : '—'}
                    {disabled}
                    onCommit={(bpmOverride) =>
                      patchCheckpoint(cp, { bpmOverride })}
                    onClear={() => {
                      if (cp.bpm_override !== null) {
                        patchCheckpoint(cp, { bpmOverride: null });
                      }
                    }}
                  />
                </div>
              </div>

              <div class="field-row">
                <span class="field-label" id={`cp-countin-${cp.id}`}>
                  Count-in
                </span>
                <div
                  class="countin-group"
                  role="group"
                  aria-labelledby={`cp-countin-${cp.id}`}
                >
                  {#each COUNT_IN_OPTIONS as beats (beats)}
                    <button
                      type="button"
                      class="countin-btn tabular-nums"
                      class:is-active={cp.count_in_beats === beats}
                      aria-pressed={cp.count_in_beats === beats}
                      {disabled}
                      onclick={() =>
                        patchCheckpoint(cp, { countInBeats: beats })}
                    >
                      {beats}
                    </button>
                  {/each}
                </div>
              </div>

              <div class="switch-row">
                <label class="switch-label" title={CUE_DURING_PLAYBACK_TOOLTIP}>
                  <input
                    type="checkbox"
                    {...{ switch: '' } as Record<string, unknown>}
                    class="cue-switch"
                    checked={cp.cue_during_playback}
                    aria-describedby={`cp-cue-hint-${cp.id}`}
                    {disabled}
                    onchange={(e) =>
                      patchCheckpoint(cp, {
                        cueDuringPlayback: (e.currentTarget as HTMLInputElement)
                          .checked,
                      })}
                  />
                  <span>Cue during playback</span>
                </label>
                <span id={`cp-cue-hint-${cp.id}`} class="sr-only">
                  {CUE_DURING_PLAYBACK_TOOLTIP}
                </span>
              </div>

              <div class="card-footer">
                <button
                  type="button"
                  class="delete-btn"
                  {disabled}
                  onclick={() => void handleDeleteCheckpoint(cp.id, index)}
                >
                  Delete checkpoint
                </button>
              </div>
            </div>
          </details>

          <button
            type="button"
            class="jump-btn"
            aria-label={`Jump to ${cp.name}`}
            {disabled}
            onclick={() => void runCallback(() => onJumpToCheckpoint(cp.id))}
          >
            Jump
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</aside>

<style>
  .checkpoints-panel {
    width: 280px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: var(--space-md);
    background-color: var(--color-surface-panel);
    border-left: 1px solid var(--color-border-subtle);
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    margin-bottom: var(--space-sm);
  }

  .panel-heading {
    margin: 0;
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    line-height: var(--text-label-sm-line);
    letter-spacing: var(--text-label-sm-tracking);
    color: var(--color-ink-subtle);
  }

  .add-checkpoint-btn,
  .jump-btn,
  .countin-btn,
  .delete-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-md);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: var(--text-label-md-line);
    letter-spacing: var(--text-label-md-tracking);
    cursor: pointer;
  }

  .add-checkpoint-btn {
    min-block-size: 26px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
  }

  .panel-empty {
    margin: var(--space-sm) 0 0;
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    letter-spacing: var(--text-body-sm-tracking);
    color: var(--color-ink-muted);
  }

  .checkpoint-list {
    list-style: none;
    margin: 0;
    padding: 2px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .checkpoint-card {
    position: relative;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-elevated);
  }

  .checkpoint-summary {
    list-style: none;
    min-block-size: 36px;
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-xs) 4.5rem var(--space-xs) var(--space-sm);
    cursor: pointer;
    border-radius: var(--radius-md);
  }

  .checkpoint-summary::-webkit-details-marker {
    display: none;
  }

  .chevron-icon {
    flex-shrink: 0;
    color: var(--color-ink-muted);
  }

  .checkpoint-details[open] .chevron-icon {
    transform: rotate(90deg);
  }

  .cp-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-body-md-size);
    font-weight: 500;
    line-height: var(--text-body-md-line);
    color: var(--color-ink-primary);
  }

  .cp-time {
    flex-shrink: 0;
    font-size: var(--text-timecode-compact-size);
    line-height: var(--text-timecode-compact-line);
    color: var(--color-ink-muted);
  }

  .jump-btn {
    position: absolute;
    top: 5px;
    right: var(--space-xs);
    min-inline-size: 44px;
    min-block-size: 26px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-panel);
    color: var(--color-ink-primary);
  }

  .checkpoint-body {
    padding: var(--space-sm);
    border-top: 1px solid var(--color-border-subtle);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .field-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-sm);
  }

  .field-row {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-xxs);
  }

  .field-row :global(.scrubber-wrap),
  .field-row :global(.scrubber),
  .field-row :global(.scrubber-input) {
    max-width: 100%;
    min-width: 0;
  }

  .field-label {
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    line-height: var(--text-label-sm-line);
    letter-spacing: var(--text-label-sm-tracking);
    color: var(--color-ink-muted);
  }

  .text-input {
    width: 100%;
    min-block-size: 28px;
    padding: 2px var(--space-sm);
    border: 1px solid var(--color-border-control);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    letter-spacing: var(--text-body-sm-tracking);
  }

  .countin-group {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-xxs);
  }

  .countin-btn {
    min-block-size: 26px;
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-muted);
  }

  .countin-btn.is-active {
    border-color: var(--color-accent-primary);
    background-color: var(--color-surface-hover);
    color: var(--color-ink-primary);
    font-weight: 600;
  }

  .switch-row {
    display: flex;
    align-items: center;
  }

  .switch-label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-sm);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    letter-spacing: var(--text-body-sm-tracking);
    color: var(--color-ink-primary);
    cursor: pointer;
  }

  .cue-switch {
    accent-color: var(--color-accent-primary);
    margin: 0;
    cursor: pointer;
  }

  .cue-switch:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .card-footer {
    display: flex;
    justify-content: flex-end;
  }

  .delete-btn {
    min-block-size: 26px;
    padding: 0 var(--space-sm);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-accent-error);
  }

  .add-checkpoint-btn:disabled,
  .jump-btn:disabled,
  .countin-btn:disabled,
  .delete-btn:disabled,
  .text-input:disabled,
  .cue-switch:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .switch-label:has(.cue-switch:disabled) {
    opacity: 0.45;
    cursor: not-allowed;
  }

  @media (hover: hover) {
    .add-checkpoint-btn:not(:disabled):hover,
    .checkpoint-summary:hover,
    .jump-btn:not(:disabled):hover,
    .countin-btn:not(:disabled):hover,
    .delete-btn:not(:disabled):hover {
      background-color: var(--color-surface-hover);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .chevron-icon {
      transition: transform var(--motion-state-change);
    }

    .add-checkpoint-btn,
    .checkpoint-summary,
    .jump-btn,
    .countin-btn,
    .delete-btn {
      transition: background-color var(--motion-state-change);
    }
  }
</style>
