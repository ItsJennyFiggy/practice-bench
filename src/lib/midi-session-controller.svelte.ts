import { untrack } from 'svelte';
import {
  onMidiTopologyChanged,
  type PracticeAction,
  type Track,
  type UnlistenFn,
} from './api';
import {
  createDispatchFeedbackStore,
  formatDispatchEcho,
} from './dispatch-feedback.svelte';
import { handleMapModeKeydown } from './keyboard-shortcuts';
import { createMidiCaptureSession } from './midi-capture';
import type { MidiLearnTarget, MidiMapScope } from './midi-learn';
import type { PreviewSession } from './preview-session.svelte';
import type { AudioSettingsStore } from './stores/audio-settings.svelte';
import type {
  EffectiveMidiBinding,
  MidiBindingsStore,
} from './stores/midi-bindings.svelte';
import type { MidiStore } from './stores/midi.svelte';
import type { SettingsStore } from './stores/settings.svelte';

// Chord-expiry polling cadence while the MIDI listener is live: under the
// 80ms chord window so a pending note flushes within one extra tick of its
// window elapsing, without busy-looping IPC.
const MIDI_EXPIRY_POLL_INTERVAL_MS = 50;
// Ceiling for the chord-expiry poll backoff: a persistently failing poll
// doubles its cadence up to this cap instead of spamming IPC, and a
// successful poll restores the fast tick.
const MIDI_EXPIRY_POLL_BACKOFF_CAP_MS = 5000;
// Background MIDI hot-plug polling cadence: reconciles ports periodically
// so controllers plugged in or unplugged after startup update without a
// manual refresh, with exponential backoff up to the cap on failures.
const MIDI_HOTPLUG_POLL_INTERVAL_MS = 2500;
const MIDI_HOTPLUG_POLL_BACKOFF_CAP_MS = 30000;
// Upper bound for the startup settings read before the MIDI listener starts
// anyway: a hung `list_settings` IPC must not keep the listener from
// starting (the pre-settings behavior listened immediately). Within the
// bound, the listener still starts only after the persisted chord window
// and preferred port are applied.
const SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS = 5000;

export interface MidiSessionControllerOptions {
  midi: MidiStore;
  midiBindings: MidiBindingsStore;
  settings: SettingsStore;
  audioSettings: AudioSettingsStore;
  preview: PreviewSession | null;
  getActiveSongId: () => string | null;
  getActiveTrack: () => Track | null;
  isTrackReady: () => boolean;
  hasCheckpoints: () => boolean;
  hasLoopBounds: () => boolean;
  isDispatchBlocked: () => boolean;
  onTogglePlayPause: () => Promise<void>;
  onTransportNav: (kind: 'prev' | 'restart' | 'next') => Promise<void>;
  onToggleLoop: () => Promise<void>;
  clearAllErrors: () => void;
}

/**
 * Reactive Svelte 5 controller coordinating bounded startup settings hydration,
 * live MIDI listening, chord-expiry and hot-plug polling with exponential
 * backoff, MIDI Map Mode learn capture, active trigger feedback, and
 * normal-mode action dispatch.
 */
