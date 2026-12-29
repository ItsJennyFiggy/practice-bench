import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixerSettings, PracticeAction } from '../api';
import TransportDock from './TransportDock.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
      onUpdatePlaybackDsp: vi.fn(),
      onToggleLoop: vi.fn(),
      onUpdateLoopSettings: vi.fn(),
      onClearLoopBounds: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onRefreshOutputDevices: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onOpenSettings: vi.fn(),
      onArmMidiAction: vi.fn(),
    };
    mounted = mount(TransportDock, {
      target,
      props: {
        hasTrack: true,
        isPlaying: false,
        positionMs: 44_600,
        hasCheckpoints: true,
        sidebarOpen: true,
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
      onUpdatePlaybackDsp: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onOpenSettings: vi.fn(),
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
      onUpdatePlaybackDsp: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onOpenSettings: vi.fn(),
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

  it('preserves a second track volume edit even if the first save resolves before the second', async () => {
    const saves: Array<ReturnType<typeof deferred<void>>> = [];
    const onUpdateMixer = vi.fn<
      (patch: Partial<MixerSettings>) => Promise<void>
    >(() => {
      const gate = deferred<void>();
      saves.push(gate);
      return gate.promise;
    });
    mountDock({ onUpdateMixer });
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const slider = target.querySelector<HTMLInputElement>(
      '#track-volume-slider',
    )!;

    slider.value = '0.5';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(onUpdateMixer).toHaveBeenCalledTimes(1);
    expect(slider.getAttribute('aria-valuetext')).toBe('50%');

    // A second drag while the first save is still in flight.
    slider.value = '0.9';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(onUpdateMixer).toHaveBeenCalledTimes(2);
    expect(slider.getAttribute('aria-valuetext')).toBe('90%');

    // The earlier save resolves first; the newer edit must not snap back to
    // the persisted mixer value.
    saves[0].resolve();
    await saves[0].promise;
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('90%');

    // Positive control: once the newer save itself resolves, the slider
    // falls back to the mixer value prop.
    saves[1].resolve();
    await saves[1].promise;
    flushSync();
    expect(slider.getAttribute('aria-valuetext')).toBe('82%');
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
      target.querySelectorAll<HTMLButtonElement>('.segment-btn'),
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

  function mappableButtons() {
    return {
      play: target.querySelector<HTMLElement>('#play-pause-btn')!,
      prev: target.querySelector<HTMLElement>(
        '[data-midi-action="PrevCheckpoint"]',
      )!,
      restart: target.querySelector<HTMLElement>(
        '[data-midi-action="RestartCheckpoint"]',
      )!,
      next: target.querySelector<HTMLElement>(
        '[data-midi-action="NextCheckpoint"]',
      )!,
    };
  }

  // NOTE on style assertions: this repo's vitest setup compiles Svelte
  // components with external CSS that vitest stubs, so no component <style>
  // ever reaches the happy-dom document (probed: 0 style elements after
  // mount) and getComputedStyle cannot see component rules. MIDI state
  // rendering is therefore asserted through the state classes and DOM
  // structure; the pixel contract (violet box-shadow rings, zero layout
  // shift) is verified by the real-browser 1280x800 screenshot comparison.

  it('when MIDI Map Mode is active, highlights all four mappable controls for binding even when unbound', () => {
    mountDock({ midiMapOpen: true });
    const { play, prev, restart, next } = mappableButtons();

    for (const btn of [play, prev, restart, next]) {
      expect(btn.classList.contains('is-midi-mappable')).toBe(true);
      expect(btn.classList.contains('is-midi-armed')).toBe(false);
      expect(btn.getAttribute('style')).toBeNull();
    }
  });

  it('when a mappable control is bound, renders the corner dot on checkpoint nav buttons but never on Play/Pause', () => {
    mountDock({
      midiMapOpen: true,
      midiBoundActions: ['PlayPause', 'PrevCheckpoint', 'NextCheckpoint'],
    });
    const { play, prev, restart, next } = mappableButtons();

    expect(play.classList.contains('is-midi-bound')).toBe(false);
    expect(play.querySelector('.midi-bound-dot')).toBeNull();
    expect(prev.classList.contains('is-midi-bound')).toBe(true);
    expect(prev.querySelector('.midi-bound-dot')).not.toBeNull();
    expect(next.classList.contains('is-midi-bound')).toBe(true);
    expect(next.querySelector('.midi-bound-dot')).not.toBeNull();
    expect(restart.classList.contains('is-midi-bound')).toBe(false);
    expect(restart.querySelector('.midi-bound-dot')).toBeNull();
  });

  it('when a control is armed, marks only that control with the armed state', () => {
    mountDock({ midiMapOpen: true, midiArmedAction: 'PrevCheckpoint' });
    const first = mappableButtons();
    expect(first.prev.classList.contains('is-midi-armed')).toBe(true);
    expect(first.play.classList.contains('is-midi-armed')).toBe(false);
    expect(first.restart.classList.contains('is-midi-armed')).toBe(false);
    expect(first.next.classList.contains('is-midi-armed')).toBe(false);

    unmount(mounted!);
    mounted = null;
    mountDock({ midiMapOpen: true, midiArmedAction: 'PlayPause' });
    const second = mappableButtons();
    expect(second.play.classList.contains('is-midi-armed')).toBe(true);
    expect(second.prev.classList.contains('is-midi-armed')).toBe(false);
  });

  it('when MIDI Map Mode is inactive, renders no MIDI state on the mappable controls even when bindings and an armed target exist', () => {
    mountDock({
      midiMapOpen: false,
      midiBoundActions: ['PlayPause', 'PrevCheckpoint'],
      midiArmedAction: 'NextCheckpoint',
    });
    const { play, prev, restart, next } = mappableButtons();

    for (const btn of [play, prev, restart, next]) {
      expect(btn.classList.contains('is-midi-mappable')).toBe(false);
      expect(btn.classList.contains('is-midi-bound')).toBe(false);
      expect(btn.classList.contains('is-midi-armed')).toBe(false);
      expect(btn.getAttribute('style')).toBeNull();
      expect(btn.querySelector('.midi-bound-dot')).toBeNull();
    }
  });

  it('when the armed action clears, removes the armed state from the control while Map Mode stays active', () => {
    const props = $state({
      hasTrack: true,
      isPlaying: false,
      positionMs: 0,
      hasCheckpoints: true,
      sidebarOpen: true,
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
      midiMapOpen: true,
      midiArmedAction: 'PrevCheckpoint' as string | null,
      onToggleSidebar: vi.fn(),
      onTogglePlayPause: vi.fn(),
      onPreviousCheckpoint: vi.fn(),
      onRestartCheckpoint: vi.fn(),
      onNextCheckpoint: vi.fn(),
      onUpdateMixer: vi.fn(),
      onUpdatePlaybackDsp: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onOpenSettings: vi.fn(),
      onArmMidiAction: vi.fn(),
    });
    mounted = mount(TransportDock, { target, props });
    flushSync();
    const prev = target.querySelector<HTMLElement>(
      '[data-midi-action="PrevCheckpoint"]',
    )!;
    expect(prev.classList.contains('is-midi-armed')).toBe(true);

    props.midiArmedAction = null;
    flushSync();
    expect(prev.classList.contains('is-midi-armed')).toBe(false);
    expect(prev.classList.contains('is-midi-mappable')).toBe(true);
  });

  it('in Map Mode, includes bound and armed state in the mappable controls’ accessible names', () => {
    mountDock({
      midiMapOpen: true,
      midiBoundActions: ['PlayPause', 'NextCheckpoint'],
      midiArmedAction: 'PrevCheckpoint',
    });
    const { play, prev, restart, next } = mappableButtons();

    expect(play.getAttribute('aria-label')).toBe('Play — bound to MIDI');
    expect(prev.getAttribute('aria-label')).toBe(
      'Previous checkpoint — armed for MIDI learn',
    );
    expect(restart.getAttribute('aria-label')).toBe('Restart checkpoint');
    expect(next.getAttribute('aria-label')).toBe(
      'Next checkpoint — bound to MIDI',
    );
  });

  it('outside Map Mode, keeps the plain accessible names even when controls are bound or armed', () => {
    mountDock({
      midiMapOpen: false,
      midiBoundActions: ['PlayPause', 'NextCheckpoint'],
      midiArmedAction: 'PrevCheckpoint',
    });
    const { play, prev, restart, next } = mappableButtons();

    expect(play.getAttribute('aria-label')).toBe('Play');
    expect(prev.getAttribute('aria-label')).toBe('Previous checkpoint');
    expect(restart.getAttribute('aria-label')).toBe('Restart checkpoint');
    expect(next.getAttribute('aria-label')).toBe('Next checkpoint');
  });

  it('when MIDI Map Mode is active, clicking a mappable control requests arming that action instead of its transport action', () => {
    const {
      onArmMidiAction,
      onTogglePlayPause,
      onPreviousCheckpoint,
      onRestartCheckpoint,
      onNextCheckpoint,
    } = mountDock({ midiMapOpen: true });
    const { play, prev, restart, next } = mappableButtons();

    play.click();
    expect(onArmMidiAction).toHaveBeenCalledWith('PlayPause');
    expect(onTogglePlayPause).not.toHaveBeenCalled();
    prev.click();
    expect(onArmMidiAction).toHaveBeenCalledWith('PrevCheckpoint');
    expect(onPreviousCheckpoint).not.toHaveBeenCalled();
    restart.click();
    expect(onArmMidiAction).toHaveBeenCalledWith('RestartCheckpoint');
    expect(onRestartCheckpoint).not.toHaveBeenCalled();
    next.click();
    expect(onArmMidiAction).toHaveBeenCalledWith('NextCheckpoint');
    expect(onNextCheckpoint).not.toHaveBeenCalled();
    expect(onArmMidiAction).toHaveBeenCalledTimes(4);
  });

  it('when Map Mode is active without an arm callback, clicking a mappable control is inert and never performs its transport action', () => {
    const withoutArm = mountDock({
      midiMapOpen: true,
      onArmMidiAction: undefined,
    });
    const { play, prev, restart, next } = mappableButtons();

    for (const btn of [play, prev, restart, next]) {
      expect(() => btn.click()).not.toThrow();
    }
    flushSync();
    expect(withoutArm.onTogglePlayPause).not.toHaveBeenCalled();
    expect(withoutArm.onPreviousCheckpoint).not.toHaveBeenCalled();
    expect(withoutArm.onRestartCheckpoint).not.toHaveBeenCalled();
    expect(withoutArm.onNextCheckpoint).not.toHaveBeenCalled();

    // Positive control: with an arm callback present, the same click arms.
    unmount(mounted!);
    mounted = null;
    const withArm = mountDock({ midiMapOpen: true });
    mappableButtons().play.click();
    expect(withArm.onArmMidiAction).toHaveBeenCalledWith('PlayPause');
  });

  it('when MIDI Map Mode is inactive, clicking a mappable control performs its transport action and never requests arming', () => {
    const {
      onArmMidiAction,
      onTogglePlayPause,
      onPreviousCheckpoint,
      onRestartCheckpoint,
      onNextCheckpoint,
    } = mountDock({ midiMapOpen: false });
    const { play, prev, restart, next } = mappableButtons();

    play.click();
    prev.click();
    restart.click();
    next.click();

    expect(onTogglePlayPause).toHaveBeenCalledTimes(1);
    expect(onPreviousCheckpoint).toHaveBeenCalledTimes(1);
    expect(onRestartCheckpoint).toHaveBeenCalledTimes(1);
    expect(onNextCheckpoint).toHaveBeenCalledTimes(1);
    expect(onArmMidiAction).not.toHaveBeenCalled();
  });

  it('when no track is loaded, Map Mode keeps the four mappable controls enabled and undimmed for arming', () => {
    const { onArmMidiAction, onTogglePlayPause } = mountDock({
      hasTrack: false,
      midiMapOpen: true,
    });
    const { play, prev, restart, next } = mappableButtons();

    for (const btn of [play, prev, restart, next]) {
      expect((btn as HTMLButtonElement).disabled).toBe(false);
    }
    expect(play.classList.contains('is-dimmed')).toBe(false);
    expect(
      target
        .querySelector('.checkpoint-nav-group')
        ?.classList.contains('is-dimmed'),
    ).toBe(false);

    play.click();
    expect(onArmMidiAction).toHaveBeenCalledWith('PlayPause');
    expect(onTogglePlayPause).not.toHaveBeenCalled();
  });

  it('when a dispatch pulse targets a checkpoint action, renders the inset pulse overlay only on that control', () => {
    mountDock({ midiDispatchPulse: { action: 'NextCheckpoint', seq: 1 } });
    const overlay = (action: string) =>
      target.querySelector(
        `[data-midi-action="${action}"] .midi-dispatch-pulse`,
      );

    expect(overlay('NextCheckpoint')).not.toBeNull();
    expect(overlay('PlayPause')).toBeNull();
    expect(overlay('PrevCheckpoint')).toBeNull();
    expect(overlay('RestartCheckpoint')).toBeNull();
    // Checkpoint nav buttons take the inset ring variant.
    expect(
      overlay('NextCheckpoint')?.classList.contains(
        'midi-dispatch-pulse-inset',
      ),
    ).toBe(true);
  });

  it('when a dispatch pulse targets Play/Pause, renders the outset pulse overlay on the play control', () => {
    mountDock({ midiDispatchPulse: { action: 'PlayPause', seq: 1 } });
    const overlay = target.querySelector(
      '[data-midi-action="PlayPause"] .midi-dispatch-pulse',
    );

    expect(overlay).not.toBeNull();
    expect(overlay?.classList.contains('midi-dispatch-pulse-inset')).toBe(
      false,
    );
    expect(
      target.querySelector(
        '[data-midi-action="NextCheckpoint"] .midi-dispatch-pulse',
      ),
    ).toBeNull();
  });

  it('when the same control is pulsed again, replaces the pulse overlay so the feedback re-fires, and removes it when the pulse ends', () => {
    const reactiveProps = $state({
      hasTrack: true,
      isPlaying: false,
      positionMs: 44_600,
      hasCheckpoints: true,
      sidebarOpen: true,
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
      midiDispatchPulse: null as {
        action: PracticeAction;
        seq: number;
      } | null,
      onToggleSidebar: vi.fn(),
      onTogglePlayPause: vi.fn(),
      onPreviousCheckpoint: vi.fn(),
      onRestartCheckpoint: vi.fn(),
      onNextCheckpoint: vi.fn(),
      onUpdateMixer: vi.fn(),
      onUpdatePlaybackDsp: vi.fn(),
      onSelectClickSound: vi.fn(),
      onSelectOutputDevice: vi.fn(),
      onToggleMidiMap: vi.fn(),
      onOpenSettings: vi.fn(),
    });
    mounted = mount(TransportDock, { target, props: reactiveProps });
    flushSync();
    const overlay = () =>
      target.querySelector(
        '[data-midi-action="PlayPause"] .midi-dispatch-pulse',
      );
    expect(overlay()).toBeNull();

    reactiveProps.midiDispatchPulse = { action: 'PlayPause', seq: 1 };
    flushSync();
    const first = overlay();
    expect(first).not.toBeNull();

    reactiveProps.midiDispatchPulse = { action: 'PlayPause', seq: 2 };
    flushSync();
    const second = overlay();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);

    reactiveProps.midiDispatchPulse = null;
    flushSync();
    expect(overlay()).toBeNull();
  });

  it('when Reset to defaults is clicked in the Volume and output popover, requests restoring live volumes to the saved Practice defaults', async () => {
    const { onUpdateMixer } = mountDock({
      mixer: {
        track_volume: 0.3,
        cue_volume: 0.2,
        track_muted: true,
        cue_muted: false,
      },
      defaultTrackVolume: 0.9,
      defaultCueVolume: 0.55,
    });
    target.querySelector<HTMLButtonElement>('#volume-btn')?.click();
    await tick();

    const resetBtn = target.querySelector<HTMLButtonElement>(
      '.reset-defaults-btn',
    )!;
    expect(resetBtn.disabled).toBe(false);

    resetBtn.click();
    flushSync();

    expect(onUpdateMixer).toHaveBeenCalledWith({
      track_volume: 0.9,
      cue_volume: 0.55,
    });
  });

  it('disables and mutes Tempo and Pitch controls at default readouts when no track is loaded', () => {
    mountDock({
      hasTrack: false,
      baseBpm: 112,
      tempoRatio: 0.75,
      pitchSemitones: -2,
      fineTuneCents: 15,
    });

    const tempoDown = target.querySelector<HTMLButtonElement>('#tempo-down')!;
    const tempoUp = target.querySelector<HTMLButtonElement>('#tempo-up')!;
    const tempoReset = target.querySelector<HTMLButtonElement>('#tempo-reset')!;
    const pitchDown = target.querySelector<HTMLButtonElement>('#pitch-down')!;
    const pitchUp = target.querySelector<HTMLButtonElement>('#pitch-up')!;
    const pitchBtn =
      target.querySelector<HTMLButtonElement>('#pitch-readout-btn')!;

    expect(tempoDown.disabled).toBe(true);
    expect(tempoUp.disabled).toBe(true);
    expect(tempoReset.disabled).toBe(true);
    expect(pitchDown.disabled).toBe(true);
    expect(pitchUp.disabled).toBe(true);
    expect(pitchBtn.disabled).toBe(true);
    expect(
      target
        .querySelector('[aria-label="Tempo percentage"]')
        ?.textContent?.trim(),
    ).toBe('100%');
    expect(target.querySelector('#pitch-readout')?.textContent?.trim()).toBe(
      '0 st',
    );
  });

  it('displays derived BPM beside tempo percentage only when baseBpm is set', () => {
    mountDock({ tempoRatio: 0.75, baseBpm: 112 });
    const withBpmWell = target
      .querySelector('#tempo-down')!
      .closest('.encoder-well')!;
    expect(withBpmWell.classList.contains('has-bpm')).toBe(true);
    expect(
      target
        .querySelector('[aria-label="Tempo percentage"]')
        ?.textContent?.trim(),
    ).toBe('75% · 84 BPM');

    unmount(mounted!);
    mounted = null;
    mountDock({ tempoRatio: 0.75, baseBpm: null });
    const withoutBpmWell = target
      .querySelector('#tempo-down')!
      .closest('.encoder-well')!;
    expect(withoutBpmWell.classList.contains('has-bpm')).toBe(false);
    expect(
      target
        .querySelector('[aria-label="Tempo percentage"]')
        ?.textContent?.trim(),
    ).toBe('75%');
  });

  it('keeps Tempo reset mounted after the increment button and disabled at 100%', () => {
    mountDock({ tempoRatio: 1, baseBpm: 120 });

    const tempoWell = target
      .querySelector('#tempo-down')!
      .closest('.encoder-well')!;
    const buttons = Array.from(tempoWell.querySelectorAll('button')).map(
      (btn) => btn.id || btn.getAttribute('aria-label'),
    );
    expect(buttons).toEqual([
      'tempo-down',
      'Tempo percentage',
      'tempo-up',
      'tempo-reset',
    ]);
    expect(
      target.querySelector<HTMLButtonElement>('#tempo-reset')!.disabled,
    ).toBe(true);
    expect(tempoWell.getAttribute('data-modified')).toBeNull();
  });

  it('steps tempo by 5%, flags non-default state, disables at bounds, and resets to 100%', () => {
    const { onUpdatePlaybackDsp } = mountDock({
      tempoRatio: 0.75,
      baseBpm: 112,
      pitchSemitones: 1,
      fineTuneCents: -5,
    });

    const tempoWell = target
      .querySelector('#tempo-down')!
      .closest('.encoder-well')!;
    expect(tempoWell.getAttribute('data-modified')).toBe('true');

    target.querySelector<HTMLButtonElement>('#tempo-down')!.click();
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 0.7,
      pitch_semitones: 1,
      fine_tune_cents: -5,
    });

    target.querySelector<HTMLButtonElement>('#tempo-up')!.click();
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 0.8,
      pitch_semitones: 1,
      fine_tune_cents: -5,
    });

    const tempoReset = target.querySelector<HTMLButtonElement>('#tempo-reset')!;
    expect(tempoReset.disabled).toBe(false);
    tempoReset.click();
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 1,
      pitch_semitones: 1,
      fine_tune_cents: -5,
    });

    unmount(mounted!);
    mounted = null;
    mountDock({ tempoRatio: 0.3 });
    expect(
      target.querySelector<HTMLButtonElement>('#tempo-down')!.disabled,
    ).toBe(true);
    expect(target.querySelector<HTMLButtonElement>('#tempo-up')!.disabled).toBe(
      false,
    );

    unmount(mounted!);
    mounted = null;
    mountDock({ tempoRatio: 1.5 });
    expect(target.querySelector<HTMLButtonElement>('#tempo-up')!.disabled).toBe(
      true,
    );
  });

  it('steps pitch semitones with explicit polarity and disables steppers at ±12 st', () => {
    const { onUpdatePlaybackDsp } = mountDock({
      tempoRatio: 0.8,
      pitchSemitones: 0,
      fineTuneCents: 0,
    });

    target.querySelector<HTMLButtonElement>('#pitch-up')!.click();
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 0.8,
      pitch_semitones: 1,
      fine_tune_cents: 0,
    });

    target.querySelector<HTMLButtonElement>('#pitch-down')!.click();
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 0.8,
      pitch_semitones: -1,
      fine_tune_cents: 0,
    });

    unmount(mounted!);
    mounted = null;
    mountDock({ pitchSemitones: 12, fineTuneCents: -12 });
    expect(target.querySelector('#pitch-readout')?.textContent?.trim()).toBe(
      '+12 st · -12¢',
    );
    expect(target.querySelector<HTMLButtonElement>('#pitch-up')!.disabled).toBe(
      true,
    );
    expect(
      target
        .querySelector('#pitch-readout-btn')!
        .closest('.encoder-well')!
        .getAttribute('data-modified'),
    ).toBe('true');
  });

  it('opens the Pitch popover for fine-tune cents and reset, closes Volume popover, and restores focus on Escape', async () => {
    const { onUpdatePlaybackDsp } = mountDock({
      tempoRatio: 0.9,
      pitchSemitones: -2,
      fineTuneCents: 10,
    });

    target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
    await tick();
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).not.toBeNull();

    const pitchBtn =
      target.querySelector<HTMLButtonElement>('#pitch-readout-btn')!;
    pitchBtn.click();
    await tick();
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).toBeNull();
    const popover = target.querySelector('[aria-label="Pitch and fine-tune"]')!;
    expect(popover).not.toBeNull();

    const fineTuneUp = popover.querySelector<HTMLButtonElement>(
      'button[aria-label="Increase fine-tune"]',
    )!;
    fineTuneUp.click();
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 0.9,
      pitch_semitones: -2,
      fine_tune_cents: 15,
    });

    const slider =
      popover.querySelector<HTMLInputElement>('#fine-tune-slider')!;
    slider.value = '-25';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 0.9,
      pitch_semitones: -2,
      fine_tune_cents: -25,
    });

    popover.querySelector<HTMLButtonElement>('.reset-pitch-btn')!.click();
    expect(onUpdatePlaybackDsp).toHaveBeenCalledWith({
      tempo_ratio: 0.9,
      pitch_semitones: 0,
      fine_tune_cents: 0,
    });

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await tick();
    expect(
      target.querySelector('[aria-label="Pitch and fine-tune"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(pitchBtn);
  });

  it('toggles the loop from the split-button with aria-pressed reflecting the enabled state', async () => {
    const { onToggleLoop } = mountDock({
      loopBounds: { start_ms: 34_200, end_ms: 52_600 },
      loopEnabled: false,
    });

    const toggle = target.querySelector<HTMLButtonElement>('#loop-toggle-btn')!;
    expect(toggle.disabled).toBe(false);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    toggle.click();
    await tick();
    expect(onToggleLoop).toHaveBeenCalledTimes(1);

    unmount(mounted!);
    mounted = null;
    mountDock({
      loopBounds: { start_ms: 34_200, end_ms: 52_600 },
      loopEnabled: true,
    });
    const activeToggle =
      target.querySelector<HTMLButtonElement>('#loop-toggle-btn')!;
    expect(activeToggle.getAttribute('aria-pressed')).toBe('true');
    expect(activeToggle.classList.contains('is-active')).toBe(true);
  });

  it('disables the whole loop split-button without a track and only the toggle without bounds', () => {
    mountDock({ hasTrack: false });
    expect(
      target.querySelector<HTMLButtonElement>('#loop-toggle-btn')!.disabled,
    ).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>('#loop-settings-btn')!.disabled,
    ).toBe(true);

    unmount(mounted!);
    mounted = null;
    mountDock({ hasTrack: true, loopBounds: null });
    expect(
      target.querySelector<HTMLButtonElement>('#loop-toggle-btn')!.disabled,
    ).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>('#loop-settings-btn')!.disabled,
    ).toBe(false);
  });

  it('keeps the Loop settings popover mutually exclusive with the Volume and Pitch popovers', async () => {
    mountDock({
      loopBounds: { start_ms: 34_200, end_ms: 52_600 },
      loopEnabled: true,
    });

    target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
    await tick();
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).not.toBeNull();

    target.querySelector<HTMLButtonElement>('#loop-settings-btn')!.click();
    await tick();
    expect(
      target.querySelector('[aria-label="Volume and output popover"]'),
    ).toBeNull();
    expect(target.querySelector('.loop-popover')).not.toBeNull();

    target.querySelector<HTMLButtonElement>('#pitch-readout-btn')!.click();
    await tick();
    expect(target.querySelector('.loop-popover')).toBeNull();
    expect(
      target.querySelector('[aria-label="Pitch and fine-tune"]'),
    ).not.toBeNull();

    target.querySelector<HTMLButtonElement>('#loop-settings-btn')!.click();
    await tick();
    expect(
      target.querySelector('[aria-label="Pitch and fine-tune"]'),
    ).toBeNull();
    expect(target.querySelector('.loop-popover')).not.toBeNull();
  });

  it('toggles Speed Ramp from #trainer-toggle-btn and shows the active pass suffix', async () => {
    const onToggleSpeedRamp = vi.fn();
    mountDock({
      speedRampEnabled: false,
      speedRampCurrentPass: 0,
      speedRampTotalPasses: 6,
      onToggleSpeedRamp,
    });

    const inactive = target.querySelector<HTMLButtonElement>(
      '#trainer-toggle-btn',
    )!;
    expect(inactive.disabled).toBe(false);
    expect(inactive.getAttribute('aria-pressed')).toBe('false');
    expect(inactive.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '↗ Speed Ramp',
    );

    inactive.click();
    await tick();
    expect(onToggleSpeedRamp).toHaveBeenCalledTimes(1);

    unmount(mounted!);
    mounted = null;
    mountDock({
      speedRampEnabled: true,
      speedRampCurrentPass: 2,
      speedRampTotalPasses: 6,
      onToggleSpeedRamp,
    });
    const active = target.querySelector<HTMLButtonElement>(
      '#trainer-toggle-btn',
    )!;
    expect(active.getAttribute('aria-pressed')).toBe('true');
    expect(active.classList.contains('is-active')).toBe(true);
    expect(active.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '↗ Speed Ramp · 2/6',
    );
  });

  it('disables and mutes #trainer-toggle-btn without an active track', () => {
    mountDock({
      hasTrack: false,
      speedRampEnabled: true,
      speedRampCurrentPass: 2,
      speedRampTotalPasses: 6,
    });

    const btn = target.querySelector<HTMLButtonElement>('#trainer-toggle-btn')!;
    expect(btn.disabled).toBe(true);
    expect(btn.classList.contains('is-dimmed')).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.textContent?.replace(/\s+/g, ' ').trim()).toBe('↗ Speed Ramp');
  });
});
