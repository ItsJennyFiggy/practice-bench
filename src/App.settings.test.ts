import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY } from './lib/theme';
import {
  deferred,
  makeSong,
  makeTrack,
  resetAppApiMocks,
  waitOutMidiHazardWindow,
} from './test/app-test-harness';

const apiMocks = await vi.hoisted(async () => {
  const { createAppApiMocks } = await import('./test/app-test-harness');
  return createAppApiMocks();
});

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    ...apiMocks,
  };
});

import App from './App.svelte';

describe('App settings and reveal in Finder', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
    resetAppApiMocks(apiMocks);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  describe('settings modal', () => {
    function settingsGear(): HTMLButtonElement {
      return target.querySelector<HTMLButtonElement>('#settings-btn')!;
    }

    function settingsDialog(): HTMLDialogElement {
      return target.querySelector<HTMLDialogElement>('dialog.settings-modal')!;
    }

    function openSettingsModal(): void {
      const gear = settingsGear();
      // happy-dom does not move focus on .click() the way a real browser
      // does, so focus the trigger explicitly before activating it.
      gear.focus();
      gear.click();
      flushSync();
    }

    it('when the settings gear is clicked, opens the settings modal and moves focus into it', () => {
      mounted = mount(App, { target });
      flushSync();

      openSettingsModal();

      const dialog = settingsDialog();
      expect(dialog.hasAttribute('open')).toBe(true);
      expect(settingsGear().getAttribute('aria-expanded')).toBe('true');
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it('when Escape is pressed inside the settings modal, closes it and returns focus to the settings gear', () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const dialog = settingsDialog();
      dialog
        .querySelector<HTMLButtonElement>('.modal-close-btn')!
        .dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
      flushSync();

      expect(dialog.hasAttribute('open')).toBe(false);
      expect(document.activeElement).toBe(settingsGear());
      expect(settingsGear().getAttribute('aria-expanded')).toBe('false');
    });

    it('when the settings preview is requested, renders the modal open with the fixture audio state', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });
        expect(dialog.textContent).toContain('Audio & output');
        const select = dialog.querySelector<HTMLSelectElement>(
          '#settings-output-select',
        )!;
        expect(select.value).toBe('Roland FP-60X (USB)');
        expect(dialog.textContent).toContain('48,000 Hz');
        const selectedPill = [
          ...dialog.querySelectorAll<HTMLButtonElement>('.segment-btn'),
        ].find((pill) => pill.getAttribute('aria-pressed') === 'true');
        expect(selectedPill?.textContent?.trim()).toBe('Woodblock');
        expect(target.querySelector('.error-strip')).toBeNull();
        // Preview mode never touches the backend.
        expect(apiMocks.listAudioOutputDevices).not.toHaveBeenCalled();
        expect(apiMocks.setClickSound).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a click sound is chosen in the settings modal, requests the click-sound update', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const digital = [
        ...settingsDialog().querySelectorAll<HTMLButtonElement>('.segment-btn'),
      ].find((pill) => pill.textContent?.trim() === 'Digital')!;
      digital.click();

      await vi.waitFor(() => {
        expect(apiMocks.setClickSound).toHaveBeenCalledWith('Digital');
      });
    });

    it('persists default track and cue volumes in Settings without changing live playback volume', async () => {
      mounted = mount(App, { target });
      flushSync();

      // Let the startup default-volume apply land before measuring interactive calls.
      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalled();
      });
      apiMocks.setMixer.mockClear();
      apiMocks.setSetting.mockClear();

      openSettingsModal();
      selectSettingsCategory('Practice defaults');

      const trackSlider = settingsDialog().querySelector<HTMLInputElement>(
        '#settings-track-volume',
      )!;
      trackSlider.value = '0.5';
      trackSlider.dispatchEvent(new Event('input', { bubbles: true }));

      const cueSlider = settingsDialog().querySelector<HTMLInputElement>(
        '#settings-cue-volume',
      )!;
      cueSlider.value = '0.35';
      cueSlider.dispatchEvent(new Event('input', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'practice.defaultTrackVolume',
          '0.5',
        );
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'practice.defaultCueVolume',
          '0.35',
        );
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(apiMocks.setMixer).not.toHaveBeenCalled();

      // Positive control: moving the live Track slider in the Transport Dock still updates the live mixer.
      settingsDialog()
        .querySelector<HTMLButtonElement>('.modal-close-btn')!
        .click();
      flushSync();
      target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
      await tick();

      const dockSlider = target.querySelector<HTMLInputElement>(
        '#track-volume-slider',
      )!;
      dockSlider.value = '0.4';
      dockSlider.dispatchEvent(new Event('input', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 0.4 }),
        );
      });
    });

    it('renders no live mute buttons in Settings Practice defaults even though the Transport Dock popover provides them', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('Practice defaults');

      const practiceSection = settingsDialog().querySelector<HTMLElement>(
        '[data-section="practice"]',
      )!;
      expect(practiceSection.querySelectorAll('.mute-btn')).toHaveLength(0);

      // Positive control: the Transport Dock popover exposes live mute buttons.
      settingsDialog()
        .querySelector<HTMLButtonElement>('.modal-close-btn')!
        .click();
      flushSync();
      target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
      await tick();

      expect(
        target.querySelector('button[aria-label="Mute track"]'),
      ).not.toBeNull();
      expect(
        target.querySelector('button[aria-label="Mute metronome and cues"]'),
      ).not.toBeNull();
    });

    it('adjusting live volume or mute in the Transport Dock popover does not overwrite persisted Practice defaults', async () => {
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalled();
      });
      apiMocks.setMixer.mockClear();
      apiMocks.setSetting.mockClear();

      target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
      await tick();

      const dockSlider = target.querySelector<HTMLInputElement>(
        '#track-volume-slider',
      )!;
      dockSlider.value = '0.25';
      dockSlider.dispatchEvent(new Event('input', { bubbles: true }));

      target
        .querySelector<HTMLButtonElement>('button[aria-label="Mute track"]')!
        .click();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 0.25 }),
        );
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_muted: true }),
        );
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(apiMocks.setSetting).not.toHaveBeenCalled();

      // Positive control: updating default track volume in Settings still persists via setSetting.
      openSettingsModal();
      selectSettingsCategory('Practice defaults');
      const defaultSlider = settingsDialog().querySelector<HTMLInputElement>(
        '#settings-track-volume',
      )!;
      defaultSlider.value = '0.7';
      defaultSlider.dispatchEvent(new Event('input', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'practice.defaultTrackVolume',
          '0.7',
        );
      });
    });

    it('when Reset to defaults is clicked in the Transport Dock popover, snaps live volumes to the persisted Practice defaults without altering mute state', async () => {
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalled();
      });
      apiMocks.setMixer.mockClear();

      // Update persisted Practice defaults in Settings to custom values.
      openSettingsModal();
      selectSettingsCategory('Practice defaults');
      const defaultTrackSlider =
        settingsDialog().querySelector<HTMLInputElement>(
          '#settings-track-volume',
        )!;
      defaultTrackSlider.value = '0.6';
      defaultTrackSlider.dispatchEvent(new Event('input', { bubbles: true }));
      const defaultCueSlider = settingsDialog().querySelector<HTMLInputElement>(
        '#settings-cue-volume',
      )!;
      defaultCueSlider.value = '0.45';
      defaultCueSlider.dispatchEvent(new Event('input', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'practice.defaultTrackVolume',
          '0.6',
        );
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'practice.defaultCueVolume',
          '0.45',
        );
      });

      settingsDialog()
        .querySelector<HTMLButtonElement>('.modal-close-btn')!
        .click();
      flushSync();

      // Mute the live track in the dock popover, then click Reset to defaults.
      target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
      await tick();

      target
        .querySelector<HTMLButtonElement>('button[aria-label="Mute track"]')!
        .click();
      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_muted: true }),
        );
      });
      apiMocks.setMixer.mockClear();

      const resetBtn = target.querySelector<HTMLButtonElement>(
        '.reset-defaults-btn',
      )!;
      expect(resetBtn.disabled).toBe(false);
      resetBtn.click();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith({
          track_volume: 0.6,
          cue_volume: 0.45,
          track_muted: true,
          cue_muted: false,
        });
      });

      await vi.waitFor(() => {
        expect(resetBtn.disabled).toBe(true);
      });
    });

    it('when Settings opens while initial settings are still loading, keeps controls interactive, marks only loading rows busy, and keeps an early edit after initial settings finish loading', async () => {
      const settingsRead = deferred<Record<string, string>>();
      apiMocks.listSettings.mockReturnValue(settingsRead.promise);

      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('Practice defaults');

      const trackSlider = settingsDialog().querySelector<HTMLInputElement>(
        '#settings-track-volume',
      )!;
      const cueSlider = settingsDialog().querySelector<HTMLInputElement>(
        '#settings-cue-volume',
      )!;
      const trackRow = trackSlider.closest('.row-line')!;
      const cueRow = cueSlider.closest('.row-line')!;

      expect(settingsDialog().getAttribute('aria-busy')).toBeNull();
      expect(trackRow.getAttribute('aria-busy')).toBe('true');
      expect(cueRow.getAttribute('aria-busy')).toBe('true');
      expect(trackSlider.disabled).toBe(false);
      expect(cueSlider.disabled).toBe(false);

      // Edit track volume before initial settings finish loading.
      trackSlider.value = '0.5';
      trackSlider.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();

      // Track row clears busy immediately while cue row stays busy until the read settles.
      expect(trackRow.getAttribute('aria-busy')).toBeNull();
      expect(cueRow.getAttribute('aria-busy')).toBe('true');

      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'practice.defaultTrackVolume',
          '0.5',
        );
      });

      // Now finish the slow startup read with a conflicting track default and a saved cue default.
      settingsRead.resolve({
        'practice.defaultTrackVolume': '0.9',
        'practice.defaultCueVolume': '0.35',
      });

      await vi.waitFor(() => {
        expect(cueRow.getAttribute('aria-busy')).toBeNull();
        const pcts = [
          ...settingsDialog().querySelectorAll<HTMLElement>(
            '[data-section="practice"] .pct',
          ),
        ].map((el) => el.textContent?.trim());
        expect(pcts).toEqual(['50%', '35%']);
      });
    });

    it('clears busy rows in Settings when startup settings take too long to load', async () => {
      vi.useFakeTimers();
      const settingsLoad = deferred<Record<string, string>>();
      apiMocks.listSettings.mockReturnValue(settingsLoad.promise);

      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('Practice defaults');

      const trackRow = settingsDialog()
        .querySelector('#settings-track-volume')!
        .closest('.row-line')!;
      const cueRow = settingsDialog()
        .querySelector('#settings-cue-volume')!
        .closest('.row-line')!;
      expect(trackRow.getAttribute('aria-busy')).toBe('true');
      expect(cueRow.getAttribute('aria-busy')).toBe('true');

      // Advance past the 5-second startup wait bound while listSettings remains hung.
      await vi.advanceTimersByTimeAsync(5000);
      flushSync();

      expect(trackRow.getAttribute('aria-busy')).toBeNull();
      expect(cueRow.getAttribute('aria-busy')).toBeNull();
    });

    it('when an output device is chosen in the settings modal, requests that device selection', async () => {
      apiMocks.listAudioOutputDevices.mockResolvedValue([
        { name: 'Roland FP-60X (USB)', is_default: true },
        { name: 'MacBook Pro Speakers', is_default: false },
      ]);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-output-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'MacBook Pro Speakers';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.selectAudioOutputDevice).toHaveBeenCalledWith(
          'MacBook Pro Speakers',
        );
      });
    });

    it('when startup default output synchronization fails, shows no error banner while still surfacing explicit device selection failures', async () => {
      apiMocks.listAudioOutputDevices.mockResolvedValue([
        { name: 'Roland FP-60X (USB)', is_default: true },
        { name: 'MacBook Pro Speakers', is_default: false },
      ]);
      apiMocks.selectAudioOutputDevice.mockRejectedValue(
        new Error('Device busy'),
      );
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.selectAudioOutputDevice).toHaveBeenCalledWith(null);
      });
      await vi.waitFor(() => {
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
      });
      expect(target.querySelector('.error-strip')).toBeNull();

      openSettingsModal();
      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-output-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'MacBook Pro Speakers';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'Device busy',
        );
      });
    });

    it('when the refresh control is clicked in the settings modal, requests a fresh device list', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      const refresh = settingsDialog().querySelector<HTMLButtonElement>(
        'button[aria-label="Refresh output devices"]',
      )!;
      // The control disables while the startup device load is in flight.
      await vi.waitFor(() => {
        expect(refresh.disabled).toBe(false);
      });
      apiMocks.listAudioOutputDevices.mockClear();

      refresh.click();

      await vi.waitFor(() => {
        expect(apiMocks.listAudioOutputDevices).toHaveBeenCalledTimes(1);
      });
    });

    it('when a MIDI port is chosen in the settings modal, requests the port connection and persists the preference', async () => {
      apiMocks.listMidiPorts.mockResolvedValue([
        'Roland FP-60X (USB)',
        'KeyLab 61',
      ]);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-midi-port-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'KeyLab 61';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('KeyLab 61');
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
          'KeyLab 61',
        );
      });
    });

    it('when MIDI input arrives while the settings modal is open over Map Mode, still appends the live monitor entry', async () => {
      let emitMidiInput:
        ((payload: import('./lib/api').MidiIngestResult) => void) | null = null;
      apiMocks.listenMidiInput.mockImplementation(async (handler) => {
        emitMidiInput = handler;
        return () => {
          emitMidiInput = null;
        };
      });

      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(emitMidiInput).not.toBeNull();
      });

      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      openSettingsModal();
      await vi.waitFor(() => {
        expect(settingsDialog().hasAttribute('open')).toBe(true);
      });

      emitMidiInput!({
        event: { NoteOn: { channel: 0, note: 21, velocity: 92 } },
        monitor_entry: 'Note On · A0 · vel 92',
        triggered_actions: [],
      });
      flushSync();

      // Raw input stays live while the modal gates transport dispatch.
      expect(target.querySelector('.monitor-text')?.textContent?.trim()).toBe(
        'Note On · A0 · vel 92',
      );
    });

    it('when the disconnect control is clicked in the settings modal, requests disconnection and clears the saved preference', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();

      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
        expect(apiMocks.deleteSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
        );
      });
      // The runtime disconnect must be requested before the saved preference
      // clears; invocationCallOrder proves request order, not settlement
      // order.
      expect(
        apiMocks.disconnectMidiPort.mock.invocationCallOrder[0],
      ).toBeLessThan(apiMocks.deleteSetting.mock.invocationCallOrder[0]);
    });

    it('when the disconnect request fails, leaves the saved preference untouched and surfaces the error', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      apiMocks.disconnectMidiPort.mockRejectedValue({
        code: 'midi_connect',
        message: 'device busy',
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();

      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'device busy',
        );
      });
      // Quiescent: the failed runtime call never reached the persist step.
      expect(apiMocks.deleteSetting).not.toHaveBeenCalled();
      expect(apiMocks.setSetting).not.toHaveBeenCalled();
    });

    it('when the user disconnects, resets the port select to Auto so reselecting the same port requests reconnection', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();
      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
      });

      // The cleared pin resets the select to Auto, so reselecting the same
      // port changes the value and fires a change event.
      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-midi-port-select',
      )!;
      await vi.waitFor(() => {
        expect(select.value).toBe('');
      });

      select.value = 'Roland FP-60X (USB)';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith(
          'Roland FP-60X (USB)',
        );
      });
    });

    it('when the user disconnects and then refreshes the MIDI ports, stays disconnected without re-selecting a port', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X (USB)']);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();
      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
      });

      // The latched backend answers the refresh reconcile with a stayed
      // disconnect, and the explicit disconnect cleared the runtime pin, so
      // the status snapshot reports no preferred port.
      apiMocks.reconcileMidiPorts.mockResolvedValue('Disconnected');
      apiMocks.getMidiStatus.mockResolvedValue({
        status: 'Disconnected',
        preferred_port: null,
        monitor_entries: [],
      });
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();
      apiMocks.selectMidiPort.mockClear();

      const refresh = settingsDialog().querySelector<HTMLButtonElement>(
        'button[aria-label="Refresh MIDI ports"]',
      )!;
      await vi.waitFor(() => {
        expect(refresh.disabled).toBe(false);
      });
      refresh.click();

      // Positive controls: the whole refresh flow (ports → reconcile →
      // status) has run.
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalled();
      });

      // The negative assertion waits out the standard MIDI hazard window
      // (the 80ms chord simultaneity window plus one 50ms chord-expiry poll
      // tick) and sits outside vi.waitFor, which resolves on its first
      // passing poll. What this proves: no selectMidiPort invocation during
      // the refresh flow — ports, reconcile, and status are sequentially
      // awaited store calls, and the path contains no timers (the only
      // timers in App.svelte are the onMount expiry-poll, hotplug-poll, and
      // hydration startup timers; the stores define none) — and none within the hazard
      // window. Residual: a hypothetical future call delayed by a timer
      // beyond the window would not be caught by this assertion; no such
      // timer exists in the current production path.
      await waitOutMidiHazardWindow();
      expect(apiMocks.selectMidiPort).not.toHaveBeenCalled();

      await vi.waitFor(() => {
        const connectionRow = [
          ...settingsDialog().querySelectorAll<HTMLElement>('.row'),
        ].find((row) => row.textContent?.includes('Connection'))!;
        expect(connectionRow.textContent).toContain('Disconnected');
      });

      // The refresh must not resurrect the cleared pin: the select stays on Auto.
      await vi.waitFor(() => {
        const select = settingsDialog().querySelector<HTMLSelectElement>(
          '#settings-midi-port-select',
        )!;
        expect(select.value).toBe('');
      });
    });

    it('when a port is chosen after a user disconnect, requests the explicit connection and persists the preference', async () => {
      apiMocks.listMidiPorts.mockResolvedValue([
        'Roland FP-60X (USB)',
        'KeyLab 61',
      ]);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      let disconnect: HTMLButtonElement | null = null;
      await vi.waitFor(() => {
        disconnect =
          settingsDialog().querySelector<HTMLButtonElement>('.disconnect-btn');
        expect(disconnect).not.toBeNull();
      });
      disconnect!.click();
      await vi.waitFor(() => {
        expect(apiMocks.disconnectMidiPort).toHaveBeenCalledTimes(1);
      });

      // Explicit re-selection is the latch-clearing path: the runtime must
      // be asked to connect and the new pin persisted.
      apiMocks.selectMidiPort.mockResolvedValue({
        Connected: { port_name: 'KeyLab 61' },
      });
      const select = settingsDialog().querySelector<HTMLSelectElement>(
        '#settings-midi-port-select',
      )!;
      await vi.waitFor(() => {
        expect(select.options.length).toBe(3);
      });
      select.value = 'KeyLab 61';
      select.dispatchEvent(new Event('change', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('KeyLab 61');
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
          'KeyLab 61',
        );
      });
    });

    it('when the chord window stepper is clicked in the settings modal, persists the new window before applying it to the runtime', async () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('MIDI controller');

      // Let the startup hydration apply land, then ignore it: only the
      // interactive write's ordering is under test.
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalled();
      });
      apiMocks.setMidiChordWindow.mockClear();
      apiMocks.setSetting.mockClear();

      settingsDialog()
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Increase chord window"]',
        )!
        .click();

      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.chordWindowMs',
          '90',
        );
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(90);
      });
      const persistOrder = apiMocks.setSetting.mock.invocationCallOrder[0];
      const applyOrder =
        apiMocks.setMidiChordWindow.mock.invocationCallOrder[0];
      expect(persistOrder).toBeLessThan(applyOrder);
    });

    it('when a theme is chosen in the settings modal, applies and persists it', () => {
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();
      selectSettingsCategory('Appearance');

      const light = [
        ...settingsDialog().querySelectorAll<HTMLButtonElement>('.segment-btn'),
      ].find((button) => button.textContent?.trim() === 'Warm Paper Light')!;
      light.click();
      flushSync();

      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    });

    it('when the settings preview is requested, renders the MIDI controller, practice defaults, and appearance sections from the fixture without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        selectSettingsCategory('MIDI controller');
        const portSelect = dialog.querySelector<HTMLSelectElement>(
          '#settings-midi-port-select',
        )!;
        expect(portSelect.value).toBe('Roland FP-60X (USB)');
        expect(dialog.textContent).toContain('KeyLab 61');
        expect(dialog.textContent).toContain('Disconnect');

        const scrubber = dialog.querySelector<HTMLElement>(
          '[role="spinbutton"]',
        )!;
        expect(scrubber.textContent?.trim()).toBe('80 ms');

        selectSettingsCategory('Practice defaults');
        const practiceSection = dialog.querySelector<HTMLElement>(
          '[data-section="practice"]',
        )!;
        expect(practiceSection.textContent).toContain('Default track volume');
        const pcts = [
          ...practiceSection.querySelectorAll<HTMLElement>('.pct'),
        ].map((pct) => pct.textContent?.trim());
        expect(pcts).toEqual(['82%', '65%']);

        selectSettingsCategory('Appearance');
        const segmentLabels = [
          ...dialog.querySelectorAll<HTMLButtonElement>('.segment-btn'),
        ].map((button) => button.textContent?.trim());
        expect(segmentLabels).toContain('Dark Studio');
        expect(segmentLabels).toContain('Warm Paper Light');

        // Preview mode never touches the backend, including the new MIDI,
        // chord-window, and default-volume IPCs.
        expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
        expect(apiMocks.selectMidiPort).not.toHaveBeenCalled();
        expect(apiMocks.disconnectMidiPort).not.toHaveBeenCalled();
        expect(apiMocks.setMidiChordWindow).not.toHaveBeenCalled();
        expect(apiMocks.setSetting).not.toHaveBeenCalled();
        expect(apiMocks.setMixer).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a default volume slider moves in the settings preview, updates the fixture without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        selectSettingsCategory('Practice defaults');
        const slider = dialog.querySelector<HTMLInputElement>(
          '#settings-track-volume',
        )!;
        slider.value = '0.5';
        slider.dispatchEvent(new Event('input', { bubbles: true }));

        const practiceSection = dialog.querySelector<HTMLElement>(
          '[data-section="practice"]',
        )!;
        // The absence assertions ride inside the same waitFor so they are
        // only evaluated once the fixture update has landed.
        await vi.waitFor(() => {
          expect(
            practiceSection.querySelector('.pct')?.textContent?.trim(),
          ).toBe('50%');
          expect(apiMocks.setSetting).not.toHaveBeenCalled();
          expect(apiMocks.setMixer).not.toHaveBeenCalled();
        });
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    function selectSettingsCategory(label: string): void {
      [...settingsDialog().querySelectorAll<HTMLButtonElement>('.category-btn')]
        .find((button) => button.textContent?.trim() === label)!
        .click();
      flushSync();
    }

    function libraryButton(label: string): HTMLButtonElement {
      if (!settingsDialog().querySelector('[data-section="library"]')) {
        selectSettingsCategory('Library & backups');
      }
      return [
        ...settingsDialog().querySelectorAll<HTMLButtonElement>(
          '[data-section="library"] button',
        ),
      ].find((button) => button.textContent?.trim() === label)!;
    }

    it('when an export is chosen in the settings modal, exports the library to the picked JSON path and confirms the file name', async () => {
      apiMocks.pickJsonSavePath.mockResolvedValue('/tmp/backup.json');
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      libraryButton('Export library JSON…').click();

      await vi.waitFor(() => {
        expect(apiMocks.exportLibraryToFile).toHaveBeenCalledWith(
          '/tmp/backup.json',
        );
        const status = settingsDialog().querySelector(
          '[data-section="library"] [role="status"]',
        );
        expect(status?.textContent?.trim()).toBe('Exported to backup.json');
      });
      expect(apiMocks.pickJsonSavePath).toHaveBeenCalledTimes(1);
    });

    it('when the export picker is dismissed, skips the export IPC without an error surface', async () => {
      const gate = deferred<string | null>();
      apiMocks.pickJsonSavePath.mockReturnValue(gate.promise);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      libraryButton('Export library JSON…').click();
      flushSync();
      expect(apiMocks.pickJsonSavePath).toHaveBeenCalledTimes(1);
      expect(libraryButton('Export library JSON…').disabled).toBe(true);

      // Dismiss the picker; the re-enabled controls signal the flow has
      // fully settled, so the absence assertions below are quiescent.
      gate.resolve(null);
      await vi.waitFor(() => {
        expect(libraryButton('Export library JSON…').disabled).toBe(false);
      });
      expect(apiMocks.exportLibraryToFile).not.toHaveBeenCalled();
      expect(
        settingsDialog().querySelector(
          '[data-section="library"] .backup-status',
        ),
      ).toBeNull();
      expect(target.querySelector('.error-strip')).toBeNull();
    });

    it('when an import is chosen in the settings modal, imports from the picked JSON path, shows the summary, and refreshes the library', async () => {
      apiMocks.pickJsonOpenPath.mockResolvedValue('/tmp/backup.json');
      apiMocks.importLibraryFromFile.mockResolvedValue({
        songs_imported: 2,
        songs_skipped: 1,
      });
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      // Let startup hydration settle, then track only the post-import
      // refreshes.
      await vi.waitFor(() => {
        expect(apiMocks.listSongs).toHaveBeenCalled();
      });
      apiMocks.listSongs.mockClear();
      apiMocks.listOfflineTracks.mockClear();

      libraryButton('Import…').click();

      await vi.waitFor(() => {
        expect(apiMocks.importLibraryFromFile).toHaveBeenCalledWith(
          '/tmp/backup.json',
        );
        const status = settingsDialog().querySelector(
          '[data-section="library"] [role="status"]',
        );
        expect(status?.textContent?.trim()).toBe(
          'Imported 2 songs · skipped 1 already in library',
        );
        // Post-import refreshes: the store re-syncs songs/offline tracks
        // and the app-level offline refresh runs again.
        expect(apiMocks.listSongs).toHaveBeenCalled();
        expect(apiMocks.listOfflineTracks).toHaveBeenCalled();
      });
    });

    it('when an import completes in the settings modal, re-requests the track lists of the non-active songs', async () => {
      const s1 = makeSong('s1', 'Alicia', 't1');
      const s2 = makeSong('s2', 'Clair de Lune', 't2');
      const t1 = makeTrack('t1', 's1', 'Master');
      const t2 = makeTrack('t2', 's2', 'Studio');
      apiMocks.listSongs.mockResolvedValue([s1, s2]);
      apiMocks.listTracks.mockImplementation(async (songId: string) =>
        songId === 's1' ? [t1] : [t2],
      );
      apiMocks.pickJsonOpenPath.mockResolvedValue('/tmp/backup.json');
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      // Let startup settle, then track only the post-import refreshes.
      await vi.waitFor(() => {
        expect(apiMocks.listTracks).toHaveBeenCalledWith('s2');
      });
      apiMocks.listTracks.mockClear();

      libraryButton('Import…').click();

      // The store's own post-import sync re-reads only the active song's
      // tracks; the app-level refresh must re-fire the read for the others.
      await vi.waitFor(() => {
        expect(apiMocks.importLibraryFromFile).toHaveBeenCalledWith(
          '/tmp/backup.json',
        );
        expect(apiMocks.listTracks).toHaveBeenCalledWith('s2');
      });
    });

    it('when the import picker is dismissed, skips the import IPC without an error surface', async () => {
      const gate = deferred<string | null>();
      apiMocks.pickJsonOpenPath.mockReturnValue(gate.promise);
      mounted = mount(App, { target });
      flushSync();
      openSettingsModal();

      libraryButton('Import…').click();
      flushSync();
      expect(apiMocks.pickJsonOpenPath).toHaveBeenCalledTimes(1);
      expect(libraryButton('Import…').disabled).toBe(true);

      gate.resolve(null);
      await vi.waitFor(() => {
        expect(libraryButton('Import…').disabled).toBe(false);
      });
      expect(apiMocks.importLibraryFromFile).not.toHaveBeenCalled();
      expect(
        settingsDialog().querySelector(
          '[data-section="library"] .backup-status',
        ),
      ).toBeNull();
      expect(target.querySelector('.error-strip')).toBeNull();
    });

    it('when an export is chosen in the settings preview, shows the fixture confirmation without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        libraryButton('Export library JSON…').click();

        await vi.waitFor(() => {
          const status = dialog.querySelector(
            '[data-section="library"] [role="status"]',
          );
          expect(status?.textContent?.trim()).toBe(
            'Exported to practice-bench-library.json',
          );
          expect(apiMocks.pickJsonSavePath).not.toHaveBeenCalled();
          expect(apiMocks.exportLibraryToFile).not.toHaveBeenCalled();
        });
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });

    it('when an import is chosen in the settings preview, shows the fixture summary without backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=settings');
      try {
        mounted = mount(App, { target });
        flushSync();

        const dialog = settingsDialog();
        await vi.waitFor(() => {
          expect(dialog.hasAttribute('open')).toBe(true);
        });

        libraryButton('Import…').click();

        await vi.waitFor(() => {
          const status = dialog.querySelector(
            '[data-section="library"] [role="status"]',
          );
          expect(status?.textContent?.trim()).toBe(
            'Imported 2 songs · skipped 1 already in library',
          );
          expect(apiMocks.pickJsonOpenPath).not.toHaveBeenCalled();
          expect(apiMocks.importLibraryFromFile).not.toHaveBeenCalled();
          expect(apiMocks.listSongs).not.toHaveBeenCalled();
        });
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });
  });

  describe('reveal in Finder', () => {
    it('when Reveal in Finder is clicked from the version menu, requests revealing the track file path', async () => {
      const song = makeSong('s1', 'Nocturne', 't1');
      const track = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([track]);

      mounted = mount(App, { target });
      flushSync();

      const menuBtn = await vi.waitFor(() => {
        const el = target.querySelector<HTMLButtonElement>(
          'button[aria-label="Version actions for Original Master"]',
        );
        expect(el).not.toBeNull();
        return el!;
      });
      menuBtn.click();
      await tick();

      const revealBtn = Array.from(
        target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ).find((el) => el.textContent?.trim() === 'Reveal in Finder');
      expect(revealBtn).toBeDefined();
      revealBtn!.click();

      await vi.waitFor(() => {
        expect(apiMocks.revealInFinder).toHaveBeenCalledWith(track.file_path);
      });
    });

    it('when Reveal in Finder fails while another error is displayed, shows the reveal error instead of the stale error', async () => {
      const song = makeSong('s1', 'Nocturne', 't1');
      const track = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([track]);
      apiMocks.pickAudioFiles.mockResolvedValue(['/music/broken.wav']);
      apiMocks.importTrackAsSong.mockRejectedValueOnce({
        code: 'audio_decode',
        message: 'Previous import error',
      });
      apiMocks.revealInFinder.mockRejectedValueOnce({
        code: 'not_found',
        message: 'File missing on disk',
      });

      mounted = mount(App, { target });
      flushSync();

      const menuBtn = await vi.waitFor(() => {
        const el = target.querySelector<HTMLButtonElement>(
          'button[aria-label="Version actions for Original Master"]',
        );
        expect(el).not.toBeNull();
        return el!;
      });

      const importBtn =
        target.querySelector<HTMLButtonElement>('.rail-import-btn')!;
      importBtn.click();

      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'Previous import error',
        );
      });

      menuBtn.click();
      await tick();

      const revealBtn = Array.from(
        target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ).find((el) => el.textContent?.trim() === 'Reveal in Finder');
      expect(revealBtn).toBeDefined();
      revealBtn!.click();

      await vi.waitFor(() => {
        const stripText = target.querySelector('.error-strip')?.textContent;
        expect(stripText).toContain('File missing on disk');
        expect(stripText).not.toContain('Previous import error');
      });
    });
  });
});
