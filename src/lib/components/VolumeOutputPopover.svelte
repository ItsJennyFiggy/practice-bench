<script lang="ts">
  import { tick } from 'svelte';
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    MixerSettings,
  } from '../api';
  import {
    DEFAULT_CUE_VOLUME,
    DEFAULT_TRACK_VOLUME,
  } from '../settings-contract';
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
    triggerEl: HTMLButtonElement | null;
    mixer: MixerSettings;
    defaultTrackVolume?: number;
    defaultCueVolume?: number;
    loadingDefaults?: boolean;
    activeTrackId?: string | null;
    hasTrackVolumeOverride?: boolean;
    clickSound: ClickSound;
    outputDevices: AudioOutputDeviceInfo[];
    preferredDevice: string | null;
    activeOutput: AudioStreamInfo | null;
    onUpdateMixer: (patch: Partial<MixerSettings>) => Promise<void> | void;
    onResetTrackVolumeOverride?: () => Promise<void> | void;
    onResetToDefaults?: () => Promise<void> | void;
    onSelectClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onClose: () => void;
  }

  let {
    triggerEl,
    mixer,
    defaultTrackVolume = DEFAULT_TRACK_VOLUME,
    defaultCueVolume = DEFAULT_CUE_VOLUME,
    loadingDefaults = false,
    activeTrackId = null,
    hasTrackVolumeOverride = false,
    clickSound,
    outputDevices,
    preferredDevice,
    activeOutput,
    onUpdateMixer,
    onResetTrackVolumeOverride,
    onResetToDefaults,
    onSelectClickSound,
    onSelectOutputDevice,
    onClose,
  }: Props = $props();

  let popoverPosition = $state({ top: 56, right: 16, caretRight: 18 });
  let popoverEl = $state<HTMLElement | null>(null);
  let draftTrackVolume = $state.raw<{
    trackId: string | null;
    value: number;
  } | null>(null);
  let draftCueVolume = $state<number | null>(null);

  function clamp01(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  }

  let effectiveTrackVolume = $derived(
    clamp01(
      draftTrackVolume !== null && draftTrackVolume.trackId === activeTrackId
        ? draftTrackVolume.value
        : mixer.track_volume,
    ),
  );
  let effectiveCueVolume = $derived(
    clamp01(draftCueVolume ?? mixer.cue_volume),
  );
  let clampedDefaultTrackVolume = $derived(clamp01(defaultTrackVolume));
  let clampedDefaultCueVolume = $derived(clamp01(defaultCueVolume));
  let canResetVolumes = $derived(
    !loadingDefaults &&
      (hasTrackVolumeOverride ||
        Math.abs(effectiveTrackVolume - clampedDefaultTrackVolume) > 0.001 ||
        Math.abs(effectiveCueVolume - clampedDefaultCueVolume) > 0.001),
  );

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
    const rect = triggerEl?.getBoundingClientRect();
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

  $effect(() => {
    void triggerEl;
    syncPopoverPosition();
    let cancelled = false;
    void tick().then(() => {
      if (!cancelled) {
        syncPopoverPosition();
      }
    });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (popoverEl?.contains(target) || triggerEl?.contains(target)) {
        return;
      }
      onClose();
    };
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        const trigger = triggerEl;
        onClose();
        trigger?.focus();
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
    const draft = { trackId: activeTrackId, value: clamped };
    draftTrackVolume = draft;
    try {
      await onUpdateMixer({ track_volume: clamped });
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftTrackVolume === draft) {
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

  async function resetTrackVolumeOverride(): Promise<void> {
    const nextTrack = clampedDefaultTrackVolume;
    const draft = { trackId: activeTrackId, value: nextTrack };
    draftTrackVolume = draft;
    try {
      if (onResetTrackVolumeOverride) {
        await onResetTrackVolumeOverride();
      } else {
        await onUpdateMixer({ track_volume: nextTrack });
      }
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftTrackVolume === draft) {
        draftTrackVolume = null;
      }
    }
  }

  async function resetVolumesToDefaults(): Promise<void> {
    const nextTrack = clampedDefaultTrackVolume;
    const nextCue = clampedDefaultCueVolume;
    const draft = { trackId: activeTrackId, value: nextTrack };
    draftTrackVolume = draft;
    draftCueVolume = nextCue;
    try {
      if (onResetToDefaults) {
        await onResetToDefaults();
      } else {
        await onUpdateMixer({
          track_volume: nextTrack,
          cue_volume: nextCue,
        });
      }
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftTrackVolume === draft) {
        draftTrackVolume = null;
      }
      if (draftCueVolume === nextCue) {
        draftCueVolume = null;
      }
    }
  }

  function percentLabel(value: number): string {
    return `${Math.round(clamp01(value) * 100)}%`;
  }
</script>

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
    <button
      type="button"
      class="reset-defaults-btn"
      disabled={!canResetVolumes}
      onclick={() => void resetVolumesToDefaults()}
    >
      Reset to defaults
    </button>
  </div>

  <div class="slider-group">
    <div class="slider-meta">
      <div class="slider-label-row">
        <label for="track-volume-slider" class="slider-label">Track</label>
        {#if hasTrackVolumeOverride}
          <span class="track-override-badge">Override</span>
          <button
            type="button"
            class="track-override-reset-btn"
            disabled={loadingDefaults}
            aria-label="Reset track volume override to default"
            onclick={() => void resetTrackVolumeOverride()}
          >
            Reset
          </button>
        {/if}
      </div>
      <span class="slider-pct tabular-nums" class:is-muted={mixer.track_muted}>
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
          safeInvoke(() => onUpdateMixer({ track_muted: !mixer.track_muted }))}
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
      <span class="slider-pct tabular-nums" class:is-muted={mixer.cue_muted}>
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
      connected={activeOutput !== null && disconnectedPreferredDevice === null}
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

<style>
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
    gap: var(--space-xs);
    border-bottom: 1px solid var(--color-border-subtle);
    padding-bottom: var(--space-xs);
  }

  .popover-title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
    color: var(--color-ink-subtle);
  }

  .reset-defaults-btn,
  .track-override-reset-btn {
    height: 24px;
    padding: 0 var(--space-xs);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change),
      border-color var(--motion-state-change);
  }

  .reset-defaults-btn:hover:not(:disabled),
  .track-override-reset-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .reset-defaults-btn:disabled,
  .track-override-reset-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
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
    gap: var(--space-xs);
  }

  .slider-label-row {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    min-width: 0;
  }

  .slider-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    color: var(--color-ink-muted);
  }

  .track-override-badge {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 var(--space-xs);
    border-radius: var(--radius-xs);
    background: color-mix(
      in srgb,
      var(--color-accent-primary) 12%,
      transparent
    );
    border: 1px solid
      color-mix(in srgb, var(--color-accent-primary) 35%, transparent);
    color: var(--color-accent-primary);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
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

  .output-row :global(.select-control) {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
