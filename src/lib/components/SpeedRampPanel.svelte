<script lang="ts">
  import type {
    LoopRepeatMode,
    RampCompletionMode,
    SpeedRampConfig,
    SpeedRampSnapshot,
  } from '../api';
  import {
    clampSpeedRampConfig,
    DEFAULT_RAMP_START_RATIO,
    DEFAULT_RAMP_STEP_RATIO,
    DEFAULT_RAMP_TARGET_RATIO,
    DEFAULT_REPEATS_PER_STEP,
    MAX_RAMP_START_PERCENT,
    MAX_RAMP_STEP_PERCENT,
    MAX_RAMP_TARGET_PERCENT,
    MAX_REPEATS_PER_STEP,
    MIN_RAMP_START_PERCENT,
    MIN_RAMP_STEP_PERCENT,
    MIN_RAMP_TARGET_PERCENT,
    MIN_REPEATS_PER_STEP,
  } from '../loop-contract';
  import NumericScrubber from './NumericScrubber.svelte';

  const MAX_DISCRETE_SEGMENTS = 16;

  const BUMP_MODES: readonly { value: LoopRepeatMode; label: string }[] = [
    { value: 'count_in', label: 'Count-in' },
    { value: 'gap', label: 'Gap' },
    { value: 'seamless', label: 'Seamless' },
  ];

  const COMPLETION_MODES: readonly {
    value: RampCompletionMode;
    label: string;
  }[] = [
    { value: 'hold_tempo', label: 'Hold tempo' },
    { value: 'stop_playback', label: 'Stop playback' },
    { value: 'restart_cycle', label: 'Restart cycle' },
  ];

  interface Props {
    snapshot: SpeedRampSnapshot;
    disabled?: boolean;
    isPlaying?: boolean;
    onUpdateConfig: (config: SpeedRampConfig) => void;
    onClose: () => void;
  }

  let {
    snapshot,
    disabled = false,
    isPlaying = false,
    onUpdateConfig,
    onClose,
  }: Props = $props();

  let controlsDisabled = $derived(disabled || isPlaying);
  let editingLockedNote = $derived(
    isPlaying && !disabled ? 'Pause to edit ramp settings' : null,
  );

  let startPct = $derived(Math.round(snapshot.config.start_ratio * 100));
  let targetPct = $derived(Math.round(snapshot.config.target_ratio * 100));
  let stepPct = $derived(Math.round(snapshot.config.step_ratio * 100));
  let repeats = $derived(snapshot.config.repeats_per_step);
  let activePct = $derived(Math.round(snapshot.active_tempo_ratio * 100));
  let nextPct = $derived(
    snapshot.next_tempo_ratio !== null
      ? Math.round(snapshot.next_tempo_ratio * 100)
      : null,
  );
  let totalPasses = $derived(Math.max(1, snapshot.total_passes));
  let currentPass = $derived(
    snapshot.completed
      ? totalPasses
      : Math.max(0, Math.min(totalPasses, snapshot.current_pass)),
  );
  let useSegmentedBar = $derived(totalPasses <= MAX_DISCRETE_SEGMENTS);
  let segments = $derived(
    useSegmentedBar
      ? Array.from({ length: totalPasses }, (_, i) => i < currentPass)
      : [],
  );
  let progressPercent = $derived(
    Math.round((currentPass / totalPasses) * 1000) / 10,
  );
  let statusReadout = $derived.by(() => {
    if (snapshot.completed) {
      return `Pass ${totalPasses} of ${totalPasses} · Complete (${targetPct}%)`;
    }
    if (nextPct !== null) {
      return `Pass ${currentPass} of ${totalPasses} · ${activePct}% → ${nextPct}%`;
    }
    return `Pass ${currentPass} of ${totalPasses} · ${activePct}%`;
  });

  function emitConfig(patch: Partial<SpeedRampConfig>): void {
    if (controlsDisabled) {
      return;
    }
    const next: SpeedRampConfig = clampSpeedRampConfig({
      ...snapshot.config,
      ...patch,
    });
    if (
      next.start_ratio === snapshot.config.start_ratio &&
      next.target_ratio === snapshot.config.target_ratio &&
      next.step_ratio === snapshot.config.step_ratio &&
      next.repeats_per_step === snapshot.config.repeats_per_step &&
      next.bump_mode === snapshot.config.bump_mode &&
      next.completion_mode === snapshot.config.completion_mode
    ) {
      return;
    }
    onUpdateConfig(next);
  }

  function parsePercent(raw: string): number | null {
    const cleaned = raw.replace(/^\+/, '').replace(/%$/, '').trim();
    if (cleaned.length === 0) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }

  function parseRepeats(raw: string): number | null {
    const cleaned = raw.replace(/x$/i, '').trim();
    if (cleaned.length === 0) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }

  function commitStart(nextPct: number): void {
    const maxAllowed = Math.min(MAX_RAMP_START_PERCENT, targetPct - 1);
    const clamped = Math.max(
      MIN_RAMP_START_PERCENT,
      Math.min(maxAllowed, Math.round(nextPct)),
    );
    emitConfig({ start_ratio: Math.round(clamped) / 100 });
  }

  function commitEnd(nextPct: number): void {
    const minAllowed = Math.max(MIN_RAMP_TARGET_PERCENT, startPct + 1);
    const clamped = Math.max(
      minAllowed,
      Math.min(MAX_RAMP_TARGET_PERCENT, Math.round(nextPct)),
    );
    emitConfig({ target_ratio: Math.round(clamped) / 100 });
  }

  function commitStep(nextPct: number): void {
    const clamped = Math.max(
      MIN_RAMP_STEP_PERCENT,
      Math.min(MAX_RAMP_STEP_PERCENT, Math.round(nextPct)),
    );
    emitConfig({ step_ratio: clamped / 100 });
  }

  function commitRepeats(nextRepeats: number): void {
    const clamped = Math.max(
      MIN_REPEATS_PER_STEP,
      Math.min(MAX_REPEATS_PER_STEP, Math.round(nextRepeats)),
    );
    emitConfig({ repeats_per_step: clamped });
  }

  function handleBumpModeChange(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement)
      .value as LoopRepeatMode;
    emitConfig({ bump_mode: value });
  }

  function handleCompletionModeChange(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement)
      .value as RampCompletionMode;
    emitConfig({ completion_mode: value });
  }
