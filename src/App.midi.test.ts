import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deferred,
  makeCheckpoint,
  makeSong,
  makeTrack,
  makeTransportSnapshot,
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

describe('App MIDI session, dispatch, startup, and hot-plug behavior', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let stubLoadTrackAudio!: ReturnType<
    typeof resetAppApiMocks
  >['stubLoadTrackAudio'];

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
    ({ stubLoadTrackAudio } = resetAppApiMocks(apiMocks));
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

  describe('normal-mode MIDI action dispatch', () => {
    let emitMidiInput: (payload: import('./lib/api').MidiIngestResult) => void;

    function emitActions(actions: import('./lib/api').PracticeAction[]) {
      emitMidiInput({
        event: null,
        monitor_entry: null,
        triggered_actions: actions,
      });
    }

    function captureMidiInput() {
      apiMocks.listenMidiInput.mockImplementation(
        async (
          handler: (payload: import('./lib/api').MidiIngestResult) => void,
        ) => {
          emitMidiInput = handler;
          return () => {};
        },
      );
    }

    async function mountWithReadyTrack() {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      apiMocks.listCheckpoints.mockResolvedValue([
        makeCheckpoint('c1', 't1', 15_000),
        makeCheckpoint('c2', 't1', 30_000),
      ]);
      captureMidiInput();
      mounted = mount(App, { target });
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
          't1',
          expect.any(Number),
        );
        expect(playBtn.disabled).toBe(false);
      });
      // The expiry poller starts only once the listener is live, so this also
      // proves MIDI input is being processed.
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });
    }

    function timecodeText(): string {
      return target.querySelector('#main-timecode')?.textContent?.trim() ?? '';
    }

    it('when a Play/Pause trigger fires in normal mode, requests toggling playback', async () => {
      await mountWithReadyTrack();

      emitActions(['PlayPause']);

      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when previous, restart, and next checkpoint triggers fire in normal mode, requests each matching checkpoint navigation', async () => {
      await mountWithReadyTrack();

      emitActions(['PrevCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.previousCheckpoint).toHaveBeenCalledTimes(1);
      });
      emitActions(['RestartCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.restartCheckpoint).toHaveBeenCalledTimes(1);
      });
      emitActions(['NextCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.nextCheckpoint).toHaveBeenCalledTimes(1);
      });
    });

    it('when track-switch, metronome, or bounds-less loop triggers fire, dispatches nothing even though a Play/Pause trigger still toggles playback', async () => {
      await mountWithReadyTrack();
      apiMocks.setLoopConfig.mockClear();

      emitActions([
        'PreviousTrack',
        'NextTrack',
        'LoopToggle',
        'MetronomeToggle',
      ]);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      expect(apiMocks.previousCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.nextCheckpoint).not.toHaveBeenCalled();
      // No loop bounds exist on the fresh track, so LoopToggle is unavailable.
      expect(apiMocks.setLoopConfig).not.toHaveBeenCalled();
      expect(apiMocks.setLoopBounds).not.toHaveBeenCalled();

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a LoopToggle trigger fires with loop bounds set, toggles the loop on and back off', async () => {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      stubLoadTrackAudio(async (trackId: string) => ({
        track_id: trackId,
        duration_ms: 120_000,
        waveform: {
          duration_ms: 120_000,
          sample_rate: 48_000,
          channels: 2,
          peaks: [0.5, 0.8],
          rms: [0.25, 0.4],
        },
        snapshot: makeTransportSnapshot({
          track_id: trackId,
          duration_ms: 120_000,
          loop_state: {
            bounds: { start_ms: 10_000, end_ms: 60_000 },
            enabled: false,
            settings: {
              repeat_mode: 'seamless',
              gap_ms: 1500,
              count_in_beats: 4,
            },
          },
        }),
      }));
      captureMidiInput();
      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
          't1',
          expect.any(Number),
        );
      });
      await vi.waitFor(() => {
        expect(
          target.querySelector<HTMLButtonElement>('#loop-toggle-btn')?.disabled,
        ).toBe(false);
      });
      apiMocks.setLoopConfig.mockClear();

      emitActions(['LoopToggle']);
      await vi.waitFor(() => {
        expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
          enabled: true,
          settings: null,
        });
      });
      await vi.waitFor(() => {
        expect(
          target
            .querySelector<HTMLButtonElement>('#loop-toggle-btn')
            ?.getAttribute('aria-pressed'),
        ).toBe('true');
      });

      emitActions(['LoopToggle']);
      await vi.waitFor(() => {
        expect(apiMocks.setLoopConfig).toHaveBeenCalledWith({
          enabled: false,
          settings: null,
        });
      });
    });

    it('when a trigger fires while MIDI Map Mode is active, dispatches nothing even though the same trigger toggles playback after Map Mode closes', async () => {
      await mountWithReadyTrack();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      emitActions([
        'PlayPause',
        'PrevCheckpoint',
        'RestartCheckpoint',
        'NextCheckpoint',
      ]);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      expect(apiMocks.previousCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.nextCheckpoint).not.toHaveBeenCalled();

      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();
      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a Play/Pause trigger fires while the track is still loading, dispatches nothing and toggles playback once loading finishes', async () => {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      const loadGate =
        deferred<
          Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
        >();
      stubLoadTrackAudio(() => loadGate.promise);
      captureMidiInput();
      mounted = mount(App, { target });

      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });
      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      loadGate.resolve({
        track_id: 't1',
        duration_ms: 120_000,
        waveform: {
          duration_ms: 120_000,
          sample_rate: 48_000,
          channels: 2,
          peaks: [0.5, 0.8],
          rms: [0.25, 0.4],
        },
        snapshot: makeTransportSnapshot({
          track_id: 't1',
          duration_ms: 120_000,
        }),
      });
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(playBtn.disabled).toBe(false);
      });
      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a trigger fires while the active track is offline, dispatches nothing even though MIDI input is still being processed', async () => {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      apiMocks.listOfflineTracks.mockResolvedValue([t1]);
      captureMidiInput();
      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(target.querySelector('[role="alert"]')).not.toBeNull();
      });
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });

      emitActions([
        'PlayPause',
        'PrevCheckpoint',
        'RestartCheckpoint',
        'NextCheckpoint',
      ]);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      expect(apiMocks.previousCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.restartCheckpoint).not.toHaveBeenCalled();
      expect(apiMocks.nextCheckpoint).not.toHaveBeenCalled();
    });

    it('when a trigger fires while a confirmation dialog is open, dispatches nothing even though the same trigger requests playback after the dialog closes', async () => {
      await mountWithReadyTrack();
      apiMocks.deleteTrack.mockRejectedValueOnce({
        code: 'last_track_guard',
        message: 'last',
      });

      target.querySelector<HTMLButtonElement>('.version-menu-btn')?.click();
      await tick();
      const removeItem = Array.from(
        target.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
      ).find((el) => el.textContent?.trim() === 'Remove version');
      removeItem?.click();

      await vi.waitFor(() => {
        expect(target.querySelector('#confirm-dialog-title')).not.toBeNull();
      });

      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      target.querySelector<HTMLButtonElement>('.dialog-cancel-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(target.querySelector('#confirm-dialog-title')).toBeNull();
      });

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when a trigger fires with no active track at all, dispatches nothing even though the same trigger requests playback once a track is ready', async () => {
      const s1 = makeSong('s1', 'Alicia', 't1');
      const s2 = makeSong('s2', 'Clair de Lune', 't2');
      const t2 = makeTrack('t2', 's2', 'Studio');
      apiMocks.listSongs.mockResolvedValue([s1, s2]);
      apiMocks.listTracks.mockImplementation(async (songId: string) =>
        songId === 's1' ? [] : [t2],
      );
      apiMocks.listCheckpoints.mockResolvedValue([
        makeCheckpoint('c1', 't2', 15_000),
      ]);
      captureMidiInput();
      mounted = mount(App, { target });

      // s1 is the active song but has no tracks, so no track is active.
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });

      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      target
        .querySelector<HTMLButtonElement>('[data-song-toggle-id="s2"]')
        ?.click();
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(playBtn.disabled).toBe(false);
      });

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when the window is closed, late triggers and late chord-expiry results dispatch nothing', async () => {
      const latePoll = deferred<import('./lib/api').PracticeAction[]>();
      apiMocks.pollExpiredMidiActions.mockImplementation(
        () => latePoll.promise,
      );
      await mountWithReadyTrack();

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
      });

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      emitActions(['PlayPause']);
      latePoll.resolve(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
    });

    it('when a pending note’s chord window expires, dispatches the action exactly once even across later polls', async () => {
      apiMocks.pollExpiredMidiActions
        .mockResolvedValueOnce(['PlayPause'])
        .mockResolvedValue([]);
      await mountWithReadyTrack();

      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
      });
      await waitOutMidiHazardWindow(200);
      expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
    });

    it('when one trigger yields several actions, dispatches them in arrival order', async () => {
      await mountWithReadyTrack();

      emitActions(['NextCheckpoint', 'PlayPause', 'PrevCheckpoint']);

      await vi.waitFor(() => {
        expect(apiMocks.nextCheckpoint).toHaveBeenCalledTimes(1);
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
        expect(apiMocks.previousCheckpoint).toHaveBeenCalledTimes(1);
      });
      const callOrder = [
        apiMocks.nextCheckpoint.mock.invocationCallOrder[0],
        apiMocks.setPlaying.mock.invocationCallOrder[0],
        apiMocks.previousCheckpoint.mock.invocationCallOrder[0],
      ];
      expect(callOrder).toEqual([...callOrder].sort((a, b) => a - b));
    });

    it('when a chord-expiry poll overlaps the next tick, dispatches a flushed action exactly once', async () => {
      const firstPoll = deferred<import('./lib/api').PracticeAction[]>();
      let firstSettled = false;
      let pollCalls = 0;
      apiMocks.pollExpiredMidiActions.mockImplementation(async () => {
        pollCalls += 1;
        if (firstSettled) {
          return [];
        }
        if (pollCalls === 1) {
          const actions = await firstPoll.promise;
          firstSettled = true;
          return actions;
        }
        // Worst case: an overlapping poll still observes the pending note.
        return ['PlayPause'];
      });
      await mountWithReadyTrack();

      await waitOutMidiHazardWindow();
      expect(pollCalls).toBe(1);
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      firstPoll.resolve(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
      });
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).toHaveBeenCalledTimes(1);
    });

    it('when the window is closed, stops requesting chord-expiry polls', async () => {
      await mountWithReadyTrack();
      await vi.waitFor(() => {
        expect(
          apiMocks.pollExpiredMidiActions.mock.calls.length,
        ).toBeGreaterThanOrEqual(2);
      });
      const callsBeforeClose =
        apiMocks.pollExpiredMidiActions.mock.calls.length;

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      await waitOutMidiHazardWindow();
      expect(apiMocks.pollExpiredMidiActions.mock.calls.length).toBe(
        callsBeforeClose,
      );
    });

    it('when the window is closed while a chord-expiry poll is in flight, schedules no further polls once it settles', async () => {
      const inFlightPoll = deferred<import('./lib/api').PracticeAction[]>();
      apiMocks.pollExpiredMidiActions.mockImplementation(
        () => inFlightPoll.promise,
      );
      mounted = mount(App, { target });
      flushSync();

      // The first poll hangs in flight; at most one poll is ever in flight,
      // so no second request can start while it runs.
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalledTimes(1);
      });

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // The in-flight poll fails after teardown (the backoff path); the
      // reschedule guard must keep the cadence dead once it settles.
      inFlightPoll.reject({ code: 'internal', message: 'poll failed' });
      await waitOutMidiHazardWindow(400);
      expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalledTimes(1);
    });

    it('when chord-expiry polling keeps failing, backs off the retry cadence even though a successful poll restores the fast tick', async () => {
      vi.useFakeTimers();
      const pollTimes: number[] = [];
      let failPolls = true;
      apiMocks.pollExpiredMidiActions.mockImplementation(async () => {
        pollTimes.push(Date.now());
        if (failPolls) {
          throw { code: 'internal', message: 'poll failed' };
        }
        return [];
      });
      mounted = mount(App, { target });

      await vi.waitFor(
        () => {
          expect(pollTimes.length).toBeGreaterThanOrEqual(4);
        },
        { timeout: 5000 },
      );
      const gaps = pollTimes
        .slice(1)
        .map((time, index) => time - pollTimes[index]);
      expect(gaps[1]).toBeGreaterThan(gaps[0]);
      expect(gaps[2]).toBeGreaterThan(gaps[1]);

      // Positive control: once a poll succeeds, the cadence returns to the
      // fast tick instead of staying backed off.
      failPolls = false;
      const recoveredFrom = pollTimes.length;
      await vi.waitFor(
        () => {
          expect(pollTimes.length).toBeGreaterThanOrEqual(recoveredFrom + 2);
        },
        { timeout: 5000 },
      );
      const recoveryGaps = pollTimes
        .slice(recoveredFrom + 1)
        .map((time, index) => time - pollTimes[recoveredFrom + index]);
      expect(recoveryGaps[0]).toBe(50);
    });

    it('when a trigger fires while the settings modal is open, dispatches nothing even though the same trigger toggles playback after the modal closes', async () => {
      await mountWithReadyTrack();
      const gear = target.querySelector<HTMLButtonElement>('#settings-btn')!;
      gear.focus();
      gear.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
        ).toBe(true);
      });

      emitActions(['PlayPause']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.setPlaying).not.toHaveBeenCalled();

      target
        .querySelector<HTMLButtonElement>(
          'dialog.settings-modal .modal-close-btn',
        )!
        .click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('dialog.settings-modal')?.hasAttribute('open'),
        ).toBe(false);
      });

      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when the user exits MIDI Map Mode, asks the backend to discard buffered chord input even though fresh triggers still dispatch after exit', async () => {
      await mountWithReadyTrack();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.clearPendingMidiNotes).toHaveBeenCalledTimes(1);
      });

      // Positive control: fresh post-exit input still dispatches.
      emitActions(['PlayPause']);
      await vi.waitFor(() => {
        expect(apiMocks.setPlaying).toHaveBeenCalledWith(true);
      });
    });

    it('when checkpoint triggers overlap in flight, keeps the later navigation’s result even when the earlier one resolves last', async () => {
      await mountWithReadyTrack();
      const firstNav = deferred<import('./lib/api').TransportSnapshot>();
      const secondNav = deferred<import('./lib/api').TransportSnapshot>();
      apiMocks.previousCheckpoint.mockImplementation(() => firstNav.promise);
      apiMocks.nextCheckpoint.mockImplementation(() => secondNav.promise);

      emitActions(['PrevCheckpoint']);
      emitActions(['NextCheckpoint']);
      await vi.waitFor(() => {
        expect(apiMocks.previousCheckpoint).toHaveBeenCalledTimes(1);
        expect(apiMocks.nextCheckpoint).toHaveBeenCalledTimes(1);
      });

      secondNav.resolve(
        makeTransportSnapshot({
          track_id: 't1',
          position_ms: 25_000,
          duration_ms: 120_000,
        }),
      );
      await vi.waitFor(() => {
        expect(timecodeText()).toBe('00:25.0');
      });

      firstNav.resolve(
        makeTransportSnapshot({
          track_id: 't1',
          position_ms: 5_000,
          duration_ms: 120_000,
        }),
      );
      await waitOutMidiHazardWindow();
      expect(timecodeText()).toBe('00:25.0');
    });
  });

  describe('active MIDI trigger feedback', () => {
    let emitMidiInput: (payload: import('./lib/api').MidiIngestResult) => void;

    function emitActions(actions: import('./lib/api').PracticeAction[]) {
      emitMidiInput({
        event: null,
        monitor_entry: null,
        triggered_actions: actions,
      });
    }

    function captureMidiInput() {
      apiMocks.listenMidiInput.mockImplementation(
        async (
          handler: (payload: import('./lib/api').MidiIngestResult) => void,
        ) => {
          emitMidiInput = handler;
          return () => {};
        },
      );
    }

    function stubConnectedMidiWithPlayPauseBinding() {
      const connected = {
        Connected: { port_name: 'Roland FP-60X (USB)' },
      } as const;
      apiMocks.getMidiStatus.mockResolvedValue({
        status: connected,
        preferred_port: 'Roland FP-60X (USB)',
        monitor_entries: [],
      });
      apiMocks.reconcileMidiPorts.mockResolvedValue(connected);
      apiMocks.listMidiBindings.mockResolvedValue([
        {
          id: 'g-1',
          song_id: null,
          action: 'PlayPause',
          trigger_spec: '{"ControlChange":{"controller":66,"threshold":64}}',
          disabled: false,
        },
      ]);
    }

    async function mountWithReadyTrackAndMidi(checkpointCount = 2) {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      apiMocks.listCheckpoints.mockResolvedValue(
        Array.from({ length: checkpointCount }, (_, i) =>
          makeCheckpoint(`c${i + 1}`, 't1', 15_000 * (i + 1)),
        ),
      );
      stubConnectedMidiWithPlayPauseBinding();
      captureMidiInput();
      mounted = mount(App, { target });
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(apiMocks.loadTrackAudio).toHaveBeenCalledWith(
          't1',
          expect.any(Number),
        );
        expect(playBtn.disabled).toBe(false);
      });
      // Bindings and connection status must be loaded before emitting so the
      // echo label and the status block are live.
      await vi.waitFor(() => {
        expect(apiMocks.listMidiBindings).toHaveBeenCalled();
        expect(apiMocks.syncMidiBindings).toHaveBeenCalled();
        expect(target.querySelector('.bottom-midi-status')).not.toBeNull();
      });
      flushSync();
    }

    function pulseOverlay(action: string): Element | null {
      return target.querySelector(
        `[data-midi-action="${action}"] .midi-dispatch-pulse`,
      );
    }

    function pressPreviewKey(key: string) {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      flushSync();
    }

    it('when a bound trigger fires in normal mode, pulses the invoked control and flashes the bottom MIDI status dot', async () => {
      await mountWithReadyTrackAndMidi();

      emitActions(['PlayPause']);
      flushSync();

      expect(pulseOverlay('PlayPause')).not.toBeNull();
      expect(pulseOverlay('PrevCheckpoint')).toBeNull();
      expect(pulseOverlay('RestartCheckpoint')).toBeNull();
      expect(pulseOverlay('NextCheckpoint')).toBeNull();
      expect(
        target.querySelector(
          '.bottom-midi-status .bottom-output-dot.is-dispatch-pulsing',
        ),
      ).not.toBeNull();
    });

    it('when a bound trigger fires in normal mode, echoes the trigger and action in the action bar without aria-live', async () => {
      await mountWithReadyTrackAndMidi();

      emitActions(['PlayPause']);
      flushSync();

      const echoEl = target.querySelector('.bottom-left .cursor-readout');
      expect(echoEl?.textContent?.trim()).toBe(
        'Sostenuto (CC66) → Play / Pause',
      );
      expect(echoEl?.hasAttribute('aria-live')).toBe(false);
      expect(
        target.querySelector('.bottom-left')?.hasAttribute('aria-live'),
      ).toBe(false);
      // The echo occupies the cursor readout's slot for the dwell window.
      expect(target.querySelector('#bottom-cursor-readout')).toBeNull();
    });

    it('when the same trigger retriggers within the pulse window, re-fires the pulse and restarts the echo dwell without earlier timers clearing them', async () => {
      await mountWithReadyTrackAndMidi();
      vi.useFakeTimers();
      try {
        emitActions(['PlayPause']);
        flushSync();
        const first = pulseOverlay('PlayPause');
        expect(first).not.toBeNull();
        const firstDot = target.querySelector(
          '.bottom-midi-status .bottom-output-dot',
        );
        expect(firstDot).not.toBeNull();

        vi.advanceTimersByTime(100);
        emitActions(['PlayPause']);
        flushSync();
        const second = pulseOverlay('PlayPause');
        expect(second).not.toBeNull();
        // The overlay is recreated so the animation restarts.
        expect(second).not.toBe(first);
        // The keyed status dot is recreated as well, so its flash re-fires.
        const secondDot = target.querySelector(
          '.bottom-midi-status .bottom-output-dot',
        );
        expect(secondDot).not.toBeNull();
        expect(secondDot).not.toBe(firstDot);

        // The first fire's pulse timer must not clear the retriggered pulse.
        vi.advanceTimersByTime(80);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();

        vi.advanceTimersByTime(100);
        flushSync();
        expect(pulseOverlay('PlayPause')).toBeNull();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        // The first fire's echo timer (at 1200ms total) must not clear the newer echo.
        vi.advanceTimersByTime(920);
        flushSync();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        vi.advanceTimersByTime(100);
        flushSync();
        expect(
          target.querySelector('#bottom-cursor-readout')?.textContent,
        ).toContain('Cursor');
      } finally {
        vi.useRealTimers();
      }
    });

    it('when the window is closed mid-feedback, clears the pending pulse and echo timers so nothing fires after teardown', async () => {
      vi.useFakeTimers();
      try {
        await mountWithReadyTrackAndMidi();
        // PrevCheckpoint pulses without starting playback, so no animation
        // frame loop joins the timer landscape under test.
        emitActions(['PrevCheckpoint']);
        flushSync();
        expect(pulseOverlay('PrevCheckpoint')).not.toBeNull();
        expect(vi.getTimerCount()).toBeGreaterThan(0);

        if (mounted) {
          unmount(mounted);
          mounted = null;
        }

        // Teardown disposes the feedback store and clears the poll timer.
        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(2000);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('when the pulse window elapses, clears the dock pulse and dot flash while keeping the echo until 1200ms', async () => {
      await mountWithReadyTrackAndMidi();
      vi.useFakeTimers();
      try {
        emitActions(['PlayPause']);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();
        expect(
          target.querySelector(
            '.bottom-midi-status .bottom-output-dot.is-dispatch-pulsing',
          ),
        ).not.toBeNull();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        vi.advanceTimersByTime(180);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(
          target.querySelector('.bottom-output-dot.is-dispatch-pulsing'),
        ).toBeNull();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');
        expect(target.querySelector('#bottom-cursor-readout')).toBeNull();

        vi.advanceTimersByTime(1019);
        flushSync();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        vi.advanceTimersByTime(1);
        flushSync();
        const readout = target.querySelector('#bottom-cursor-readout');
        expect(readout).not.toBeNull();
        expect(readout?.textContent).toContain('Cursor');
      } finally {
        vi.useRealTimers();
      }
    });

    it('when a trigger fires while MIDI Map Mode is active, shows no feedback even though the same trigger pulses after Map Mode closes', async () => {
      await mountWithReadyTrackAndMidi();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();
      });

      vi.useFakeTimers();
      try {
        emitActions([
          'PlayPause',
          'PrevCheckpoint',
          'RestartCheckpoint',
          'NextCheckpoint',
        ]);
        flushSync();
        // The gate is synchronous, so absence is asserted immediately and
        // again after the window so no late path can fire feedback either.
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(
          target.querySelector('.bottom-output-dot.is-dispatch-pulsing'),
        ).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(
          target.querySelector('.bottom-output-dot.is-dispatch-pulsing'),
        ).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }

      // Positive control: the same trigger pulses once Map Mode closes.
      target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
      flushSync();
      emitActions(['PlayPause']);
      flushSync();
      expect(pulseOverlay('PlayPause')).not.toBeNull();
    });

    it('when a trigger fires while the track is still loading, shows no feedback even though the same trigger pulses once the track is ready', async () => {
      const song = makeSong('s1', 'Alicia', 't1');
      const t1 = makeTrack('t1', 's1', 'Original Master');
      apiMocks.listSongs.mockResolvedValue([song]);
      apiMocks.listTracks.mockResolvedValue([t1]);
      const loadGate =
        deferred<
          Awaited<ReturnType<typeof import('./lib/api').loadTrackAudio>>
        >();
      stubLoadTrackAudio(() => loadGate.promise);
      stubConnectedMidiWithPlayPauseBinding();
      captureMidiInput();
      mounted = mount(App, { target });
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });

      vi.useFakeTimers();
      try {
        emitActions(['PlayPause']);
        flushSync();
        // The availability gate is synchronous, so absence is asserted
        // immediately and again after the window.
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        expect(apiMocks.setPlaying).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }

      loadGate.resolve({
        track_id: 't1',
        duration_ms: 120_000,
        waveform: {
          duration_ms: 120_000,
          sample_rate: 48_000,
          channels: 2,
          peaks: [0.5, 0.8],
          rms: [0.25, 0.4],
        },
        snapshot: makeTransportSnapshot({
          track_id: 't1',
          duration_ms: 120_000,
        }),
      });
      const playBtn =
        target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
      await vi.waitFor(() => {
        expect(playBtn.disabled).toBe(false);
      });

      // Positive control: the same trigger pulses once the track is ready.
      emitActions(['PlayPause']);
      flushSync();
      expect(pulseOverlay('PlayPause')).not.toBeNull();
    });

    it('when a checkpoint trigger fires with no checkpoints, shows no navigation feedback even though a Play/Pause trigger pulses', async () => {
      await mountWithReadyTrackAndMidi(0);
      vi.useFakeTimers();
      try {
        emitActions(['PrevCheckpoint']);
        flushSync();
        // The availability gate is synchronous, so absence is asserted
        // immediately and again after the window.
        expect(pulseOverlay('PrevCheckpoint')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(pulseOverlay('PrevCheckpoint')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );

        // Positive control: Play/Pause needs only a ready track.
        emitActions(['PlayPause']);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('when a trigger fires while a control has keyboard focus, keeps focus on that control through the pulse and its decay', async () => {
      await mountWithReadyTrackAndMidi();
      vi.useFakeTimers();
      try {
        const playBtn =
          target.querySelector<HTMLButtonElement>('#play-pause-btn')!;
        playBtn.focus();
        expect(document.activeElement).toBe(playBtn);

        emitActions(['PlayPause']);
        flushSync();
        expect(pulseOverlay('PlayPause')).not.toBeNull();
        expect(document.activeElement).toBe(playBtn);

        vi.advanceTimersByTime(180);
        flushSync();
        expect(document.activeElement).toBe(playBtn);

        // Focus elsewhere is not stolen either.
        const midiBtn =
          target.querySelector<HTMLButtonElement>('#midi-toggle-btn')!;
        midiBtn.focus();
        emitActions(['NextCheckpoint']);
        flushSync();
        expect(pulseOverlay('NextCheckpoint')).not.toBeNull();
        expect(document.activeElement).toBe(midiBtn);
      } finally {
        vi.useRealTimers();
      }
    });

    it('when a dispatch key is pressed in the workstation preview, fires the full feedback through the real dispatch path with zero backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=workstation');
      try {
        vi.useFakeTimers();
        mounted = mount(App, { target });
        flushSync();
        await tick();
        flushSync();

        expect(
          target.querySelector('.bottom-midi-status')?.textContent,
        ).toContain('Roland FP-60X (USB)');

        pressPreviewKey('1');
        expect(pulseOverlay('PlayPause')).not.toBeNull();
        expect(
          target.querySelector(
            '.bottom-midi-status .bottom-output-dot.is-dispatch-pulsing',
          ),
        ).not.toBeNull();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        // The whole path is backend-free in preview.
        expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();
        expect(apiMocks.listMidiBindings).not.toHaveBeenCalled();
        expect(apiMocks.loadTrackAudio).not.toHaveBeenCalled();
        expect(apiMocks.setPlaying).not.toHaveBeenCalled();

        vi.advanceTimersByTime(180);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(
          target
            .querySelector('.bottom-left .cursor-readout')
            ?.textContent?.trim(),
        ).toBe('Sostenuto (CC66) → Play / Pause');

        vi.advanceTimersByTime(1020);
        flushSync();
        expect(
          target.querySelector('#bottom-cursor-readout')?.textContent,
        ).toContain('Cursor');
      } finally {
        vi.useRealTimers();
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a dispatch key is pressed while Map Mode is open in the midi-map preview, shows no feedback even though the same key pulses after Map Mode closes', async () => {
      window.history.replaceState({}, '', '/?preview=midi-map');
      try {
        vi.useFakeTimers();
        mounted = mount(App, { target });
        flushSync();
        await tick();
        flushSync();
        expect(
          target.querySelector('[aria-label="MIDI Mappings Inspector"]'),
        ).not.toBeNull();

        pressPreviewKey('1');
        // The gate is synchronous, so absence is asserted immediately and
        // again after the window.
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        vi.advanceTimersByTime(500);
        flushSync();
        expect(target.querySelector('.midi-dispatch-pulse')).toBeNull();
        expect(target.querySelector('.bottom-left')?.textContent).not.toContain(
          '→',
        );
        expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();

        // Positive control: the same key pulses after Map Mode closes.
        target.querySelector<HTMLButtonElement>('.midi-map-done-btn')?.click();
        flushSync();
        pressPreviewKey('1');
        expect(pulseOverlay('PlayPause')).not.toBeNull();
      } finally {
        vi.useRealTimers();
        window.history.replaceState({}, '', '/');
      }
    });

    it('when a track is renamed in the workstation preview, updates the label in both the song list and stage header with zero backend calls', async () => {
      window.history.replaceState({}, '', '/?preview=workstation');
      try {
        mounted = mount(App, { target });
        flushSync();
        await tick();
        flushSync();

        const actionsBtn = target.querySelector<HTMLButtonElement>(
          '#songs-rail button[aria-label="Version actions for Piano Transcription"]',
        );
        expect(actionsBtn).not.toBeNull();
        actionsBtn!.click();
        await tick();
        flushSync();

        const renameItem = Array.from(
          target.querySelectorAll<HTMLButtonElement>(
            '#songs-rail button[role="menuitem"]',
          ),
        ).find((el) => el.textContent?.trim() === 'Rename');
        expect(renameItem).not.toBeUndefined();
        renameItem!.click();
        await tick();
        flushSync();

        const input = target.querySelector<HTMLInputElement>(
          '#songs-rail input[aria-label="Rename version"]',
        );
        expect(input).not.toBeNull();
        input!.value = 'Concert Take';
        input!.dispatchEvent(new Event('input', { bubbles: true }));
        input!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            bubbles: true,
            cancelable: true,
          }),
        );

        await vi.waitFor(() => {
          expect(target.querySelector('#songs-rail')?.textContent).toContain(
            'Concert Take',
          );
          expect(
            target.querySelector('header.stage-header')?.textContent,
          ).toContain('Concert Take');
        });
        expect(apiMocks.renameTrack).not.toHaveBeenCalled();
        expect(apiMocks.listTracks).not.toHaveBeenCalled();
        expect(apiMocks.listSongs).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState({}, '', '/');
      }
    });
  });

  describe('persisted settings and MIDI connection startup', () => {
    it('when a preferred MIDI port is saved, requests connecting it on startup', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.preferredPort': 'Nord Stage',
      });
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage']);
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('Nord Stage');
      });
    });

    it('when Map Mode opens, requests reconciling the port list again', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.preferredPort': 'Nord Stage',
      });
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage']);
      mounted = mount(App, { target });
      flushSync();

      // Let startup finish connecting before counting reconciles, so the
      // increase below can only come from opening Map Mode.
      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('Nord Stage');
      });
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalled();
      });
      const reconcilesAfterStartup =
        apiMocks.reconcileMidiPorts.mock.calls.length;

      // Opening Map Mode refreshes the port list, which must re-reconcile.
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts.mock.calls.length).toBeGreaterThan(
          reconcilesAfterStartup,
        );
      });
    });

    it('when the saved chord window is corrupt, falls back to the default window without showing an error', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.chordWindowMs': 'not-a-number',
      });
      mounted = mount(App, { target });
      flushSync();

      // The default-window request proves the startup settings path ran; the
      // absence assertion rides inside the same waitFor so it is only
      // evaluated once hydration has completed.
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(80);
        expect(target.querySelector('.error-strip')).toBeNull();
      });

      // Positive control: the same mounted app renders the error strip when a
      // real failure occurs, so the absence above is not vacuous.
      apiMocks.pickAudioFiles.mockResolvedValue(['/music/broken.mp3']);
      apiMocks.importTrackAsSong.mockRejectedValue({
        code: 'audio_decode',
        message: 'Unsupported corrupt audio stream',
      });
      await vi.waitFor(() => {
        expect(target.querySelector('.import-primary-btn')).not.toBeNull();
      });
      target.querySelector<HTMLButtonElement>('.import-primary-btn')?.click();
      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'Unsupported corrupt audio stream',
        );
      });
    });

    it('when saved default volumes exist, applies them to the mixer at startup', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'practice.defaultTrackVolume': '0.4',
        'practice.defaultCueVolume': '0.25',
      });
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 0.4, cue_volume: 0.25 }),
        );
      });
    });

    it('when a saved default volume is corrupt, applies the factory default to the mixer at startup', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'practice.defaultTrackVolume': 'not-a-number',
      });
      mounted = mount(App, { target });
      flushSync();

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 1, cue_volume: 0.8 }),
        );
      });
    });

    it('when loading the saved settings hangs past the startup wait, still starts listening on the default window', async () => {
      vi.useFakeTimers();
      const settingsRead = deferred<Record<string, string>>();
      apiMocks.listSettings.mockImplementation(() => settingsRead.promise);
      mounted = mount(App, { target });
      flushSync();

      // Advance well past the startup hydration bound
      // (SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS in
      // src/lib/midi-session-controller.svelte.ts): the listener
      // must start even though the settings read never resolves.
      await vi.advanceTimersByTimeAsync(15_000);
      expect(apiMocks.listenMidiInput).toHaveBeenCalled();
      expect(apiMocks.setMidiChordWindow).not.toHaveBeenCalled();

      // Positive control: with a read that completes, the same startup path
      // applies the saved window, so the absence above is not vacuous.
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }
      apiMocks.listSettings.mockResolvedValue({ 'midi.chordWindowMs': '300' });
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(300);
      });
    });

    it('when the window is closed while the saved chord window is still being applied, does not request connecting the saved port afterward', async () => {
      apiMocks.listSettings.mockResolvedValue({
        'midi.chordWindowMs': '150',
        'midi.preferredPort': 'Nord Stage',
      });

      // Positive control: while mounted, the same startup flow requests the
      // saved port as soon as the window apply resolves.
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('Nord Stage');
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Hazard: close the window while the apply is still in flight; the port
      // request must not fire after teardown.
      apiMocks.selectMidiPort.mockClear();
      apiMocks.setMidiChordWindow.mockClear();
      const applyGate = deferred<void>();
      apiMocks.setMidiChordWindow.mockImplementation(() => applyGate.promise);
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.setMidiChordWindow).toHaveBeenCalledWith(150);
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      applyGate.resolve();
      await waitOutMidiHazardWindow();
      expect(apiMocks.selectMidiPort).not.toHaveBeenCalled();
    });

    it('when the window is closed while the MIDI listener is still starting, requests no chord-expiry polls afterward', async () => {
      // Positive control: while mounted, a resolved listen starts the polls.
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.pollExpiredMidiActions).toHaveBeenCalled();
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Hazard: close the window while the listen start is still in flight;
      // the listen mock is cleared so the wait below needs this mount's call.
      apiMocks.pollExpiredMidiActions.mockClear();
      apiMocks.listenMidiInput.mockClear();
      const listenGate = deferred<() => void>();
      apiMocks.listenMidiInput.mockImplementation(() => listenGate.promise);
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.listenMidiInput).toHaveBeenCalled();
      });
      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      listenGate.resolve(() => {});
      await waitOutMidiHazardWindow();
      expect(apiMocks.pollExpiredMidiActions).not.toHaveBeenCalled();
    });

    it('when the MIDI input selection changes in Map Mode, requests saving the picked port and clearing the saved preference when Auto is picked', async () => {
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage']);
      mounted = mount(App, { target });
      flushSync();
      target.querySelector<HTMLButtonElement>('#midi-toggle-btn')?.click();
      flushSync();
      await vi.waitFor(() => {
        const select = target.querySelector<HTMLSelectElement>(
          'select[aria-label="MIDI input device"]',
        );
        expect(
          select !== null &&
            [...select.options].some((option) => option.value === 'Nord Stage'),
        ).toBe(true);
      });

      const select = target.querySelector<HTMLSelectElement>(
        'select[aria-label="MIDI input device"]',
      )!;
      select.value = 'Nord Stage';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => {
        expect(apiMocks.setSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
          'Nord Stage',
        );
      });

      select.value = '';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => {
        expect(apiMocks.deleteSetting).toHaveBeenCalledWith(
          'midi.preferredPort',
        );
      });
    });

    it('when the user adjusts live track volume before startup settings finish loading, keeps the live track volume while applying the saved cue volume', async () => {
      const settingsRead = deferred<Record<string, string>>();
      apiMocks.listSettings.mockReturnValue(settingsRead.promise);

      mounted = mount(App, { target });
      flushSync();

      // Adjust live track volume in the Transport Dock popover while startup settings are still loading.
      target.querySelector<HTMLButtonElement>('#volume-btn')!.click();
      await tick();
      const dockSlider = target.querySelector<HTMLInputElement>(
        '#track-volume-slider',
      )!;
      dockSlider.value = '0.25';
      dockSlider.dispatchEvent(new Event('input', { bubbles: true }));

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 0.25 }),
        );
      });
      apiMocks.setMixer.mockClear();

      settingsRead.resolve({
        'practice.defaultTrackVolume': '0.9',
        'practice.defaultCueVolume': '0.35',
      });

      await vi.waitFor(() => {
        expect(apiMocks.setMixer).toHaveBeenCalledWith(
          expect.objectContaining({ track_volume: 0.25, cue_volume: 0.35 }),
        );
      });
      expect(apiMocks.setMixer).not.toHaveBeenCalledWith(
        expect.objectContaining({ track_volume: 0.9 }),
      );
    });

    it('when the user changes the chord window before startup settings finish loading, keeps the chosen window while still connecting the saved preferred port', async () => {
      const settingsRead = deferred<Record<string, string>>();
      apiMocks.listSettings.mockReturnValue(settingsRead.promise);
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage']);

      mounted = mount(App, { target });
      flushSync();

      target.querySelector<HTMLButtonElement>('#settings-btn')!.click();
      flushSync();
      [...target.querySelectorAll<HTMLButtonElement>('.category-btn')]
        .find((button) => button.textContent?.trim() === 'MIDI controller')!
        .click();
      flushSync();

      target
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
      apiMocks.setMidiChordWindow.mockClear();

      settingsRead.resolve({
        'midi.chordWindowMs': '250',
        'midi.preferredPort': 'Nord Stage',
      });

      await vi.waitFor(() => {
        expect(apiMocks.selectMidiPort).toHaveBeenCalledWith('Nord Stage');
      });
      expect(apiMocks.setMidiChordWindow).not.toHaveBeenCalled();
      expect(
        target
          .querySelector<HTMLElement>(
            '[role="spinbutton"][aria-label="Chord window milliseconds"]',
          )
          ?.textContent?.trim(),
      ).toBe('90 ms');
    });
  });

  describe('background MIDI hot-plug polling', () => {
    async function mountAndSettleStartup() {
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });
      await vi.advanceTimersByTimeAsync(0);
    }

    it('when a MIDI controller is connected after startup, updates the port list without manual refresh while skipping port-list refreshes on idle ticks', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.listMidiPorts.mockClear();

      // Idle tick: connection stays Disconnected, so reconcile runs without
      // polling listMidiPorts.
      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();

      // Controller appears on the next tick: port list refreshes with both
      // the connected port and a second available port that only comes from
      // listMidiPorts.
      apiMocks.reconcileMidiPorts.mockResolvedValue({
        Connected: { port_name: 'Nord Stage' },
      });
      apiMocks.listMidiPorts.mockResolvedValue(['Nord Stage', 'KeyLab 61']);
      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(2);
      expect(apiMocks.listMidiPorts).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => {
        expect(target.textContent).toContain('Nord Stage');
      });

      target.querySelector<HTMLButtonElement>('#settings-btn')?.click();
      flushSync();
      [...target.querySelectorAll<HTMLButtonElement>('.category-btn')]
        .find((button) => button.textContent?.trim() === 'MIDI controller')!
        .click();
      flushSync();
      const optionLabels = [
        ...target.querySelectorAll<HTMLOptionElement>(
          '#settings-midi-port-select option',
        ),
      ].map((option) => option.value);
      expect(optionLabels).toContain('KeyLab 61');
    });

    it('when a previous hot-plug check is still in flight, does not start another check until it finishes', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pendingCheck = deferred<import('./lib/api').MidiConnectionState>();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockImplementation(
        () => pendingCheck.promise,
      );

      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      // Positive control: once the in-flight check settles, the next scheduled
      // check runs on the normal interval.
      pendingCheck.resolve('Disconnected');
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(2);
    });

    it('when background hot-plug checks keep failing, waits longer between retries without reopening a dismissed error banner and restores the normal interval after recovery', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pollTimes: number[] = [];
      let failChecks = true;
      apiMocks.reconcileMidiPorts.mockImplementation(async () => {
        pollTimes.push(Date.now());
        if (failChecks) {
          throw { code: 'internal', message: 'midi busy' };
        }
        return 'Disconnected';
      });

      // Poll 1 fails after the initial 2500ms interval -> backoff 5000, and
      // surfaces the error banner once.
      await vi.advanceTimersByTimeAsync(2500);
      await vi.waitFor(() => {
        expect(target.querySelector('.error-strip')?.textContent).toContain(
          'midi busy',
        );
      });
      target.querySelector<HTMLButtonElement>('.relink-dismiss-btn')?.click();
      flushSync();
      expect(target.querySelector('.error-strip')).toBeNull();

      // Poll 2 fails at +5000 -> backoff 10000; banner stays dismissed.
      await vi.advanceTimersByTimeAsync(5000);
      expect(target.querySelector('.error-strip')).toBeNull();
      // Poll 3 fails at +10000 -> backoff 20000; banner stays dismissed.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(target.querySelector('.error-strip')).toBeNull();
      // Poll 4 fails at +20000 -> backoff capped at 30000.
      await vi.advanceTimersByTimeAsync(20_000);
      expect(target.querySelector('.error-strip')).toBeNull();

      expect(pollTimes).toHaveLength(4);
      const gaps = pollTimes
        .slice(1)
        .map((time, index) => time - pollTimes[index]);
      expect(gaps).toEqual([5000, 10_000, 20_000]);

      // Positive control: poll 5 fires at the 30000ms cap, succeeds, and
      // restores the normal 2500ms interval.
      failChecks = false;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(pollTimes).toHaveLength(5);
      expect(pollTimes[4] - pollTimes[3]).toBe(30_000);
      await vi.advanceTimersByTimeAsync(2500);
      expect(pollTimes).toHaveLength(6);
      expect(pollTimes[5] - pollTimes[4]).toBe(2500);
    });

    it('when the window closes between hot-plug checks, stops polling for controllers', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();
      apiMocks.reconcileMidiPorts.mockClear();

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      await vi.advanceTimersByTimeAsync(10_000);
      expect(apiMocks.reconcileMidiPorts).not.toHaveBeenCalled();
    });

    it('when the window closes while a hot-plug check is in flight, refreshes no port list and schedules no further checks once it connects', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pendingCheck = deferred<import('./lib/api').MidiConnectionState>();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockImplementation(
        () => pendingCheck.promise,
      );

      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Resolving with a newly connected port after teardown must not refresh
      // the port list or schedule another poll.
      pendingCheck.resolve({ Connected: { port_name: 'Nord Stage' } });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
    });

    it('when the window closes while a hot-plug check is in flight, schedules no further checks once it settles', async () => {
      vi.useFakeTimers();
      await mountAndSettleStartup();

      const pendingCheck = deferred<import('./lib/api').MidiConnectionState>();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockImplementation(
        () => pendingCheck.promise,
      );

      await vi.advanceTimersByTimeAsync(2500);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      // Rejecting after teardown exercises the backoff reschedule path; no
      // follow-up check or port-list refresh may fire.
      pendingCheck.reject({ code: 'internal', message: 'midi busy' });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
    });
  });

  describe('MIDI topology change notifications', () => {
    it('when a MIDI topology change notification arrives, immediately refreshes ports, reconciles connection, and updates status without waiting for the background poll', async () => {
      vi.useFakeTimers();
      let emitTopologyChange!: () => void;
      apiMocks.onMidiTopologyChanged.mockImplementation(
        async (handler: () => void) => {
          emitTopologyChange = handler;
          return () => {};
        },
      );

      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.onMidiTopologyChanged).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });
      await vi.advanceTimersByTimeAsync(0);

      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();

      const connected = {
        Connected: { port_name: 'Roland FP-60X' },
      } as const;
      apiMocks.listMidiPorts.mockResolvedValue(['Roland FP-60X', 'KeyLab 61']);
      apiMocks.reconcileMidiPorts.mockResolvedValue(connected);
      apiMocks.getMidiStatus.mockResolvedValue({
        status: connected,
        preferred_port: 'Roland FP-60X',
        monitor_entries: [],
      });

      emitTopologyChange();

      await vi.waitFor(() => {
        expect(apiMocks.listMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
        expect(target.textContent).toContain('Roland FP-60X');
      });
    });

    it('when the window closes, unsubscribes from MIDI topology change notifications and triggers no refresh on late events', async () => {
      let emitTopologyChange!: () => void;
      const unlisten = vi.fn();
      apiMocks.onMidiTopologyChanged.mockImplementation(
        async (handler: () => void) => {
          emitTopologyChange = handler;
          return unlisten;
        },
      );

      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.onMidiTopologyChanged).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });

      // Positive control: topology notification refreshes while mounted.
      apiMocks.listMidiPorts.mockClear();
      emitTopologyChange();
      await vi.waitFor(() => {
        expect(apiMocks.listMidiPorts).toHaveBeenCalledTimes(1);
      });

      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      expect(unlisten).toHaveBeenCalledTimes(1);

      emitTopologyChange();
      await waitOutMidiHazardWindow();
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
      expect(apiMocks.reconcileMidiPorts).not.toHaveBeenCalled();
      expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();
    });

    it('when the window closes while the MIDI topology subscription is still pending, unsubscribes once it resolves and triggers no refresh', async () => {
      let emitTopologyChange!: () => void;
      const pendingListen = deferred<() => void>();
      const unlisten = vi.fn();
      apiMocks.onMidiTopologyChanged.mockImplementation(
        (handler: () => void) => {
          emitTopologyChange = handler;
          return pendingListen.promise;
        },
      );

      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.onMidiTopologyChanged).toHaveBeenCalledTimes(1);
      });

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();

      pendingListen.resolve(unlisten);
      await vi.waitFor(() => {
        expect(unlisten).toHaveBeenCalledTimes(1);
      });

      emitTopologyChange();
      await waitOutMidiHazardWindow();
      expect(apiMocks.listMidiPorts).not.toHaveBeenCalled();
      expect(apiMocks.reconcileMidiPorts).not.toHaveBeenCalled();
      expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();

      // Positive control: a mounted session whose subscription resolves does
      // refresh ports, reconcile, and update status when notified.
      let liveEmit!: () => void;
      apiMocks.onMidiTopologyChanged.mockImplementation(
        async (handler: () => void) => {
          liveEmit = handler;
          return () => {};
        },
      );
      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();

      liveEmit();
      await vi.waitFor(() => {
        expect(apiMocks.listMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });
    });

    it('when the window closes mid-refresh after a topology notification, skips the remaining reconcile and status calls', async () => {
      let emitTopologyChange!: () => void;
      apiMocks.onMidiTopologyChanged.mockImplementation(
        async (handler: () => void) => {
          emitTopologyChange = handler;
          return () => {};
        },
      );

      mounted = mount(App, { target });
      flushSync();
      await vi.waitFor(() => {
        expect(apiMocks.onMidiTopologyChanged).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });

      // Positive control: while mounted, a topology notification completes all
      // three refresh steps (ports -> reconcile -> status).
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();
      emitTopologyChange();
      await vi.waitFor(() => {
        expect(apiMocks.listMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.reconcileMidiPorts).toHaveBeenCalledTimes(1);
        expect(apiMocks.getMidiStatus).toHaveBeenCalledTimes(1);
      });

      // Gate listMidiPorts so unmount happens mid-chain before reconcile/status.
      const pendingPorts = deferred<string[]>();
      apiMocks.listMidiPorts.mockClear();
      apiMocks.reconcileMidiPorts.mockClear();
      apiMocks.getMidiStatus.mockClear();
      apiMocks.listMidiPorts.mockReturnValueOnce(pendingPorts.promise);

      emitTopologyChange();
      await vi.waitFor(() => {
        expect(apiMocks.listMidiPorts).toHaveBeenCalledTimes(1);
      });

      if (mounted) {
        unmount(mounted);
        mounted = null;
      }

      pendingPorts.resolve(['Roland FP-60X']);
      await waitOutMidiHazardWindow();
      expect(apiMocks.reconcileMidiPorts).not.toHaveBeenCalled();
      expect(apiMocks.getMidiStatus).not.toHaveBeenCalled();
    });
  });
});
