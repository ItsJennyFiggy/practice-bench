import { PhysicalPosition } from '@tauri-apps/api/dpi';
import type { Event, EventCallback, UnlistenFn } from '@tauri-apps/api/event';
import type { DragDropEvent } from '@tauri-apps/api/webview';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installNativeFileDrop } from './native-file-drop';

const webviewMock = vi.hoisted(() => ({
  onDragDropEvent:
    vi.fn<(handler: EventCallback<DragDropEvent>) => Promise<UnlistenFn>>(),
}));

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: webviewMock.onDragDropEvent,
  }),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeDropEvent(payload: DragDropEvent): Event<DragDropEvent> {
  return {
    event: 'tauri://drag-drop',
    id: 1,
    payload,
  };
}

describe('installNativeFileDrop', () => {
  let originalElementsFromPoint: PropertyDescriptor | undefined;
  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    originalElementsFromPoint = Object.getOwnPropertyDescriptor(
      document,
      'elementsFromPoint',
    );
    document.body.innerHTML = '';
    webviewMock.onDragDropEvent.mockReset();
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = '';
    if (originalElementsFromPoint !== undefined) {
      Object.defineProperty(
        document,
        'elementsFromPoint',
        originalElementsFromPoint,
      );
    } else {
      delete (
        document as { elementsFromPoint?: typeof document.elementsFromPoint }
      ).elementsFromPoint;
    }
    vi.restoreAllMocks();
  });

  it('when dragging over, leaving, and dropping on a song row, highlights that song and routes dropped files to it', async () => {
    let handler: EventCallback<DragDropEvent> | null = null;
    webviewMock.onDragDropEvent.mockImplementation(async (cb) => {
      handler = cb;
      return () => {};
    });

    const row = document.createElement('div');
    row.dataset.dropSongId = 'song-42';
    const child = document.createElement('span');
    row.appendChild(child);
    document.body.appendChild(row);

    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      writable: true,
      value: vi.fn(() => [child]),
    });

    const onHoverChange = vi.fn();
    const onDrop = vi.fn();
    cleanup = installNativeFileDrop({
      getActiveSongId: () => 'active-song',
      onHoverChange,
      onDrop,
    });

    await vi.waitFor(() => {
      expect(handler).not.toBeNull();
    });

    handler!(
      makeDropEvent({
        type: 'over',
        position: new PhysicalPosition(24, 48),
      }),
    );
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: 'song-42',
      overStage: false,
    });

    handler!(makeDropEvent({ type: 'leave' }));
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: null,
      overStage: false,
    });

    handler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/take1.flac'],
        position: new PhysicalPosition(24, 48),
      }),
    );
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: null,
      overStage: false,
    });
    expect(onDrop).toHaveBeenCalledWith(['/music/take1.flac'], {
      kind: 'song',
      songId: 'song-42',
    });
  });

  it('when dropping files away from any song row, falls back to the active song and then to the library when no song is open', async () => {
    let handler: EventCallback<DragDropEvent> | null = null;
    webviewMock.onDragDropEvent.mockImplementation(async (cb) => {
      handler = cb;
      return () => {};
    });

    const stage = document.createElement('main');
    document.body.appendChild(stage);
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      writable: true,
      value: vi.fn(() => [stage]),
    });

    let activeSongId: string | null = 'song-active';
    const onHoverChange = vi.fn();
    const onDrop = vi.fn();
    cleanup = installNativeFileDrop({
      getActiveSongId: () => activeSongId,
      onHoverChange,
      onDrop,
    });

    await vi.waitFor(() => {
      expect(handler).not.toBeNull();
    });

    handler!(
      makeDropEvent({
        type: 'over',
        position: new PhysicalPosition(300, 200),
      }),
    );
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: null,
      overStage: true,
    });

    handler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/version.wav'],
        position: new PhysicalPosition(300, 200),
      }),
    );
    expect(onDrop).toHaveBeenLastCalledWith(['/music/version.wav'], {
      kind: 'song',
      songId: 'song-active',
    });

    activeSongId = null;
    handler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/new-song.mp3'],
        position: new PhysicalPosition(300, 200),
      }),
    );
    expect(onDrop).toHaveBeenLastCalledWith(['/music/new-song.mp3'], {
      kind: 'library',
    });
  });

  it('when unmounted while drag-and-drop registration is still pending, unsubscribes once registration resolves and ignores late events', async () => {
    const registration = deferred<UnlistenFn>();
    let registeredHandler: EventCallback<DragDropEvent> | null = null;
    const unlisten = vi.fn();

    webviewMock.onDragDropEvent.mockImplementation((cb) => {
      registeredHandler = cb;
      return registration.promise;
    });

    const stage = document.createElement('main');
    document.body.appendChild(stage);
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      writable: true,
      value: vi.fn(() => [stage]),
    });

    // Positive control: an active subscription delivers events to handlers.
    const liveOnDrop = vi.fn();
    const liveUnlisten = vi.fn();
    let liveHandler: EventCallback<DragDropEvent> | null = null;
    webviewMock.onDragDropEvent.mockImplementationOnce(async (cb) => {
      liveHandler = cb;
      return liveUnlisten;
    });
    const disposeLive = installNativeFileDrop({
      getActiveSongId: () => null,
      onHoverChange: vi.fn(),
      onDrop: liveOnDrop,
    });
    await vi.waitFor(() => {
      expect(liveHandler).not.toBeNull();
    });
    liveHandler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/control.flac'],
        position: new PhysicalPosition(10, 10),
      }),
    );
    expect(liveOnDrop).toHaveBeenCalledTimes(1);
    disposeLive();

    const onHoverChange = vi.fn();
    const onDrop = vi.fn();
    const disposePending = installNativeFileDrop({
      getActiveSongId: () => 'song-1',
      onHoverChange,
      onDrop,
    });

    await vi.waitFor(() => {
      expect(registeredHandler).not.toBeNull();
    });

    disposePending();
    expect(unlisten).not.toHaveBeenCalled();

    registration.resolve(unlisten);
    await vi.waitFor(() => {
      expect(unlisten).toHaveBeenCalledTimes(1);
    });

    registeredHandler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/late.flac'],
        position: new PhysicalPosition(10, 10),
      }),
    );
    await vi.waitFor(() => {
      expect(unlisten).toHaveBeenCalledTimes(1);
    });
    expect(onHoverChange).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('when cleanup runs more than once after registration completes, removes the listener only once', async () => {
    const unlisten = vi.fn();
    webviewMock.onDragDropEvent.mockResolvedValue(unlisten);

    const dispose = installNativeFileDrop({
      getActiveSongId: () => null,
      onHoverChange: vi.fn(),
      onDrop: vi.fn(),
    });

    await vi.waitFor(() => {
      expect(webviewMock.onDragDropEvent).toHaveBeenCalledTimes(1);
    });
    // Allow the resolved registration promise to store the unlisten handle.
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    dispose();
    dispose();

    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('when drag-and-drop registration fails outside Tauri, ignores the rejection without calling hover or drop handlers', async () => {
    webviewMock.onDragDropEvent.mockRejectedValue(
      new Error('Tauri webview unavailable'),
    );

    const onHoverChange = vi.fn();
    const onDrop = vi.fn();
    cleanup = installNativeFileDrop({
      getActiveSongId: () => 'song-1',
      onHoverChange,
      onDrop,
    });

    await vi.waitFor(() => {
      expect(webviewMock.onDragDropEvent).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onHoverChange).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
  });
});
