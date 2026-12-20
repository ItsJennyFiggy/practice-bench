<script lang="ts">
  import type {
    AudioOutputDeviceInfo,
    AudioStreamInfo,
    ClickSound,
  } from '../api';
  import RefreshButton from './RefreshButton.svelte';
  import SegmentedControl from './SegmentedControl.svelte';
  import SelectRow from './SelectRow.svelte';

  const CLICK_SOUND_OPTIONS: { value: ClickSound; label: string }[] = [
    { value: 'Woodblock', label: 'Woodblock' },
    { value: 'Soft', label: 'Soft' },
    { value: 'Digital', label: 'Digital' },
  ];

  interface Props {
    clickSound: ClickSound;
    outputDevices: readonly AudioOutputDeviceInfo[];
    preferredDevice: string | null;
    activeOutput: AudioStreamInfo | null;
    loadingDevices?: boolean;
    onSelectClickSound: (sound: ClickSound) => Promise<void> | void;
    onSelectOutputDevice: (deviceName: string | null) => Promise<void> | void;
    onRefreshOutputDevices: () => Promise<void> | void;
  }

  let {
    clickSound,
    outputDevices,
    preferredDevice,
    activeOutput,
    loadingDevices = false,
    onSelectClickSound,
    onSelectOutputDevice,
    onRefreshOutputDevices,
  }: Props = $props();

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
</script>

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
</section>
