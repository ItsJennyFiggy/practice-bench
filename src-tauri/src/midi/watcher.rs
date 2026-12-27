use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use super::bridge::MidiBridgeError;

/// Default debounce window for collapsing bursts of OS MIDI topology notifications.
pub const DEFAULT_TOPOLOGY_DEBOUNCE: Duration = Duration::from_millis(100);

struct CoalescerState {
    pending_since: Option<Instant>,
    shutdown: bool,
}

/// Non-blocking trigger handle that schedules a debounced callback on `TopologyCoalescer`.
#[derive(Clone)]
pub struct TopologySignal {
    shared: Arc<(Mutex<CoalescerState>, Condvar)>,
}

impl TopologySignal {
    /// Records a topology notification without blocking on device probing or callback work.
    pub fn trigger(&self) {
        let mut state = self.shared.0.lock().unwrap_or_else(|e| e.into_inner());
        if state.shutdown {
            return;
        }
        state.pending_since = Some(Instant::now());
        self.shared.1.notify_one();
    }
}

/// Platform-agnostic background worker that collapses rapid bursts of device-change
/// notifications into a single callback after `debounce` of quiet time.
pub struct TopologyCoalescer {
    shared: Arc<(Mutex<CoalescerState>, Condvar)>,
    worker: Option<thread::JoinHandle<()>>,
}

impl TopologyCoalescer {
    pub fn new(
        debounce: Duration,
        on_change: Arc<dyn Fn() + Send + Sync>,
    ) -> Result<Self, MidiBridgeError> {
        let shared = Arc::new((
            Mutex::new(CoalescerState {
                pending_since: None,
                shutdown: false,
            }),
            Condvar::new(),
        ));
        let worker_shared = Arc::clone(&shared);
        let worker = thread::Builder::new()
            .name("practice-bench-midi-watcher".to_string())
            .spawn(move || {
                loop {
                    {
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
                                        state.pending_since = None;
                                        break;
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
                    }
                    on_change();
                }
            })
            .map_err(|err| MidiBridgeError::Init(err.to_string()))?;

        Ok(Self {
            shared,
            worker: Some(worker),
        })
    }

    pub fn signal(&self) {
        self.signal_handle().trigger();
    }

    pub fn signal_handle(&self) -> TopologySignal {
        TopologySignal {
            shared: Arc::clone(&self.shared),
        }
    }
}

impl Drop for TopologyCoalescer {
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

/// Persistent OS MIDI topology listener kept alive for the lifetime of the application.
///
/// On macOS, registers a `coremidi::Client` notification callback on the current run loop
/// and forwards topology changes (`ObjectAdded`, `ObjectRemoved`, `SetupChanged`) to a
/// debounced background worker so no locking or port enumeration runs on the OS callback thread.
/// On other platforms, returns an inert handle while frontend polling remains active.
pub struct MidiDeviceWatcher {
    _coalescer: Option<TopologyCoalescer>,
    #[cfg(target_os = "macos")]
    _client: Option<coremidi::Client>,
}

#[cfg(target_os = "macos")]
fn is_topology_notification(notification: &coremidi::Notification) -> bool {
    matches!(
        notification,
        coremidi::Notification::ObjectAdded(_)
            | coremidi::Notification::ObjectRemoved(_)
            | coremidi::Notification::SetupChanged
    )
}

impl MidiDeviceWatcher {
    #[cfg(target_os = "macos")]
    pub fn start(on_change: Arc<dyn Fn() + Send + Sync>) -> Result<Self, MidiBridgeError> {
        let coalescer = TopologyCoalescer::new(DEFAULT_TOPOLOGY_DEBOUNCE, on_change)?;
        let signal = coalescer.signal_handle();
        let client = coremidi::Client::new_with_notifications(
            "practice-bench-midi-watcher",
            move |notification: &coremidi::Notification| {
                if is_topology_notification(notification) {
                    signal.trigger();
                }
            },
        )
        .map_err(|status| {
            MidiBridgeError::Init(format!(
                "CoreMIDI topology listener failed with OSStatus {status}"
            ))
        })?;

        Ok(Self {
            _coalescer: Some(coalescer),
            _client: Some(client),
        })
    }

    #[cfg(not(target_os = "macos"))]
    pub fn start(_on_change: Arc<dyn Fn() + Send + Sync>) -> Result<Self, MidiBridgeError> {
        Ok(Self { _coalescer: None })
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::is_topology_notification;
    use coremidi::Notification;

    #[test]
    fn filters_coremidi_notifications_to_topology_changes() {
        assert!(is_topology_notification(&Notification::SetupChanged));
        assert!(!is_topology_notification(
            &Notification::ThruConnectionsChanged
        ));
        assert!(!is_topology_notification(
            &Notification::SerialPortOwnerChanged
        ));
    }
}
