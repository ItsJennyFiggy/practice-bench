<script lang="ts">
  import { tick } from 'svelte';
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    MixerSettings,
  } from '../api';
  import { formatTimecode } from '../format';
  import type { ThemeMode } from '../theme';

  const CLICK_SOUNDS: readonly ClickSound[] = ['Woodblock', 'Soft', 'Digital'];

  interface Props {
    sidebarOpen: boolean;
    theme: ThemeMode;
    hasTrack: boolean;
    isPlaying: boolean;
    positionMs: number;
    durationMs: number;
    mixer: Readonly<MixerSettings>;
    clickSound: ClickSound;
    outputDevices: readonly AudioOutputDeviceInfo[];
    preferredDevice: string | null;
    activeOutput: AudioStreamInfo | null;
    loadingDevices?: boolean;
    isMac?: boolean;
    onToggleSidebar: () => void;
    onToggleTheme: () => void;
    onTogglePlay: () => Promise<void> | void;
    onPreviousCheckpoint: () => Promise<void> | void;
    onRestartCheckpoint: () => Promise<void> | void;
    onNextCheckpoint: () => Promise<void> | void;
    onUpdateMixer: (patch: Partial<MixerSettings>) => Promise<void> | void;
    onSetClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onRefreshOutputDevices?: () => Promise<void> | void;
  }

  let {
    sidebarOpen,
    theme,
    hasTrack,
    isPlaying,
    positionMs,
    durationMs,
    mixer,
    clickSound,
    outputDevices,
    preferredDevice,
    activeOutput,
    loadingDevices = false,
    isMac = false,
    onToggleSidebar,
    onToggleTheme,
    onTogglePlay,
    onPreviousCheckpoint,
    onRestartCheckpoint,
    onNextCheckpoint,
    onUpdateMixer,
    onSetClickSound,
    onSelectOutputDevice,
    onRefreshOutputDevices,
  }: Props = $props();

  let dockEl = $state<HTMLElement | null>(null);
  let toolbarEl = $state<HTMLElement | null>(null);
  let volumeTriggerEl = $state<HTMLButtonElement | null>(null);
  let volumeDialogEl = $state<HTMLElement | null>(null);
  let volumeOpen = $state(false);
  let toolbarFocusIndex = $state(0);
  let statusAnnouncement = $state('');

  let isPreRoll = $derived(hasTrack && positionMs < 0);
  let defaultDeviceName = $derived(
    outputDevices.find((device) => device.is_default)?.name ?? null,
  );
  let isPreferredDeviceMissing = $derived(
    preferredDevice !== null &&
      !outputDevices.some((device) => device.name === preferredDevice),
  );

  async function runCallback(
    action: () => Promise<void> | void,
    announcement?: string,
  ): Promise<boolean> {
    try {
      await action();
      if (announcement) {
        statusAnnouncement = announcement;
      }
      return true;
    } catch {
      return false;
    }
  }

  function applySliderCssVars(el: HTMLInputElement, val: number): void {
    el.style.setProperty('--attr-min', el.min || '0');
    el.style.setProperty('--attr-max', el.max || '1');
    el.style.setProperty('--control-value', String(val));
  }

  function syncRangeVars(
    el: HTMLInputElement,
    value: number,
  ): { update: (next: number) => void } {
    applySliderCssVars(el, value);
    return {
      update(next: number) {
        applySliderCssVars(el, next);
      },
    };
  }

  $effect(() => {
    if (!volumeOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const rawTarget = event.target;
      const el =
        rawTarget instanceof Element
          ? rawTarget
          : rawTarget instanceof Node
            ? rawTarget.parentElement
            : null;
      if (el && dockEl?.contains(el) && el.closest('[data-volume-root]')) {
        return;
      }
      volumeOpen = false;
    };
    window.addEventListener('pointerdown', handlePointerDown, {
      capture: true,
    });
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, {
        capture: true,
      });
    };
  });

  function handleToolbarKeyDown(event: KeyboardEvent): void {
    const buttons = Array.from(
      toolbarEl?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    );
    if (buttons.length === 0) {
      return;
    }
    const currentIndex = Math.max(
      0,
      buttons.indexOf(document.activeElement as HTMLButtonElement),
    );
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      toolbarFocusIndex = nextIndex;
      buttons[nextIndex]?.focus();
    }
  }

  function handlePopoverKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      volumeOpen = false;
      void tick().then(() => volumeTriggerEl?.focus());
      return;
    }
    if (event.key === 'Tab') {
      const focusables = Array.from(
        volumeDialogEl?.querySelectorAll<HTMLElement>(
          'input:not(:disabled), select:not(:disabled), button:not(:disabled)',
        ) ?? [],
      );
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  async function toggleVolumePopover(): Promise<void> {
    const next = !volumeOpen;
    volumeOpen = next;
    if (next) {
      if (onRefreshOutputDevices) {
        void runCallback(() => onRefreshOutputDevices());
      }
      await tick();
      volumeDialogEl
        ?.querySelector<HTMLElement>('#track-volume-slider')
        ?.focus();
    }
  }

  async function handleSliderInput(
    event: Event,
    field: 'track_volume' | 'cue_volume',
  ): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const val = Number(input.value);
    applySliderCssVars(input, val);
    const ok = await runCallback(() => onUpdateMixer({ [field]: val }));
    if (!ok) {
      const reverted = mixer[field];
      input.value = String(reverted);
      applySliderCssVars(input, reverted);
    }
  }

  function formatPercent(value: number): string {
    return `${Math.round(value * 100)}%`;
  }
