import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TransportDock from './TransportDock.svelte';

describe('TransportDock', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function renderDock(
    overrides: Partial<ComponentProps<typeof TransportDock>> = {},
  ): void {
    mounted = mount(TransportDock, {
      target,
      props: {
        sidebarOpen: true,
        theme: 'dark',
        hasTrack: true,
        isPlaying: false,
        positionMs: 12_300,
        durationMs: 90_000,
        mixer: {
          track_volume: 1,
          cue_volume: 0.8,
          track_muted: false,
          cue_muted: false,
        },
        clickSound: 'Woodblock',
        outputDevices: [{ name: 'Built-in Output', is_default: true }],
        preferredDevice: null,
        activeOutput: {
          device_name: 'Built-in Output',
          sample_rate: 48_000,
          channels: 2,
        },
        onToggleSidebar: vi.fn(),
        onToggleTheme: vi.fn(),
        onTogglePlay: vi.fn(),
        onPreviousCheckpoint: vi.fn(),
        onRestartCheckpoint: vi.fn(),
        onNextCheckpoint: vi.fn(),
        onUpdateMixer: vi.fn(),
        onSetClickSound: vi.fn(),
        onSelectOutputDevice: vi.fn(),
        ...overrides,
      },
    });
    flushSync();
  }

  function findButtonByText(text: string): HTMLButtonElement {
    const match = Array.from(target.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === text,
    );
    if (!match) {
      throw new Error(`Expected button with text "${text}"`);
    }
    return match;
  }

  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
  });

  it('marks transport controls unavailable and dims the timecode when no version is loaded', () => {
    const onTogglePlay = vi.fn();
    const onRestartCheckpoint = vi.fn();
    renderDock({ hasTrack: false, onTogglePlay, onRestartCheckpoint });

    const playBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Play"]',
    )!;
    const restartBtn = findButtonByText('Restart checkpoint');
    expect(playBtn.getAttribute('aria-disabled')).toBe('true');
    expect(restartBtn.getAttribute('aria-disabled')).toBe('true');

    playBtn.click();
    restartBtn.click();
    expect(onTogglePlay).not.toHaveBeenCalled();
    expect(onRestartCheckpoint).not.toHaveBeenCalled();
    expect(
      target
        .querySelector('.timecode-cluster')
        ?.classList.contains('is-dimmed'),
    ).toBe(true);
  });

  it('toggles playback when Play is clicked with a loaded version', () => {
    const onTogglePlay = vi.fn();
    renderDock({ onTogglePlay });

    target
      .querySelector<HTMLButtonElement>('button[aria-label="Play"]')!
      .click();

    expect(onTogglePlay).toHaveBeenCalledTimes(1);
  });

  it('invokes previous, restart, and next actions when their checkpoint toolbar buttons are clicked', () => {
    const onPreviousCheckpoint = vi.fn();
    const onRestartCheckpoint = vi.fn();
    const onNextCheckpoint = vi.fn();
    renderDock({
      onPreviousCheckpoint,
      onRestartCheckpoint,
      onNextCheckpoint,
    });

    findButtonByText('Previous').click();
    findButtonByText('Restart checkpoint').click();
    findButtonByText('Next').click();

    expect(onPreviousCheckpoint).toHaveBeenCalledTimes(1);
    expect(onRestartCheckpoint).toHaveBeenCalledTimes(1);
    expect(onNextCheckpoint).toHaveBeenCalledTimes(1);
  });

  it('moves keyboard focus across transport buttons when arrow keys are pressed', () => {
    renderDock();

    const playBtn = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Play"]',
    )!;
    playBtn.focus();

    playBtn.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(document.activeElement).toBe(findButtonByText('Previous'));

    findButtonByText('Previous').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    expect(document.activeElement).toBe(findButtonByText('Next'));
  });

  it('highlights the negative count-in timecode during pre-roll playback', () => {
    renderDock({ positionMs: -1_500 });

    const hero = target.querySelector('.timecode-hero')!;
    expect(hero.textContent).toContain('-00:01.5');
    expect(hero.classList.contains('is-preroll')).toBe(true);
  });

  it('updates track volume and slider fill variable when the volume slider changes', () => {
    const onUpdateMixer = vi.fn();
    renderDock({ onUpdateMixer });

    findButtonByText('Volume & Output').click();
    flushSync();

    const trackSlider = target.querySelector<HTMLInputElement>(
      '#track-volume-slider',
    )!;
    trackSlider.value = '0.55';
    trackSlider.dispatchEvent(new Event('input', { bubbles: true }));

    expect(trackSlider.style.getPropertyValue('--control-value')).toBe('0.55');
    expect(onUpdateMixer).toHaveBeenCalledWith({ track_volume: 0.55 });
  });

  it('toggles cue mute when Mute cue is clicked in the Volume and Output popover', () => {
    const onUpdateMixer = vi.fn();
    renderDock({ onUpdateMixer });

    findButtonByText('Volume & Output').click();
    flushSync();

    target
      .querySelector<HTMLButtonElement>('button[aria-label="Mute cue"]')!
      .click();

    expect(onUpdateMixer).toHaveBeenCalledWith({ cue_muted: true });
  });

  it('changes the click sound preset when a sound option is selected in the popover', () => {
    const onSetClickSound = vi.fn();
    renderDock({ onSetClickSound });

    findButtonByText('Volume & Output').click();
    flushSync();

    findButtonByText('Soft').click();
    expect(onSetClickSound).toHaveBeenCalledWith('Soft');
  });

  it('changes the selected output device and displays disconnected saved devices clearly', () => {
    const onSelectOutputDevice = vi.fn();
    renderDock({
      outputDevices: [
        { name: 'Built-in Output', is_default: true },
        { name: 'Scarlett 2i2', is_default: false },
      ],
      preferredDevice: 'Disconnected USB',
      onSelectOutputDevice,
    });

    findButtonByText('Volume & Output').click();
    flushSync();

    const select = target.querySelector<HTMLSelectElement>(
      '#output-device-select',
    )!;
    expect(select.value).toBe('Disconnected USB');

    select.value = 'Scarlett 2i2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onSelectOutputDevice).toHaveBeenCalledWith('Scarlett 2i2');
  });

  it('when Escape is pressed inside the Volume and Output popover, closes the popover and returns focus to its button', async () => {
    renderDock();

    const trigger = findButtonByText('Volume & Output');
    trigger.click();
    await tick();
    flushSync();

    const dialog = target.querySelector<HTMLElement>('[role="dialog"]')!;
    const slider = dialog.querySelector<HTMLInputElement>(
      '#track-volume-slider',
    )!;
    expect(document.activeElement).toBe(slider);

    slider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await tick();
    flushSync();

    expect(target.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
