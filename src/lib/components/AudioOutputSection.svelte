<script lang="ts">
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
    MixerSettings,
  } from '../api';
  import MuteButton from './MuteButton.svelte';
  import RefreshButton from './RefreshButton.svelte';
  import SegmentedControl from './SegmentedControl.svelte';
  import SelectRow from './SelectRow.svelte';
  import StudioSlider from './StudioSlider.svelte';

  const CLICK_SOUND_OPTIONS: { value: ClickSound; label: string }[] = [
    { value: 'Woodblock', label: 'Woodblock' },
    { value: 'Soft', label: 'Soft' },
    { value: 'Digital', label: 'Digital' },
  ];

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
  }: Props = $props();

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
  data-section="audio"
  aria-label="Audio &amp; output"
  class="settings-section"
>
  <h3 class="section-header">Audio &amp; output</h3>

  <div class="row">
    <label class="row-label" for="settings-output-select">
      Output device
    </label>
    <div class="row-controls">
      <SelectRow
        connected={activeOutput !== null}
        id="settings-output-select"
        value={selectedOutputValue}
        onChange={(raw) =>
          safeInvoke(() => onSelectOutputDevice(raw.length > 0 ? raw : null))}
      >
        {#snippet children()}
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
        {/snippet}
        {#snippet trailing()}
          <RefreshButton
            label="Refresh output devices"
            disabled={loadingDevices}
            onRefresh={() => safeInvoke(onRefreshOutputDevices)}
          />
        {/snippet}
      </SelectRow>
    </div>
  </div>

  <div class="row">
    <span class="row-label">Sample rate</span>
    <span class="row-value tabular-nums">
      {activeOutput ? `${formatSampleRate(activeOutput.sample_rate)} Hz` : '—'}
    </span>
  </div>

  <div class="row">
    <span class="row-label">Click sound</span>
    <SegmentedControl
      options={CLICK_SOUND_OPTIONS}
      value={clickSound}
      onSelect={(sound) => safeInvoke(() => onSelectClickSound(sound))}
      label="Click sound"
      width={224}
    />
  </div>

  <div class="row-group">
    {@render volumeRow(
      'settings-track-volume',
      'Default track volume',
      'Mute track',
      mixer.track_muted,
      effectiveTrackVolume,
      (next) => void commitTrackVolume(next),
      () =>
        safeInvoke(() => onUpdateMixer({ track_muted: !mixer.track_muted })),
    )}
    {@render volumeRow(
      'settings-cue-volume',
      'Metronome & cues',
      'Mute cues',
      mixer.cue_muted,
      effectiveCueVolume,
      (next) => void commitCueVolume(next),
      () => safeInvoke(() => onUpdateMixer({ cue_muted: !mixer.cue_muted })),
    )}
  </div>
</section>

<style>
  .volume-controls {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    width: 260px;
    flex: none;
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
