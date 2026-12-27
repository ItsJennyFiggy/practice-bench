<script lang="ts">
  import type { MixerSettings } from '../api';
  import {
    DEFAULT_WAVEFORM_WHEEL_MODE,
    type WaveformWheelMode,
  } from '../settings-contract';
  import SegmentedControl from './SegmentedControl.svelte';
  import StudioSlider from './StudioSlider.svelte';

  const WHEEL_MODE_OPTIONS: { value: WaveformWheelMode; label: string }[] = [
    { value: 'zoom', label: 'Zoom timeline' },
    { value: 'pan', label: 'Pan timeline' },
  ];

  interface Props {
    defaultTrackVolume: number;
    defaultCueVolume: number;
    waveformWheelMode?: WaveformWheelMode;
    loadingTrackVolume?: boolean;
    loadingCueVolume?: boolean;
    loadingWaveformWheelMode?: boolean;
    onDefaultVolumeChange: (
      patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
    ) => Promise<void> | void;
    onWaveformWheelModeChange?: (
      mode: WaveformWheelMode,
    ) => Promise<void> | void;
  }

  let {
    defaultTrackVolume,
    defaultCueVolume,
    waveformWheelMode = DEFAULT_WAVEFORM_WHEEL_MODE,
    loadingTrackVolume = false,
    loadingCueVolume = false,
    loadingWaveformWheelMode = false,
    onDefaultVolumeChange,
    onWaveformWheelModeChange,
  }: Props = $props();

  let draftTrackVolume = $state<number | null>(null);
  let draftCueVolume = $state<number | null>(null);

  function clamp01(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  }

  let effectiveTrackVolume = $derived(
    clamp01(draftTrackVolume ?? defaultTrackVolume),
  );
  let effectiveCueVolume = $derived(
    clamp01(draftCueVolume ?? defaultCueVolume),
  );

  function percentLabel(value: number): string {
    return `${Math.round(clamp01(value) * 100)}%`;
  }

  async function commitTrackVolume(next: number): Promise<void> {
    const clamped = clamp01(next);
    draftTrackVolume = clamped;
    try {
      await onDefaultVolumeChange({ track_volume: clamped });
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
      await onDefaultVolumeChange({ cue_volume: clamped });
    } catch {
      // Errors are surfaced by the store/caller.
    } finally {
      if (draftCueVolume === clamped) {
        draftCueVolume = null;
      }
    }
  }

  async function commitWaveformWheelMode(
    mode: WaveformWheelMode,
  ): Promise<void> {
    try {
      await onWaveformWheelModeChange?.(mode);
    } catch {
      // Errors are surfaced by the store/caller.
    }
  }
</script>

{#snippet volumeRow(
  id: string,
  label: string,
  effective: number,
  loading: boolean,
  onCommit: (next: number) => void,
)}
  <div class="row-line" aria-busy={loading || undefined}>
    <label class="row-label" for={id}>{label}</label>
    <div class="volume-controls">
      <StudioSlider
        {id}
        value={effective}
        valueText={percentLabel(effective)}
        onInput={onCommit}
      />
      <span class="pct tabular-nums">
        {percentLabel(effective)}
      </span>
    </div>
  </div>
{/snippet}

<section
  data-section="practice"
  aria-label="Practice defaults"
  class="settings-section"
>
  <h3 class="section-header">Practice defaults</h3>

  <div class="row-group">
    <p class="row-hint section-note">
      Applied automatically when Practice Bench launches.
    </p>
    {@render volumeRow(
      'settings-track-volume',
      'Default track volume',
      effectiveTrackVolume,
      loadingTrackVolume,
      (next) => void commitTrackVolume(next),
    )}
    {@render volumeRow(
      'settings-cue-volume',
      'Default metronome & cues',
      effectiveCueVolume,
      loadingCueVolume,
      (next) => void commitCueVolume(next),
    )}
  </div>

  <div class="row" aria-busy={loadingWaveformWheelMode || undefined}>
    <span class="row-label">Vertical scroll on waveform</span>
    <SegmentedControl
      options={WHEEL_MODE_OPTIONS}
      value={waveformWheelMode}
      onSelect={(mode) => void commitWaveformWheelMode(mode)}
      label="Vertical scroll on waveform"
      width={240}
    />
  </div>
</section>

<style>
  .section-note {
    margin: 0 0 var(--space-xs) 0;
  }

  .volume-controls {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-sm);
    width: 280px;
    max-width: 100%;
    margin-left: auto;
    flex: none;
  }

  .pct {
    width: 32px;
    flex: none;
    text-align: right;
    font-size: var(--text-keycap-size);
    color: var(--color-ink-primary);
  }
</style>
