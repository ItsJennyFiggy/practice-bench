<script lang="ts">
  import { tick } from 'svelte';
  import type { LoopBounds, LoopRepeatMode, LoopSettings } from '../api';
  import { formatTimecode, isImeConfirmKey } from '../format';
  import {
    DEFAULT_LOOP_COUNT_IN_BEATS,
    DEFAULT_LOOP_GAP_MS,
    MAX_LOOP_COUNT_IN_BEATS,
    MAX_LOOP_GAP_MS,
    MIN_LOOP_COUNT_IN_BEATS,
    MIN_LOOP_GAP_MS,
  } from '../loop-contract';
  import NumericScrubber from './NumericScrubber.svelte';

  interface Props {
    triggerEl: HTMLButtonElement | null;
    settings: LoopSettings;
    bounds: LoopBounds | null;
    loopBpm: number;
    onUpdateSettings: (settings: LoopSettings) => void;
    onClearBounds: () => void;
    onClose: () => void;
  }

  let {
    triggerEl,
    settings,
    bounds,
    loopBpm,
    onUpdateSettings,
    onClearBounds,
    onClose,
  }: Props = $props();

  const REPEAT_MODES: readonly { value: LoopRepeatMode; label: string }[] = [
    { value: 'seamless', label: 'Seamless' },
    { value: 'gap', label: 'Gap' },
    { value: 'count_in', label: 'Count-In' },
  ];

  let popoverPosition = $state({ top: 56, left: 480, caretLeft: 108 });
  let popoverEl = $state<HTMLElement | null>(null);

  let loopDurationMs = $derived(
    bounds ? Math.max(0, bounds.end_ms - bounds.start_ms) : null,
  );

  function selectMode(mode: LoopRepeatMode): void {
    if (mode !== settings.repeat_mode) {
      onUpdateSettings({ ...settings, repeat_mode: mode });
    }
  }

  function commitGapMs(next: number): void {
    const clamped = Math.max(
      MIN_LOOP_GAP_MS,
      Math.min(MAX_LOOP_GAP_MS, Math.round(next)),
    );
    if (clamped !== settings.gap_ms) {
      onUpdateSettings({ ...settings, gap_ms: clamped });
    }
  }

  function commitCountInBeats(next: number): void {
    const clamped = Math.max(
      MIN_LOOP_COUNT_IN_BEATS,
      Math.min(MAX_LOOP_COUNT_IN_BEATS, Math.round(next)),
    );
    if (clamped !== settings.count_in_beats) {
      onUpdateSettings({ ...settings, count_in_beats: clamped });
    }
  }

  function parseInteger(raw: string): number | null {
    const cleaned = raw.trim();
    if (cleaned.length === 0) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }

  function syncPopoverPosition(): void {
    const rect = triggerEl?.getBoundingClientRect();
    const width = 256;
    if (!rect || rect.width === 0) {
      popoverPosition = { top: 56, left: 480, caretLeft: 108 };
      return;
    }
    const estimatedHeight = popoverEl?.offsetHeight || 220;
    const center = rect.left + rect.width / 2;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - width - 8, center - width / 2),
    );
    const caretLeft = Math.max(14, Math.min(width - 24, center - left - 5));
    const maxTop = Math.max(8, window.innerHeight - estimatedHeight - 8);
    popoverPosition = {
      top: Math.min(maxTop, rect.bottom + 8),
      left,
      caretLeft,
    };
  }

  $effect(() => {
    void triggerEl;
    syncPopoverPosition();
    let cancelled = false;
    void tick().then(() => {
      if (!cancelled) {
        syncPopoverPosition();
      }
    });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (popoverEl?.contains(target) || triggerEl?.contains(target)) {
        return;
      }
      onClose();
    };
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isImeConfirmKey(event)) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        popoverEl?.contains(target) &&
        target.matches('.scrubber-input')
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const trigger = triggerEl;
      onClose();
      trigger?.focus();
    };
    const handleResize = () => syncPopoverPosition();
    window.addEventListener('pointerdown', handleOutside, { capture: true });
    window.addEventListener('keydown', handleKeydown, { capture: true });
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pointerdown', handleOutside, {
        capture: true,
      });
      window.removeEventListener('keydown', handleKeydown, { capture: true });
      window.removeEventListener('resize', handleResize);
    };
  });
</script>

<section
  bind:this={popoverEl}
  class="loop-popover"
  role="dialog"
  aria-label="Loop settings"
  style:top="{popoverPosition.top}px"
  style:left="{popoverPosition.left}px"
