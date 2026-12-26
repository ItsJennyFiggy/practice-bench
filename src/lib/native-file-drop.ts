import type { DropTarget } from './drop-routing';

export interface NativeFileDropOptions {
  getActiveSongId: () => string | null;
  onHoverChange: (state: {
    songId: string | null;
    overStage: boolean;
    overLibraryRail: boolean;
  }) => void;
  onDrop: (paths: string[], target: DropTarget) => void;
}

function findDropHit(
  x: number,
  y: number,
): { songId: string | null; overLibraryRail: boolean } {
  const elements = document.elementsFromPoint(x, y);
  const songEl = elements
    .map((el) => el.closest<HTMLElement>('[data-drop-song-id]'))
    .find((el) => el !== null);
  if (songEl?.dataset.dropSongId) {
    return { songId: songEl.dataset.dropSongId, overLibraryRail: false };
  }
  const overLibraryRail = elements.some(
    (el) => el.closest('[data-drop-library]') !== null,
  );
  return { songId: null, overLibraryRail };
}

/**
 * Isolates the sole dynamic `@tauri-apps/api/webview` drag-and-drop hook in
 * the frontend. Returns a synchronous teardown function that also unlistens
 * if cleanup runs before `onDragDropEvent` resolves.
 */
export function installNativeFileDrop(
  options: NativeFileDropOptions,
): () => void {
  let disposed = false;
  let unlistenDrop: (() => void) | null = null;

  void (async () => {
    try {
      const { getCurrentWebview } = await import('@tauri-apps/api/webview');
      if (disposed) {
        return;
      }
      const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        if (disposed) {
          return;
        }
        const payload = event.payload;
        if (payload.type === 'over') {
          const { songId, overLibraryRail } = findDropHit(
            payload.position.x,
            payload.position.y,
          );
          options.onHoverChange({
            songId,
            overStage: songId === null && !overLibraryRail,
            overLibraryRail,
          });
        } else if (payload.type === 'leave') {
          options.onHoverChange({
            songId: null,
            overStage: false,
            overLibraryRail: false,
          });
        } else if (payload.type === 'drop') {
          const { songId, overLibraryRail } = findDropHit(
            payload.position.x,
            payload.position.y,
          );
          const activeSongId = options.getActiveSongId();
          const target: DropTarget = songId
            ? { kind: 'song', songId }
            : overLibraryRail
              ? { kind: 'library' }
              : activeSongId
                ? { kind: 'song', songId: activeSongId }
                : { kind: 'library' };
          options.onHoverChange({
            songId: null,
            overStage: false,
            overLibraryRail: false,
          });
          options.onDrop(payload.paths, target);
        }
      });
      if (disposed) {
        unlisten();
      } else {
        unlistenDrop = unlisten;
      }
    } catch {
      // Ignore in plain browser / unit test environments.
    }
  })();

  return () => {
    disposed = true;
    const unlisten = unlistenDrop;
    unlistenDrop = null;
    unlisten?.();
  };
}