</script>

<header bind:this={dockEl} class="transport-dock" data-tauri-drag-region>
  <div class="dock-left" data-tauri-drag-region>
    <div
      class="rail-chrome"
      class:rail-open={sidebarOpen}
      class:is-mac={isMac}
      data-tauri-drag-region
    >
      <button
        type="button"
        class="btn-ghost"
        aria-label="Toggle songs rail"
        aria-expanded={sidebarOpen}
        aria-controls={sidebarOpen ? 'songs-rail' : undefined}
        onclick={onToggleSidebar}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
          <line x1="6" y1="2.5" x2="6" y2="13.5" />
        </svg>
      </button>
    </div>

    <div
      bind:this={toolbarEl}
      class="toolbar"
      role="toolbar"
      aria-label="Transport controls"
      tabindex="-1"
      onkeydown={handleToolbarKeyDown}
    >
      <div class="transport-group" role="group" aria-label="Playback">
        <button
          type="button"
          class="btn-play"
          aria-label="Play"
          aria-pressed={isPlaying}
          aria-disabled={!hasTrack}
          tabindex={toolbarFocusIndex === 0 ? 0 : -1}
          onclick={() => {
            if (!hasTrack) {
              return;
            }
            void runCallback(onTogglePlay, isPlaying ? 'Paused' : 'Playing');
          }}
        >
          {#if isPlaying}
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="currentColor"
              aria-hidden="true"
            >
              <rect x="3" y="2.5" width="3.5" height="11" rx="0.75" />
              <rect x="9.5" y="2.5" width="3.5" height="11" rx="0.75" />
            </svg>
          {:else}
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M4 2.5L13.5 8L4 13.5V2.5Z" />
            </svg>
          {/if}
          <span>Play</span>
        </button>
      </div>

      <div class="segmented-group" role="group" aria-label="Checkpoints">
        <button
          type="button"
          class="btn-segment"
          aria-disabled={!hasTrack}
          tabindex={toolbarFocusIndex === 1 ? 0 : -1}
          onclick={() => {
            if (!hasTrack) {
              return;
            }
            void runCallback(onPreviousCheckpoint, 'Previous checkpoint');
          }}
        >
          Previous
        </button>
        <button
          type="button"
          class="btn-segment is-middle"
          aria-disabled={!hasTrack}
          tabindex={toolbarFocusIndex === 2 ? 0 : -1}
          onclick={() => {
            if (!hasTrack) {
              return;
            }
            void runCallback(onRestartCheckpoint, 'Restarted checkpoint');
          }}
        >
          Restart checkpoint
        </button>
        <button
          type="button"
          class="btn-segment"
          aria-disabled={!hasTrack}
          tabindex={toolbarFocusIndex === 3 ? 0 : -1}
          onclick={() => {
            if (!hasTrack) {
              return;
            }
            void runCallback(onNextCheckpoint, 'Next checkpoint');
          }}
        >
          Next
        </button>
      </div>
    </div>

    <div class="timecode-cluster tabular-nums" class:is-dimmed={!hasTrack}>
      <span class="timecode-hero" class:is-preroll={isPreRoll}>
        <span class="sr-only">Playback position: </span>{formatTimecode(
          hasTrack ? positionMs : 0,
        )}
      </span>
      <span class="timecode-duration">
        / {formatTimecode(hasTrack ? durationMs : 0)}
      </span>
    </div>
  </div>

  <div class="dock-right">
    <div
      class="dock-separator"
      role="separator"
      aria-orientation="vertical"
    ></div>

    <div class="volume-anchor" data-volume-root>
      <button
        bind:this={volumeTriggerEl}
        type="button"
        class="btn-secondary"
        aria-haspopup="dialog"
        aria-expanded={volumeOpen}
        aria-controls={volumeOpen ? 'volume-output-dialog' : undefined}
        onclick={() => void toggleVolumePopover()}
      >
        <span
          class="output-dot"
          class:is-connected={activeOutput !== null}
          aria-hidden="true"
        ></span>
        <span>Volume & Output</span>
      </button>

      {#if volumeOpen}
        <div
          bind:this={volumeDialogEl}
          id="volume-output-dialog"
          class="volume-popover"
          role="dialog"
          aria-label="Volume and output"
          tabindex="-1"
          onkeydown={handlePopoverKeyDown}
        >
          <div class="mixer-row">
            <div class="mixer-header">
              <label class="mixer-label" for="track-volume-slider">
                Track volume
              </label>
              <span class="mixer-readout tabular-nums">
                {formatPercent(mixer.track_volume)}
              </span>
            </div>
            <div class="mixer-controls">
              <input
                id="track-volume-slider"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={mixer.track_volume}
                aria-valuetext={formatPercent(mixer.track_volume)}
                use:syncRangeVars={mixer.track_volume}
                oninput={(e) => void handleSliderInput(e, 'track_volume')}
              />
              <button
                type="button"
                class="mute-btn"
                aria-label="Mute track"
                aria-pressed={mixer.track_muted}
                onclick={() =>
                  void runCallback(() =>
                    onUpdateMixer({ track_muted: !mixer.track_muted }),
                  )}
              >
                Mute
              </button>
            </div>
          </div>

          <div class="mixer-row">
            <div class="mixer-header">
              <label class="mixer-label" for="cue-volume-slider">
                Cue volume
              </label>
              <span class="mixer-readout tabular-nums">
                {formatPercent(mixer.cue_volume)}
              </span>
            </div>
            <div class="mixer-controls">
              <input
                id="cue-volume-slider"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={mixer.cue_volume}
                aria-valuetext={formatPercent(mixer.cue_volume)}
                use:syncRangeVars={mixer.cue_volume}
                oninput={(e) => void handleSliderInput(e, 'cue_volume')}
              />
              <button
                type="button"
                class="mute-btn"
                aria-label="Mute cue"
                aria-pressed={mixer.cue_muted}
                onclick={() =>
                  void runCallback(() =>
                    onUpdateMixer({ cue_muted: !mixer.cue_muted }),
                  )}
              >
                Mute
              </button>
            </div>
          </div>

          <div class="popover-section">
            <span class="mixer-label" id="click-sound-label">Click sound</span>
            <div
              class="click-group"
              role="group"
              aria-labelledby="click-sound-label"
            >
              {#each CLICK_SOUNDS as sound (sound)}
                <button
                  type="button"
                  class="click-btn"
                  aria-pressed={clickSound === sound}
                  onclick={() => void runCallback(() => onSetClickSound(sound))}
                >
                  {sound}
                </button>
              {/each}
            </div>
          </div>

          <div class="popover-section">
            <label class="mixer-label" for="output-device-select">
              Output device
            </label>
            <select
              id="output-device-select"
              class="output-select"
              value={preferredDevice ?? ''}
              disabled={loadingDevices}
              onchange={(e) => {
                const raw = (e.currentTarget as HTMLSelectElement).value;
                const next = raw.length > 0 ? raw : null;
                const message = next
                  ? `Audio output ${next}`
                  : 'Audio output system default';
                void runCallback(() => onSelectOutputDevice(next), message);
              }}
            >
              <option value="">
                {defaultDeviceName
                  ? `System Default (${defaultDeviceName})`
                  : 'System Default'}
              </option>
              {#if isPreferredDeviceMissing && preferredDevice}
                <option value={preferredDevice}>
                  {preferredDevice} (Unavailable)
                </option>
              {/if}
              {#each outputDevices as device, index (`${device.name}:${index}`)}
                <option value={device.name}>{device.name}</option>
              {/each}
            </select>
            {#if activeOutput}
              <span class="stream-meta tabular-nums">
                <span class="output-dot is-connected" aria-hidden="true"></span>
                Output: {activeOutput.device_name} · {activeOutput.sample_rate} Hz
                ·
                {activeOutput.channels} ch
              </span>
            {/if}
          </div>
        </div>
      {/if}
    </div>

    <button
      type="button"
      class="btn-secondary"
      aria-label={theme === 'dark'
        ? 'Switch to light paper theme'
        : 'Switch to dark studio theme'}
      onclick={onToggleTheme}
    >
      {theme === 'dark' ? 'Light paper' : 'Dark studio'}
    </button>
  </div>

  <p role="status" class="sr-only">{statusAnnouncement}</p>
</header>

<style>
  .transport-dock {
    height: 52px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-right: var(--space-md);
    background-color: var(--color-surface-elevated);
    border-bottom: 1px solid var(--color-border-subtle);
    box-shadow: var(--shadow-elevated);
    user-select: none;
    -webkit-user-select: none;
  }

  .dock-left,
  .dock-right {
    display: flex;
    align-items: center;
    gap: var(--space-md);
  }

  .rail-chrome {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    height: 100%;
    padding: 0 var(--space-md);
  }

  .rail-chrome.is-mac {
    padding-left: 80px;
  }

  .rail-chrome.rail-open {
    width: 248px;
    flex-shrink: 0;
    border-right: 1px solid var(--color-border-subtle);
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .transport-group,
  .segmented-group {
    display: inline-flex;
    align-items: center;
  }

  .btn-play,
  .btn-segment,
  .btn-ghost,
  .btn-secondary,
  .mute-btn,
  .click-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    border-radius: var(--radius-md);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: var(--text-label-md-line);
    letter-spacing: var(--text-label-md-tracking);
    cursor: pointer;
  }

  .btn-play {
    min-inline-size: 68px;
    min-block-size: 32px;
    padding: 0 var(--space-md);
    border: 1px solid var(--color-accent-primary);
    background-color: var(--color-accent-primary);
    color: var(--color-accent-on-primary);
    font-size: var(--text-label-lg-size);
    font-weight: 600;
    line-height: var(--text-label-lg-line);
  }

  .btn-segment {
    min-inline-size: 24px;
    min-block-size: 32px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-control);
    border-radius: 0;
    background-color: var(--color-surface-panel);
    color: var(--color-ink-primary);
  }

  .segmented-group .btn-segment:first-child {
    border-top-left-radius: var(--radius-md);
    border-bottom-left-radius: var(--radius-md);
  }

  .segmented-group .btn-segment:last-child {
    border-top-right-radius: var(--radius-md);
    border-bottom-right-radius: var(--radius-md);
  }

  .btn-segment.is-middle {
    border-left: 0;
    border-right: 0;
  }

  .btn-ghost {
    min-inline-size: 28px;
    min-block-size: 28px;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-panel);
    color: var(--color-ink-muted);
  }

  .btn-secondary {
    min-block-size: 32px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-elevated);
    color: var(--color-ink-primary);
    font-size: var(--text-label-lg-size);
    line-height: var(--text-label-lg-line);
  }

  [aria-disabled='true'],
  .output-select:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .timecode-cluster {
    display: inline-flex;
    align-items: baseline;
    gap: var(--space-xs);
  }

  .timecode-cluster.is-dimmed {
    opacity: 0.5;
  }

  .timecode-hero {
    font-size: var(--text-timecode-hero-size);
    font-weight: 600;
    line-height: var(--text-timecode-hero-line);
    letter-spacing: var(--text-timecode-hero-tracking);
    color: var(--color-ink-primary);
  }

  .timecode-hero.is-preroll {
    color: var(--color-accent-primary);
  }

  .timecode-duration {
    font-size: var(--text-timecode-compact-size);
    line-height: var(--text-timecode-compact-line);
    color: var(--color-ink-subtle);
  }

  .dock-separator {
    width: 1px;
    height: 22px;
    border-left: 1px solid var(--color-border-subtle);
  }

  .output-dot {
    width: 8px;
    height: 8px;
    flex-shrink: 0;
    border-radius: var(--radius-full);
    background-color: var(--color-ink-subtle);
  }

  .output-dot.is-connected {
    background-color: var(--color-accent-step-ramp);
  }

  .volume-anchor {
    position: relative;
  }

  .volume-popover {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 30;
    width: 288px;
    padding: var(--space-md);
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-lg);
    background-color: var(--color-surface-elevated);
    box-shadow: var(--shadow-popover);
  }

  .volume-popover::before,
  .volume-popover::after {
    content: '';
    position: absolute;
    right: 24px;
    width: 0;
    height: 0;
    border-style: solid;
  }

  .volume-popover::before {
    top: -7px;
    border-width: 0 7px 7px 7px;
    border-color: transparent transparent var(--color-border-strong) transparent;
  }

  .volume-popover::after {
    top: -6px;
    border-width: 0 7px 7px 7px;
    border-color: transparent transparent var(--color-surface-elevated)
      transparent;
  }

  .mixer-row,
  .popover-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .mixer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .mixer-label {
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    line-height: var(--text-label-sm-line);
    letter-spacing: var(--text-label-sm-tracking);
    color: var(--color-ink-muted);
  }

  .mixer-readout {
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    color: var(--color-ink-subtle);
  }

  .stream-meta {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
    color: var(--color-ink-subtle);
  }

  .mixer-controls {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  input[type='range'] {
    --slider-track-size: 6px;
    --slider-thumb-size: 14px;
    --slider-track-radius: 999px;
    --slider-thumb-radius: 50%;
    --slider-track-color: var(--color-border-control);
    --slider-fill-color: var(--color-accent-primary);
    --slider-thumb-color: var(--color-ink-primary);
    --attr-min: 0;
    --attr-max: 1;
    --control-value: 1;
    --slider-progress: calc(
      (var(--control-value) - var(--attr-min)) /
        (var(--attr-max) - var(--attr-min)) * 100%
    );

    appearance: none;
    flex: 1;
    min-width: 0;
    block-size: 24px;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }

  input[type='range']::-webkit-slider-runnable-track {
    block-size: var(--slider-track-size);
    border: 0;
    border-radius: var(--slider-track-radius);
    background: linear-gradient(
      to right,
      var(--slider-fill-color) var(--slider-progress),
      var(--slider-track-color) var(--slider-progress)
    );
  }

  input[type='range']::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    inline-size: var(--slider-thumb-size);
    block-size: var(--slider-thumb-size);
    margin-block-start: calc(
      (var(--slider-track-size) - var(--slider-thumb-size)) / 2
    );
    border: 0;
    border-radius: var(--slider-thumb-radius);
    background: var(--slider-thumb-color);
  }

  input[type='range']::-moz-range-track {
    block-size: var(--slider-track-size);
    border: 0;
    border-radius: var(--slider-track-radius);
    background: var(--slider-track-color);
  }

  input[type='range']::-moz-range-progress {
    block-size: var(--slider-track-size);
    border-radius: var(--slider-track-radius);
    background: var(--slider-fill-color);
  }

  input[type='range']::-moz-range-thumb {
    inline-size: var(--slider-thumb-size);
    block-size: var(--slider-thumb-size);
    border: 0;
    border-radius: var(--slider-thumb-radius);
    background: var(--slider-thumb-color);
  }

  .mute-btn {
    min-inline-size: 46px;
    min-block-size: 26px;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-muted);
  }

  .mute-btn[aria-pressed='true'] {
    border-color: var(--color-accent-error);
    color: var(--color-accent-error);
    font-weight: 600;
  }

  .click-group {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-xs);
  }

  .click-btn {
    min-block-size: 28px;
    border: 1px solid var(--color-border-control);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-muted);
  }

  .click-btn[aria-pressed='true'] {
    border-color: var(--color-accent-primary);
    background-color: var(--color-surface-hover);
    color: var(--color-ink-primary);
    font-weight: 600;
  }

  .output-select {
    width: 100%;
    min-block-size: 30px;
    padding: 0 var(--space-sm);
    border: 1px solid var(--color-border-control);
    border-radius: var(--radius-md);
    background-color: var(--color-surface-canvas);
    color: var(--color-ink-primary);
    font-size: var(--text-body-sm-size);
    line-height: var(--text-body-sm-line);
  }

  @media (hover: hover) {
    .btn-ghost:hover,
    .btn-secondary:hover,
    .btn-segment:not([aria-disabled='true']):hover,
    .mute-btn:hover,
    .click-btn:hover {
      background-color: var(--color-surface-hover);
    }

    .btn-play:not([aria-disabled='true']):hover {
      filter: brightness(1.06);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .btn-ghost,
    .btn-secondary,
    .btn-segment,
    .btn-play,
    .mute-btn,
    .click-btn {
      transition: background-color var(--motion-state-change);
    }
  }
</style>
