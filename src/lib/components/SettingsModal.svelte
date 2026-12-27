<script lang="ts">
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    LibraryImportSummary,
    MixerSettings,
  } from '../api';
  import type { ThemeMode } from '../theme';
  import {
    DEFAULT_WAVEFORM_WHEEL_MODE,
    type WaveformWheelMode,
  } from '../settings-contract';
  import {
    DEFAULT_SETTINGS_LOADING,
    type SettingFieldMap,
  } from '../stores/settings.svelte';
  import AppearanceSection from './AppearanceSection.svelte';
  import AudioOutputSection from './AudioOutputSection.svelte';
  import LibrarySection from './LibrarySection.svelte';
  import MidiControllerSection from './MidiControllerSection.svelte';
  import PracticeDefaultsSection from './PracticeDefaultsSection.svelte';

  // Rail categories switch the detail pane to the selected category view.
  const CATEGORIES = [
    { id: 'audio', label: 'Audio & output' },
    { id: 'midi', label: 'MIDI controller' },
    { id: 'practice', label: 'Practice defaults' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'library', label: 'Library & backups' },
  ] as const;

  type CategoryId = (typeof CATEGORIES)[number]['id'];

  interface Props {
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
    waveformWheelMode?: WaveformWheelMode;
    settingsLoading?: Readonly<SettingFieldMap<boolean>>;
    theme: ThemeMode;
    onDefaultVolumeChange: (
      patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
    ) => Promise<void> | void;
    onWaveformWheelModeChange?: (
      mode: WaveformWheelMode,
    ) => Promise<void> | void;
    onSelectClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onRefreshOutputDevices: () => Promise<void> | void;
    onSelectMidiPort: (portName: string | null) => Promise<void> | void;
    onDisconnectMidiPort: () => Promise<void> | void;
    onRefreshMidiPorts: () => Promise<void> | void;
    onChordWindowChange: (windowMs: number) => Promise<void> | void;
    onSelectTheme: (theme: ThemeMode) => void;
    onExportLibrary: () => Promise<string | null>;
    onImportLibrary: () => Promise<LibraryImportSummary | null>;
    onClose: () => void;
  }

  let {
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
    waveformWheelMode = DEFAULT_WAVEFORM_WHEEL_MODE,
    settingsLoading = DEFAULT_SETTINGS_LOADING,
    theme,
    onDefaultVolumeChange,
    onWaveformWheelModeChange,
    onSelectClickSound,
    onSelectOutputDevice,
    onRefreshOutputDevices,
    onSelectMidiPort,
    onDisconnectMidiPort,
    onRefreshMidiPorts,
    onChordWindowChange,
    onSelectTheme,
    onExportLibrary,
    onImportLibrary,
    onClose,
  }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let activeCategory = $state<CategoryId>('audio');
  // Plain (non-reactive) dialog bookkeeping: only the exported open/close and
  // event handlers read or write these, never the template.
  let isOpen = false;
  let returnFocusEl: HTMLElement | null = null;
  let backdropPointerDown = false;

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
    dialogEl.focus({ preventScroll: true });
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

  function handleDialogPointerDown(event: PointerEvent): void {
    backdropPointerDown = event.target === dialogEl;
  }

  function handleDialogClick(event: MouseEvent): void {
    const shouldClose = backdropPointerDown && event.target === dialogEl;
    backdropPointerDown = false;
    if (shouldClose) {
      close();
    }
  }

  function handleDialogKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      // preventDefault stops the native cancel so this close path stays the
      // single authority (focus return + onClose notification).
      event.preventDefault();
      close();
    }
  }

  function activateCategory(id: CategoryId): void {
    activeCategory = id;
  }
</script>

<dialog
  bind:this={dialogEl}
  class="settings-modal"
  tabindex="-1"
  aria-labelledby="settings-modal-title"
  aria-modal="true"
  onkeydown={handleDialogKeydown}
  onpointerdown={handleDialogPointerDown}
  onclick={handleDialogClick}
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

    <div class="detail-pane">
      {#if activeCategory === 'audio'}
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
      {:else if activeCategory === 'midi'}
        <MidiControllerSection
          ports={midiPorts}
          connectedPort={midiConnectedPort}
          preferredPort={midiPreferredPort}
          {chordWindowMs}
          loadingPorts={loadingMidiPorts}
          loadingPreferredPort={settingsLoading.preferredPort}
          loadingChordWindow={settingsLoading.chordWindowMs}
          onSelectPort={onSelectMidiPort}
          onDisconnectPort={onDisconnectMidiPort}
          onRefreshPorts={onRefreshMidiPorts}
          {onChordWindowChange}
        />
      {:else if activeCategory === 'practice'}
        <PracticeDefaultsSection
          {defaultTrackVolume}
          {defaultCueVolume}
          {waveformWheelMode}
          loadingTrackVolume={settingsLoading.defaultTrackVolume}
          loadingCueVolume={settingsLoading.defaultCueVolume}
          loadingWaveformWheelMode={settingsLoading.waveformWheelMode}
          {onDefaultVolumeChange}
          {onWaveformWheelModeChange}
        />
      {:else if activeCategory === 'appearance'}
        <AppearanceSection {theme} {onSelectTheme} />
      {:else}
        <LibrarySection {onExportLibrary} {onImportLibrary} />
      {/if}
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
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.65);
    overflow: hidden;
  }

  :global(:root[data-theme='light']) .settings-modal {
    box-shadow: 0 18px 44px rgba(22, 24, 28, 0.22);
  }

  /* Author display must stay scoped to [open] so the UA's
     dialog:not([open]) { display: none } keep closed dialogs hidden. */
  .settings-modal:focus {
    outline: none;
  }

  .settings-modal[open] {
    display: flex;
    flex-direction: column;
  }

  .settings-modal::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }

  :global(:root[data-theme='light']) .settings-modal::backdrop {
    background: rgba(22, 24, 28, 0.35);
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
    position: relative;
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

  .category-btn:focus-visible {
    z-index: 1;
    outline-offset: -2px;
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
    overflow-x: hidden;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    background: var(--color-surface-canvas);
  }
</style>
