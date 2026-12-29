<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    LoopBounds,
    LoopSettings,
    MixerSettings,
    PlaybackDspParams,
    PracticeAction,
  } from '../api';
  import { formatTimecode } from '../format';
  import { DEFAULT_LOOP_SETTINGS, validBpm } from '../loop-contract';
  import {
    DEFAULT_FINE_TUNE_CENTS,
    DEFAULT_PITCH_SEMITONES,
    DEFAULT_TEMPO_PERCENT,
    DEFAULT_TEMPO_RATIO,
    MAX_PITCH_SEMITONES,
    MAX_TEMPO_PERCENT,
    MIN_PITCH_SEMITONES,
    MIN_TEMPO_PERCENT,
    TEMPO_FINE_STEP_PERCENT,
    TEMPO_STEP_PERCENT,
    formatPitchLabel,
    formatTempoLabel,
    isDefaultPitch,
    isDefaultTempoRatio,
  } from '../playback-dsp';
  import {
    DEFAULT_CUE_VOLUME,
    DEFAULT_TRACK_VOLUME,
  } from '../settings-contract';
  import LoopSettingsPopover from './LoopSettingsPopover.svelte';
  import NumericScrubber from './NumericScrubber.svelte';
  import PitchFineTunePopover from './PitchFineTunePopover.svelte';
  import VolumeOutputPopover from './VolumeOutputPopover.svelte';

  interface Props {
    hasTrack: boolean;
    isPlaying: boolean;
    positionMs: number;
    hasCheckpoints?: boolean;
    sidebarOpen: boolean;
    mixer: MixerSettings;
    defaultTrackVolume?: number;
    defaultCueVolume?: number;
    loadingDefaults?: boolean;
    activeTrackId?: string | null;
    hasTrackVolumeOverride?: boolean;
    baseBpm?: number | null;
    tempoRatio?: number;
    pitchSemitones?: number;
    fineTuneCents?: number;
    loopBounds?: LoopBounds | null;
    loopEnabled?: boolean;
    loopSettings?: LoopSettings;
    loopBpm?: number;
    speedRampEnabled?: boolean;
    speedRampCurrentPass?: number;
    speedRampTotalPasses?: number;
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
    /**
     * Active MIDI Trigger feedback (DESIGN.md — Active MIDI Trigger): the
     * invoked control plus a sequence that re-fires the pulse on retrigger.
     */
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
    onResetTrackVolumeOverride?: () => Promise<void> | void;
    onResetToDefaults?: () => Promise<void> | void;
    onUpdatePlaybackDsp?: (params: PlaybackDspParams) => Promise<void> | void;
    onUpdatePitch?: (
      pitchSemitones: number,
      fineTuneCents: number,
    ) => Promise<void> | void;
    onToggleLoop?: () => void;
    onUpdateLoopSettings?: (settings: LoopSettings) => Promise<void> | void;
    onClearLoopBounds?: () => Promise<void> | void;
    onToggleSpeedRamp?: () => void;
    onSelectClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onRefreshOutputDevices?: () => Promise<void> | void;
    onToggleMidiMap: () => void;
    onOpenSettings: () => void;
    onArmMidiAction?: (action: PracticeAction) => void;
  }

  let {
    hasTrack,
    isPlaying,
    positionMs,
    hasCheckpoints = true,
    sidebarOpen,
    mixer,
    defaultTrackVolume = DEFAULT_TRACK_VOLUME,
    defaultCueVolume = DEFAULT_CUE_VOLUME,
    loadingDefaults = false,
    activeTrackId = null,
    hasTrackVolumeOverride = false,
    baseBpm = null,
    tempoRatio = DEFAULT_TEMPO_RATIO,
    pitchSemitones = DEFAULT_PITCH_SEMITONES,
    fineTuneCents = DEFAULT_FINE_TUNE_CENTS,
    loopBounds = null,
    loopEnabled = false,
    loopSettings = DEFAULT_LOOP_SETTINGS,
    loopBpm = 120,
    speedRampEnabled = false,
    speedRampCurrentPass = 0,
    speedRampTotalPasses = 0,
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
    onResetTrackVolumeOverride,
    onResetToDefaults,
    onUpdatePlaybackDsp,
    onUpdatePitch,
    onToggleLoop,
    onUpdateLoopSettings,
    onClearLoopBounds,
    onToggleSpeedRamp,
    onSelectClickSound,
    onSelectOutputDevice,
    onRefreshOutputDevices,
    onToggleMidiMap,
    onOpenSettings,
    onArmMidiAction,
  }: Props = $props();

  let volumeOpen = $state(false);
  let volumeBtnEl = $state<HTMLButtonElement | null>(null);
  let pitchOpen = $state(false);
  let pitchBtnEl = $state<HTMLButtonElement | null>(null);
  let loopOpen = $state(false);
  let loopSettingsBtnEl = $state<HTMLButtonElement | null>(null);

  $effect(() => {
    if (!hasTrack) {
      pitchOpen = false;
      loopOpen = false;
    }
  });

  let hasLoopBounds = $derived(loopBounds !== null);
  let loopActive = $derived(hasTrack && loopEnabled && hasLoopBounds);
  let speedRampActive = $derived(hasTrack && speedRampEnabled);
  let speedRampPassLabel = $derived(
    speedRampActive && speedRampTotalPasses > 0
      ? ` · ${speedRampCurrentPass}/${speedRampTotalPasses}`
      : '',
  );

  let effectiveTempoRatio = $derived(
    hasTrack ? tempoRatio : DEFAULT_TEMPO_RATIO,
  );
  let tempoPercent = $derived(
    Math.max(
      MIN_TEMPO_PERCENT,
      Math.min(MAX_TEMPO_PERCENT, Math.round(effectiveTempoRatio * 100)),
    ),
  );
  let effectivePitchSemitones = $derived(
    hasTrack ? pitchSemitones : DEFAULT_PITCH_SEMITONES,
  );
  let effectiveFineTuneCents = $derived(
    hasTrack ? fineTuneCents : DEFAULT_FINE_TUNE_CENTS,
  );
  let tempoModified = $derived(!isDefaultTempoRatio(effectiveTempoRatio));
  let hasTempoBpm = $derived(hasTrack && validBpm(baseBpm) !== null);
  let hasWideReadouts = $derived(
    hasTrack && hasTempoBpm && effectiveFineTuneCents !== 0 && speedRampActive,
  );
  let hasLongRampPass = $derived(
    hasTrack && hasTempoBpm && speedRampActive && speedRampTotalPasses >= 100,
  );
  let pitchModified = $derived(
    !isDefaultPitch(effectivePitchSemitones, effectiveFineTuneCents),
  );
  let displayPitchLabel = $derived(
    formatPitchLabel(effectivePitchSemitones, effectiveFineTuneCents),
  );

  function parseTempoPercent(raw: string): number | null {
    const cleaned = raw.replace(/%$/, '').trim();
    if (cleaned.length === 0) {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }

  function emitPlaybackDsp(next: PlaybackDspParams): void {
    if (!hasTrack || !onUpdatePlaybackDsp) {
      return;
    }
    try {
      const result = onUpdatePlaybackDsp(next);
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // Errors are surfaced by the store/caller.
    }
  }

  function commitTempoPercent(nextPct: number): void {
    const clampedPct = Math.max(
      MIN_TEMPO_PERCENT,
      Math.min(MAX_TEMPO_PERCENT, Math.round(nextPct)),
    );
    emitPlaybackDsp({
      tempo_ratio: Number((clampedPct / 100).toFixed(2)),
      pitch_semitones: effectivePitchSemitones,
      fine_tune_cents: effectiveFineTuneCents,
    });
  }

  function stepTempo(direction: -1 | 1, fine: boolean): void {
    const step = fine ? TEMPO_FINE_STEP_PERCENT : TEMPO_STEP_PERCENT;
    const nextPct = Math.max(
      MIN_TEMPO_PERCENT,
      Math.min(MAX_TEMPO_PERCENT, tempoPercent + direction * step),
    );
    if (nextPct !== tempoPercent) {
      commitTempoPercent(nextPct);
    }
  }

  function commitPitch(nextSemitones: number, nextCents: number): void {
    const clampedSemitones = Math.max(
      MIN_PITCH_SEMITONES,
      Math.min(MAX_PITCH_SEMITONES, Math.round(nextSemitones)),
    );
    if (onUpdatePitch) {
      if (!hasTrack) {
        return;
      }
      try {
        const result = onUpdatePitch(clampedSemitones, nextCents);
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => {});
        }
      } catch {
        // Errors are surfaced by the store/caller.
      }
      return;
    }
    emitPlaybackDsp({
      tempo_ratio: effectiveTempoRatio,
      pitch_semitones: clampedSemitones,
      fine_tune_cents: nextCents,
    });
  }

  function stepPitch(direction: -1 | 1): void {
    const next = Math.max(
      MIN_PITCH_SEMITONES,
      Math.min(MAX_PITCH_SEMITONES, effectivePitchSemitones + direction),
    );
    if (next !== effectivePitchSemitones) {
      commitPitch(next, effectiveFineTuneCents);
    }
  }

  function togglePitchPopover(): void {
    if (!hasTrack) {
      return;
    }
    if (pitchOpen) {
      pitchOpen = false;
      return;
    }
    volumeOpen = false;
    loopOpen = false;
    pitchOpen = true;
  }

  function toggleLoopPopover(): void {
    if (!hasTrack) {
      return;
    }
    if (loopOpen) {
      loopOpen = false;
      return;
    }
    volumeOpen = false;
    pitchOpen = false;
    loopOpen = true;
  }

  function handleLoopToggleClick(): void {
    handleMappableClick('LoopToggle', () => {
      if (!hasTrack || !hasLoopBounds) {
        return;
      }
      onToggleLoop?.();
    });
  }

  function emitLoopSettings(next: LoopSettings): void {
    if (!hasTrack || !onUpdateLoopSettings) {
      return;
    }
    try {
      const result = onUpdateLoopSettings(next);
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // Errors are surfaced by the store/caller.
    }
  }

  function emitClearLoopBounds(): void {
    if (!hasTrack || !onClearLoopBounds) {
      return;
    }
    try {
      const result = onClearLoopBounds();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // Errors are surfaced by the store/caller.
    }
  }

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
  let loopToggleLabel = $derived(midiStateLabel('Loop A–B', 'LoopToggle'));

  /**
   * Map Mode reroutes clicks on the five mappable transport controls to MIDI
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

  onMount(() => {
    if (initialVolumeOpen) {
      volumeOpen = true;
    }
  });

  function toggleVolumePopover(): void {
    if (volumeOpen) {
      volumeOpen = false;
      return;
    }
    pitchOpen = false;
    loopOpen = false;
    volumeOpen = true;
    if (onRefreshOutputDevices) {
      try {
        const result = onRefreshOutputDevices();
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => {});
        }
      } catch {
        // Errors are surfaced by the store/caller.
      }
    }
  }
</script>

<!--
  Active MIDI Trigger pulse overlay (DESIGN.md — Active MIDI Trigger). The span is keyed on the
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
    class:has-wide-readouts={hasWideReadouts}
    class:has-long-ramp-pass={hasLongRampPass}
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

      <div class="encoder-group" class:is-dimmed={!hasTrack}>
        <span class="encoder-label" id="tempo-encoder-label">Tempo</span>
        <div
          class="encoder-well tempo-well"
          class:has-bpm={hasTempoBpm}
          class:is-modified={hasTrack && tempoModified}
          data-modified={hasTrack && tempoModified ? 'true' : undefined}
          role="group"
          aria-labelledby="tempo-encoder-label"
        >
          <button
            id="tempo-down"
            type="button"
            class="encoder-step-btn"
            aria-label="Decrease tempo"
            title="Decrease tempo"
            disabled={!hasTrack || tempoPercent <= MIN_TEMPO_PERCENT}
            onclick={(event) => stepTempo(-1, event.shiftKey)}
          >
            −
          </button>
          <NumericScrubber
            value={tempoPercent}
            min={MIN_TEMPO_PERCENT}
            max={MAX_TEMPO_PERCENT}
            step={TEMPO_STEP_PERCENT}
            fineStep={TEMPO_FINE_STEP_PERCENT}
            defaultValue={DEFAULT_TEMPO_PERCENT}
            formatValue={(pct) =>
              formatTempoLabel(
                hasTrack ? pct / 100 : DEFAULT_TEMPO_RATIO,
                hasTrack ? baseBpm : null,
              )}
            formatEditValue={(pct) => String(pct)}
            parseValue={parseTempoPercent}
            label="Tempo percentage"
            disabled={!hasTrack}
            onCommit={commitTempoPercent}
          />
          <button
            id="tempo-up"
            type="button"
            class="encoder-step-btn encoder-step-up"
            aria-label="Increase tempo"
            title="Increase tempo"
            disabled={!hasTrack || tempoPercent >= MAX_TEMPO_PERCENT}
            onclick={(event) => stepTempo(1, event.shiftKey)}
          >
            +
          </button>
          <button
            id="tempo-reset"
            type="button"
            class="encoder-reset-btn"
            aria-label="Reset tempo to 100%"
            title="Reset tempo to 100%"
            disabled={!hasTrack || !tempoModified}
            onclick={() => commitTempoPercent(DEFAULT_TEMPO_PERCENT)}
          >
            ×
          </button>
        </div>
      </div>

      <div class="encoder-group" class:is-dimmed={!hasTrack}>
        <span class="encoder-label" id="pitch-encoder-label">Pitch</span>
        <div
          class="encoder-well"
          class:is-modified={hasTrack && pitchModified}
          data-modified={hasTrack && pitchModified ? 'true' : undefined}
          role="group"
          aria-labelledby="pitch-encoder-label"
        >
          <button
            id="pitch-down"
            type="button"
            class="encoder-step-btn"
            aria-label="Decrease pitch"
            title="Decrease pitch"
            disabled={!hasTrack ||
              effectivePitchSemitones <= MIN_PITCH_SEMITONES}
            onclick={() => stepPitch(-1)}
          >
            −
          </button>
          <button
            bind:this={pitchBtnEl}
            id="pitch-readout-btn"
            type="button"
            class="encoder-readout-btn tabular-nums"
            class:is-active={pitchOpen}
            aria-label="Pitch {displayPitchLabel}. Open fine-tune controls"
            aria-haspopup="dialog"
            aria-expanded={pitchOpen}
            title="Adjust fine-tune cents or reset pitch"
            disabled={!hasTrack}
            onclick={togglePitchPopover}
          >
            <span id="pitch-readout">{displayPitchLabel}</span>
          </button>
          <button
            id="pitch-up"
            type="button"
            class="encoder-step-btn"
            aria-label="Increase pitch"
            title="Increase pitch"
            disabled={!hasTrack ||
              effectivePitchSemitones >= MAX_PITCH_SEMITONES}
            onclick={() => stepPitch(1)}
          >
            +
          </button>
        </div>
      </div>
    </div>

    <div class="utility-cluster">
      <div
        class="loop-split"
        class:is-dimmed={!hasTrack && !midiMapOpen}
        role="group"
        aria-label="Loop A–B"
      >
        <button
          id="loop-toggle-btn"
          type="button"
          class="loop-toggle-btn"
          class:is-active={loopActive}
          class:is-midi-mappable={midiMapOpen}
          class:is-midi-bound={midiMapOpen && isMidiBound('LoopToggle')}
          class:is-midi-armed={isMidiArmed('LoopToggle')}
          data-midi-action="LoopToggle"
          aria-pressed={loopActive}
          aria-label={loopToggleLabel}
          title={loopToggleLabel}
          disabled={(!hasTrack || !hasLoopBounds) && !midiMapOpen}
          onclick={handleLoopToggleClick}
        >
          <span class="loop-toggle-label">Loop A–B</span>
          {#if midiMapOpen && isMidiBound('LoopToggle')}
            <span class="midi-bound-dot" aria-hidden="true"></span>
          {/if}
          {@render dispatchPulse('LoopToggle', true)}
        </button>
        <button
          bind:this={loopSettingsBtnEl}
          id="loop-settings-btn"
          type="button"
          class="loop-settings-btn"
          class:is-active={loopOpen}
          aria-label="Loop settings"
          aria-haspopup="dialog"
          aria-expanded={loopOpen}
          title="Loop settings"
          disabled={!hasTrack}
          onclick={toggleLoopPopover}
        >
          <span aria-hidden="true">▾</span>
        </button>
      </div>

      <button
        id="trainer-toggle-btn"
        type="button"
        class="ramp-toggle-btn"
        class:is-active={speedRampActive}
        class:is-dimmed={!hasTrack}
        aria-pressed={speedRampActive}
        aria-label={speedRampActive
          ? `Speed Ramp${speedRampPassLabel}`
          : 'Speed Ramp'}
        title={speedRampActive ? 'Turn off Speed Ramp' : 'Turn on Speed Ramp'}
        disabled={!hasTrack}
        onclick={() => onToggleSpeedRamp?.()}
      >
        <span class="ramp-toggle-glyph" aria-hidden="true">↗</span>
        <span class="ramp-toggle-label">
          Speed Ramp{#if speedRampPassLabel}<span
              class="ramp-toggle-pass tabular-nums"
            >
              {speedRampPassLabel}
            </span>{/if}
        </span>
      </button>

      <button
        bind:this={volumeBtnEl}
        id="volume-btn"
        type="button"
        class="chrome-icon-btn"
        class:is-active={volumeOpen}
        aria-label="Volume and output"
        aria-expanded={volumeOpen}
        title="Volume and output"
        onclick={toggleVolumePopover}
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
          <path
            d="M6.8 1.75H9.2L9.55 3.45C9.98 3.6 10.38 3.83 10.72 4.13L12.35 3.6L13.55 5.68L12.26 6.82C12.32 7.2 12.35 7.6 12.35 8C12.35 8.4 12.32 8.8 12.26 9.18L13.55 10.32L12.35 12.4L10.72 11.87C10.38 12.17 9.98 12.4 9.55 12.55L9.2 14.25H6.8L6.45 12.55C6.02 12.4 5.62 12.17 5.28 11.87L3.65 12.4L2.45 10.32L3.74 9.18C3.68 8.8 3.65 8.4 3.65 8C3.65 7.6 3.68 7.2 3.74 6.82L2.45 5.68L3.65 3.6L5.28 4.13C5.62 3.83 6.02 3.6 6.45 3.45L6.8 1.75Z"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linejoin="round"
          />
          <circle
            cx="8"
            cy="8"
            r="2.1"
            stroke="currentColor"
            stroke-width="1.3"
          />
        </svg>
      </button>
    </div>
  </header>

  {#if pitchOpen && hasTrack}
    <PitchFineTunePopover
      triggerEl={pitchBtnEl}
      pitchSemitones={effectivePitchSemitones}
      fineTuneCents={effectiveFineTuneCents}
      onChangePitch={commitPitch}
      onClose={() => {
        pitchOpen = false;
      }}
    />
  {/if}

  {#if loopOpen && hasTrack}
    <LoopSettingsPopover
      triggerEl={loopSettingsBtnEl}
      settings={loopSettings}
      bounds={loopBounds}
      {loopBpm}
      onUpdateSettings={emitLoopSettings}
      onClearBounds={emitClearLoopBounds}
      onClose={() => {
        loopOpen = false;
      }}
    />
  {/if}

  {#if volumeOpen}
    <VolumeOutputPopover
      triggerEl={volumeBtnEl}
      {mixer}
      {defaultTrackVolume}
      {defaultCueVolume}
      {loadingDefaults}
      {activeTrackId}
      {hasTrackVolumeOverride}
      {clickSound}
      {outputDevices}
      {preferredDevice}
      {activeOutput}
      {onUpdateMixer}
      {onResetTrackVolumeOverride}
      {onResetToDefaults}
      {onSelectClickSound}
      {onSelectOutputDevice}
      onClose={() => {
        volumeOpen = false;
      }}
    />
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
    container-type: inline-size;
    container-name: transport-bar;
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
   * DESIGN.md); the checkpoint nav buttons take a 15% violet tint.
   */
  .play-pause-btn.is-midi-mappable {
    box-shadow:
      0 0 0 1px var(--color-surface-elevated),
      0 0 0 2px var(--color-accent-midi);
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
   * Active MIDI Trigger dispatch pulse (DESIGN.md — Active MIDI Trigger): a 180ms violet ring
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

  .encoder-group {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    margin-left: var(--space-xs);
    flex: none;
  }

  .encoder-group.is-dimmed {
    opacity: 0.45;
  }

  .encoder-label {
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    color: var(--color-ink-muted);
    white-space: nowrap;
  }

  .encoder-well {
    height: 30px;
    display: inline-flex;
    align-items: stretch;
    background: var(--color-surface-canvas);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .encoder-well.is-modified {
    border-color: var(--color-border-strong);
  }

  .encoder-step-btn {
    width: 22px;
    flex: none;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-body-sm-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .encoder-step-btn:first-child {
    border-right: 1px solid var(--color-border-subtle);
  }

  .encoder-step-btn:last-child,
  .encoder-step-btn.encoder-step-up {
    border-left: 1px solid var(--color-border-subtle);
  }

  .encoder-step-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .encoder-step-btn:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .encoder-group.is-dimmed .encoder-step-btn:disabled {
    opacity: 1;
  }

  .encoder-step-btn:focus-visible,
  .encoder-readout-btn:focus-visible,
  .encoder-reset-btn:focus-visible {
    position: relative;
    z-index: 1;
    outline-offset: -2px;
  }

  .encoder-reset-btn {
    width: 22px;
    flex: none;
    padding: 0;
    border: 0;
    border-left: 1px solid var(--color-border-subtle);
    background: transparent;
    color: color-mix(in srgb, var(--color-ink-primary) 72%, transparent);
    font-family: var(--font-mono);
    font-size: var(--text-body-md-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      color var(--motion-state-change),
      background-color var(--motion-state-change);
  }

  .encoder-reset-btn:hover:not(:disabled) {
    color: var(--color-ink-primary);
    background: var(--color-surface-hover);
  }

  .encoder-reset-btn:disabled {
    cursor: not-allowed;
    color: color-mix(in srgb, var(--color-ink-subtle) 45%, transparent);
  }

  .encoder-readout-btn {
    height: 100%;
    padding: 0 var(--space-sm);
    border: 0;
    background: transparent;
    color: var(--color-ink-primary);
    font-size: var(--text-keycap-size);
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color var(--motion-state-change);
  }

  .encoder-readout-btn:hover:not(:disabled),
  .encoder-readout-btn.is-active {
    background: var(--color-surface-hover);
  }

  .encoder-readout-btn:disabled {
    color: var(--color-ink-muted);
    cursor: not-allowed;
  }

  .encoder-well :global(.scrubber-wrap) {
    display: inline-flex;
    align-items: stretch;
  }

  .encoder-well :global(.scrubber),
  .encoder-well :global(.scrubber-input) {
    min-inline-size: 46px;
    min-block-size: 0;
    height: 100%;
    padding: 0 var(--space-sm);
    border: 0;
    border-radius: 0;
    background: transparent;
    font-size: var(--text-keycap-size);
    white-space: nowrap;
  }

  .tempo-well :global(.scrubber),
  .tempo-well :global(.scrubber-input) {
    inline-size: 52px;
    min-inline-size: 52px;
  }

  .tempo-well.has-bpm :global(.scrubber),
  .tempo-well.has-bpm :global(.scrubber-input) {
    inline-size: 116px;
    min-inline-size: 116px;
  }

  .encoder-well :global(.scrubber-input) {
    background: var(--color-surface-canvas);
    color: var(--color-ink-primary);
  }

  .encoder-well :global(.scrubber:focus-visible),
  .encoder-well :global(.scrubber-input:focus-visible) {
    position: relative;
    z-index: 1;
    outline: 2px solid var(--color-accent-primary);
    outline-offset: -2px;
  }

  .encoder-well :global(.scrubber:disabled) {
    color: var(--color-ink-muted);
    opacity: 1;
  }

  @container transport-bar (max-width: 1010px) {
    .encoder-label {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      border: 0;
    }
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

  .loop-split {
    position: relative;
    height: 28px;
    display: inline-flex;
    align-items: stretch;
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-sm);
    background: var(--color-surface-panel);
  }

  .loop-split.is-dimmed {
    opacity: 0.45;
  }

  .loop-toggle-btn {
    position: relative;
    padding: 0 var(--space-sm);
    border: 0;
    border-right: 1px solid var(--color-border-subtle);
    border-radius: calc(var(--radius-sm) - 1px) 0 0 calc(var(--radius-sm) - 1px);
    background: transparent;
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .loop-toggle-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .loop-toggle-btn:disabled {
    cursor: not-allowed;
  }

  .loop-split:not(.is-dimmed) .loop-toggle-btn:disabled {
    opacity: 0.45;
  }

  .loop-toggle-btn.is-active {
    background: color-mix(in srgb, var(--color-accent-loop) 16%, transparent);
    color: var(--color-accent-loop);
    font-weight: 600;
  }

  .loop-toggle-btn.is-midi-mappable {
    background-color: color-mix(
      in srgb,
      var(--color-accent-midi) 15%,
      transparent
    );
    box-shadow: inset 0 0 0 1px var(--color-accent-midi);
  }

  .loop-toggle-btn.is-midi-armed {
    box-shadow: inset 0 0 0 2px var(--color-accent-midi);
    animation: midi-armed-pulse-inset 1.2s ease-in-out infinite;
  }

  .loop-settings-btn {
    padding: 0 6px;
    border: 0;
    border-radius: 0 calc(var(--radius-sm) - 1px) calc(var(--radius-sm) - 1px) 0;
    background: transparent;
    color: var(--color-ink-muted);
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change);
  }

  .loop-toggle-btn:focus-visible,
  .loop-settings-btn:focus-visible {
    position: relative;
    z-index: 1;
  }

  .loop-settings-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .loop-settings-btn:disabled {
    cursor: not-allowed;
  }

  .loop-settings-btn.is-active {
    color: var(--color-accent-loop);
  }

  .ramp-toggle-btn {
    height: 28px;
    padding: 0 var(--space-sm);
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-subtle);
    background: var(--color-surface-panel);
    color: var(--color-ink-muted);
    font-family: var(--font-sans);
    font-size: var(--text-label-sm-size);
    font-weight: 500;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-xs);
    white-space: nowrap;
    flex-shrink: 0;
    cursor: pointer;
    transition:
      background-color var(--motion-state-change),
      color var(--motion-state-change),
      border-color var(--motion-state-change);
  }

  .ramp-toggle-btn:hover:not(:disabled) {
    background: var(--color-surface-hover);
    color: var(--color-ink-primary);
  }

  .ramp-toggle-btn.is-dimmed {
    opacity: 0.45;
  }

  .ramp-toggle-btn:disabled {
    cursor: not-allowed;
  }

  .ramp-toggle-btn.is-active {
    background: color-mix(
      in srgb,
      var(--color-accent-step-ramp) 16%,
      transparent
    );
    border-color: var(--color-accent-step-ramp);
    color: var(--color-accent-step-ramp);
    font-weight: 600;
  }

  .ramp-toggle-glyph {
    font-family: var(--font-mono);
    font-size: var(--text-keycap-size);
    line-height: 1;
  }

  .ramp-toggle-pass {
    font-size: var(--text-keycap-size);
  }

  @container transport-bar (max-width: 976px) {
    .ramp-toggle-btn {
      padding: 0 6px;
    }

    .ramp-toggle-label {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      border: 0;
    }
  }

  /* Compact the right-side ramp label when Tempo BPM and a 3+ digit Speed Ramp
   * pass total (or non-zero fine-tune cents with Speed Ramp) are shown so encoder
   * controls and the pitch popover caret stay stationary. */
  @container transport-bar (max-width: 1028px) {
    .transport-bar.has-long-ramp-pass .ramp-toggle-btn {
      padding: 0 6px;
    }

    .transport-bar.has-long-ramp-pass .ramp-toggle-label {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      border: 0;
    }
  }

  @container transport-bar (max-width: 1076px) {
    .transport-bar.has-wide-readouts .ramp-toggle-btn {
      padding: 0 6px;
    }

    .transport-bar.has-wide-readouts .ramp-toggle-label {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      border: 0;
    }
  }
</style>
