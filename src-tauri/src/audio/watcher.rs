use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use super::waveform::AudioError;

/// Default debounce window for collapsing bursts of OS CoreAudio property notifications.
pub const DEFAULT_AUDIO_CHANGE_DEBOUNCE: Duration = Duration::from_millis(100);

/// Coalesced summary of OS audio hardware property changes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct AudioDeviceChange {
    pub default_output_changed: bool,
    pub devices_changed: bool,
}

impl AudioDeviceChange {
    pub const DEFAULT_OUTPUT: Self = Self {
        default_output_changed: true,
        devices_changed: false,
    };
    pub const DEVICES: Self = Self {
        default_output_changed: false,
        devices_changed: true,
    };

    pub fn merge(self, other: Self) -> Self {
        Self {
            default_output_changed: self.default_output_changed || other.default_output_changed,
            devices_changed: self.devices_changed || other.devices_changed,
        }
    }

    pub fn is_empty(self) -> bool {
        !self.default_output_changed && !self.devices_changed
    }
}

/// Deterministic policy action for OS default-output device switches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DefaultOutputAction {
    /// Re-open the output stream on the new OS default device.
    ReopenDefault,
    /// Leave the active stream untouched (pinned device or no active/invalidated stream).
    KeepCurrent,
}

/// Decides whether an OS default-output change should re-open the stream on the new default.
///
/// Only streams following System Default (`preferred_device.is_none()`) that are currently
/// open or were just invalidated by a hardware error re-open automatically; explicitly pinned
/// devices and idle closed hosts remain untouched.
pub fn decide_default_output_action(
    preferred_device: Option<&str>,
    has_active_stream: bool,
    stream_invalidated: bool,
) -> DefaultOutputAction {
    if preferred_device.is_none() && (has_active_stream || stream_invalidated) {
        DefaultOutputAction::ReopenDefault
    } else {
        DefaultOutputAction::KeepCurrent
    }
}

struct CoalescerState {
    pending: AudioDeviceChange,
    pending_since: Option<Instant>,
    shutdown: bool,
}

/// Non-blocking trigger handle that merges and schedules OS audio notifications on
/// `AudioChangeCoalescer`.
#[derive(Clone)]
pub struct AudioChangeSignal {
    shared: Arc<(Mutex<CoalescerState>, Condvar)>,
}

impl AudioChangeSignal {
    pub fn trigger(&self, change: AudioDeviceChange) {
        if change.is_empty() {
            return;
        }
        let mut state = self.shared.0.lock().unwrap_or_else(|e| e.into_inner());
        if state.shutdown {
            return;
        }
        state.pending = state.pending.merge(change);
        state.pending_since = Some(Instant::now());
        self.shared.1.notify_one();
    }
}

/// Platform-agnostic background worker that merges rapid bursts of audio device-change
/// notifications into a single debounced callback off the OS audio HAL thread.
pub struct AudioChangeCoalescer {
    shared: Arc<(Mutex<CoalescerState>, Condvar)>,
    worker: Option<thread::JoinHandle<()>>,
}

impl AudioChangeCoalescer {
    pub fn new(
        debounce: Duration,
        on_change: Arc<dyn Fn(AudioDeviceChange) + Send + Sync>,
    ) -> Result<Self, AudioError> {
        let shared = Arc::new((
            Mutex::new(CoalescerState {
                pending: AudioDeviceChange::default(),
                pending_since: None,
                shutdown: false,
            }),
            Condvar::new(),
        ));
        let worker_shared = Arc::clone(&shared);
        let worker = thread::Builder::new()
            .name("practice-bench-audio-watcher".to_string())
            .spawn(move || {
                loop {
                    let change = {
                        let mut state = worker_shared.0.lock().unwrap_or_else(|e| e.into_inner());
                        loop {
                            if state.shutdown {
                                return;
                            }
                            match state.pending_since {
                                None => {
                                    state = worker_shared
                                        .1
                                        .wait(state)
                                        .unwrap_or_else(|e| e.into_inner());
                                }
                                Some(last_signal) => {
                                    let elapsed = last_signal.elapsed();
                                    if elapsed >= debounce {
                                        let change = state.pending;
                                        state.pending = AudioDeviceChange::default();
                                        state.pending_since = None;
                                        break change;
                                    }
                                    let remaining = debounce.saturating_sub(elapsed);
                                    let (next_state, _) = worker_shared
                                        .1
                                        .wait_timeout(state, remaining)
                                        .unwrap_or_else(|e| e.into_inner());
                                    state = next_state;
                                }
                            }
                        }
                    };
                    if !change.is_empty() {
                        on_change(change);
                    }
                }
            })
            .map_err(|err| AudioError::Output(err.to_string()))?;

        Ok(Self {
            shared,
            worker: Some(worker),
        })
    }

