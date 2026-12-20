<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    MixerSettings,
    PracticeAction,
  } from '../api';
  import { formatTimecode } from '../format';
  import type { ThemeMode } from '../theme';
  import MuteButton from './MuteButton.svelte';
  import SegmentedControl from './SegmentedControl.svelte';
  import SelectRow from './SelectRow.svelte';
  import StudioSlider from './StudioSlider.svelte';

  const CLICK_SOUND_OPTIONS: { value: ClickSound; label: string }[] = [
    { value: 'Woodblock', label: 'Woodblock' },
    { value: 'Soft', label: 'Soft' },
    { value: 'Digital', label: 'Digital' },
  ];

  interface Props {
    hasTrack: boolean;
    isPlaying: boolean;
    positionMs: number;
    hasCheckpoints?: boolean;
    sidebarOpen: boolean;
    theme: ThemeMode;
    mixer: MixerSettings;
    clickSound: ClickSound;
    outputDevices: AudioOutputDeviceInfo[];
    preferredDevice: string | null;
    activeOutput: AudioStreamInfo | null;
    initialVolumeOpen?: boolean;
    midiMapOpen?: boolean;
    showMidiMap?: boolean;
    settingsOpen?: boolean;
    midiBoundActions?: readonly PracticeAction[];
    midiArmedAction?: string | null;
    /** Active MIDI Trigger feedback (DESIGN.md:483): the invoked control plus a sequence that re-fires the pulse on retrigger. */
    midiDispatchPulse?: {
      readonly action: PracticeAction;
      readonly seq: number;
    } | null;
    onToggleSidebar: () => void;
    onTogglePlayPause: () => void;
    onPreviousCheckpoint: () => void;
    onRestartCheckpoint: () => void;
    onNextCheckpoint: () => void;
    onUpdateMixer: (patch: Partial<MixerSettings>) => Promise<void> | void;
    onSelectClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onRefreshOutputDevices?: () => Promise<void> | void;
    onToggleMidiMap: () => void;
    onToggleTheme: () => void;
    onOpenSettings: () => void;
    onArmMidiAction?: (action: PracticeAction) => void;
  }

  let {
    hasTrack,
    isPlaying,
    positionMs,
    hasCheckpoints = true,
    sidebarOpen,
    theme,
    mixer,
    clickSound,
    outputDevices,
    preferredDevice,
    activeOutput,
    initialVolumeOpen = false,
    midiMapOpen = false,
    showMidiMap = true,
    settingsOpen = false,
    midiBoundActions = [],
    midiArmedAction = null,
    midiDispatchPulse = null,
    onToggleSidebar,
    onTogglePlayPause,
    onPreviousCheckpoint,
    onRestartCheckpoint,
    onNextCheckpoint,
    onUpdateMixer,
    onSelectClickSound,
    onSelectOutputDevice,
    onRefreshOutputDevices,
    onToggleMidiMap,
    onToggleTheme,
    onOpenSettings,
    onArmMidiAction,
  }: Props = $props();

  let volumeOpen = $state(false);
  let popoverPosition = $state({ top: 56, right: 16, caretRight: 18 });
  let volumeBtnEl = $state<HTMLButtonElement | null>(null);
  let popoverEl = $state<HTMLElement | null>(null);
  let draftTrackVolume = $state<number | null>(null);
  let draftCueVolume = $state<number | null>(null);

  function clamp01(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  }

  let effectiveTrackVolume = $derived(
    clamp01(draftTrackVolume ?? mixer.track_volume),
  );
  let effectiveCueVolume = $derived(
    clamp01(draftCueVolume ?? mixer.cue_volume),
  );

  let displayTimecode = $derived(
    hasTrack ? formatTimecode(positionMs) : '00:00.0',
  );
  let navDisabled = $derived(!hasTrack || !hasCheckpoints);

  let midiBoundActionSet = $derived(new Set(midiBoundActions));

  function isMidiBound(action: PracticeAction): boolean {
    return midiBoundActionSet.has(action);
  }

  function isMidiArmed(action: PracticeAction): boolean {
    return midiMapOpen && midiArmedAction === action;
  }

  /**
   * Map Mode exposes bound/armed state in the accessible name, matching the
   * midi-map-v2 export's "— armed for MIDI learn" modeling; normal-mode
   * labels are unchanged.
   */
  function midiStateLabel(baseLabel: string, action: PracticeAction): string {
    if (!midiMapOpen) {
      return baseLabel;
    }
    if (isMidiArmed(action)) {
      return `${baseLabel} — armed for MIDI learn`;
    }
    if (isMidiBound(action)) {
      return `${baseLabel} — bound to MIDI`;
    }
    return baseLabel;
  }

  let playPauseLabel = $derived(
    midiStateLabel(isPlaying ? 'Pause playback' : 'Play', 'PlayPause'),
  );
  let prevCheckpointLabel = $derived(
    midiStateLabel('Previous checkpoint', 'PrevCheckpoint'),
  );
  let restartCheckpointLabel = $derived(
    midiStateLabel('Restart checkpoint', 'RestartCheckpoint'),
  );
  let nextCheckpointLabel = $derived(
    midiStateLabel('Next checkpoint', 'NextCheckpoint'),
  );

  /**
   * Map Mode reroutes clicks on the four mappable transport controls to MIDI
   * arming for the current scope; normal-mode clicks keep their transport
   * behavior. Map Mode never falls through to a transport action, so an
   * absent arm callback leaves the click inert rather than triggering playback.
   */
  function handleMappableClick(
    action: PracticeAction,
    transportAction: () => void,
  ): void {
    if (midiMapOpen) {
      onArmMidiAction?.(action);
      return;
    }
    transportAction();
  }

  let uniqueOutputDevices = $derived.by(() => {
    const seen = new Set<string>();
    return outputDevices.filter((device) => {
      if (seen.has(device.name)) {
        return false;
      }
      seen.add(device.name);
      return true;
    });
  });

  let disconnectedPreferredDevice = $derived(
    preferredDevice !== null &&
      !uniqueOutputDevices.some((device) => device.name === preferredDevice)
      ? preferredDevice
      : null,
  );

  let selectedOutputValue = $derived(preferredDevice ?? '');

  function syncPopoverPosition(): void {
    const rect = volumeBtnEl?.getBoundingClientRect();
    if (!rect || rect.width === 0) {
      popoverPosition = { top: 56, right: 16, caretRight: 18 };
      return;
    }
    const popoverWidth = 264;
    const estimatedHeight = popoverEl?.offsetHeight || 260;
    const desiredRight = Math.max(8, window.innerWidth - rect.right - 8);
    const maxRight = Math.max(8, window.innerWidth - popoverWidth - 8);
    const clampedRight = Math.min(desiredRight, maxRight);
    const triggerCenterFromRight =
      window.innerWidth - (rect.left + rect.width / 2);
    const caretRight = Math.max(
      14,
      Math.min(popoverWidth - 18, triggerCenterFromRight - clampedRight - 5),
    );
    const maxTop = Math.max(8, window.innerHeight - estimatedHeight - 8);
    popoverPosition = {
      top: Math.min(maxTop, rect.bottom + 8),
      right: clampedRight,
      caretRight,
    };
  }

  onMount(() => {
    if (initialVolumeOpen) {
      volumeOpen = true;
      void tick().then(syncPopoverPosition);
    }
  });

  $effect(() => {
    if (!volumeOpen) {
      return;
    }
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (popoverEl?.contains(target) || volumeBtnEl?.contains(target)) {
        return;
      }
      volumeOpen = false;
    };
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        volumeOpen = false;
        volumeBtnEl?.focus();
      }
    };
    const handleResize = () => {
      syncPopoverPosition();
    };
    window.addEventListener('pointerdown', handleOutside, { capture: true });
    window.addEventListener('keydown', handleKeydown, { capture: true });
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pointerdown', handleOutside, {
        capture: true,
      });
      window.removeEventListener('keydown', handleKeydown, { capture: true });
      window.removeEventListener('resize', handleResize);
    };
  });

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

  async function toggleVolumePopover(): Promise<void> {
    if (volumeOpen) {
      volumeOpen = false;
      return;
    }
    syncPopoverPosition();
    volumeOpen = true;
    if (onRefreshOutputDevices) {
      safeInvoke(onRefreshOutputDevices);
    }
    await tick();
    syncPopoverPosition();
  }

  function percentLabel(value: number): string {
    return `${Math.round(clamp01(value) * 100)}%`;
  }