export class MidiSessionController {
  readonly #midi: MidiStore;
  readonly #midiBindings: MidiBindingsStore;
  readonly #settings: SettingsStore;
  readonly #audioSettings: AudioSettingsStore;
  readonly #preview: PreviewSession | null;
  readonly #getActiveSongId: () => string | null;
  readonly #getActiveTrack: () => Track | null;
  readonly #isTrackReady: () => boolean;
  readonly #hasCheckpoints: () => boolean;
  readonly #hasLoopBounds: () => boolean;
  readonly #isDispatchBlocked: () => boolean;
  readonly #onTogglePlayPause: () => Promise<void>;
  readonly #onTransportNav: (
    kind: 'prev' | 'restart' | 'next',
  ) => Promise<void>;
  readonly #onToggleLoop: () => Promise<void>;
  readonly #clearAllErrors: () => void;

  readonly dispatchFeedback = createDispatchFeedbackStore();
  readonly #midiCapture: ReturnType<typeof createMidiCaptureSession>;

  #disposed = false;
  #lastSyncedMidiSongId: string | null | undefined = undefined;
  #captureArmedTarget: unknown = undefined;
  #expiryPollTimer: ReturnType<typeof setTimeout> | null = null;
  #hotplugPollTimer: ReturnType<typeof setTimeout> | null = null;
  #hydrationStartupTimer: ReturnType<typeof setTimeout> | null = null;
  #expiryPollInFlight = false;
  #expiryPollBackoffMs = MIDI_EXPIRY_POLL_INTERVAL_MS;
  #hotplugPollBackoffMs = MIDI_HOTPLUG_POLL_INTERVAL_MS;
  #topologyUnlisten: UnlistenFn | null = null;
  #topologyListenToken = 0;
  #stopEffects: (() => void) | null = null;

  midiMapScope = $state<MidiMapScope>('global');

  midiMapOpen = $derived.by((): boolean =>
    this.#preview
      ? this.#preview.midiMapOpen
      : this.#midiBindings.mapModeActive,
  );

  effectiveBindings = $derived.by(
    (): readonly EffectiveMidiBinding[] =>
      this.#preview?.midiEffectiveBindings ??
      this.#midiBindings.effectiveBindings,
  );

  armedTarget = $derived.by((): MidiLearnTarget | null =>
    this.#preview
      ? this.#preview.midiArmedTarget
      : this.#midiBindings.armedTarget,
  );

  // Bottom-bar MIDI status: Map Mode reads the fixture map's connection,
  // other previews read the fixture's own connection state, and production
  // reads the midi store — so the normal-mode status block and its dispatch
  // flash stay truthful in every mode without a backend.
  connectedPort = $derived.by((): string | null =>
    this.#preview ? this.#preview.midiConnectedPort : this.#midi.connectedPort,
  );

  // Action-bar echo text for the active dispatch feedback (DESIGN.md — Active MIDI Trigger):
  // the bottom bar's left slot momentarily shows the trigger instead of the
  // cursor readout, then reverts when the echo dwell expires.
  dispatchEchoText = $derived.by((): string | null =>
    this.dispatchFeedback.echo === null
      ? null
      : formatDispatchEcho(
          this.dispatchFeedback.echo.action,
          this.dispatchFeedback.echo.triggerLabel,
        ),
  );

  boundActions = $derived.by((): PracticeAction[] =>
    this.effectiveBindings
      .filter((binding) => binding.trigger !== null)
      .map((binding) => binding.action),
  );

  bindingsSynced = $derived.by(
    (): boolean =>
      !this.#midiBindings.loading &&
      this.#midiBindings.activeSongId === (this.#getActiveSongId() ?? null),
  );

  bindingsStatus = $derived.by(
    (): 'ready' | 'loading' | 'error' =>
      this.#preview?.midiBindingsStatus ??
      (this.bindingsSynced
        ? 'ready'
        : !this.#midiBindings.loading && this.#midiBindings.error !== null
          ? 'error'
          : 'loading'),
  );

  constructor(options: MidiSessionControllerOptions) {
    this.#midi = options.midi;
    this.#midiBindings = options.midiBindings;
    this.#settings = options.settings;
    this.#audioSettings = options.audioSettings;
    this.#preview = options.preview;
    this.#getActiveSongId = options.getActiveSongId;
    this.#getActiveTrack = options.getActiveTrack;
    this.#isTrackReady = options.isTrackReady;
    this.#hasCheckpoints = options.hasCheckpoints;
    this.#hasLoopBounds = options.hasLoopBounds;
    this.#isDispatchBlocked = options.isDispatchBlocked;
    this.#onTogglePlayPause = options.onTogglePlayPause;
    this.#onTransportNav = options.onTransportNav;
    this.#onToggleLoop = options.onToggleLoop;
    this.#clearAllErrors = options.clearAllErrors;
    this.midiMapScope = options.preview?.midiMap?.scope ?? 'global';
    this.#midiCapture = createMidiCaptureSession({
      chordWindowMs: () => this.#midi.chordWindowMs,
      onCommit: (trigger) => {
        void this.#midiBindings.captureTrigger(trigger).catch(() => {});
      },
    });
  }

  startEffects(): () => void {
    if (this.#stopEffects) {
      return () => this.dispose();
    }
    this.#disposed = false;
    this.#stopEffects = $effect.root(() => {
      $effect(() => {
        if (this.#preview) {
          return;
        }
        const songId = this.#getActiveSongId();
        if (songId === null && untrack(() => this.midiMapScope) !== 'global') {
          this.midiMapScope = 'global';
        }
        if (songId === this.#lastSyncedMidiSongId) {
          return;
        }
        this.#lastSyncedMidiSongId = songId;
        untrack(() => {
          void this.#midiBindings.loadForSong(songId).catch(() => {});
        });
      });

      $effect(() => {
        const armedTarget = this.#midiBindings.armedTarget;
        untrack(() => {
          if (armedTarget !== this.#captureArmedTarget) {
            this.#captureArmedTarget = armedTarget;
            this.#midiCapture.reset();
          }
          this.#midiCapture.setArmed(armedTarget !== null);
        });
      });
    });
    return () => this.dispose();
  }

  // Chord-expiry polling runs on its own cadence, independent of playback
  // state, and reschedules itself after each poll settles: a persistent
  // failure doubles the cadence up to MIDI_EXPIRY_POLL_BACKOFF_CAP_MS
  // instead of spamming IPC at 20Hz, and a successful poll restores the
  // fast tick. At most one poll is ever in flight so a flushed pending note
  // cannot double-dispatch; teardown clears the pending timer, and the
  // dispatch gate drops any result that resolves late.
  #scheduleExpiryPoll(): void {
    this.#expiryPollTimer = setTimeout(() => {
      void this.#pollExpiredActions();
    }, this.#expiryPollBackoffMs);
  }

  async #pollExpiredActions(): Promise<void> {
    if (this.#expiryPollInFlight) {
      return;
    }
    this.#expiryPollInFlight = true;
    try {
      await this.#midi.pollExpiredActions(this.dispatchMidiActions);
      this.#expiryPollBackoffMs = MIDI_EXPIRY_POLL_INTERVAL_MS;
    } catch {
      // Poll failures surface through the store's error state (deduplicated
      // there so one persistent failure raises one banner); back off the
      // cadence so the retry cannot spam IPC.
      this.#expiryPollBackoffMs = Math.min(
        this.#expiryPollBackoffMs * 2,
        MIDI_EXPIRY_POLL_BACKOFF_CAP_MS,
      );
    } finally {
      this.#expiryPollInFlight = false;
      if (!this.#disposed) {
        this.#scheduleExpiryPoll();
      }
    }
  }

  // Continuous hot-plug polling reconciles MIDI ports on a slower cadence
  // than chord expiry. When the connected port changes, it refreshes the
  // available port list so Settings and Map Mode dropdowns stay current
  // without polling listMidiPorts on every idle tick.
  #scheduleHotplugPoll(): void {
    this.#hotplugPollTimer = setTimeout(() => {
      void this.#pollMidiHotplug();
    }, this.#hotplugPollBackoffMs);
  }

  async #pollMidiHotplug(): Promise<void> {
    if (this.#disposed) {
      return;
    }
    try {
      const { changed } = await this.#midi.reconcilePortsBackground();
      this.#hotplugPollBackoffMs = MIDI_HOTPLUG_POLL_INTERVAL_MS;
      if (!this.#disposed && changed) {
        await this.#midi.refreshPorts().catch(() => {});
      }
    } catch {
      this.#hotplugPollBackoffMs = Math.min(
        this.#hotplugPollBackoffMs * 2,
        MIDI_HOTPLUG_POLL_BACKOFF_CAP_MS,
      );
    } finally {
      if (!this.#disposed) {
        this.#scheduleHotplugPoll();
      }
    }
  }

  #startTopologyListening(): void {
    const token = ++this.#topologyListenToken;
    const previous = this.#topologyUnlisten;
    this.#topologyUnlisten = null;
    previous?.();

    void onMidiTopologyChanged(() => {
      if (this.#disposed || token !== this.#topologyListenToken) {
        return;
      }
      void this.refreshMidiConnection();
    })
      .then((unlisten) => {
        if (this.#disposed || token !== this.#topologyListenToken) {
          unlisten();
          return;
        }
        this.#topologyUnlisten = unlisten;
      })
      .catch(() => {});
  }

  /**
   * Starts bounded persisted-settings hydration followed by MIDI listening,
   * initial connection reconciliation, chord-expiry polling, and background
   * hot-plug polling. No-op in preview mode.
   */
  startSession(): void {
    if (this.#preview) {
      return;
    }
    this.#disposed = false;
    this.#expiryPollBackoffMs = MIDI_EXPIRY_POLL_INTERVAL_MS;
    this.#hotplugPollBackoffMs = MIDI_HOTPLUG_POLL_INTERVAL_MS;

    // Startup ordering: persisted settings hydrate before the MIDI listener
    // starts, so the capture and dispatch paths never run on defaults when a
    // saved value exists and the read completes within the startup bound
    // (SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS). The hydrated chord window
    // applies to the runtime and the hydrated default volumes apply over the
    // factory mixer. Hydration is best-effort — missing or corrupt values
    // fall back to defaults silently, and a rejected runtime update leaves
    // the default in place without surfacing an error. The wait is bounded so
    // a hung settings read cannot keep the listener from starting: when the
    // bound elapses first, the listener starts on defaults and the persisted
    // values apply on the next launch — applying them late could override an
    // interactive choice made while the read was hung.
    void (async () => {
      const hydration = this.#settings.hydrate();
      const applied = await Promise.race([
        hydration,
        new Promise<null>((resolve) => {
          this.#hydrationStartupTimer = setTimeout(
            () => resolve(null),
            SETTINGS_HYDRATION_STARTUP_TIMEOUT_MS,
          );
        }),
      ]);
      if (this.#hydrationStartupTimer !== null) {
        clearTimeout(this.#hydrationStartupTimer);
        this.#hydrationStartupTimer = null;
      }
      if (this.#disposed) {
        return;
      }
      if (applied !== null) {
        const {
          chordWindowMs,
          defaultTrackVolume,
          defaultCueVolume,
          preferredPort,
        } = this.#settings;
        if (applied.chordWindowMs) {
          await this.#midi.applyHydratedChordWindow(chordWindowMs);
          if (this.#disposed) {
            return;
          }
        }
        if (applied.defaultTrackVolume || applied.defaultCueVolume) {
          // Persisted practice defaults apply over the factory mixer at
          // startup, best-effort like the chord window above, without
          // overwriting an active track's persisted volume override.
          await this.#audioSettings.applyHydratedDefaultVolumes(
            defaultTrackVolume,
            defaultCueVolume,
            {
              applyTrack: () =>
                applied.defaultTrackVolume &&
                (this.#getActiveTrack()?.volume_override ?? null) === null,
              applyCue: applied.defaultCueVolume,
            },
          );
          if (this.#disposed) {
            return;
          }
        }
        if (applied.preferredPort && preferredPort !== null) {
          // Pushing the saved preference through port selection sets the
          // runtime preference and immediately reconciles (connecting when the
          // port is present); a failure here must not abort startup.
          await this.#midi.applyHydratedPreferredPort(preferredPort);
        }
      } else {
        this.#settings.clearLoading();
      }
      if (this.#disposed) {
        return;
      }
      const listening = this.#midi.startListening({
        onInput: (result) => this.#midiCapture.handleEvent(result.event),
        onActions: this.dispatchMidiActions,
      });
      this.#startTopologyListening();
      void Promise.allSettled([this.refreshMidiConnection(), listening]).then(
        () => {
          if (this.#disposed) {
            return;
          }
          this.#scheduleHotplugPoll();
        },
      );
      void listening
        .then(() => {
          if (this.#disposed || !this.#midi.listening) {
            return;
          }
          this.#scheduleExpiryPoll();
        })
        .catch(() => {});
    })();
  }

  dispose(): void {
    this.#disposed = true;
    this.dispatchFeedback.dispose();
    if (this.#expiryPollTimer !== null) {
      clearTimeout(this.#expiryPollTimer);
      this.#expiryPollTimer = null;
    }
    if (this.#hotplugPollTimer !== null) {
      clearTimeout(this.#hotplugPollTimer);
      this.#hotplugPollTimer = null;
    }
    if (this.#hydrationStartupTimer !== null) {
      clearTimeout(this.#hydrationStartupTimer);
      this.#hydrationStartupTimer = null;
    }
    this.#topologyListenToken += 1;
    const topologyUnlisten = this.#topologyUnlisten;
    this.#topologyUnlisten = null;
    topologyUnlisten?.();
    if (!this.#preview) {
      this.#midi.stopListening();
    }
    this.#midiCapture.dispose();
    if (this.#stopEffects) {
      this.#stopEffects();
      this.#stopEffects = null;
    }
  }

  /**
   * Hot-plug policy: every port-list refresh re-reconciles the runtime
   * connection against the preferred port — the preferred port auto-reconnects
   * when it appears, and the connection is marked disconnected when the active
   * port vanishes (Rust `PortReconcileAction` semantics). Store errors surface
   * through the midi store's own error state; each step continues regardless.
   */
  refreshMidiConnection = async (): Promise<void> => {
    await this.#midi.refreshPorts().catch(() => {});
    if (this.#disposed) {
      return;
    }
    await this.#midi.reconcilePorts().catch(() => {});
    if (this.#disposed) {
      return;
    }
    await this.#midi.refreshStatus().catch(() => {});
  };

  exitMidiMapMode = (restoreFocus = false): void => {
    if (this.#preview) {
      this.#preview.exitMidiMapMode(restoreFocus);
      return;
    }
    this.#midiBindings.exitMapMode();
    // Map Mode input must never dispatch after exit: drop any chord-member
    // notes the runtime buffered while the map was open.
    void this.#midi.clearPendingNotes().catch(() => {});
    if (restoreFocus) {
      document.getElementById('midi-toggle-btn')?.focus();
    }
  };

  toggleMidiMapMode = (): void => {
    if (this.#preview) {
      this.#preview.toggleMidiMapMode();
      return;
    }
    if (this.#midiBindings.mapModeActive) {
      this.exitMidiMapMode(true);
      return;
    }
    this.#midiBindings.enterMapMode();
    void this.refreshMidiConnection();
  };

  /** Enters Map Mode from the empty-state Configure MIDI button (never toggles it closed). */
  handleConfigureMidi = (): void => {
    if (this.midiMapOpen) {
      return;
    }
    this.toggleMidiMapMode();
  };

  /**
   * Arms an action for an explicit scope, mirroring the fixture state in
   * previews and delegating to the store otherwise so the store's own
   * validation (e.g. song-scope arming with no song selected) still surfaces.
   */
  armMidiActionInScope = (
    action: PracticeAction,
    scope: MidiMapScope,
  ): void => {
    if (this.#preview) {
      this.#preview.armMidiAction(action, scope);
      return;
    }
    if (scope === 'song') {
      this.#midiBindings.armSongAction(action);
    } else {
      this.#midiBindings.armGlobalAction(action);
    }
  };

  /**
   * Dock click-to-arm rule: the dock arms at the drawer's current scope
   * setting (midiMapScope), so the armed row always matches the visible
   * scope tab — Global Defaults arms globally, This Song arms for the song —
   * and the stored scope governs even while the drawer is closed. No hidden
   * arms: the dock ring, bottom banner, and drawer row always agree.
   */
  handleDockArmMidiAction = (action: PracticeAction): void => {
    this.armMidiActionInScope(action, this.midiMapScope);
  };

  handleCancelMidiArm = (): void => {
    if (this.#preview) {
      this.#preview.cancelMidiArm();
      return;
    }
    this.#midiBindings.cancelArm();
  };

  /**
   * Cancels any armed MIDI target and abandons pending capture input the
   * moment the song selection changes or Settings opens, so no binding
   * commits across either transition. Preview fixtures clear their own armed
   * target and return before any store call; production disarms the store and
   * the capture session synchronously (the device listener keeps running for
   * the live monitor).
   */
  cancelArmedCapture = (): void => {
    if (this.#preview) {
      this.#preview.cancelMidiArm();
      return;
    }
    this.#midiBindings.cancelArm();
    this.#midiCapture.reset();
    this.#midiCapture.setArmed(false);
  };

  /**
   * Map Mode drawer handlers. Like their settings-modal siblings, preview
   * sessions mutate fixture state and return before any store call, so a
   * preview URL opened inside a live Tauri dev shell invokes zero real IPC
   * or persisted mutations; production delegates to the stores.
   */
  handleClearGlobalBinding = async (action: PracticeAction): Promise<void> => {
    if (this.#preview) {
      this.#preview.clearGlobalBinding(action);
      return;
    }
    this.#clearAllErrors();
    await this.#midiBindings.removeGlobalBinding(action);
  };

  handleDisableForSong = async (action: PracticeAction): Promise<void> => {
    const songId = this.#getActiveSongId();
    if (!songId) {
      return;
    }
    if (this.#preview) {
      this.#preview.disableForSong(action);
      return;
    }
    this.#clearAllErrors();
    await this.#midiBindings.saveSongOverride({
      songId,
      action,
      disabled: true,
    });
  };

  handleResetSongOverride = async (action: PracticeAction): Promise<void> => {
    const songId = this.#getActiveSongId();
    if (!songId) {
      return;
    }
    if (this.#preview) {
      this.#preview.resetSongOverride(action);
      return;
    }
    this.#clearAllErrors();
    await this.#midiBindings.resetSongOverride(songId, action);
  };

  handleMapSelectPort = async (portName: string | null): Promise<void> => {
    if (this.#preview) {
      this.#preview.selectMapPort(portName);
      return;
    }
    this.#clearAllErrors();
    await this.#midi.selectPort(portName);
    // Persist the preference only after the runtime accepts the selection;
    // a failed persist surfaces via the settings store error state and
    // leaves the active connection untouched.
    await this.#settings.setPreferredPort(portName);
  };

  /**
   * Map Mode keys shared by the production and preview keydown handlers:
   * Escape cancels the armed target (through the same preview-aware handler
   * the rest of the Map Mode UI uses) or exits Map Mode, and Cmd/Ctrl+M
   * toggles Map Mode. Callers apply the editable-target guard clauses first.
   * Returns true when the event was consumed.
   */
  handleMapModeKeys = (event: KeyboardEvent): boolean => {
    return handleMapModeKeydown(event, {
      isMidiMapOpen: () => this.midiMapOpen,
      hasArmedTarget: () => this.armedTarget !== null,
      onCancelArm: this.handleCancelMidiArm,
      onExitMapMode: this.exitMidiMapMode,
      onToggleMapMode: this.toggleMidiMapMode,
    });
  };

  /**
   * Mirror of the transport handlers' own availability guards
   * (play/pause requires a ready track; checkpoint navigation also
   * requires checkpoints to exist). Dispatch feedback fires only when the
   * routed action will actually be handled, so guarded or unavailable
   * triggers — no active track, disabled controls — never pulse.
   */
  isMidiActionAvailable(action: PracticeAction): boolean {
    switch (action) {
      case 'PlayPause':
        return this.#isTrackReady();
      case 'PrevCheckpoint':
      case 'RestartCheckpoint':
      case 'NextCheckpoint':
        return this.#isTrackReady() && this.#hasCheckpoints();
      case 'LoopToggle':
        return this.#isTrackReady() && this.#hasLoopBounds();
      default:
        return false;
    }
  }

  /**
   * Fires the Active MIDI Trigger feedback (DESIGN.md — Active MIDI Trigger)
   * for a dispatched action.
   */
  fireDispatchFeedback(action: PracticeAction): void {
    const binding = this.effectiveBindings.find((b) => b.action === action);
    this.dispatchFeedback.fire(action, binding?.label ?? null);
  }

  // Normal-mode dispatch: the five actions with existing transport
  // semantics route to the shared playback callbacks (which own the
  // track-ready and offline guards); the rest stay wire-format-pinned. Gated
  // at callback time so Map Mode capture owns the input (midiMapOpen is the
  // preview-aware derived, identical to the store flag in production), any
  // open modal — the settings dialog or a confirmation dialog — keeps
  // transport actions inert (matching the keyboard shortcut gate in
  // installGlobalKeyboardShortcuts in src/lib/keyboard-shortcuts.ts), and
  // nothing dispatches after teardown. The device listener itself keeps
  // running while a modal is open, so the live monitor still appends raw
  // input; opening Settings separately cancels any armed learn capture
  // synchronously (cancelArmedCapture), so no binding commits while that
  // modal is open. Available routed actions also fire the Active MIDI
  // Trigger feedback (DESIGN.md — Active MIDI Trigger).
  dispatchMidiActions = (actions: readonly PracticeAction[]): void => {
    if (this.#disposed || this.midiMapOpen || this.#isDispatchBlocked()) {
      return;
    }
    for (const action of actions) {
      if (this.isMidiActionAvailable(action)) {
        this.fireDispatchFeedback(action);
      }
      switch (action) {
        case 'PlayPause':
          void this.#onTogglePlayPause().catch(() => {});
          break;
        case 'PrevCheckpoint':
          void this.#onTransportNav('prev').catch(() => {});
          break;
        case 'RestartCheckpoint':
          void this.#onTransportNav('restart').catch(() => {});
          break;
        case 'NextCheckpoint':
          void this.#onTransportNav('next').catch(() => {});
          break;
        case 'LoopToggle':
          void this.#onToggleLoop().catch(() => {});
          break;
        case 'PreviousTrack':
        case 'NextTrack':
        case 'MetronomeToggle':
          // Wire-format-pinned: semantics do not exist yet, intentionally
          // not dispatched.
          break;
        default: {
          // Fail-closed exhaustiveness check: a future PracticeAction
          // variant not handled above fails compilation here rather than
          // being silently dropped at runtime.
          const exhaustive: never = action;
          void exhaustive;
        }
      }
    }
  };
}

export function createMidiSessionController(
  options: MidiSessionControllerOptions,
): MidiSessionController {
  return new MidiSessionController(options);
}
