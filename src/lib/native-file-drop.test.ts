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

  it('when dragging over, leaving, and dropping on a song row, reports it as the hover target and routes dropped files to it', async () => {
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
      overLibraryRail: false,
    });

    handler!(makeDropEvent({ type: 'leave' }));
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: null,
      overStage: false,
      overLibraryRail: false,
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
      overLibraryRail: false,
    });
    expect(onDrop).toHaveBeenCalledWith(['/music/take1.flac'], {
      kind: 'song',
      songId: 'song-42',
    });
  });

  it('when dragging over and dropping away from song rows with a song open, reports stage hover and routes dropped files to the active song', async () => {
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

    const onHoverChange = vi.fn();
    const onDrop = vi.fn();
    cleanup = installNativeFileDrop({
      getActiveSongId: () => 'song-active',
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
      overLibraryRail: false,
    });

    handler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/version.wav'],
        position: new PhysicalPosition(300, 200),
      }),
    );
    expect(onDrop).toHaveBeenCalledWith(['/music/version.wav'], {
      kind: 'song',
      songId: 'song-active',
    });
  });

  it('when dragging over and dropping on empty songs-rail space, highlights the library rail and routes dropped files to the library', async () => {
    let handler: EventCallback<DragDropEvent> | null = null;
    webviewMock.onDragDropEvent.mockImplementation(async (cb) => {
      handler = cb;
      return () => {};
    });

    const rail = document.createElement('aside');
    rail.setAttribute('data-drop-library', '');
    const emptyArea = document.createElement('div');
    rail.appendChild(emptyArea);
    document.body.appendChild(rail);

    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      writable: true,
      value: vi.fn(() => [emptyArea, rail]),
    });

    const onHoverChange = vi.fn();
    const onDrop = vi.fn();
    cleanup = installNativeFileDrop({
      getActiveSongId: () => 'song-active',
      onHoverChange,
      onDrop,
    });

    await vi.waitFor(() => {
      expect(handler).not.toBeNull();
    });

    handler!(
      makeDropEvent({
        type: 'over',
        position: new PhysicalPosition(80, 420),
      }),
    );
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: null,
      overStage: false,
      overLibraryRail: true,
    });

    handler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/new-song.flac'],
        position: new PhysicalPosition(80, 420),
      }),
    );
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: null,
      overStage: false,
      overLibraryRail: false,
    });
    expect(onDrop).toHaveBeenCalledWith(['/music/new-song.flac'], {
      kind: 'library',
    });
  });

  it('when dragging over and dropping on a song row inside the songs rail, targets that song instead of the library rail', async () => {
    let handler: EventCallback<DragDropEvent> | null = null;
    webviewMock.onDragDropEvent.mockImplementation(async (cb) => {
      handler = cb;
      return () => {};
    });

    const rail = document.createElement('aside');
    rail.setAttribute('data-drop-library', '');
    const row = document.createElement('li');
    row.dataset.dropSongId = 'song-9';
    const label = document.createElement('span');
    row.appendChild(label);
    rail.appendChild(row);
    document.body.appendChild(rail);

    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      writable: true,
      value: vi.fn(() => [label, row, rail]),
    });

    const onHoverChange = vi.fn();
    const onDrop = vi.fn();
    cleanup = installNativeFileDrop({
      getActiveSongId: () => 'song-active',
      onHoverChange,
      onDrop,
    });

    await vi.waitFor(() => {
      expect(handler).not.toBeNull();
    });

    handler!(
      makeDropEvent({
        type: 'over',
        position: new PhysicalPosition(60, 120),
      }),
    );
    expect(onHoverChange).toHaveBeenLastCalledWith({
      songId: 'song-9',
      overStage: false,
      overLibraryRail: false,
    });

    handler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/alt-take.wav'],
        position: new PhysicalPosition(60, 120),
      }),
    );
    expect(onDrop).toHaveBeenCalledWith(['/music/alt-take.wav'], {
      kind: 'song',
      songId: 'song-9',
    });
  });

  it('when dropping away from song rows with no song open, routes dropped files to the library', async () => {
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

    const onDrop = vi.fn();
    cleanup = installNativeFileDrop({
      getActiveSongId: () => null,
      onHoverChange: vi.fn(),
      onDrop,
    });

    await vi.waitFor(() => {
      expect(handler).not.toBeNull();
    });

    handler!(
      makeDropEvent({
        type: 'drop',
        paths: ['/music/new-song.mp3'],
        position: new PhysicalPosition(300, 200),
      }),
    );
    expect(onDrop).toHaveBeenCalledWith(['/music/new-song.mp3'], {
      kind: 'library',
    });
  });

  it('when cleanup runs while the drag-and-drop listener is still being set up, removes the listener once setup finishes and ignores events that arrive late', async () => {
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

  it('skips drag-and-drop listener setup when cleanup runs immediately after install', async () => {
    webviewMock.onDragDropEvent.mockResolvedValue(() => {});

    // Positive control: a normal install calls onDragDropEvent.
    const disposeControl = installNativeFileDrop({
      getActiveSongId: () => null,
      onHoverChange: vi.fn(),
      onDrop: vi.fn(),
    });
    await vi.waitFor(() => {
      expect(webviewMock.onDragDropEvent).toHaveBeenCalledTimes(1);
    });
    disposeControl();
    webviewMock.onDragDropEvent.mockClear();

    const disposeImmediate = installNativeFileDrop({
      getActiveSongId: () => null,
      onHoverChange: vi.fn(),
      onDrop: vi.fn(),
    });
    disposeImmediate();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(webviewMock.onDragDropEvent).not.toHaveBeenCalled();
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

  it('ignores errors silently when drag-and-drop listener setup rejects', async () => {
    const stage = document.createElement('main');
    document.body.appendChild(stage);
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      writable: true,
      value: vi.fn(() => [stage]),
    });

    // Positive control: a succeeding install delivers drop events.
    let liveHandler: EventCallback<DragDropEvent> | null = null;
    const liveOnDrop = vi.fn();
    webviewMock.onDragDropEvent.mockImplementationOnce(async (cb) => {
      liveHandler = cb;
      return () => {};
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
    webviewMock.onDragDropEvent.mockClear();

    webviewMock.onDragDropEvent.mockRejectedValueOnce(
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
