import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../api';
import ConfirmDialog, {
  type PendingConfirmation,
} from './ConfirmDialog.svelte';

function makeTrack(id = 't1'): Track {
  return {
    id,
    song_id: 's1',
    label: 'Original Master',
    file_path: `/music/${id}.flac`,
    file_size: 2048,
    fingerprint: `fp-${id}-0123456789abcdef`,
    default_bpm: 112,
    volume_override: null,
    tempo_ratio: null,
    pitch_semitones: null,
    fine_tune_cents: null,
    loop_start_ms: null,
    loop_end_ms: null,
    loop_repeat_mode: null,
    loop_gap_ms: null,
    loop_count_in_beats: null,
    ramp_start_ratio: null,
    ramp_target_ratio: null,
    ramp_step_ratio: null,
    ramp_repeats_per_step: null,
    ramp_bump_mode: null,
    ramp_completion_mode: null,
    sort_order: 0,
    created_at: 100,
    updated_at: 100,
  };
}

function makeDeleteConfirmation(): PendingConfirmation {
  return {
    kind: 'delete-last-track',
    track: makeTrack(),
    songTitle: 'Solo Piece',
  };
}

describe('ConfirmDialog', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    target = document.getElementById('root')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.restoreAllMocks();
  });

  it('when Escape cancels the confirmation dialog, calls onCancel and returns focus to the previously focused element', () => {
    const triggerBtn = document.createElement('button');
    triggerBtn.textContent = 'Remove version';
    document.body.appendChild(triggerBtn);
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const props = $state<{
      confirmation: PendingConfirmation | null;
      onCancel: () => void;
      onConfirm: (pending: PendingConfirmation) => void;
    }>({
      confirmation: null,
      onCancel: () => {
        onCancel();
        props.confirmation = null;
      },
      onConfirm,
    });

    mounted = mount(ConfirmDialog, { target, props });
    flushSync();

    props.confirmation = makeDeleteConfirmation();
    flushSync();

    const dialog = target.querySelector<HTMLDialogElement>('dialog')!;
    expect(dialog.open).toBe(true);
    const cancelBtn =
      target.querySelector<HTMLButtonElement>('.dialog-cancel-btn')!;
    cancelBtn.focus();
    expect(document.activeElement).toBe(cancelBtn);

    const cancelEvent = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancelEvent);
    flushSync();

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('when the previously focused trigger was removed before closing, moves focus to a fallback button in the studio shell', () => {
    const rail = document.createElement('div');
    rail.id = 'songs-rail';
    const fallbackBtn = document.createElement('button');
    fallbackBtn.textContent = 'Import audio';
    rail.appendChild(fallbackBtn);
    document.body.appendChild(rail);

    const triggerBtn = document.createElement('button');
    triggerBtn.textContent = 'Delete version';
    document.body.appendChild(triggerBtn);
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    const onCancel = vi.fn();
    const props = $state<{
      confirmation: PendingConfirmation | null;
      onCancel: () => void;
      onConfirm: (pending: PendingConfirmation) => void;
    }>({
      confirmation: null,
      onCancel: () => {
        onCancel();
        props.confirmation = null;
      },
      onConfirm: vi.fn(),
    });

    mounted = mount(ConfirmDialog, { target, props });
    flushSync();

    props.confirmation = makeDeleteConfirmation();
    flushSync();

    // Detach the original trigger while the dialog is open.
    triggerBtn.remove();

    target.querySelector<HTMLButtonElement>('.dialog-cancel-btn')!.click();
    flushSync();

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(fallbackBtn);
  });

  it('when Confirm is clicked and the dialog close event fires asynchronously before confirmation clears, calls onConfirm without calling onCancel', async () => {
    const pending = makeDeleteConfirmation();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const props = $state<{
      confirmation: PendingConfirmation | null;
      onCancel: () => void;
      onConfirm: (next: PendingConfirmation) => void;
    }>({
      confirmation: pending,
      onCancel,
      onConfirm,
    });

    mounted = mount(ConfirmDialog, { target, props });
    flushSync();

    const dialog = target.querySelector<HTMLDialogElement>('dialog')!;
    expect(dialog.open).toBe(true);

    // Mirror real browser HTMLDialogElement.close() behavior: clears `open`
    // immediately and dispatches the `close` event asynchronously on a
    // subsequent task/microtask, while `confirmation` has not cleared yet.
    dialog.close = vi.fn(() => {
      dialog.removeAttribute('open');
      queueMicrotask(() => {
        dialog.dispatchEvent(new Event('close'));
      });
    });

    target.querySelector<HTMLButtonElement>('.dialog-confirm-btn')!.click();
    await tick();
    await tick();

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(pending);
    expect(onCancel).not.toHaveBeenCalled();

    // Positive control: a non-programmatic close while confirmation is open
    // still invokes onCancel.
    dialog.dispatchEvent(new Event('close'));
    await vi.waitFor(() => {
      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });
});
