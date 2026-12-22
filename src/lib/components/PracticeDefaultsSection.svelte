<script lang="ts">
  import type { MixerSettings } from '../api';
  import MuteButton from './MuteButton.svelte';
  import StudioSlider from './StudioSlider.svelte';

  interface Props {
    defaultTrackVolume: number;
    defaultCueVolume: number;
    trackMuted: boolean;
    cueMuted: boolean;
    onDefaultVolumeChange: (
      patch: Partial<Pick<MixerSettings, 'track_volume' | 'cue_volume'>>,
    ) => Promise<void> | void;
    onUpdateMixer: (
      patch: Partial<Pick<MixerSettings, 'track_muted' | 'cue_muted'>>,
    ) => Promise<void> | void;
  }

  let {
    defaultTrackVolume,
    defaultCueVolume,
    trackMuted,
    cueMuted,
    onDefaultVolumeChange,
    onUpdateMixer,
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
</script>

{#snippet volumeRow(
  id: string,
  label: string,
  muteLabel: string,
  muted: boolean,
  effective: number,
  onCommit: (next: number) => void,
  onToggleMute: () => void,
)}
  <div class="row-line">
    <label class="row-label" for={id}>{label}</label>
    <div class="volume-controls">
      <MuteButton {muted} label={muteLabel} onToggle={onToggleMute} />
      <StudioSlider
        {id}
        value={effective}
        valueText={percentLabel(effective)}
        {muted}
        onInput={onCommit}
      />
      <span class="pct tabular-nums" class:is-muted={muted}>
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
    {@render volumeRow(
      'settings-track-volume',
      'Default track volume',
      'Mute track',
      trackMuted,
      effectiveTrackVolume,
      (next) => void commitTrackVolume(next),
      () => safeInvoke(() => onUpdateMixer({ track_muted: !trackMuted })),
    )}
    {@render volumeRow(
      'settings-cue-volume',
      'Metronome & cues',
      'Mute cues',
      cueMuted,
      effectiveCueVolume,
      (next) => void commitCueVolume(next),
      () => safeInvoke(() => onUpdateMixer({ cue_muted: !cueMuted })),
    )}
  </div>
</section>

<style>
  .volume-controls {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-sm);
    width: 280px;
    max-width: 100%;
    margin-left: auto;
    flex: 1;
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
