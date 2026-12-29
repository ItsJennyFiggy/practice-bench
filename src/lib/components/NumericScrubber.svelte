<script lang="ts">
  import { tick } from 'svelte';
  import { clampNumeric, isImeConfirmKey } from '../format';

  interface Props {
    value: number | null;
    min: number;
    max: number;
    step?: number;
    fineStep?: number;
    pixelsPerStep?: number;
    defaultValue?: number | null;
    placeholder?: string;
    inputMode?: 'decimal' | 'numeric' | 'text';
    formatValue?: (value: number) => string;
    formatEditValue?: (value: number) => string;
    parseValue?: (raw: string) => number | null;
    label: string;
    disabled?: boolean;
    clearOnZero?: boolean;
    onCommit: (next: number) => void;
    onClear?: () => void;
  }

  let {
    value,
    min,
    max,
    step = 1,
    fineStep = step,
    pixelsPerStep = 4,
    defaultValue,
    placeholder = '—',
    inputMode = 'decimal',
    formatValue = (v: number) => String(v),
    formatEditValue,
    parseValue = (raw: string) => {
      const parsed = Number(raw);
      return raw.length > 0 && Number.isFinite(parsed) ? parsed : null;
    },
    label,
    disabled = false,
    clearOnZero = false,
    onCommit,
    onClear,
  }: Props = $props();

  let editing = $state(false);
  let dragging = $state(false);
  let draft = $state('');
  let suppressCommit = false;
  let ignoreNextClick = false;
  let btnEl = $state<HTMLButtonElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let stopDragListeners: (() => void) | null = null;
  let pendingEditTimer: ReturnType<typeof setTimeout> | null = null;

  let displayText = $derived(value === null ? placeholder : formatValue(value));

  function clearPendingEdit(): void {
    if (pendingEditTimer !== null) {
      clearTimeout(pendingEditTimer);
      pendingEditTimer = null;
    }
  }

  $effect(() => {
    return () => {
      clearPendingEdit();
      stopDragListeners?.();
    };
  });

  $effect(() => {
    if (disabled) {
      clearPendingEdit();
      stopDragListeners?.();
      if (editing) {
        suppressCommit = true;
        closeEdit(false);
      }
    }
  });

  function roundStep(next: number): number {
    return Number(next.toFixed(6));
  }

  function stepBy(direction: -1 | 1, shiftKey: boolean): void {
    const base = value ?? clampNumeric(defaultValue ?? min, min, max);
    const delta = direction * (shiftKey ? fineStep : step);
    const clamped = clampNumeric(roundStep(base + delta), min, max);
    if (clamped !== value) {
      onCommit(clamped);
    }
  }

  function openEdit(): void {
    clearPendingEdit();
    if (disabled) {
      return;
    }
    suppressCommit = false;
    draft =
      value === null
        ? ''
        : formatEditValue
          ? formatEditValue(value)
          : formatValue(value);
    editing = true;
    void tick().then(() => {
      inputEl?.focus();
      inputEl?.select();
    });
  }

  function closeEdit(restoreFocus: boolean): void {
    editing = false;
    if (restoreFocus) {
      void tick().then(() => {
        btnEl?.focus();
      });
    }
  }

  function commitDraft(restoreFocus: boolean): void {
    if (disabled || !editing || suppressCommit) {
      return;
    }
    suppressCommit = true;
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      onClear?.();
    } else {
      const parsed = parseValue(trimmed);
      if (clearOnZero && parsed === 0) {
        onClear?.();
      } else if (parsed !== null && Number.isFinite(parsed)) {
        const clamped = clampNumeric(parsed, min, max);
        if (clamped !== value) {
          onCommit(clamped);
        }
      }
    }
    closeEdit(restoreFocus);
  }

  function cancelEdit(): void {
    if (!editing) {
      return;
    }
    suppressCommit = true;
    closeEdit(true);
  }

  function handlePointerDown(event: PointerEvent): void {
    if (disabled || editing || event.button !== 0) {
      return;
    }
    if (event.detail >= 2) {
      // Holding the second click of a double-click past 180 ms must not let
      // click 1's timer unmount the button before dblclick fires.
      clearPendingEdit();
    }
    // A new gesture disarms any stale trailing-click guard (a drag released
    // outside the button never produced a click to consume it).
    ignoreNextClick = false;
    const startX = event.clientX;
    const startY = event.clientY;
    let prevX = startX;
    let prevY = startY;
    let pendingPx = 0;
    let currentVal = value ?? clampNumeric(defaultValue ?? min, min, max);
    let moved = false;
    let lastCommitted = value;

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      stopDragListeners = null;
      dragging = false;
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (disabled) {
        cleanup();
        return;
      }
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!moved) {
        if (Math.hypot(dx, dy) < 4) {
          return;
        }
        moved = true;
        dragging = true;
        clearPendingEdit();
        pendingPx = dx - dy;
        prevX = moveEvent.clientX;
        prevY = moveEvent.clientY;
        try {
          btnEl?.setPointerCapture(moveEvent.pointerId);
        } catch {
          // Ignore environments without full pointer capture support.
        }
      } else {
        pendingPx += moveEvent.clientX - prevX - (moveEvent.clientY - prevY);
        prevX = moveEvent.clientX;
        prevY = moveEvent.clientY;
      }

      const unitPx = moveEvent.shiftKey ? pixelsPerStep * 4 : pixelsPerStep;
      const stepSize = moveEvent.shiftKey ? fineStep : step;
      const steps = Math.trunc(pendingPx / unitPx);
      if (steps !== 0) {
        pendingPx -= steps * unitPx;
        currentVal = clampNumeric(
          roundStep(currentVal + steps * stepSize),
          min,
          max,
        );
        if (currentVal !== lastCommitted) {
          lastCommitted = currentVal;
          onCommit(currentVal);
        }
      }
    };

    const onUp = (upEvent: PointerEvent) => {
      const wasDragged = moved;
      cleanup();
      // Guard only the trailing click that follows a drag-scrub; a plain
      // press must still open the editor from its click. The flag is
      // consumed by handleButtonClick or disarmed by the next pointerdown —
      // a microtask reset would clear it before the click task dispatches,
      // leaving the scrubber in edit mode after a drag.
      ignoreNextClick = wasDragged;
      if (wasDragged || disabled) {
        return;
      }
      if (defaultValue === undefined) {
        openEdit();
        return;
      }
      if (upEvent.detail >= 2) {
        clearPendingEdit();
        return;
      }
      clearPendingEdit();
      pendingEditTimer = setTimeout(() => {
        pendingEditTimer = null;
        openEdit();
      }, 180);
    };

    const onCancel = () => {
      cleanup();
    };

    stopDragListeners?.();
    stopDragListeners = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function handleButtonClick(event: MouseEvent): void {
    if (ignoreNextClick) {
      // Trailing click after a drag-scrub: consume the guard instead of
      // opening the editor.
      ignoreNextClick = false;
      return;
    }
    if (disabled || editing) {
      return;
    }
    // Pointer clicks (detail >= 1) are already handled by handlePointerDown's
    // onUp (immediately when defaultValue is undefined, or after the 180 ms
    // double-click window when defaultValue is set). Opening synchronously
    // here would unmount the button before dblclick can fire. Keyboard and
    // assistive activations (detail === 0) proceed immediately, and openEdit()
    // cancels any pending timer.
    if (event.detail > 0) {
      return;
    }
    openEdit();
  }

  function handleButtonKeyDown(event: KeyboardEvent): void {
    if (disabled) {
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepBy(1, event.shiftKey);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      event.preventDefault();
      stepBy(-1, event.shiftKey);
    } else if (event.key === 'Home') {
      event.preventDefault();
      if (value !== min) onCommit(min);
    } else if (event.key === 'End') {
      event.preventDefault();
      if (value !== max) onCommit(max);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openEdit();
    }
  }

  function handleInputKeyDown(event: KeyboardEvent): void {
    if (disabled) {
      return;
    }
    if (event.key === 'Enter') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      commitDraft(true);
    } else if (event.key === 'Escape') {
      if (isImeConfirmKey(event)) {
        return;
      }
      event.preventDefault();
      cancelEdit();
    }
  }

  function handleDoubleClick(): void {
    clearPendingEdit();
    if (disabled || defaultValue === undefined) {
      return;
    }
    if (editing) {
      suppressCommit = true;
      closeEdit(true);
    }
    if (defaultValue === null) {
      onClear?.();
      return;
    }
    const resetVal = clampNumeric(defaultValue, min, max);
    if (resetVal !== value) {
      onCommit(resetVal);
    }
  }
