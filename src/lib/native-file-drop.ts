import type { DropTarget } from './drop-routing';

export interface NativeFileDropOptions {
  getActiveSongId: () => string | null;
  onHoverChange: (state: { songId: string | null; overStage: boolean }) => void;
  onDrop: (paths: string[], target: DropTarget) => void;
}

function findDropSongId(x: number, y: number): string | null {
  const elements = document.elementsFromPoint(x, y);
  const songEl = elements
    .map((el) => el.closest<HTMLElement>('[data-drop-song-id]'))
    .find((el) => el !== null);
  return songEl?.dataset.dropSongId ?? null;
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
          const songId = findDropSongId(payload.position.x, payload.position.y);
          options.onHoverChange({ songId, overStage: songId === null });
        } else if (payload.type === 'leave') {
          options.onHoverChange({ songId: null, overStage: false });
        } else if (payload.type === 'drop') {
          const songId = findDropSongId(payload.position.x, payload.position.y);
          const activeSongId = options.getActiveSongId();
          const target: DropTarget = songId
            ? { kind: 'song', songId }
            : activeSongId
              ? { kind: 'song', songId: activeSongId }
              : { kind: 'library' };
          options.onHoverChange({ songId: null, overStage: false });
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
