import type { Track } from './api';

const DRAG_ACTIVATION_THRESHOLD_PX = 6;

export interface TrackDragState {
  readonly track: Track;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly x: number;
  readonly y: number;
  readonly active: boolean;
  readonly targetSongId: string | null;
}

export interface TrackDragControllerOptions {
  onMoveTrack: (trackId: string, targetSongId: string) => void;
}

function findDropSongId(clientX: number, clientY: number): string | null {
  if (typeof document.elementsFromPoint !== 'function') {
    return null;
  }
  const elements = document.elementsFromPoint(clientX, clientY);
  for (const el of elements) {
    const songGroup = el.closest<HTMLElement>('[data-drop-song-id]');
    const songId = songGroup?.dataset.dropSongId ?? null;
    if (songId) {
      return songId;
    }
  }
  return null;
}

/**
 * Pointer-Events drag controller for moving tracks between songs.
 * Intentionally avoids HTML5 draggable so macOS WKWebView OS file drops
 * never intercept internal track drags.
 */
export class TrackDragController {
  #onMoveTrack: (trackId: string, targetSongId: string) => void;
  #stopListeners: (() => void) | null = null;
  #suppressNextClick = false;
  #suppressClickTimer: ReturnType<typeof setTimeout> | null = null;

  state = $state<TrackDragState | null>(null);

  constructor(options: TrackDragControllerOptions) {
    this.#onMoveTrack = options.onMoveTrack;
  }

  #clearSuppressClickTimer(): void {
    if (this.#suppressClickTimer !== null) {
      clearTimeout(this.#suppressClickTimer);
      this.#suppressClickTimer = null;
    }
  }

  #reset(): void {
    this.#stopListeners?.();
    this.#stopListeners = null;
    this.state = null;
  }

  consumeSuppressedClick(): boolean {
    if (!this.#suppressNextClick) {
      return false;
    }
    this.#suppressNextClick = false;
    this.#clearSuppressClickTimer();
    return true;
  }

  start(event: PointerEvent, track: Track): void {
    if (event.button !== 0) {
      return;
    }
    this.#reset();
    const pointerId = event.pointerId;
    this.state = {
      track,
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      active: false,
      targetSongId: null,
    };

    const handleMove = (moveEvent: PointerEvent) => {
      if (!this.state || moveEvent.pointerId !== pointerId) {
        return;
      }
      const dx = moveEvent.clientX - this.state.startX;
      const dy = moveEvent.clientY - this.state.startY;
      const active =
        this.state.active || Math.hypot(dx, dy) >= DRAG_ACTIVATION_THRESHOLD_PX;
      const hitSongId = active
        ? findDropSongId(moveEvent.clientX, moveEvent.clientY)
        : null;
      const targetSongId =
        hitSongId && hitSongId !== this.state.track.song_id ? hitSongId : null;
      this.state = {
        ...this.state,
        x: moveEvent.clientX,
        y: moveEvent.clientY,
        active,
        targetSongId,
      };
    };

    const handleUp = (upEvent: PointerEvent) => {
      if (!this.state || upEvent.pointerId !== pointerId) {
        return;
      }
      const finished = this.state;
      this.#reset();
      if (finished.active) {
        this.#clearSuppressClickTimer();
        this.#suppressNextClick = true;
        this.#suppressClickTimer = setTimeout(() => {
          this.#suppressNextClick = false;
          this.#suppressClickTimer = null;
        }, 0);
        if (
          finished.targetSongId &&
          finished.targetSongId !== finished.track.song_id
        ) {
          this.#onMoveTrack(finished.track.id, finished.targetSongId);
        }
      }
    };

    const handleCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) {
        this.#reset();
      }
    };

    const handleKeydown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        keyEvent.preventDefault();
        this.#reset();
      }
    };

    const handleBlur = () => {
      this.#reset();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('keydown', handleKeydown);

    this.#stopListeners = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('keydown', handleKeydown);
    };
  }

  dispose(): void {
    this.#clearSuppressClickTimer();
    this.#suppressNextClick = false;
    this.#reset();
  }
}

export function createTrackDragController(
  options: TrackDragControllerOptions,
): TrackDragController {
  return new TrackDragController(options);
}