</script>

<!--
  Active MIDI Trigger pulse overlay (DESIGN.md:483). The span is keyed on the
  feedback sequence, so a retrigger recreates it and the CSS animation
  re-fires instead of being swallowed as a duplicate; the invoked button
  itself is never recreated, so focus is preserved.
-->
{#snippet dispatchPulse(action: PracticeAction, inset: boolean)}
  {#if midiDispatchPulse?.action === action}
    {#key midiDispatchPulse.seq}
      <span
        class="midi-dispatch-pulse"
        class:midi-dispatch-pulse-inset={inset}
        aria-hidden="true"
      ></span>
    {/key}
  {/if}
{/snippet}

<div class="top-chrome" class:is-rail-collapsed={!sidebarOpen}>
  <div class="chrome-rail-slot" data-tauri-drag-region>
    <div
      class="traffic-light-spacer"
      data-tauri-drag-region
      aria-hidden="true"
    ></div>
    <button
      type="button"
      class="chrome-icon-btn"
      aria-label="Toggle sidebar"
      aria-pressed={sidebarOpen}
      title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
      onclick={onToggleSidebar}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="1.75"
          y="2.5"
          width="12.5"
          height="11"
          rx="1.75"
          stroke="currentColor"
          stroke-width="1.3"
        />
        <line
          x1="6"
          y1="2.5"
          x2="6"
          y2="13.5"
          stroke="currentColor"
          stroke-width="1.3"
        />
      </svg>
    </button>
  </div>

  <header
    class="transport-bar"
    data-tauri-drag-region
    aria-label="Transport controls"
  >
    <div class="transport-cluster">
      <button
        id="play-pause-btn"
        type="button"
        class="play-pause-btn"
        class:is-dimmed={!hasTrack && !midiMapOpen}
        class:is-midi-mappable={midiMapOpen}
        class:is-midi-armed={isMidiArmed('PlayPause')}
        data-midi-action="PlayPause"
        disabled={!hasTrack && !midiMapOpen}
        aria-label={playPauseLabel}
        onclick={() => handleMappableClick('PlayPause', onTogglePlayPause)}
      >
        {#if isPlaying}
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
          >
            <rect x="3.5" y="2.5" width="3" height="11" rx="0.75" />
            <rect x="9.5" y="2.5" width="3" height="11" rx="0.75" />
          </svg>
        {:else}
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M4.5 2.75L13 8L4.5 13.25V2.75Z" />
          </svg>
        {/if}
        {@render dispatchPulse('PlayPause', false)}
      </button>

      <div
        class="checkpoint-nav-group"
        class:is-dimmed={navDisabled && !midiMapOpen}
        role="group"
        aria-label="Checkpoint navigation"
      >
        <button
          type="button"
          class="seg-nav-btn"
          class:is-midi-mappable={midiMapOpen}
          class:is-midi-bound={midiMapOpen && isMidiBound('PrevCheckpoint')}
          class:is-midi-armed={isMidiArmed('PrevCheckpoint')}
          data-midi-action="PrevCheckpoint"
          aria-label={prevCheckpointLabel}
          title={prevCheckpointLabel}
          disabled={navDisabled && !midiMapOpen}
          onclick={() =>
            handleMappableClick('PrevCheckpoint', onPreviousCheckpoint)}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="1.75" height="10" rx="0.5" />
            <path d="M12.5 3.25L6 8L12.5 12.75V3.25Z" />
          </svg>
          {#if midiMapOpen && isMidiBound('PrevCheckpoint')}
            <span class="midi-bound-dot" aria-hidden="true"></span>
          {/if}
          {@render dispatchPulse('PrevCheckpoint', true)}
        </button>

        <button
          type="button"
          class="seg-nav-btn"
          class:is-midi-mappable={midiMapOpen}
          class:is-midi-bound={midiMapOpen && isMidiBound('RestartCheckpoint')}
          class:is-midi-armed={isMidiArmed('RestartCheckpoint')}
          data-midi-action="RestartCheckpoint"
          aria-label={restartCheckpointLabel}
          title={restartCheckpointLabel}
          disabled={navDisabled && !midiMapOpen}
          onclick={() =>
            handleMappableClick('RestartCheckpoint', onRestartCheckpoint)}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4.25 6.25A4.75 4.75 0 1 1 3.5 9.5"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
            <path
              d="M2.25 4.5V7H4.75"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          {#if midiMapOpen && isMidiBound('RestartCheckpoint')}
            <span class="midi-bound-dot" aria-hidden="true"></span>
          {/if}
          {@render dispatchPulse('RestartCheckpoint', true)}
        </button>

        <button
          type="button"
          class="seg-nav-btn"
          class:is-midi-mappable={midiMapOpen}
          class:is-midi-bound={midiMapOpen && isMidiBound('NextCheckpoint')}
          class:is-midi-armed={isMidiArmed('NextCheckpoint')}
          data-midi-action="NextCheckpoint"
          aria-label={nextCheckpointLabel}
          title={nextCheckpointLabel}
          disabled={navDisabled && !midiMapOpen}
          onclick={() =>
            handleMappableClick('NextCheckpoint', onNextCheckpoint)}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M3.5 3.25L10 8L3.5 12.75V3.25Z" />
            <rect x="11.25" y="3" width="1.75" height="10" rx="0.5" />
          </svg>
          {#if midiMapOpen && isMidiBound('NextCheckpoint')}
            <span class="midi-bound-dot" aria-hidden="true"></span>
          {/if}
          {@render dispatchPulse('NextCheckpoint', true)}
        </button>
      </div>

      <div class="timecode-well" class:is-dimmed={!hasTrack}>
        <span id="main-timecode" class="timecode-text tabular-nums">
          {displayTimecode}
        </span>
      </div>
    </div>

    <div class="utility-cluster">
      <button
        bind:this={volumeBtnEl}
        id="volume-btn"
        type="button"
        class="chrome-icon-btn"
        class:is-active={volumeOpen}
        aria-label="Volume and output"
        aria-expanded={volumeOpen}
        title="Volume and output"
        onclick={() => void toggleVolumePopover()}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3 6.25H5.75L9.25 3.25V12.75L5.75 9.75H3V6.25Z"
            stroke="currentColor"
            stroke-width="1.35"
            stroke-linejoin="round"
          />
          <path
            d="M11.5 5.5C12.35 6.25 12.8 7.08 12.8 8C12.8 8.92 12.35 9.75 11.5 10.5"
            stroke="currentColor"
            stroke-width="1.35"
            stroke-linecap="round"
          />
        </svg>
      </button>

      {#if showMidiMap}
        <button
          id="midi-toggle-btn"
          type="button"
          class="midi-map-btn"
          class:is-active={midiMapOpen}
          aria-pressed={midiMapOpen}
          onclick={onToggleMidiMap}
        >
          MIDI Map
        </button>
      {/if}

      <button
        id="theme-toggle-btn"
        type="button"
        class="chrome-icon-btn"
        aria-label={theme === 'dark'
          ? 'Switch to light theme'
          : 'Switch to dark theme'}
        title={theme === 'dark'
          ? 'Switch to light theme'
          : 'Switch to dark theme'}
        onclick={onToggleTheme}
      >
        {#if theme === 'dark'}
          <svg
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="8"
              cy="8"
              r="3"
              stroke="currentColor"
              stroke-width="1.35"
            />
            <path
              d="M8 1.75V3M8 13V14.25M1.75 8H3M13 8H14.25M3.58 3.58L4.46 4.46M11.54 11.54L12.42 12.42M12.42 3.58L11.54 4.46M4.46 11.54L3.58 12.42"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linecap="round"
            />
          </svg>
        {:else}
          <svg
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M12.75 9.85A5.25 5.25 0 0 1 6.15 3.25A5.25 5.25 0 1 0 12.75 9.85Z"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linejoin="round"
            />
          </svg>
        {/if}
      </button>

      <button
        id="settings-btn"
        type="button"
        class="chrome-icon-btn"
        class:is-active={settingsOpen}
        aria-label="Settings"
        aria-haspopup="dialog"
        aria-expanded={settingsOpen}
        title="Settings"
        onclick={onOpenSettings}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="8"
            cy="8"
            r="5"
            stroke="currentColor"
            stroke-width="2.8"
            stroke-dasharray="1.96 1.96"
          />
          <circle
            cx="8"
            cy="8"
            r="2"
            stroke="currentColor"
            stroke-width="1.35"
          />
        </svg>
      </button>
    </div>
  </header>

  {#if volumeOpen}
    <section
      bind:this={popoverEl}
      class="volume-popover"
      aria-label="Volume and output popover"
      style:top="{popoverPosition.top}px"
      style:right="{popoverPosition.right}px"
    >
      <span
        class="popover-caret"
        style:right="{popoverPosition.caretRight}px"
        aria-hidden="true"
      ></span>

      <div class="popover-header">
        <h3 class="popover-title">VOLUME &amp; OUTPUT</h3>
      </div>

      <div class="slider-group">
        <div class="slider-meta">
          <label for="track-volume-slider" class="slider-label">Track</label>
          <span
            class="slider-pct tabular-nums"
            class:is-muted={mixer.track_muted}
          >
            {percentLabel(effectiveTrackVolume)}
          </span>
        </div>
        <div class="slider-row">
          <MuteButton
            muted={mixer.track_muted}
            label="Mute track"
            unmuteLabel="Unmute track"
            icon
            onToggle={() =>
              safeInvoke(() =>
                onUpdateMixer({ track_muted: !mixer.track_muted }),
              )}
          />
          <StudioSlider
            id="track-volume-slider"
            label="Track volume"
            value={effectiveTrackVolume}
            valueText={percentLabel(effectiveTrackVolume)}
            muted={mixer.track_muted}
            onInput={(next) => void commitTrackVolume(next)}
          />
        </div>
      </div>

      <div class="slider-group">
        <div class="slider-meta">
          <label for="metronome-volume-slider" class="slider-label">
            Metronome &amp; cues
          </label>
          <span
            class="slider-pct tabular-nums"
            class:is-muted={mixer.cue_muted}
          >
            {percentLabel(effectiveCueVolume)}
          </span>
        </div>
        <div class="slider-row">
          <MuteButton
            muted={mixer.cue_muted}
            label="Mute metronome and cues"
            unmuteLabel="Unmute metronome and cues"
            icon
            onToggle={() =>
              safeInvoke(() => onUpdateMixer({ cue_muted: !mixer.cue_muted }))}
          />
          <StudioSlider
            id="metronome-volume-slider"
            label="Metronome and cues volume"
            value={effectiveCueVolume}
            valueText={percentLabel(effectiveCueVolume)}
            muted={mixer.cue_muted}
            onInput={(next) => void commitCueVolume(next)}
          />
        </div>
      </div>

      <div class="click-group">
        <span class="slider-label">Click sound</span>
        <SegmentedControl
          options={CLICK_SOUND_OPTIONS}
          value={clickSound}
          onSelect={(sound) => safeInvoke(() => onSelectClickSound(sound))}
          label="Click sound"
        />
      </div>

      <div class="output-row">
        <SelectRow
          connected={activeOutput !== null &&
            disconnectedPreferredDevice === null}
          dotTitle={disconnectedPreferredDevice !== null
            ? 'Preferred output disconnected'
            : activeOutput
              ? 'Output connected'
              : 'System default output'}
          selectLabel="Audio output device"
          value={selectedOutputValue}
          onChange={(raw) =>
            safeInvoke(() => onSelectOutputDevice(raw.length > 0 ? raw : null))}
        >
          {#snippet children()}
            <option value="">
              Output: Default system device{activeOutput
                ? ` (${activeOutput.device_name})`
                : ''}
            </option>
            {#if disconnectedPreferredDevice !== null}
              <option value={disconnectedPreferredDevice}>
                Output: {disconnectedPreferredDevice} (Disconnected)
              </option>
            {/if}
            {#each uniqueOutputDevices as device (device.name)}
              <option value={device.name}>
                Output: {device.name}{device.is_default ? ' (Default)' : ''}
              </option>
            {/each}
          {/snippet}
        </SelectRow>
      </div>
    </section>
  {/if}
</div>

<style>
  .top-chrome {
    height: 52px;
    flex: none;
    display: grid;
    grid-template-columns: 248px minmax(0, 1fr);
    background: var(--color-surface-elevated);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .top-chrome.is-rail-collapsed {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .chrome-rail-slot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-sm) 0 var(--space-md);
    border-right: 1px solid var(--color-border-subtle);
    gap: var(--space-sm);
  }

  .traffic-light-spacer {
    width: 68px;
    height: 20px;
    flex: none;
  }

  .transport-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-sm);
    min-width: 0;
    gap: var(--space-sm);
  }

  .transport-cluster,
  .utility-cluster {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .play-pause-btn {
    position: relative;
    width: 34px;
    height: 30px;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--color-accent-primary);
    color: var(--color-accent-on-primary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: filter var(--motion-state-change);
  }

  .play-pause-btn:hover:not(:disabled) {
    filter: brightness(1.06);
  }

  .play-pause-btn.is-dimmed,
  .checkpoint-nav-group.is-dimmed,
  .timecode-well.is-dimmed {
    opacity: 0.45;
  }

  .play-pause-btn:disabled {
    cursor: not-allowed;
  }

  .checkpoint-nav-group {
    height: 30px;
    margin-left: var(--space-xs);
    background: var(--color-surface-panel);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
  }

  .seg-nav-btn {
    position: relative;
    width: 28px;
    height: 100%;
    border: 0;
    background: transparent;
    color: var(--color-ink-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .seg-nav-btn:first-child {
    border-top-left-radius: var(--radius-sm);
    border-bottom-left-radius: var(--radius-sm);
  }

  .seg-nav-btn:last-child {
    border-top-right-radius: var(--radius-sm);
    border-bottom-right-radius: var(--radius-sm);
  }

  .seg-nav-btn:focus-visible {
    position: relative;
    z-index: 1;
    outline-offset: -2px;
  }

  .seg-nav-btn:not(:last-child) {
    border-right: 1px solid var(--color-border-subtle);
  }

  .seg-nav-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .seg-nav-btn:disabled {
    cursor: not-allowed;
  }

  /*
   * MIDI Map Mode states on the four mappable transport controls. Rings are
   * drawn with box-shadow (never border/outline) so state changes cause zero
   * layout shift and never collide with the :focus-visible outline.
   * Play/Pause keeps its solid amber fill (no tint, no bound dot per
   * DESIGN_DELTAS.md); the checkpoint nav buttons take a 15% violet tint.
   */
  .play-pause-btn.is-midi-mappable {
    box-shadow: 0 0 0 1px var(--color-accent-midi);
  }

  .play-pause-btn.is-midi-armed {
    box-shadow: 0 0 0 2px var(--color-accent-midi);
    animation: midi-armed-pulse-outset 1.2s ease-in-out infinite;
  }

  .seg-nav-btn.is-midi-mappable {
    background-color: color-mix(
      in srgb,
      var(--color-accent-midi) 15%,
      transparent
    );
    box-shadow: inset 0 0 0 1px var(--color-accent-midi);
  }

  .seg-nav-btn.is-midi-mappable:hover:not(:disabled) {
    background-color: color-mix(
      in srgb,
      var(--color-accent-midi) 25%,
      transparent
    );
    color: var(--color-ink-primary);
  }

  .seg-nav-btn.is-midi-armed {
    box-shadow: inset 0 0 0 2px var(--color-accent-midi);
    animation: midi-armed-pulse-inset 1.2s ease-in-out infinite;
  }

  .midi-bound-dot {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 4px;
    height: 4px;
    border-radius: var(--radius-full);
    background: var(--color-accent-midi);
    box-shadow: 0 0 0 1px var(--color-surface-canvas);
    pointer-events: none;
  }

  @keyframes midi-armed-pulse-outset {
    0%,
    100% {
      box-shadow: 0 0 0 2px var(--color-accent-midi);
    }
    50% {
      box-shadow: 0 0 0 2px
        color-mix(in srgb, var(--color-accent-midi) 35%, transparent);
    }
  }

  @keyframes midi-armed-pulse-inset {
    0%,
    100% {
      box-shadow: inset 0 0 0 2px var(--color-accent-midi);
    }
    50% {
      box-shadow: inset 0 0 0 2px
        color-mix(in srgb, var(--color-accent-midi) 35%, transparent);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .play-pause-btn.is-midi-armed,
    .seg-nav-btn.is-midi-armed {
      animation: none;
    }
  }

  /*
   * Active MIDI Trigger dispatch pulse (DESIGN.md:483): a 180ms violet ring
   * on the invoked control, drawn on an absolutely-positioned overlay span
   * so it never alters layout geometry or collides with the :focus-visible
   * outline. Outset ring for the solid amber Play/Pause, inset for the
   * segmented checkpoint nav buttons — mirroring the Map Mode ring
   * treatment. The base rule carries the static high-contrast ring; the
   * animation fades it out, and prefers-reduced-motion kills the animation
   * so the static ring is the alternative rather than motion.
   */
  .midi-dispatch-pulse {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    box-shadow: 0 0 0 2px var(--color-accent-midi);
    animation: midi-dispatch-pulse-outset var(--motion-midi-pulse) forwards;
  }

  .midi-dispatch-pulse-inset {
    box-shadow: inset 0 0 0 2px var(--color-accent-midi);
    animation-name: midi-dispatch-pulse-inset;
  }

  @keyframes midi-dispatch-pulse-outset {
    from {
      box-shadow: 0 0 0 2px var(--color-accent-midi);
    }
    to {
      box-shadow: 0 0 0 2px transparent;
    }
  }

  @keyframes midi-dispatch-pulse-inset {
    from {
      box-shadow: inset 0 0 0 2px var(--color-accent-midi);
    }
    to {
      box-shadow: inset 0 0 0 2px transparent;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .midi-dispatch-pulse {
      animation: none;
    }
  }

  .timecode-well {
    height: 34px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    background: var(--color-surface-canvas);
    border: 1px solid var(--color-border-subtle);
    display: inline-flex;
    align-items: center;
  }

  .timecode-well.is-dimmed .timecode-text {
    color: var(--color-ink-subtle);
  }

  .timecode-text {
    font-size: var(--text-timecode-hero-size);
    font-weight: 600;
    line-height: 1;
    letter-spacing: var(--text-timecode-hero-tracking);
    color: var(--color-ink-primary);
  }

  .chrome-icon-btn {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change),
      border-color var(--motion-state-change);
  }

  .chrome-icon-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .chrome-icon-btn.is-active {
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 14%,
      transparent
    );
    border-color: var(--color-accent-primary);
    color: var(--color-accent-primary);
  }

  .midi-map-btn {
    height: 28px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-md-size);
    font-weight: 500;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change),
      border-color var(--motion-state-change);
  }

  .midi-map-btn:hover {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .midi-map-btn.is-active {
    background: color-mix(in srgb, var(--color-accent-midi) 18%, transparent);
    border-color: var(--color-accent-midi);
    color: var(--color-ink-primary);
  }

  .volume-popover {
    position: fixed;
    z-index: 50;
    width: 264px;
    background: var(--color-surface-elevated);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-lg);
    padding: var(--space-sm);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .popover-caret {
    position: absolute;
    top: -5px;
    width: 10px;
    height: 10px;
    transform: rotate(45deg);
    background: var(--color-surface-elevated);
    border-top: 1px solid var(--color-border-strong);
    border-left: 1px solid var(--color-border-strong);
  }

  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid var(--color-border-subtle);
    padding-bottom: var(--space-xs);
  }

  .popover-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-ink-subtle);
  }

  .slider-group,
  .click-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }

  .slider-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .slider-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-muted);
  }

  .slider-pct {
    font-size: var(--text-keycap-size);
    color: var(--color-ink-primary);
  }

  .slider-pct.is-muted {
    color: var(--color-ink-subtle);
  }

  .slider-row {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }

  .output-row {
    padding-top: var(--space-sm);
    border-top: 1px solid var(--color-border-subtle);
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }
</style>