</script>

<section
  class="ramp-panel"
  class:is-disabled={disabled}
  aria-label="Speed Ramp"
>
  <div class="ramp-header">
    <div class="ramp-header-left">
      <span class="ramp-glyph tabular-nums" aria-hidden="true">↗</span>
      <h2 class="ramp-title">SPEED RAMP</h2>
    </div>
    <div class="ramp-header-right">
      <span
        class="ramp-status-dot"
        class:is-active={snapshot.enabled && !disabled}
        title={snapshot.completed
          ? 'Complete'
          : snapshot.enabled
            ? 'Active'
            : 'Inactive'}
        aria-hidden="true"
      ></span>
      <button
        type="button"
        class="ramp-close-btn"
        aria-label="Turn off Speed Ramp"
        title="Turn off Speed Ramp"
        onclick={onClose}
      >
        ×
      </button>
    </div>
  </div>

  <div class="ramp-grid" title={editingLockedNote ?? undefined}>
    <div class="ramp-field">
      <span class="ramp-label">Start</span>
      <NumericScrubber
        value={startPct}
        min={MIN_RAMP_START_PERCENT}
        max={Math.min(MAX_RAMP_START_PERCENT, targetPct - 1)}
        step={5}
        fineStep={1}
        defaultValue={Math.min(
          Math.round(DEFAULT_RAMP_START_RATIO * 100),
          targetPct - 1,
        )}
        inputMode="numeric"
        formatValue={(v) => `${v}%`}
        formatEditValue={(v) => String(v)}
        parseValue={parsePercent}
        label="Start tempo"
        disabled={controlsDisabled}
        onCommit={commitStart}
      />
    </div>

    <div class="ramp-field">
      <span class="ramp-label">End</span>
      <NumericScrubber
        value={targetPct}
        min={Math.max(MIN_RAMP_TARGET_PERCENT, startPct + 1)}
        max={MAX_RAMP_TARGET_PERCENT}
        step={5}
        fineStep={1}
        defaultValue={Math.max(
          Math.round(DEFAULT_RAMP_TARGET_RATIO * 100),
          startPct + 1,
        )}
        inputMode="numeric"
        formatValue={(v) => `${v}%`}
        formatEditValue={(v) => String(v)}
        parseValue={parsePercent}
        label="End tempo"
        disabled={controlsDisabled}
        onCommit={commitEnd}
      />
    </div>

    <div class="ramp-field">
      <span class="ramp-label">Step</span>
      <NumericScrubber
        value={stepPct}
        min={MIN_RAMP_STEP_PERCENT}
        max={MAX_RAMP_STEP_PERCENT}
        step={1}
        fineStep={1}
        defaultValue={Math.round(DEFAULT_RAMP_STEP_RATIO * 100)}
        inputMode="numeric"
        formatValue={(v) => `+${v}%`}
        formatEditValue={(v) => String(v)}
        parseValue={parsePercent}
        label="Step size"
        disabled={controlsDisabled}
        onCommit={commitStep}
      />
    </div>

    <div class="ramp-field">
      <span class="ramp-label">Repeats</span>
      <NumericScrubber
        value={repeats}
        min={MIN_REPEATS_PER_STEP}
        max={MAX_REPEATS_PER_STEP}
        step={1}
        fineStep={1}
        defaultValue={DEFAULT_REPEATS_PER_STEP}
        inputMode="numeric"
        formatValue={(v) => `${v}x`}
        formatEditValue={(v) => String(v)}
        parseValue={parseRepeats}
        label="Repeats per step"
        disabled={controlsDisabled}
        onCommit={commitRepeats}
      />
    </div>

    <label class="ramp-field">
      <span class="ramp-label">On bump</span>
      <span class="ramp-select-wrap">
        <select
          class="ramp-select"
          aria-label="On bump"
          value={snapshot.config.bump_mode}
          disabled={controlsDisabled}
          onchange={handleBumpModeChange}
        >
          {#each BUMP_MODES as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
        <svg
          class="ramp-select-chevron"
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2.25 3.75L5 6.5L7.75 3.75"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    </label>

    <label class="ramp-field">
      <span class="ramp-label">Completion</span>
      <span class="ramp-select-wrap">
        <select
          class="ramp-select"
          aria-label="Completion"
          value={snapshot.config.completion_mode}
          disabled={controlsDisabled}
          onchange={handleCompletionModeChange}
        >
          {#each COMPLETION_MODES as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
        <svg
          class="ramp-select-chevron"
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2.25 3.75L5 6.5L7.75 3.75"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    </label>
  </div>

  {#if editingLockedNote}
    <p class="ramp-lock-note">{editingLockedNote}</p>
  {/if}

  <div class="ramp-footer">
    {#if useSegmentedBar}
      <div
        class="ramp-segments"
        style:grid-template-columns="repeat({totalPasses}, minmax(0, 1fr))"
        role="progressbar"
        aria-label="Speed Ramp progress"
        aria-valuenow={currentPass}
        aria-valuemin={0}
        aria-valuemax={totalPasses}
      >
        {#each segments as filled, idx (idx)}
          <span class="ramp-segment" class:is-filled={filled}></span>
        {/each}
      </div>
    {:else}
      <div
        class="ramp-bar-track"
        role="progressbar"
        aria-label="Speed Ramp progress"
        aria-valuenow={currentPass}
        aria-valuemin={0}
        aria-valuemax={totalPasses}
      >
        <span class="ramp-bar-fill" style:width="{progressPercent}%"></span>
      </div>
    {/if}

    <span
      class="ramp-readout tabular-nums"
      class:is-complete={snapshot.completed}
    >
      {statusReadout}
    </span>
  </div>
</section>

<style>
  .ramp-panel {
    flex: none;
    background: var(--color-surface-elevated);
    border-top: 1px solid var(--color-border-subtle);
    border-left: 1px solid var(--color-border-subtle);
    padding: var(--space-sm);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .ramp-panel.is-disabled {
    opacity: 0.65;
  }

  .ramp-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    padding-bottom: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .ramp-header-left,
  .ramp-header-right {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .ramp-glyph {
    font-size: var(--text-label-md-size);
    font-weight: 700;
    line-height: 1;
    color: var(--color-accent-step-ramp);
  }

  .ramp-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-accent-step-ramp);
  }

  .ramp-status-dot {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-full);
    background: var(--color-border-strong);
  }

  .ramp-status-dot.is-active {
    background: var(--color-accent-step-ramp);
  }

  .ramp-close-btn {
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-body-md-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .ramp-close-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .ramp-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-xs);
  }

  .ramp-field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .ramp-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    color: var(--color-ink-muted);
    line-height: var(--text-label-sm-line);
  }

  .ramp-field :global(.scrubber-wrap) {
    width: 100%;
  }

  .ramp-field :global(.scrubber),
  .ramp-field :global(.scrubber-input) {
    width: 100%;
    min-inline-size: 0;
    min-block-size: 28px;
    height: 28px;
    padding: 0 var(--space-sm);
    justify-content: flex-start;
    text-align: left;
    font-size: var(--text-keycap-size);
  }

  .ramp-select-wrap {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
  }

  .ramp-select {
    appearance: none;
    width: 100%;
    height: 28px;
    padding: 0 24px 0 var(--space-sm);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1.2;
    cursor: pointer;
  }

  .ramp-select-chevron {
    position: absolute;
    right: 8px;
    color: var(--color-ink-muted);
    pointer-events: none;
  }

  .ramp-select:hover:not(:disabled) {
    border-color: var(--color-border-strong);
  }

  .ramp-select:disabled {
    cursor: not-allowed;
    color: var(--color-ink-muted);
  }

  .ramp-lock-note {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    line-height: var(--text-label-sm-line);
    color: var(--color-ink-muted);
  }

  .ramp-footer {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding-top: var(--space-xs);
    border-top: 1px solid var(--color-border-subtle);
  }

  .ramp-segments {
    display: grid;
    gap: 4px;
  }

  .ramp-segment {
    height: 6px;
    border-radius: var(--radius-xs);
    background: var(--color-surface-panel);
    border: 1px solid var(--color-border-subtle);
  }

  .ramp-segment.is-filled {
    background: var(--color-accent-step-ramp);
    border-color: var(--color-accent-step-ramp);
  }

  .ramp-bar-track {
    width: 100%;
    height: 6px;
    border-radius: var(--radius-xs);
    background: var(--color-surface-panel);
    border: 1px solid var(--color-border-subtle);
    overflow: hidden;
  }

  .ramp-bar-fill {
    display: block;
    height: 100%;
    background: var(--color-accent-step-ramp);
  }

  .ramp-readout {
    font-size: var(--text-keycap-size);
    font-weight: 500;
    color: var(--color-accent-step-ramp);
    line-height: 1.2;
  }

  .ramp-readout.is-complete {
    font-weight: 600;
  }
</style>
