<script lang="ts">
  import { onDestroy } from 'svelte';
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    MixerSettings,
  } from '../api';
  import type { ThemeMode } from '../theme';
  import AppearanceSection from './AppearanceSection.svelte';
  import AudioOutputSection from './AudioOutputSection.svelte';
  import MidiControllerSection from './MidiControllerSection.svelte';
  import PracticeDefaultsSection from './PracticeDefaultsSection.svelte';

  // Rail categories follow the settings-v1 export; Tablet Companion is
  // omitted because no companion client exists. The stacked pane mounts a
  // dedicated section component per category that has controls; the
  // remaining categories render as anchored headers until their slices land.
  const CATEGORIES = [
    { id: 'audio', label: 'Audio & output' },
    { id: 'midi', label: 'MIDI controller' },
    { id: 'practice', label: 'Practice defaults' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'library', label: 'Library & backups' },
  ] as const;

  type CategoryId = (typeof CATEGORIES)[number]['id'];

  interface Props {
    mixer: MixerSettings;
    clickSound: ClickSound;
    outputDevices: readonly AudioOutputDeviceInfo[];
    preferredDevice: string | null;
    activeOutput: AudioStreamInfo | null;
    loadingDevices?: boolean;
    midiPorts: readonly string[];
    midiConnectedPort: string | null;
    midiPreferredPort: string | null;
    chordWindowMs: number;
    loadingMidiPorts?: boolean;
    defaultTrackVolume: number;
    defaultCueVolume: number;
    theme: ThemeMode;
    onUpdateMixer: (patch: Partial<MixerSettings>) => Promise<void> | void;
    onDefaultVolumeChange: (
      patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
    ) => Promise<void> | void;
    onSelectClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onRefreshOutputDevices: () => Promise<void> | void;
    onSelectMidiPort: (portName: string | null) => Promise<void> | void;
    onDisconnectMidiPort: () => Promise<void> | void;
    onRefreshMidiPorts: () => Promise<void> | void;
    onChordWindowChange: (windowMs: number) => Promise<void> | void;
    onSelectTheme: (theme: ThemeMode) => void;
    onClose: () => void;
  }

  let {
    mixer,
    clickSound,
    outputDevices,
    preferredDevice,
    activeOutput,
    loadingDevices = false,
    midiPorts,
    midiConnectedPort,
    midiPreferredPort,
    chordWindowMs,
    loadingMidiPorts = false,
    defaultTrackVolume,
    defaultCueVolume,
    theme,
    onUpdateMixer,
    onDefaultVolumeChange,
    onSelectClickSound,
    onSelectOutputDevice,
    onRefreshOutputDevices,
    onSelectMidiPort,
    onDisconnectMidiPort,
    onRefreshMidiPorts,
    onChordWindowChange,
    onSelectTheme,
    onClose,
  }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let closeBtnEl = $state<HTMLButtonElement | null>(null);
  let paneEl = $state<HTMLElement | null>(null);
  let activeCategory = $state<CategoryId>('audio');
  // Plain (non-reactive) dialog bookkeeping: only the exported open/close and
  // event handlers read or write these, never the template.
  let isOpen = false;
  let returnFocusEl: HTMLElement | null = null;

  /**
   * Opens the dialog modally, moving focus inside and remembering the
   * previously focused element so close() can restore it. Native showModal
   * traps focus in production browsers; the explicit focus calls keep the
   * behavior identical in environments without full dialog support.
   */
  export function open(): void {
    if (!dialogEl || isOpen) {
      return;
    }
    isOpen = true;
    returnFocusEl =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (typeof dialogEl.showModal === 'function') {
      dialogEl.showModal();
    } else {
      dialogEl.setAttribute('open', '');
    }
    closeBtnEl?.focus();
  }

  function close(): void {
    if (!dialogEl || !isOpen) {
      return;
    }
    isOpen = false;
    if (typeof dialogEl.close === 'function') {
      dialogEl.close();
    } else {
      dialogEl.removeAttribute('open');
    }
    const target = returnFocusEl;
    returnFocusEl = null;
    onClose();
    target?.focus();
  }

  function handleDialogKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      // preventDefault stops the native cancel so this close path stays the
      // single authority (focus return + onClose notification).
      event.preventDefault();
      close();
    }
  }

  // Scroll-spy constants and state (see handlePaneScroll for the mechanism
  // rationale). Declared before activateCategory, which arms the
  // programmatic-scroll suppression.
  const SCROLL_SPY_TRIGGER_LINE_RATIO = 0.25;
  const SCROLL_SPY_PROGRAMMATIC_MS = 250;
  let programmaticScroll = false;
  let programmaticScrollTimer: ReturnType<typeof setTimeout> | null = null;

  onDestroy(() => {
    if (programmaticScrollTimer !== null) {
      clearTimeout(programmaticScrollTimer);
    }
  });

  function activateCategory(id: CategoryId): void {
    activeCategory = id;
    // Rail clicks own the highlight: suppress the scroll-spy handler while
    // the programmatic scroll settles, so a click always wins even when the
    // pane cannot scroll far enough to put the section at the trigger line
    // (short overflow). A wheel or pointer interaction inside the pane
    // re-enables the handler immediately; the timer is a fallback for
    // keyboard-driven scrolls.
    programmaticScroll = true;
    if (programmaticScrollTimer !== null) {
      clearTimeout(programmaticScrollTimer);
    }
    programmaticScrollTimer = setTimeout(() => {
      programmaticScroll = false;
      programmaticScrollTimer = null;
    }, SCROLL_SPY_PROGRAMMATIC_MS);
    const target = paneEl?.querySelector<HTMLElement>(`[data-section="${id}"]`);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'start' });
    }
  }

  // Scroll-spy: manually scrolling the detail pane moves the rail highlight
  // to the section crossing the pane's upper-quarter trigger line. Mechanism
  // choice: a scroll listener rather than IntersectionObserver — deterministic
  // under test and the trigger policy stays explicit (DESIGN_DELTAS.md,
  // 7C-3b). Measured at 1280×800 the pane shows 474px of 530px content
  // (56px overflow), so a top-edge-only rule could never move the highlight
  // on manual scroll and a scrolled-to-bottom rule misfires on short
  // overflows; the quarter line sits inside the observable boundary range.
  function handlePaneScroll(): void {
    if (programmaticScroll) {
      return;
    }
    const pane = paneEl;
    if (!pane) {
      return;
    }
    const sections = [...pane.querySelectorAll<HTMLElement>('[data-section]')];
    const first = sections[0];
    if (!first) {
      return;
    }
    const paneTop = pane.getBoundingClientRect().top;
    const triggerLine =
      paneTop + pane.clientHeight * SCROLL_SPY_TRIGGER_LINE_RATIO;
    let current = first;
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= triggerLine) {
        current = section;
      } else {
        break;
      }
    }
    activeCategory = current.dataset.section as CategoryId;
  }

  function handlePaneUserScrollIntent(): void {
    programmaticScroll = false;
    if (programmaticScrollTimer !== null) {
      clearTimeout(programmaticScrollTimer);
      programmaticScrollTimer = null;
    }
  }

  // User scroll intent inside the pane re-enables the scroll-spy handler
  // immediately, ahead of the scroll it causes. Attached imperatively so the
  // static pane div carries no pointer interaction handlers (a11y lint) and
  // the accessibility tree is unchanged.
  $effect(() => {
    const pane = paneEl;
    if (!pane) {
      return;
    }
    pane.addEventListener('wheel', handlePaneUserScrollIntent, {
      passive: true,
    });
    pane.addEventListener('pointerdown', handlePaneUserScrollIntent);
    return () => {
      pane.removeEventListener('wheel', handlePaneUserScrollIntent);
      pane.removeEventListener('pointerdown', handlePaneUserScrollIntent);
    };
  });
