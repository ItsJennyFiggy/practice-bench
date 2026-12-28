import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from './api';
import { createTrackDragController } from './track-drag.svelte';

function makeTrack(id: string, songId: string, label: string): Track {
  return {
    id,
    song_id: songId,
    label,
    file_path: `/music/${id}.mp3`,
    file_size: 1024,
    fingerprint: `fp-${id}`,
    default_bpm: null,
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

function makePointerEvent(
  type: string,
  options: {
    clientX?: number;
    clientY?: number;
    pointerId?: number;
    button?: number;
  } = {},
): PointerEvent {
  const button = options.button ?? 0;
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button,
    buttons: type === 'pointerup' ? 0 : button === 2 ? 2 : 1,
    detail: type === 'pointerdown' || type === 'pointerup' ? 1 : 0,
    pointerId: options.pointerId ?? 1,
    clientX: options.clientX ?? 0,
    clientY: options.clientY ?? 0,
  });
}

describe('TrackDragController', () => {
  let originalElementsFromPoint: typeof document.elementsFromPoint | undefined;
  let sourceSongEl: HTMLElement;
  let targetSongEl: HTMLElement;

  beforeEach(() => {
    originalElementsFromPoint = document.elementsFromPoint;
    sourceSongEl = document.createElement('div');
    sourceSongEl.dataset.dropSongId = 's1';
    targetSongEl = document.createElement('div');
    targetSongEl.dataset.dropSongId = 's2';
    document.body.appendChild(sourceSongEl);
    document.body.appendChild(targetSongEl);
  });

  afterEach(() => {
    sourceSongEl.remove();
    targetSongEl.remove();
    if (originalElementsFromPoint !== undefined) {
      document.elementsFromPoint = originalElementsFromPoint;
    } else {
      delete (
        document as { elementsFromPoint?: typeof document.elementsFromPoint }
      ).elementsFromPoint;
    }
    vi.restoreAllMocks();
  });

  it('activates only after moving at the drag threshold, moves on drop, and suppresses the trailing click once', () => {
    const onMoveTrack = vi.fn();
    const drag = createTrackDragController({ onMoveTrack });
    const track = makeTrack('t1', 's1', 'Take 1');
    document.elementsFromPoint = vi.fn(() => [targetSongEl]);

    drag.start(
      makePointerEvent('pointerdown', { clientX: 10, clientY: 10 }),
      track,
    );
    expect(drag.state?.active).toBe(false);

    window.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 13, clientY: 14 }),
    );
    expect(drag.state?.active).toBe(false);
    expect(drag.state?.targetSongId).toBeNull();

    window.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 16, clientY: 10 }),
    );
    expect(drag.state?.active).toBe(true);
    expect(drag.state?.targetSongId).toBe('s2');

    window.dispatchEvent(
      makePointerEvent('pointerup', { clientX: 16, clientY: 10 }),
    );
    expect(drag.state).toBeNull();
    expect(onMoveTrack).toHaveBeenCalledWith('t1', 's2');
    expect(drag.consumeSuppressedClick()).toBe(true);
    expect(drag.consumeSuppressedClick()).toBe(false);
  });

  it('does not start dragging on a non-primary button press', () => {
    const onMoveTrack = vi.fn();
    const drag = createTrackDragController({ onMoveTrack });
    const track = makeTrack('t1', 's1', 'Take 1');

    drag.start(
      makePointerEvent('pointerdown', { button: 2, clientX: 10, clientY: 10 }),
      track,
    );
    expect(drag.state).toBeNull();
  });

  it('ignores pointer movement and release from another pointer while a drag is active', () => {
    const onMoveTrack = vi.fn();
    const drag = createTrackDragController({ onMoveTrack });
    const track = makeTrack('t1', 's1', 'Take 1');
    document.elementsFromPoint = vi.fn(() => [targetSongEl]);

    drag.start(
      makePointerEvent('pointerdown', {
        pointerId: 1,
        clientX: 10,
        clientY: 10,
      }),
      track,
    );
    window.dispatchEvent(
      makePointerEvent('pointermove', {
        pointerId: 2,
        clientX: 40,
        clientY: 40,
      }),
    );
    expect(drag.state?.active).toBe(false);

    window.dispatchEvent(
      makePointerEvent('pointerup', { pointerId: 2, clientX: 40, clientY: 40 }),
    );
    expect(drag.state).not.toBeNull();

    // Positive control: the owning pointer completes the drag.
    window.dispatchEvent(
      makePointerEvent('pointermove', {
        pointerId: 1,
        clientX: 40,
        clientY: 40,
      }),
    );
    window.dispatchEvent(
      makePointerEvent('pointerup', { pointerId: 1, clientX: 40, clientY: 40 }),
    );
    expect(onMoveTrack).toHaveBeenCalledWith('t1', 's2');
    drag.dispose();
  });

  it('when the window loses focus or dragging ends early, cancels the active drag and leaves later drags responding once per move', async () => {
    const onMoveTrack = vi.fn();
    const drag = createTrackDragController({ onMoveTrack });
    const track = makeTrack('t1', 's1', 'Take 1');
    const elementsSpy = vi.fn(() => [targetSongEl]);
    document.elementsFromPoint = elementsSpy;

    // Positive control: blur cancels an active drag before release.
    drag.start(
      makePointerEvent('pointerdown', { clientX: 0, clientY: 0 }),
      track,
    );
    window.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 20, clientY: 0 }),
    );
    expect(drag.state?.active).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(drag.state).toBeNull();

    // Start a second drag after blur: leaked listeners would fire twice per move.
    elementsSpy.mockClear();
    onMoveTrack.mockClear();
    drag.start(
      makePointerEvent('pointerdown', { clientX: 0, clientY: 0 }),
      track,
    );
    window.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 20, clientY: 0 }),
    );
    expect(drag.state?.active).toBe(true);
    expect(elementsSpy).toHaveBeenCalledTimes(1);

    // Dispose mid-drag removes listeners and clears drag state.
    drag.dispose();
    expect(drag.state).toBeNull();

    // Start a third drag after dispose: leaked listeners would fire more than once.
    elementsSpy.mockClear();
    onMoveTrack.mockClear();
    drag.start(
      makePointerEvent('pointerdown', { clientX: 0, clientY: 0 }),
      track,
    );
    window.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 40, clientY: 0 }),
    );
    window.dispatchEvent(
      makePointerEvent('pointerup', { clientX: 40, clientY: 0 }),
    );
    await vi.waitFor(() => {
      expect(elementsSpy).toHaveBeenCalledTimes(1);
      expect(onMoveTrack).toHaveBeenCalledTimes(1);
    });
  });

  it('allows the next click through when torn down after a completed drag', () => {
    const onMoveTrack = vi.fn();
    const drag = createTrackDragController({ onMoveTrack });
    const track = makeTrack('t1', 's1', 'Take 1');
    document.elementsFromPoint = vi.fn(() => [targetSongEl]);

    drag.start(
      makePointerEvent('pointerdown', { clientX: 0, clientY: 0 }),
      track,
    );
    window.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 20, clientY: 0 }),
    );
    window.dispatchEvent(
      makePointerEvent('pointerup', { clientX: 20, clientY: 0 }),
    );
    expect(onMoveTrack).toHaveBeenCalledTimes(1);

    drag.dispose();
    expect(drag.consumeSuppressedClick()).toBe(false);
  });
});