</script>

<span class="scrubber-wrap">
  {#if editing}
    <input
      bind:this={inputEl}
      type="text"
      inputmode={inputMode}
      class="scrubber-input tabular-nums"
      aria-label={label}
      {disabled}
      bind:value={draft}
      onkeydown={handleInputKeyDown}
      onblur={() => commitDraft(false)}
    />
  {:else}
    <button
      bind:this={btnEl}
      type="button"
      role="spinbutton"
      class="scrubber tabular-nums"
      class:is-dragging={dragging}
      class:is-placeholder={value === null}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value ?? undefined}
      aria-valuetext={displayText}
      {disabled}
      onpointerdown={handlePointerDown}
      onclick={handleButtonClick}
      onkeydown={handleButtonKeyDown}
      ondblclick={handleDoubleClick}
    >
      {displayText}
    </button>
  {/if}
</span>

<style>
  .scrubber-wrap {
    display: inline-flex;
    align-items: center;
  }

  .scrubber,
  .scrubber-input {
    min-inline-size: 48px;
    min-block-size: 30px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-size: var(--text-label-md-size);
    font-weight: 600;
    line-height: var(--text-label-md-line);
    text-align: center;
  }

  .scrubber {
    cursor: ew-resize;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }

  .scrubber.is-placeholder {
    color: var(--color-ink-muted);
  }

  .scrubber.is-dragging {
    border-color: var(--color-accent-primary);
  }

  .scrubber:disabled,
  .scrubber-input:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  @media (hover: hover) {
    .scrubber:not(:disabled):hover {
      background-color: var(--color-surface-hover);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .scrubber {
      transition:
        background-color var(--motion-state-change),
        border-color var(--motion-state-change);
    }
  }
</style>
