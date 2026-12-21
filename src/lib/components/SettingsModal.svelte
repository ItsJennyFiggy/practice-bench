<script lang="ts">
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    MixerSettings,
  } from '../api';

  const CLICK_SOUND_OPTIONS: { value: ClickSound; label: string }[] = [
    { value: 'Woodblock', label: 'Woodblock' },
    { value: 'Soft', label: 'Soft' },
    { value: 'Digital', label: 'Digital' },
  ];

  // Rail categories follow the settings-v1 export; Tablet Companion is
  // omitted because no companion client exists. Only Audio & output carries
  // controls; the remaining sections render as anchored headers in the
  // stacked pane.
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
    onUpdateMixer: (patch: Partial<MixerSettings>) => Promise<void> | void;
    onSelectClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onRefreshOutputDevices: () => Promise<void> | void;
    onClose: () => void;
  }

  let {
    mixer,
    clickSound,
    outputDevices,
    preferredDevice,
    activeOutput,
    loadingDevices = false,
    onUpdateMixer,
    onSelectClickSound,
    onSelectOutputDevice,
    onRefreshOutputDevices,
    onClose,
  }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let closeBtnEl = $state<HTMLButtonElement | null>(null);
  let paneEl = $state<HTMLElement | null>(null);
  let activeCategory = $state<CategoryId>('audio');
  let draftTrackVolume = $state<number | null>(null);
  let draftCueVolume = $state<number | null>(null);
  // Plain (non-reactive) dialog bookkeeping: only the exported open/close and
  // event handlers read or write these, never the template.
  let isOpen = false;
  let returnFocusEl: HTMLElement | null = null;

  function clamp01(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  }

  let effectiveTrackVolume = $derived(
    clamp01(draftTrackVolume ?? mixer.track_volume),
  );
  let effectiveCueVolume = $derived(
    clamp01(draftCueVolume ?? mixer.cue_volume),
  );
  let uniqueOutputDevices = $derived([
    ...new Map(outputDevices.map((device) => [device.name, device])).values(),
  ]);
  let disconnectedPreferredDevice = $derived(
    preferredDevice !== null &&
      !uniqueOutputDevices.some((device) => device.name === preferredDevice)
      ? preferredDevice
      : null,
  );
  let selectedOutputValue = $derived(preferredDevice ?? '');

  function percentLabel(value: number): string {
    return `${Math.round(clamp01(value) * 100)}%`;
  }

  function formatSampleRate(hz: number): string {
    return String(hz).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function safeInvoke(fn: () => Promise<void> | void): void {
    try {
      const result = fn();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // Errors are surfaced by the store/caller.
    }
  }

  async function commitTrackVolume(next: number): Promise<void> {
    const clamped = clamp01(next);
    draftTrackVolume = clamped;
    try {
      await onUpdateMixer({ track_volume: clamped });
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftTrackVolume === clamped) {
        draftTrackVolume = null;
      }
    }
  }

  async function commitCueVolume(next: number): Promise<void> {
    const clamped = clamp01(next);
    draftCueVolume = clamped;
    try {
      await onUpdateMixer({ cue_volume: clamped });
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftCueVolume === clamped) {
        draftCueVolume = null;
      }
    }
  }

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

  function activateCategory(id: CategoryId): void {
    activeCategory = id;
    const target = paneEl?.querySelector<HTMLElement>(`[data-section="${id}"]`);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'start' });
    }
  }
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

    <div bind:this={paneEl} class="detail-pane">
      {#each CATEGORIES as category (category.id)}
        <section data-section={category.id} aria-label={category.label}>
          <h3 class="section-header">{category.label}</h3>
          {#if category.id === 'audio'}
            <div class="row">
              <label class="row-label" for="settings-output-select">
                Output device
              </label>
              <div class="row-controls">
                <span
                  class="output-dot"
                  class:is-connected={activeOutput !== null}
                  aria-hidden="true"
                ></span>
                <select
                  id="settings-output-select"
                  class="output-select"
                  value={selectedOutputValue}
                  onchange={(event) => {
                    const raw = event.currentTarget.value;
                    safeInvoke(() =>
                      onSelectOutputDevice(raw.length > 0 ? raw : null),
                    );
                  }}
                >
                  <option value="">System default</option>
                  {#if disconnectedPreferredDevice !== null}
                    <option value={disconnectedPreferredDevice}>
                      {disconnectedPreferredDevice} (Disconnected)
                    </option>
                  {/if}
                  {#each uniqueOutputDevices as device (device.name)}
                    <option value={device.name}>
                      {device.name}{device.is_default ? ' (Default)' : ''}
                    </option>
                  {/each}
                </select>
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Refresh output devices"
                  title="Refresh output devices"
                  disabled={loadingDevices}
                  onclick={() => safeInvoke(onRefreshOutputDevices)}
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M13.5 8A5.5 5.5 0 1 1 11.2 3.8"
                      stroke="currentColor"
                      stroke-width="1.35"
                      stroke-linecap="round"
                    />
                    <path
                      d="M13.5 1.75V4.5H10.75"
                      stroke="currentColor"
                      stroke-width="1.35"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </div>

            <div class="row">
              <span class="row-label">Sample rate</span>
              <span class="row-value tabular-nums">
                {activeOutput
                  ? `${formatSampleRate(activeOutput.sample_rate)} Hz`
                  : '—'}
              </span>
            </div>

            <div class="row">
              <span class="row-label" id="settings-click-sound-label">
                Click sound
              </span>
              <div
                class="segmented"
                role="group"
                aria-labelledby="settings-click-sound-label"
              >
                {#each CLICK_SOUND_OPTIONS as option (option.value)}
                  {@const selected = clickSound === option.value}
                  <button
                    type="button"
                    class="segment-btn"
                    class:is-selected={selected}
                    aria-pressed={selected}
                    onclick={() =>
                      safeInvoke(() => onSelectClickSound(option.value))}
                  >
                    {option.label}
                  </button>
                {/each}
              </div>
            </div>

            <div class="row-group">
              <div class="row-line">
                <label class="row-label" for="settings-track-volume">
                  Default track volume
                </label>
                <div class="volume-controls">
                  <button
                    type="button"
                    class="mute-btn"
                    class:is-muted={mixer.track_muted}
                    aria-pressed={mixer.track_muted}
                    onclick={() =>
                      safeInvoke(() =>
                        onUpdateMixer({ track_muted: !mixer.track_muted }),
                      )}
                  >
                    Mute track
                  </button>
                  <input
                    id="settings-track-volume"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    class="studio-slider"
                    class:is-muted={mixer.track_muted}
                    aria-valuetext={percentLabel(effectiveTrackVolume)}
                    value={effectiveTrackVolume}
                    style:--control-value={effectiveTrackVolume}
                    oninput={(event) =>
                      void commitTrackVolume(Number(event.currentTarget.value))}
                  />
                  <span
                    class="pct tabular-nums"
                    class:is-muted={mixer.track_muted}
                  >
                    {percentLabel(effectiveTrackVolume)}
                  </span>
                </div>
              </div>
              <div class="row-line">
                <label class="row-label" for="settings-cue-volume">
                  Metronome &amp; cues
                </label>
                <div class="volume-controls">
                  <button
                    type="button"
                    class="mute-btn"
                    class:is-muted={mixer.cue_muted}
                    aria-pressed={mixer.cue_muted}
                    onclick={() =>
                      safeInvoke(() =>
                        onUpdateMixer({ cue_muted: !mixer.cue_muted }),
                      )}
                  >
                    Mute cues
                  </button>
                  <input
                    id="settings-cue-volume"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    class="studio-slider"
                    class:is-muted={mixer.cue_muted}
                    aria-valuetext={percentLabel(effectiveCueVolume)}
                    value={effectiveCueVolume}
                    style:--control-value={effectiveCueVolume}
                    oninput={(event) =>
                      void commitCueVolume(Number(event.currentTarget.value))}
                  />
                  <span
                    class="pct tabular-nums"
                    class:is-muted={mixer.cue_muted}
                  >
                    {percentLabel(effectiveCueVolume)}
                  </span>
                </div>
              </div>
            </div>
          {/if}
        </section>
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

  .detail-pane section {
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .detail-pane section:last-child {
    border-bottom: 0;
  }

  .section-header {
    margin: 0;
    padding: 6px var(--space-lg);
    background: var(--color-surface-panel);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: var(--text-label-sm-tracking);
    text-transform: uppercase;
    color: var(--color-ink-muted);
  }

  .row,
  .row-group {
    padding: var(--space-sm) var(--space-lg);
  }

  .row,
  .row-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
  }

  .row-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .row-label {
    flex: none;
    font-size: var(--text-body-md-size);
    color: var(--color-ink-primary);
  }

  .row-controls {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    min-width: 0;
  }

  .row-value {
    font-size: var(--text-keycap-size);
    color: var(--color-ink-muted);
  }

  .output-dot {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: var(--radius-full);
    background: var(--color-ink-subtle);
  }

  .output-dot.is-connected {
    background: var(--color-accent-step-ramp);
  }

  .output-select {
    height: 28px;
    min-width: 224px;
    max-width: 260px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-primary);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
  }

  .icon-btn {
    width: 28px;
    height: 28px;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-elevated);
    color: var(--color-ink-muted);
    cursor: pointer;
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .icon-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .segmented {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 2px;
    padding: 2px;
    width: 224px;
    flex: none;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
  }

  .segment-btn {
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    cursor: pointer;
  }

  .segment-btn:hover {
    color: var(--color-ink-primary);
  }

  .segment-btn.is-selected {
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 14%,
      transparent
    );
    border-color: var(--color-accent-primary);
    color: var(--color-accent-primary);
    font-weight: 600;
  }

  .volume-controls {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    width: 260px;
    flex: none;
  }

  .mute-btn {
    height: 24px;
    flex: none;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    cursor: pointer;
  }

  .mute-btn.is-muted {
    border-color: var(--color-accent-error);
    color: var(--color-accent-error);
  }

  .studio-slider {
    --slider-progress: calc(var(--control-value, 0.8) * 100%);
    flex: 1;
    min-width: 0;
    appearance: none;
    margin: 0;
    height: 24px;
    background: transparent;
    cursor: pointer;
  }

  .studio-slider.is-muted {
    opacity: 0.45;
  }

  .studio-slider::-webkit-slider-runnable-track {
    height: 8px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    background: linear-gradient(
      to right,
      var(--color-accent-primary) var(--slider-progress),
      var(--color-surface-canvas) var(--slider-progress)
    );
  }

  .studio-slider::-webkit-slider-thumb {
    appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -3px;
    border: 1px solid var(--color-surface-canvas);
    border-radius: var(--radius-full);
    background: var(--color-accent-primary);
  }

  .studio-slider::-moz-range-track {
    height: 8px;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-xs);
    background: var(--color-surface-canvas);
  }

  .studio-slider::-moz-range-progress {
    height: 8px;
    border-radius: var(--radius-xs);
    background: var(--color-accent-primary);
  }

  .studio-slider::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border: 1px solid var(--color-surface-canvas);
    border-radius: var(--radius-full);
    background: var(--color-accent-primary);
  }

  .pct {
    width: 32px;
    flex: none;
    text-align: right;
    font-size: var(--text-keycap-size);
    color: var(--color-ink-primary);
  }

  .pct.is-muted {
    color: var(--color-ink-subtle);
  }
</style>
