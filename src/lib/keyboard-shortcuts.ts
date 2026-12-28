/**
 * Shared pure DOM/keyboard helpers for the studio shell and browser-only
 * preview sessions. Contains zero Svelte or Tauri imports.
 */

export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  const tag = el?.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    (el instanceof HTMLElement && el.isContentEditable) ||
    Boolean(el?.closest('dialog, [role="menu"]'))
  );
}

export interface MapModeKeyCallbacks {
  isMidiMapOpen: () => boolean;
  hasArmedTarget: () => boolean;
  onCancelArm: () => void;
  onExitMapMode: (restoreFocus: boolean) => void;
  onToggleMapMode: () => void;
}

/**
 * Handles Map Mode shortcuts shared by production and preview keydown handlers:
 * Escape cancels the armed target or exits Map Mode, and Cmd/Ctrl+M toggles
 * Map Mode. Callers apply editable-target guards first. Returns true when
 * the event was consumed.
 */
export function handleMapModeKeydown(
  event: KeyboardEvent,
  callbacks: MapModeKeyCallbacks,
): boolean {
  if (event.key === 'Escape' && callbacks.isMidiMapOpen()) {
    event.preventDefault();
    if (callbacks.hasArmedTarget()) {
      callbacks.onCancelArm();
    } else {
      callbacks.onExitMapMode(true);
    }
    return true;
  }
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    !event.repeat &&
    event.key.toLowerCase() === 'm'
  ) {
    event.preventDefault();
    callbacks.onToggleMapMode();
    return true;
  }
  return false;
}

export interface GlobalShortcutOptions {
  isBlocked: () => boolean;
  isTrackReady: () => boolean;
  hasCheckpoints: () => boolean;
  onMapModeKey: (event: KeyboardEvent) => boolean;
  onImportAudio: () => void;
  onTogglePlayPause: () => void;
  onAddCheckpoint: () => void;
  onRestartCheckpoint: () => void;
  onPreviousCheckpoint: () => void;
  onNextCheckpoint: () => void;
  onSetLoopPoint: (point: 'a' | 'b') => void;
  onToggleLoop: () => void;
}

const KEYBOARD_NAV_KEYS = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
]);

/**
 * Installs window-level interaction-modality tracking and global studio
 * shortcuts. Returns a cleanup function that removes all three listeners.
 */
export function installGlobalKeyboardShortcuts(
  options: GlobalShortcutOptions,
): () => void {
  let lastInteractionWasKeyboard = false;

  const markPointerInteraction = () => {
    lastInteractionWasKeyboard = false;
  };
  const markKeyboardNav = (event: KeyboardEvent) => {
    if (KEYBOARD_NAV_KEYS.has(event.key)) {
      lastInteractionWasKeyboard = true;
    }
  };

  const handleGlobalKeydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || options.isBlocked()) {
      return;
    }
    if (isEditableTarget(event.target)) {
      return;
    }
    if (options.onMapModeKey(event)) {
      return;
    }
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'o'
    ) {
      event.preventDefault();
      options.onImportAudio();
      return;
    }
    if (
      !options.isTrackReady() ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.repeat
    ) {
      return;
    }
    if (event.code === 'Space') {
      const el = event.target instanceof Element ? event.target : null;
      const allowNativeControl =
        Boolean(
          el?.closest(
            '[role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], a[href]',
          ),
        ) ||
        (lastInteractionWasKeyboard &&
          Boolean(el?.closest('button, [role="button"], [role="tab"]')));
      if (allowNativeControl) {
        return;
      }
      event.preventDefault();
      options.onTogglePlayPause();
    } else if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      options.onAddCheckpoint();
    } else if (options.hasCheckpoints() && event.key.toLowerCase() === 'r') {
      event.preventDefault();
      options.onRestartCheckpoint();
    } else if (options.hasCheckpoints() && event.key === '[') {
      event.preventDefault();
      options.onPreviousCheckpoint();
    } else if (options.hasCheckpoints() && event.key === ']') {
      event.preventDefault();
      options.onNextCheckpoint();
    } else if (event.key.toLowerCase() === 'i') {
      event.preventDefault();
      options.onSetLoopPoint('a');
    } else if (event.key.toLowerCase() === 'o') {
      event.preventDefault();
      options.onSetLoopPoint('b');
    } else if (event.key.toLowerCase() === 'l') {
      event.preventDefault();
      options.onToggleLoop();
    }
  };

  window.addEventListener('pointerdown', markPointerInteraction, {
    capture: true,
  });
  window.addEventListener('keydown', markKeyboardNav, { capture: true });
  window.addEventListener('keydown', handleGlobalKeydown);
  return () => {
    window.removeEventListener('pointerdown', markPointerInteraction, {
      capture: true,
    });
    window.removeEventListener('keydown', markKeyboardNav, { capture: true });
    window.removeEventListener('keydown', handleGlobalKeydown);
  };
}