    pub fn signal(&self, change: AudioDeviceChange) {
        self.signal_handle().trigger(change);
    }

    pub fn signal_handle(&self) -> AudioChangeSignal {
        AudioChangeSignal {
            shared: Arc::clone(&self.shared),
        }
    }
}

impl Drop for AudioChangeCoalescer {
    fn drop(&mut self) {
        {
            let mut state = self.shared.0.lock().unwrap_or_else(|e| e.into_inner());
            state.shutdown = true;
            self.shared.1.notify_all();
        }
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::c_void;
    use std::ptr::NonNull;
    use std::sync::atomic::{AtomicBool, Ordering};

    use objc2_core_audio::{
        AudioObjectAddPropertyListener, AudioObjectID, AudioObjectPropertyAddress,
        AudioObjectPropertySelector, AudioObjectRemovePropertyListener, kAudioHardwareNoError,
        kAudioHardwarePropertyDefaultOutputDevice, kAudioHardwarePropertyDevices,
        kAudioObjectPropertyElementMain, kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject,
    };

    use super::{AudioChangeSignal, AudioDeviceChange};
    use crate::audio::AudioError;

    struct ListenerContext {
        active: AtomicBool,
        signal: AudioChangeSignal,
    }

    fn system_property_address(
        selector: AudioObjectPropertySelector,
    ) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress {
            mSelector: selector,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain,
        }
    }

    pub(super) fn classify_property_selectors(
        selectors: impl IntoIterator<Item = AudioObjectPropertySelector>,
    ) -> AudioDeviceChange {
        let mut change = AudioDeviceChange::default();
        for selector in selectors {
            if selector == kAudioHardwarePropertyDefaultOutputDevice {
                change = change.merge(AudioDeviceChange::DEFAULT_OUTPUT);
            } else if selector == kAudioHardwarePropertyDevices {
                change = change.merge(AudioDeviceChange::DEVICES);
            }
        }
        change
    }

    unsafe extern "C-unwind" fn audio_property_listener(
        _in_object_id: AudioObjectID,
        in_number_addresses: u32,
        in_addresses: NonNull<AudioObjectPropertyAddress>,
        in_client_data: *mut c_void,
    ) -> i32 {
        if in_client_data.is_null() || in_number_addresses == 0 {
            return kAudioHardwareNoError;
        }
        // SAFETY: `in_client_data` points to a leaked `ListenerContext` that remains valid for
        // the lifetime of the process so late CoreAudio HAL callbacks can never dereference
        // freed memory even if they race `AudioObjectRemovePropertyListener`.
        let ctx = unsafe { &*(in_client_data as *const ListenerContext) };
        if !ctx.active.load(Ordering::Acquire) {
            return kAudioHardwareNoError;
        }
        // SAFETY: CoreAudio guarantees `in_addresses` points to `in_number_addresses` valid
        // `AudioObjectPropertyAddress` values for the duration of the callback.
        let addresses = unsafe {
            std::slice::from_raw_parts(in_addresses.as_ptr(), in_number_addresses as usize)
        };
        let change = classify_property_selectors(addresses.iter().map(|addr| addr.mSelector));
        if !change.is_empty() {
            ctx.signal.trigger(change);
        }
        kAudioHardwareNoError
    }

    pub(super) struct MacCoreAudioRegistration {
        ctx: &'static ListenerContext,
        registered_default_output: bool,
        registered_devices: bool,
    }

    impl MacCoreAudioRegistration {
        fn add_listener(
            selector: AudioObjectPropertySelector,
            ctx: &'static ListenerContext,
        ) -> Result<(), AudioError> {
            let addr = system_property_address(selector);
            // SAFETY: `addr` is a valid stack address and `ctx` has `'static` lifetime.
            let status = unsafe {
                AudioObjectAddPropertyListener(
                    kAudioObjectSystemObject as AudioObjectID,
                    NonNull::from(&addr),
                    Some(audio_property_listener),
                    (ctx as *const ListenerContext).cast_mut().cast(),
                )
            };
            if status != kAudioHardwareNoError {
                return Err(AudioError::Output(format!(
                    "CoreAudio property listener registration failed with OSStatus {status}"
                )));
            }
            Ok(())
        }

