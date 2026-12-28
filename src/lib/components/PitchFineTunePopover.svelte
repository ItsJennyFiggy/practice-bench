<script lang="ts">
  import { tick } from 'svelte';
  import {
    DEFAULT_FINE_TUNE_CENTS,
    DEFAULT_PITCH_SEMITONES,
    FINE_TUNE_FINE_STEP_CENTS,
    FINE_TUNE_STEP_CENTS,
    MAX_FINE_TUNE_CENTS,
    MAX_PITCH_SEMITONES,
    MIN_FINE_TUNE_CENTS,
    MIN_PITCH_SEMITONES,
    formatCents,
    formatSemitones,
    isDefaultPitch,
  } from '../playback-dsp';
  import NumericScrubber from './NumericScrubber.svelte';

  interface Props {
    triggerEl: HTMLButtonElement | null;
    pitchSemitones: number;
    fineTuneCents: number;
    onChangePitch: (pitchSemitones: number, fineTuneCents: number) => void;
    onClose: () => void;
  }

  let {
    triggerEl,
    pitchSemitones,
    fineTuneCents,
    onChangePitch,
    onClose,
  }: Props = $props();

  let popoverPosition = $state({ top: 56, left: 480, caretLeft: 108 });
  let popoverEl = $state<HTMLElement | null>(null);
  let canReset = $derived(!isDefaultPitch(pitchSemitones, fineTuneCents));

  function clampInt(raw: number, min: number, max: number): number {
    return Number.isFinite(raw)
      ? Math.max(min, Math.min(max, Math.round(raw)))
      : 0;
  }

  function parseSignedInt(raw: string): number | null {
    const cleaned = raw.replace(/(?:st|¢|ct)$/i, '').trim();
    if (cleaned.length === 0) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }

  function commitSemitones(next: number): void {
    const clamped = clampInt(next, MIN_PITCH_SEMITONES, MAX_PITCH_SEMITONES);
    if (clamped !== pitchSemitones) {
      onChangePitch(clamped, fineTuneCents);
    }
  }

  function commitCents(next: number): void {
    const clamped = clampInt(next, MIN_FINE_TUNE_CENTS, MAX_FINE_TUNE_CENTS);
    if (clamped !== fineTuneCents) {
      onChangePitch(pitchSemitones, clamped);
    }
  }

  function resetPitch(): void {
    onChangePitch(DEFAULT_PITCH_SEMITONES, DEFAULT_FINE_TUNE_CENTS);
  }

  function syncPopoverPosition(): void {
    const rect = triggerEl?.getBoundingClientRect();
    const width = 236;
    if (!rect || rect.width === 0) {
      popoverPosition = { top: 56, left: 480, caretLeft: 108 };
      return;
    }
    const estimatedHeight = popoverEl?.offsetHeight || 168;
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
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        const trigger = triggerEl;
        onClose();
        trigger?.focus();
      }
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
  class="pitch-popover"
  role="dialog"
  aria-label="Pitch and fine-tune"
  style:top="{popoverPosition.top}px"
  style:left="{popoverPosition.left}px"