>
  <span
    class="popover-caret"
    style:left="{popoverPosition.caretLeft}px"
    aria-hidden="true"
  ></span>

  <div class="popover-header">
    <h3 class="popover-title">LOOP SETTINGS</h3>
    <span class="loop-duration tabular-nums">
      {loopDurationMs !== null ? formatTimecode(loopDurationMs) : '—'}
    </span>
  </div>

  <div class="control-group">
    <span class="control-label" id="loop-repeat-mode-label">
      Between repeats
    </span>
    <div
      class="mode-segmented"
      role="group"
      aria-labelledby="loop-repeat-mode-label"
    >
      {#each REPEAT_MODES as mode (mode.value)}
        {@const selected = settings.repeat_mode === mode.value}
        <button
          type="button"
          class="mode-btn"
          class:is-selected={selected}
          aria-pressed={selected}
          onclick={() => selectMode(mode.value)}
        >
          {mode.label}
        </button>
      {/each}
    </div>
  </div>

  <div class="fields-grid">
    {#if settings.repeat_mode === 'gap'}
      <div class="field">
        <span class="control-label">Gap ms</span>
        <NumericScrubber
          value={settings.gap_ms}
          min={MIN_LOOP_GAP_MS}
          max={MAX_LOOP_GAP_MS}
          step={100}
          fineStep={50}
          defaultValue={DEFAULT_LOOP_GAP_MS}
          inputMode="numeric"
          formatValue={(v) => String(v)}
          formatEditValue={(v) => String(v)}
          parseValue={parseInteger}
          label="Gap milliseconds"
          onCommit={commitGapMs}
        />
      </div>
    {:else if settings.repeat_mode === 'count_in'}
      <div class="field">
        <span class="control-label">Beats</span>
        <NumericScrubber
          value={settings.count_in_beats}
          min={MIN_LOOP_COUNT_IN_BEATS}
          max={MAX_LOOP_COUNT_IN_BEATS}
          step={1}
          fineStep={1}
          defaultValue={DEFAULT_LOOP_COUNT_IN_BEATS}
          inputMode="numeric"
          formatValue={(v) => String(v)}
          formatEditValue={(v) => String(v)}
          parseValue={parseInteger}
          label="Count-in beats"
          onCommit={commitCountInBeats}
        />
      </div>
    {/if}
    <div class="field">
      <span class="control-label" id="loop-bpm-label">Loop BPM</span>
      <span class="bpm-readout tabular-nums" aria-labelledby="loop-bpm-label">
        {Math.round(loopBpm)}
      </span>
    </div>
  </div>

  <div class="popover-footer">
    <button
      type="button"
      class="clear-bounds-btn"
      disabled={bounds === null}
      onclick={onClearBounds}
    >
      Clear A–B bounds
    </button>
  </div>
</section>

<style>
  .loop-popover {
    position: fixed;
    z-index: 50;
    width: 256px;
    background: var(--color-surface-elevated);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-lg);
    padding: var(--space-sm);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .popover-caret {
    position: absolute;
    top: -5px;
    width: 10px;
    height: 10px;
    transform: rotate(45deg);
    background: var(--color-surface-elevated);
    border-top: 1px solid var(--color-border-strong);
    border-left: 1px solid var(--color-border-strong);
  }

  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
    padding-bottom: var(--space-xs);
  }

  .popover-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
    color: var(--color-ink-subtle);
  }

  .loop-duration {
    font-size: var(--text-keycap-size);
    color: var(--color-accent-loop);
  }

  .control-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .control-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-muted);
    white-space: nowrap;
  }

  .mode-segmented {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
  }

  .mode-btn {
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
  }

  .mode-btn:hover {
    color: var(--color-ink-primary);
  }

  .mode-btn.is-selected {
    background: color-mix(in srgb, var(--color-accent-loop) 16%, transparent);
    border-color: var(--color-accent-loop);
    color: var(--color-accent-loop);
    font-weight: 600;
  }

  .fields-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-xs);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .bpm-readout {
    display: flex;
    align-items: center;
    height: 30px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-size: var(--text-keycap-size);
  }

  .popover-footer {
    border-top: 1px solid var(--color-border-subtle);
    padding-top: var(--space-xs);
  }

  .clear-bounds-btn {
    width: 100%;
    height: 26px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .clear-bounds-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .clear-bounds-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