        fn remove_listener(selector: AudioObjectPropertySelector, ctx: &'static ListenerContext) {
            let addr = system_property_address(selector);
            // SAFETY: Matches the exact address, callback, and `ctx` used at registration.
            let _ = unsafe {
                AudioObjectRemovePropertyListener(
                    kAudioObjectSystemObject as AudioObjectID,
                    NonNull::from(&addr),
                    Some(audio_property_listener),
                    (ctx as *const ListenerContext).cast_mut().cast(),
                )
            };
        }

        pub(super) fn register(signal: AudioChangeSignal) -> Result<Self, AudioError> {
            // Intentionally leak the tiny `ListenerContext` allocation: CoreAudio's
            // `AudioObjectRemovePropertyListener` does not strictly guarantee that already-
            // dispatched HAL callbacks on background threads have drained before returning.
            // Keeping the context `'static` while deactivating it atomically in `Drop` prevents
            // use-after-free without risking deadlocks against HAL threads.
            let ctx: &'static ListenerContext = Box::leak(Box::new(ListenerContext {
                active: AtomicBool::new(true),
                signal,
            }));
            let mut reg = Self {
                ctx,
                registered_default_output: false,
                registered_devices: false,
            };
            Self::add_listener(kAudioHardwarePropertyDefaultOutputDevice, ctx)?;
            reg.registered_default_output = true;
            Self::add_listener(kAudioHardwarePropertyDevices, ctx)?;
            reg.registered_devices = true;
            Ok(reg)
        }
    }

    impl Drop for MacCoreAudioRegistration {
        fn drop(&mut self) {
            self.ctx.active.store(false, Ordering::Release);
            if self.registered_devices {
                Self::remove_listener(kAudioHardwarePropertyDevices, self.ctx);
            }
            if self.registered_default_output {
                Self::remove_listener(kAudioHardwarePropertyDefaultOutputDevice, self.ctx);
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use objc2_core_audio::{
            kAudioHardwarePropertyDefaultOutputDevice, kAudioHardwarePropertyDevices,
            kAudioHardwarePropertyProcessIsAudible,
        };

        use super::classify_property_selectors;
        use crate::audio::watcher::AudioDeviceChange;

        #[test]
        fn classifies_coreaudio_property_selectors() {
            assert_eq!(
                classify_property_selectors([kAudioHardwarePropertyDefaultOutputDevice]),
                AudioDeviceChange::DEFAULT_OUTPUT
            );
            assert_eq!(
                classify_property_selectors([kAudioHardwarePropertyDevices]),
                AudioDeviceChange::DEVICES
            );
            assert_eq!(
                classify_property_selectors([
                    kAudioHardwarePropertyDevices,
                    kAudioHardwarePropertyDefaultOutputDevice,
                ]),
                AudioDeviceChange {
                    default_output_changed: true,
                    devices_changed: true,
                }
            );
            assert_eq!(
                classify_property_selectors([kAudioHardwarePropertyProcessIsAudible]),
                AudioDeviceChange::default()
            );
        }
    }
}

/// Persistent OS audio hardware listener kept alive for the lifetime of the application.
///
/// On macOS, registers CoreAudio property listeners on `kAudioObjectSystemObject` for default
/// output and device-list changes, coalescing callbacks on a dedicated worker thread so CPAL is
/// never invoked on the CoreAudio HAL thread, and unregisters cleanly on `Drop`.
/// On other platforms, returns an inert handle.
pub struct AudioDeviceWatcher {
    // Drop OS registration before tearing down the coalescer worker.
    #[cfg(target_os = "macos")]
    _registration: Option<macos::MacCoreAudioRegistration>,
    _coalescer: Option<AudioChangeCoalescer>,
}

impl AudioDeviceWatcher {
    #[cfg(target_os = "macos")]
    pub fn start(
        on_change: Arc<dyn Fn(AudioDeviceChange) + Send + Sync>,
    ) -> Result<Self, AudioError> {
        let coalescer = AudioChangeCoalescer::new(DEFAULT_AUDIO_CHANGE_DEBOUNCE, on_change)?;
        let registration = macos::MacCoreAudioRegistration::register(coalescer.signal_handle())?;
        Ok(Self {
            _registration: Some(registration),
            _coalescer: Some(coalescer),
        })
    }

    #[cfg(not(target_os = "macos"))]
    pub fn start(
        _on_change: Arc<dyn Fn(AudioDeviceChange) + Send + Sync>,
    ) -> Result<Self, AudioError> {
        Ok(Self { _coalescer: None })
    }
}