>
  <span
    class="popover-caret"
    style:left="{popoverPosition.caretLeft}px"
    aria-hidden="true"
  ></span>

  <div class="popover-header">
    <h3 class="popover-title">PITCH &amp; FINE-TUNE</h3>
    <button
      type="button"
      class="reset-pitch-btn"
      disabled={!canReset}
      onclick={resetPitch}
    >
      Reset
    </button>
  </div>

  <div class="control-row">
    <span class="control-label" id="pitch-popover-st-label">Semitones</span>
    <div class="stepper" role="group" aria-labelledby="pitch-popover-st-label">
      <button
        type="button"
        class="stepper-btn"
        aria-label="Decrease semitones"
        disabled={pitchSemitones <= MIN_PITCH_SEMITONES}
        onclick={() => commitSemitones(pitchSemitones - 1)}
      >
        −
      </button>
      <NumericScrubber
        value={pitchSemitones}
        min={MIN_PITCH_SEMITONES}
        max={MAX_PITCH_SEMITONES}
        step={1}
        fineStep={1}
        defaultValue={DEFAULT_PITCH_SEMITONES}
        formatValue={formatSemitones}
        formatEditValue={(v) => String(v)}
        parseValue={parseSignedInt}
        label="Pitch semitones"
        onCommit={commitSemitones}
      />
      <button
        type="button"
        class="stepper-btn"
        aria-label="Increase semitones"
        disabled={pitchSemitones >= MAX_PITCH_SEMITONES}
        onclick={() => commitSemitones(pitchSemitones + 1)}
      >
        +
      </button>
    </div>
  </div>

  <div class="control-group">
    <div class="control-row">
      <span class="control-label" id="pitch-popover-ct-label">Fine-tune</span>
      <div
        class="stepper"
        role="group"
        aria-labelledby="pitch-popover-ct-label"
      >
        <button
          type="button"
          class="stepper-btn"
          aria-label="Decrease fine-tune"
          disabled={fineTuneCents <= MIN_FINE_TUNE_CENTS}
          onclick={(event) =>
            commitCents(
              fineTuneCents -
                (event.shiftKey
                  ? FINE_TUNE_FINE_STEP_CENTS
                  : FINE_TUNE_STEP_CENTS),
            )}
        >
          −
        </button>
        <NumericScrubber
          value={fineTuneCents}
          min={MIN_FINE_TUNE_CENTS}
          max={MAX_FINE_TUNE_CENTS}
          step={FINE_TUNE_STEP_CENTS}
          fineStep={FINE_TUNE_FINE_STEP_CENTS}
          defaultValue={DEFAULT_FINE_TUNE_CENTS}
          formatValue={formatCents}
          formatEditValue={(v) => String(v)}
          parseValue={parseSignedInt}
          label="Fine-tune cents"
          onCommit={commitCents}
        />
        <button
          type="button"
          class="stepper-btn"
          aria-label="Increase fine-tune"
          disabled={fineTuneCents >= MAX_FINE_TUNE_CENTS}
          onclick={(event) =>
            commitCents(
              fineTuneCents +
                (event.shiftKey
                  ? FINE_TUNE_FINE_STEP_CENTS
                  : FINE_TUNE_STEP_CENTS),
            )}
        >
          +
        </button>
      </div>
    </div>

    <input
      id="fine-tune-slider"
      type="range"
      class="cents-slider"
      min={MIN_FINE_TUNE_CENTS}
      max={MAX_FINE_TUNE_CENTS}
      step="1"
      value={fineTuneCents}
      aria-label="Fine-tune cents slider"
      aria-valuetext={formatCents(fineTuneCents)}
      oninput={(event) => commitCents(Number(event.currentTarget.value))}
    />
  </div>
</section>

<style>
  .pitch-popover {
    position: fixed;
    z-index: 50;
    width: 236px;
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

  .reset-pitch-btn {
    height: 24px;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .reset-pitch-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .reset-pitch-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .control-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .control-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
  }

  .control-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-muted);
    white-space: nowrap;
  }

  .stepper {
    display: inline-flex;
    align-items: stretch;
    height: 28px;
    flex: none;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--color-surface-canvas);
  }

  .stepper-btn {
    width: 24px;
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

  .stepper-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .stepper-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .stepper-btn:first-child {
    border-right: 1px solid var(--color-border-subtle);
  }

  .stepper-btn:last-child {
    border-left: 1px solid var(--color-border-subtle);
  }

  .stepper :global(.scrubber-wrap) {
    display: inline-flex;
    align-items: stretch;
  }

  .stepper :global(.scrubber),
  .stepper :global(.scrubber-input) {
    min-inline-size: 56px;
    min-block-size: 0;
    height: auto;
    padding: 0 var(--space-xs);
    border: 0;
    border-radius: 0;
    background: transparent;
    font-size: var(--text-keycap-size);
  }

  .cents-slider {
    width: 100%;
    appearance: none;
    margin: 0;
    height: 20px;
    background: transparent;
    cursor: pointer;
  }

  .cents-slider::-webkit-slider-runnable-track {
    height: 6px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    background: var(--color-surface-panel);
  }

  .cents-slider::-webkit-slider-thumb {
    appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -4px;
    border: 1px solid var(--color-surface-canvas);
    border-radius: var(--radius-full);
    background: var(--color-accent-primary);
  }

  .cents-slider::-moz-range-track {
    height: 6px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    background: var(--color-surface-panel);
  }

  .cents-slider::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border: 1px solid var(--color-surface-canvas);
    border-radius: var(--radius-full);
    background: var(--color-accent-primary);
  }
</style>
