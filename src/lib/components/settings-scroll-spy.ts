/**
 * Scroll-spy machinery for the settings modal's stacked detail pane
 * (extracted from SettingsModal.svelte in 7C-4 to keep the shell lean;
 * mechanism rationale in DESIGN_DELTAS.md, 7C-4 entry).
 *
 * Mechanism: a scroll listener on the pane (chosen over IntersectionObserver
 * in 7C-3b for deterministic tests and an explicit trigger policy)
 * highlighting the last section whose top has crossed a trigger line. The
 * line sweeps from the pane's top edge at rest to its bottom edge at full
 * scroll, proportional to scroll progress — see scrollTriggerOffset.
 *
 * Why not a fixed ratio: with the pane's short overflow, a fixed line low
 * enough to keep the first section highlighted at rest can never reach the
 * last sections, and a fixed line high enough to reach them misfires at
 * rest (measured geometry and the contradiction math are recorded in
 * DESIGN_DELTAS.md). The sweeping line reaches every section by wheel while
 * resting on the first section at scrollTop 0, and for long content
 * (overflow ≫ pane height) it converges to the conventional top-edge rule.
 */

/** How long rail-click suppression holds while a programmatic scroll settles. */
export const SCROLL_SPY_PROGRAMMATIC_MS = 250;

/**
 * Trigger-line offset from the pane's top edge, in px, for the given scroll
 * metrics — or null when the pane has no scrollable range (the caller keeps
 * the current highlight untouched in that case).
 *
 * The offset is `clientHeight * progress` where progress is the clamped
 * scroll fraction `scrollTop / (scrollHeight - clientHeight)`: 0 at rest
 * (line on the top edge → first section), clientHeight at full scroll (line
 * on the bottom edge → last section), sweeping monotonically between.
 */
export function scrollTriggerOffset(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): number | null {
  const maxScroll = scrollHeight - clientHeight;
  if (maxScroll <= 0) {
    return null;
  }
  const progress = Math.min(1, Math.max(0, scrollTop / maxScroll));
  return clientHeight * progress;
}

interface ScrollSpyHandlers {
  getPane: () => HTMLElement | null;
  onActivate: (sectionId: string) => void;
}

export interface SettingsScrollSpy {
  /** Position-derived highlight update; attached to the pane's scroll event. */
  handleScroll: () => void;
  /** Arms the programmatic-scroll suppression (called on rail clicks). */
  suppressForProgrammaticScroll: () => void;
  /**
   * Attaches the user-intent listeners to the pane; returns the cleanup.
   * Attached imperatively (not via template handlers) so the static pane
   * div carries no pointer interaction handlers (a11y lint) and the
   * accessibility tree is unchanged.
   */
  attachUserIntentListeners: (pane: HTMLElement) => () => void;
  /** Clears the suppression timer; called from the shell's onDestroy. */
  destroy: () => void;
}

export function createSettingsScrollSpy(
  handlers: ScrollSpyHandlers,
): SettingsScrollSpy {
  let programmaticScroll = false;
  let programmaticScrollTimer: ReturnType<typeof setTimeout> | null = null;

  function clearSuppressionTimer(): void {
    if (programmaticScrollTimer !== null) {
      clearTimeout(programmaticScrollTimer);
      programmaticScrollTimer = null;
    }
  }

  function suppressForProgrammaticScroll(): void {
    // Rail clicks own the highlight: suppress the scroll-spy handler while
    // the programmatic scroll settles, so a click always wins even when the
    // pane cannot scroll far enough to put the section at the trigger line
    // (short overflow). A wheel or pointer interaction inside the pane
    // re-enables the handler immediately; the timer is a fallback for
    // keyboard-driven scrolls.
    programmaticScroll = true;
    clearSuppressionTimer();
    programmaticScrollTimer = setTimeout(() => {
      programmaticScroll = false;
      programmaticScrollTimer = null;
    }, SCROLL_SPY_PROGRAMMATIC_MS);
  }

  function handleUserScrollIntent(): void {
    programmaticScroll = false;
    clearSuppressionTimer();
  }

  function handleScroll(): void {
    if (programmaticScroll) {
      return;
    }
    const pane = handlers.getPane();
    if (!pane) {
      return;
    }
    const offset = scrollTriggerOffset(
      pane.scrollTop,
      pane.clientHeight,
      pane.scrollHeight,
    );
    if (offset === null) {
      // No scrollable range: a position-derived highlight is undefined, so
      // the current highlight (e.g. from a rail click) stays untouched.
      return;
    }
    const sections = [...pane.querySelectorAll<HTMLElement>('[data-section]')];
    const first = sections[0];
    if (!first) {
      return;
    }
    const triggerLine = pane.getBoundingClientRect().top + offset;
    let current = first;
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= triggerLine) {
        current = section;
      } else {
        break;
      }
    }
    handlers.onActivate(current.dataset.section ?? '');
  }

  function destroy(): void {
    clearSuppressionTimer();
  }

  function attachUserIntentListeners(pane: HTMLElement): () => void {
    pane.addEventListener('wheel', handleUserScrollIntent, { passive: true });
    pane.addEventListener('pointerdown', handleUserScrollIntent);
    return () => {
      pane.removeEventListener('wheel', handleUserScrollIntent);
      pane.removeEventListener('pointerdown', handleUserScrollIntent);
    };
  }

  return {
    handleScroll,
    suppressForProgrammaticScroll,
    attachUserIntentListeners,
    destroy,
  };
}