</script>

<dialog
  bind:this={dialogEl}
  class="settings-modal"
  aria-labelledby="settings-modal-title"
  aria-modal="true"
  onkeydown={handleDialogKeydown}
  oncancel={(event) => {
    event.preventDefault();
    close();
  }}
>
  <header class="modal-header">
    <h2 id="settings-modal-title" class="modal-title">Settings</h2>
    <div class="modal-header-actions">
      <span class="esc-hint" aria-hidden="true">Esc</span>
      <button
        bind:this={closeBtnEl}
        type="button"
        class="modal-close-btn"
        aria-label="Close settings"
        onclick={close}
      >
        ×
      </button>
    </div>
  </header>

  <div class="modal-body">
    <nav class="category-rail" aria-label="Settings categories">
      {#each CATEGORIES as category (category.id)}
        <button
          type="button"
          class="category-btn"
          class:is-active={activeCategory === category.id}
          aria-current={activeCategory === category.id ? 'page' : undefined}
          onclick={() => activateCategory(category.id)}
        >
          {category.label}
        </button>
      {/each}
    </nav>

    <div bind:this={paneEl} class="detail-pane" onscroll={handlePaneScroll}>
      {#each CATEGORIES as category (category.id)}
        {#if category.id === 'audio'}
          <AudioOutputSection
            {clickSound}
            {outputDevices}
            {preferredDevice}
            {activeOutput}
            {loadingDevices}
            {onSelectClickSound}
            {onSelectOutputDevice}
            {onRefreshOutputDevices}
          />
        {:else if category.id === 'midi'}
          <MidiControllerSection
            ports={midiPorts}
            connectedPort={midiConnectedPort}
            preferredPort={midiPreferredPort}
            {chordWindowMs}
            loadingPorts={loadingMidiPorts}
            onSelectPort={onSelectMidiPort}
            onDisconnectPort={onDisconnectMidiPort}
            onRefreshPorts={onRefreshMidiPorts}
            {onChordWindowChange}
          />
        {:else if category.id === 'practice'}
          <PracticeDefaultsSection
            {defaultTrackVolume}
            {defaultCueVolume}
            trackMuted={mixer.track_muted}
            cueMuted={mixer.cue_muted}
            {onDefaultVolumeChange}
            {onUpdateMixer}
          />
        {:else if category.id === 'appearance'}
          <AppearanceSection {theme} {onSelectTheme} />
        {:else}
          <section
            data-section={category.id}
            aria-label={category.label}
            class="settings-section"
          >
            <h3 class="section-header">{category.label}</h3>
          </section>
        {/if}
      {/each}
    </div>
  </div>
</dialog>

<style>
  .settings-modal {
    position: fixed;
    inset: 0;
    margin: auto;
    width: 720px;
    height: 520px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    padding: 0;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-lg);
    background: var(--color-surface-panel);
    color: var(--color-ink-primary);
    box-shadow: var(--shadow-popover);
    overflow: hidden;
  }

  /* Author display must stay scoped to [open] so the UA's
     dialog:not([open]) { display: none } keep closed dialogs hidden. */
  .settings-modal[open] {
    display: flex;
    flex-direction: column;
  }

  .settings-modal::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }

  .modal-header {
    height: 44px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-lg);
    background: var(--color-surface-elevated);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .modal-title {
    margin: 0;
    font-size: var(--text-headline-lg-size);
    font-weight: 600;
    line-height: var(--text-headline-lg-line);
  }

  .modal-header-actions {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .esc-hint {
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    color: var(--color-ink-subtle);
  }

  .modal-close-btn {
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
  }

  .modal-close-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .modal-body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 200px minmax(0, 1fr);
  }

  .category-rail {
    display: flex;
    flex-direction: column;
    padding: var(--space-sm) 0;
    border-right: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
  }

  .category-btn {
    height: 32px;
    flex: none;
    display: flex;
    align-items: center;
    width: 100%;
    padding: 0 var(--space-lg);
    border: 0;
    border-left: 2px solid transparent;
    background: transparent;
    color: var(--color-ink-muted);
    font-size: var(--text-body-md-size);
    text-align: left;
    cursor: pointer;
  }

  .category-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .category-btn.is-active {
    background: var(--color-surface-hover);
    border-left-color: var(--color-accent-primary);
    color: var(--color-ink-primary);
    font-weight: 500;
  }

  .detail-pane {
    min-width: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    background: var(--color-surface-canvas);
  }
</style>
