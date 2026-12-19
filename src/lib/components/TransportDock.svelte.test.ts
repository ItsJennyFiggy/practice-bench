import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TransportDock from './TransportDock.svelte';

describe('TransportDock', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountDock(
    props: Partial<ComponentProps<typeof TransportDock>> = {},
  ) {
    const callbacks = {
      onToggleSidebar: vi.fn(),
      onTogglePlayPause: vi.fn(),
      onPreviousCheckpoint: vi.fn(),
      onRestartCheckpoint: vi.fn(),
      onNextCheckpoint: vi.fn(),
      onUpdateMixer: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onRefreshOutputDevices: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onToggleTheme: vi.fn(),
    };
    mounted = mount(TransportDock, {
      target,
      props: {
        hasTrack: true,
        isPlaying: false,
        positionMs: 44_600,
        hasCheckpoints: true,
        sidebarOpen: true,
        theme: 'dark',
        mixer: {
          track_volume: 0.82,
          cue_volume: 0.65,
          track_muted: false,
          cue_muted: false,
        },
        clickSound: 'Woodblock',
        outputDevices: [
          { name: 'Roland FP-60X (USB)', is_default: true },
          { name: 'MacBook Pro Speakers', is_default: false },
        ],
        preferredDevice: 'Roland FP-60X (USB)',
        activeOutput: {
          device_name: 'Roland FP-60X (USB)',
          sample_rate: 48_000,
          channels: 2,
        },
        ...callbacks,
        ...props,
      },
    });
    flushSync();
    return callbacks;
  }

  beforeEach(() => {
    target = document.createElement('div');
    document.body.appendChild(target);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    vi.restoreAllMocks();
  });

  it('when no track is loaded, disables playback controls uniformly and shows 00:00.0', () => {
    mountDock({ hasTrack: false, positionMs: 44_600 });

    const playBtn = target.querySelector<HTMLButtonElement>('#play-pause-btn');
    const prevBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Previous checkpoint"]',
    );
    const restartBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Restart checkpoint"]',
    );
    const nextBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Next checkpoint"]',
    );
    expect(playBtn?.disabled).toBe(true);
    expect(prevBtn?.disabled).toBe(true);
    expect(restartBtn?.disabled).toBe(true);
    expect(nextBtn?.disabled).toBe(true);
    expect(target.querySelector('#main-timecode')?.textContent?.trim()).toBe(
      '00:00.0',
    );
  });

  it('keeps checkpoint navigation disabled when a loaded track has no checkpoints', () => {
    mountDock({ hasTrack: true, hasCheckpoints: false });

    expect(
      target.querySelector<HTMLButtonElement>('#play-pause-btn')?.disabled,
    ).toBe(false);
    expect(
      target.querySelector<HTMLButtonElement>(
        'button[aria-label="Previous checkpoint"]',
      )?.disabled,
    ).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>(
        'button[aria-label="Restart checkpoint"]',
      )?.disabled,
    ).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>(
        'button[aria-label="Next checkpoint"]',
      )?.disabled,
    ).toBe(true);
  });

  it('updates the tenths timecode display as playback position advances', () => {
    const reactiveProps = $state({
      hasTrack: true,
      isPlaying: false,
      positionMs: 0,
      hasCheckpoints: true,
      sidebarOpen: true,
      theme: 'dark' as const,
      mixer: {
        track_volume: 0.82,
        cue_volume: 0.65,
        track_muted: false,
        cue_muted: false,
      },
      clickSound: 'Woodblock' as const,
      outputDevices: [],
      preferredDevice: null,
      activeOutput: null,
      onToggleSidebar: vi.fn(),
      onTogglePlayPause: vi.fn(),
      onPreviousCheckpoint: vi.fn(),
      onRestartCheckpoint: vi.fn(),
      onNextCheckpoint: vi.fn(),
      onUpdateMixer: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onToggleTheme: vi.fn(),
    });
    mounted = mount(TransportDock, { target, props: reactiveProps });
    flushSync();

    expect(target.querySelector('#main-timecode')?.textContent?.trim()).toBe(
      '00:00.0',
    );

    reactiveProps.positionMs = 44_600;
    flushSync();
    expect(target.querySelector('#main-timecode')?.textContent?.trim()).toBe(
      '00:44.6',
    );
  });

  it('updates the Play button label when playback starts', () => {
    const reactiveProps = $state({
      hasTrack: true,
      isPlaying: false,
      positionMs: 44_600,
      hasCheckpoints: true,
      sidebarOpen: true,
      theme: 'dark' as const,
      mixer: {
        track_volume: 0.82,
        cue_volume: 0.65,
        track_muted: false,
        cue_muted: false,
      },
      clickSound: 'Woodblock' as const,
      outputDevices: [],
      preferredDevice: null,
      activeOutput: null,
      onToggleSidebar: vi.fn(),
      onTogglePlayPause: vi.fn(),
      onPreviousCheckpoint: vi.fn(),
      onRestartCheckpoint: vi.fn(),
      onNextCheckpoint: vi.fn(),
      onUpdateMixer: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onToggleTheme: vi.fn(),
    });
    mounted = mount(TransportDock, { target, props: reactiveProps });
    flushSync();

    expect(
      target.querySelector('#play-pause-btn')?.getAttribute('aria-label'),
    ).toBe('Play');

    reactiveProps.isPlaying = true;
    flushSync();
    expect(
      target.querySelector('#play-pause-btn')?.getAttribute('aria-label'),
    ).toBe('Pause playback');
  });

  it('toggles playback when clicking the Play button', () => {
    const { onTogglePlayPause } = mountDock();

    target.querySelector<HTMLButtonElement>('#play-pause-btn')?.click();
    expect(onTogglePlayPause).toHaveBeenCalledTimes(1);
  });

  it('navigates between checkpoints when clicking the checkpoint navigation buttons', () => {
    const { onPreviousCheckpoint, onRestartCheckpoint, onNextCheckpoint } =
      mountDock();

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Previous checkpoint"]',
      )
      ?.click();
    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Restart checkpoint"]',
      )
      ?.click();
    target
      .querySelector<HTMLButtonElement>('button[aria-label="Next checkpoint"]')
      ?.click();

    expect(onPreviousCheckpoint).toHaveBeenCalledTimes(1);
    expect(onRestartCheckpoint).toHaveBeenCalledTimes(1);
    expect(onNextCheckpoint).toHaveBeenCalledTimes(1);
  });

  it('refreshes audio devices when opening the Volume and output popover and closes when toggled again', async () => {
    const { onRefreshOutputDevices } = mountDock();
    const volumeBtn = target.querySelector<HTMLButtonElement>(
      '#volume-btn',
    ) as HTMLButtonElement;

    volumeBtn.click();
    await tick();

    expect(onRefreshOutputDevices).toHaveBeenCalledTimes(1);
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).not.toBeNull();

    volumeBtn.click();
    await tick();
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).toBeNull();
  });

  it('when Escape is pressed, closes the Volume and output popover and returns focus to the Volume button', async () => {
    mountDock();

    const volumeBtn = target.querySelector<HTMLButtonElement>(
      '#volume-btn',
    ) as HTMLButtonElement;
    volumeBtn.click();
    await tick();

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    flushSync();

    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(volumeBtn);
  });

  it('dismisses the Volume and output popover when clicking outside even though inside clicks keep it open', async () => {
    mountDock();
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const popover = target.querySelector(
      '[aria-label="Volume and output popover"]',
    ) as HTMLElement;
    popover.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    flushSync();
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).not.toBeNull();

    const outsideTarget = target.querySelector('#main-timecode') as HTMLElement;
    outsideTarget.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true }),
    );
    flushSync();
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).toBeNull();
  });

  it('reverts track volume readout and slider fill when a track volume update fails', async () => {
    const failingUpdate = vi.fn().mockRejectedValue(new Error('device error'));
    mountDock({ onUpdateMixer: failingUpdate });
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const slider = target.querySelector<HTMLInputElement>(
      '#track-volume-slider',
    ) as HTMLInputElement;
    const trackPct = slider
      .closest('.slider-group')
      ?.querySelector('.slider-pct');
    slider.value = '0.3';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(trackPct?.textContent?.trim()).toBe('30%');
    expect(slider.style.getPropertyValue('--control-value')).toBe('0.3');

    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect(slider.value).toBe('0.82');
    expect(trackPct?.textContent?.trim()).toBe('82%');
    expect(slider.style.getPropertyValue('--control-value')).toBe('0.82');
  });

  it('mutes the track when clicking the track mute button', async () => {
    const { onUpdateMixer } = mountDock();
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    target
      .querySelector<HTMLButtonElement>('button[aria-label="Mute track"]')
      ?.click();
    expect(onUpdateMixer).toHaveBeenCalledWith({ track_muted: true });
  });

  it('updates metronome volume readout and emits a volume change inside the Volume and output popover', async () => {
    const { onUpdateMixer } = mountDock();
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const cueSlider = target.querySelector<HTMLInputElement>(
      '#metronome-volume-slider',
    ) as HTMLInputElement;
    const cuePct = cueSlider
      .closest('.slider-group')
      ?.querySelector('.slider-pct');
    expect(cuePct?.textContent?.trim()).toBe('65%');

    cueSlider.value = '0.4';
    cueSlider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(cuePct?.textContent?.trim()).toBe('40%');
    expect(onUpdateMixer).toHaveBeenCalledWith({ cue_volume: 0.4 });
  });

  it('mutes metronome and cues when clicking the metronome mute button', async () => {
    const { onUpdateMixer } = mountDock();
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Mute metronome and cues"]',
      )
      ?.click();
    expect(onUpdateMixer).toHaveBeenCalledWith({ cue_muted: true });
  });

  it('changes the click sound preset when another option is selected', async () => {
    const { onSelectClickSound } = mountDock();
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const softBtn = Array.from(
      target.querySelectorAll<HTMLButtonElement>('.click-pill'),
    ).find((el) => el.textContent?.trim() === 'Soft');
    softBtn?.click();
    expect(onSelectClickSound).toHaveBeenCalledWith('Soft');
  });

  it('selects connected output devices and falls back to system default when Default is chosen', async () => {
    const { onSelectOutputDevice } = mountDock({
      preferredDevice: 'MacBook Pro Speakers',
    });
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const select = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Audio output device"]',
    ) as HTMLSelectElement;
    expect(select.value).toBe('MacBook Pro Speakers');
    expect(select.selectedOptions[0]?.textContent).toContain(
      'MacBook Pro Speakers',
    );

    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onSelectOutputDevice).toHaveBeenCalledWith(null);

    select.value = 'Roland FP-60X (USB)';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onSelectOutputDevice).toHaveBeenCalledWith('Roland FP-60X (USB)');
  });

  it('keeps a disconnected preferred output device selectable without blanking', async () => {
    mountDock({ preferredDevice: 'Unplugged USB DAC' });
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const disconnectedSelect = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Audio output device"]',
    ) as HTMLSelectElement;
    expect(disconnectedSelect.value).toBe('Unplugged USB DAC');
    expect(disconnectedSelect.selectedOptions[0]?.textContent).toContain(
      'Disconnected',
    );
  });

  it('reflects sidebar collapsed state and requests toggling when clicked', () => {
    const { onToggleSidebar } = mountDock({ sidebarOpen: false });

    const btn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle sidebar"]',
    );
    expect(btn?.getAttribute('aria-pressed')).toBe('false');
    btn?.click();
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('reflects light and dark theme state and requests toggling when clicked', () => {
    const { onToggleTheme: onToggleFromLight } = mountDock({ theme: 'light' });
    const lightBtn =
      target.querySelector<HTMLButtonElement>('#theme-toggle-btn');
    expect(lightBtn?.getAttribute('aria-label')).toBe('Switch to dark theme');
    lightBtn?.click();
    expect(onToggleFromLight).toHaveBeenCalledTimes(1);

    unmount(mounted!);
    mounted = null;
    const { onToggleTheme: onToggleFromDark } = mountDock({ theme: 'dark' });
    const darkBtn =
      target.querySelector<HTMLButtonElement>('#theme-toggle-btn');
    expect(darkBtn?.getAttribute('aria-label')).toBe('Switch to light theme');
    darkBtn?.click();
    expect(onToggleFromDark).toHaveBeenCalledTimes(1);
  });

  it('reflects MIDI Map Mode state on the transport toggle', () => {
    mountDock({ midiMapOpen: true });
    const midiBtn = target.querySelector<HTMLButtonElement>('#midi-toggle-btn');
    expect(midiBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(midiBtn?.classList.contains('is-active')).toBe(true);
  });

  it('requests toggling MIDI Map Mode when the transport toggle is clicked', () => {
    const { onToggleMidiMap } = mountDock({ midiMapOpen: true });
    const midiBtn = target.querySelector<HTMLButtonElement>('#midi-toggle-btn');
    midiBtn?.click();
    expect(onToggleMidiMap).toHaveBeenCalledTimes(1);
  });

  it('hides the MIDI Map toggle button when showMidiMap is false', () => {
    mountDock({ showMidiMap: false });
    expect(target.querySelector('#midi-toggle-btn')).toBeNull();
  });
});
