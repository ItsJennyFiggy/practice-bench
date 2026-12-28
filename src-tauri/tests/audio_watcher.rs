use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;
use std::time::{Duration, Instant};

use practice_bench_lib::audio::{
    AudioChangeCoalescer, AudioDeviceChange, AudioError, AudioOutputHost, AudioStreamInfo,
    DecodedAudio, DefaultOutputAction, OpenedAudioStream, PlaybackRenderer,
    decide_default_output_action, is_fatal_stream_error,
};
use practice_bench_lib::commands::AppState;
use practice_bench_lib::commands::audio::handle_audio_device_change_with;

struct DropFlag(Arc<AtomicBool>);

impl Drop for DropFlag {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Release);
    }
}

fn playing_renderer() -> Arc<Mutex<PlaybackRenderer>> {
    let mut renderer = PlaybackRenderer::new(48_000, 2).expect("renderer");
    renderer.load_track(DecodedAudio {
        sample_rate: 48_000,
        channels: 2,
        duration_ms: 1_000,
        samples: vec![0.25; 96_000],
    });
    renderer.set_playing(true);
    Arc::new(Mutex::new(renderer))
}

#[test]
fn ensure_open_reopens_retained_preferred_device_after_close_or_failed_switch() {
    let opened_targets = Arc::new(Mutex::new(Vec::<Option<String>>::new()));
    let opened_targets_cb = Arc::clone(&opened_targets);

    let host = AudioOutputHost::with_stream_opener(move |device_name, _renderer, _on_error| {
        opened_targets_cb
            .lock()
            .expect("lock")
            .push(device_name.map(str::to_string));
        if device_name == Some("Broken") {
            return Err(AudioError::Output("device busy".to_string()));
        }
        Ok(OpenedAudioStream::new(
            AudioStreamInfo {
                device_name: device_name.unwrap_or("Built-in Speakers").to_string(),
                sample_rate: 48_000,
                channels: 2,
            },
            (),
        ))
    })
    .expect("spawn audio host");

    let renderer = playing_renderer();
    let pinned = host
        .open(Some("Scarlett 2i2".to_string()), Arc::clone(&renderer))
        .expect("open pinned");
    assert_eq!(pinned.device_name, "Scarlett 2i2");

    // A failed switch must not overwrite the previously retained preferred device.
    assert!(
        host.open(Some("Broken".to_string()), Arc::clone(&renderer))
            .is_err()
    );

    // ensure_open re-opens the retained preferred device rather than falling back to None.
    let reopened = host
        .ensure_open(Arc::clone(&renderer))
        .expect("ensure_open");
    assert_eq!(reopened.device_name, "Scarlett 2i2");
    assert_eq!(
        host.active_stream_info(),
        Some(AudioStreamInfo {
            device_name: "Scarlett 2i2".to_string(),
            sample_rate: 48_000,
            channels: 2,
        })
    );

    // Closing and calling ensure_open again still respects the pinned device.
    host.close();
    assert_eq!(host.active_stream_info(), None);
    let reopened_again = host
        .ensure_open(Arc::clone(&renderer))
        .expect("ensure_open after close");
    assert_eq!(reopened_again.device_name, "Scarlett 2i2");

    assert_eq!(
        *opened_targets.lock().expect("lock"),
        vec![
            Some("Scarlett 2i2".to_string()),
            Some("Broken".to_string()),
            Some("Scarlett 2i2".to_string()),
            Some("Scarlett 2i2".to_string()),
        ]
    );
}

#[test]
fn default_output_change_reopens_system_default_with_fade_and_resumes_playback() {
    let default_name = Arc::new(Mutex::new("Built-in Speakers".to_string()));
    let default_name_cb = Arc::clone(&default_name);
    let first_dropped = Arc::new(AtomicBool::new(false));
    let first_dropped_cb = Arc::clone(&first_dropped);
    let open_count = Arc::new(AtomicUsize::new(0));
    let open_count_cb = Arc::clone(&open_count);

    let host = AudioOutputHost::with_stream_opener(move |device_name, renderer, _on_error| {
        assert_eq!(device_name, None);
        let n = open_count_cb.fetch_add(1, Ordering::AcqRel);
        if n == 1 {
            // Confirm fade-out paused playback before opening the replacement stream.
            assert!(!renderer.lock().expect("lock").is_playing());
            assert!(first_dropped_cb.load(Ordering::Acquire));
        }
        let name = default_name_cb.lock().expect("lock").clone();
        let guard: Box<dyn std::any::Any> = if n == 0 {
            Box::new(DropFlag(Arc::clone(&first_dropped_cb)))
        } else {
            Box::new(())
        };
        Ok(OpenedAudioStream::new(
            AudioStreamInfo {
                device_name: name,
                sample_rate: if n == 0 { 48_000 } else { 44_100 },
                channels: 2,
            },
            guard,
        ))
    })
    .expect("spawn audio host");

    let renderer = playing_renderer();
    let initial = host
        .open(None, Arc::clone(&renderer))
        .expect("open default");
    assert_eq!(initial.device_name, "Built-in Speakers");
    assert!(renderer.lock().expect("lock").is_playing());

    *default_name.lock().expect("lock") = "AirPods Pro".to_string();
    let switched = host
        .handle_default_output_changed(Arc::clone(&renderer))
        .expect("handle default change");

    assert_eq!(
        switched,
        Some(AudioStreamInfo {
            device_name: "AirPods Pro".to_string(),
            sample_rate: 44_100,
            channels: 2,
        })
    );
    assert!(first_dropped.load(Ordering::Acquire));
    assert!(renderer.lock().expect("lock").is_playing());
}

#[test]
fn default_output_change_leaves_pinned_device_and_idle_host_untouched() {
    let opens = Arc::new(AtomicUsize::new(0));
    let opens_cb = Arc::clone(&opens);

    let host = AudioOutputHost::with_stream_opener(move |device_name, _renderer, _on_error| {
        opens_cb.fetch_add(1, Ordering::AcqRel);
        Ok(OpenedAudioStream::new(
            AudioStreamInfo {
                device_name: device_name.unwrap_or("Built-in Speakers").to_string(),
                sample_rate: 48_000,
                channels: 2,
            },
            (),
        ))
    })
    .expect("spawn audio host");

    let renderer = playing_renderer();

    // Idle host with no open stream stays closed on default-output change.
    assert_eq!(
        host.handle_default_output_changed(Arc::clone(&renderer))
            .expect("idle default change"),
        None
    );
    assert_eq!(opens.load(Ordering::Acquire), 0);

    // Pinned device stays open and untouched on default-output change.
    let pinned = host
        .open(Some("Scarlett 2i2".to_string()), Arc::clone(&renderer))
        .expect("open pinned");
    assert_eq!(opens.load(Ordering::Acquire), 1);

    let after = host
        .handle_default_output_changed(Arc::clone(&renderer))
        .expect("pinned default change");
    assert_eq!(after, Some(pinned));
    assert_eq!(opens.load(Ordering::Acquire), 1);
}

#[test]
fn stream_error_callback_invalidates_active_stream_ignores_stale_errors_and_recovers_on_default_change()
 {
    let error_callbacks = Arc::new(Mutex::new(Vec::<Arc<dyn Fn() + Send + Sync>>::new()));
    let error_callbacks_cb = Arc::clone(&error_callbacks);
    let drop_flags = Arc::new(Mutex::new(Vec::<Arc<AtomicBool>>::new()));
    let drop_flags_cb = Arc::clone(&drop_flags);
    let open_count = Arc::new(AtomicUsize::new(0));
    let open_count_cb = Arc::clone(&open_count);

    let host = AudioOutputHost::with_stream_opener(move |_device_name, _renderer, on_error| {
        let idx = open_count_cb.fetch_add(1, Ordering::AcqRel);
        error_callbacks_cb.lock().expect("lock").push(on_error);
        let dropped = Arc::new(AtomicBool::new(false));
        drop_flags_cb
            .lock()
            .expect("lock")
            .push(Arc::clone(&dropped));
        Ok(OpenedAudioStream::new(
            AudioStreamInfo {
                device_name: format!("Default #{idx}"),
                sample_rate: 48_000,
                channels: 2,
            },
            DropFlag(dropped),
        ))
    })
    .expect("spawn audio host");

    let (notify_tx, notify_rx) = mpsc::channel();
    host.set_on_output_changed(Arc::new(move |info| {
        let _ = notify_tx.send(info);
    }));

    let renderer = playing_renderer();
    host.open(None, Arc::clone(&renderer)).expect("open #0");
    host.open(None, Arc::clone(&renderer)).expect("open #1");

    // Stale error callback from stream #0 must NOT invalidate stream #1.
    let stale_err = Arc::clone(&error_callbacks.lock().expect("lock")[0]);
    stale_err();
    assert_eq!(
        host.active_stream_info().map(|info| info.device_name),
        Some("Default #1".to_string())
    );
    assert!(notify_rx.try_recv().is_err());

    // Live error callback from stream #1 invalidates the dead stream on the first call,
    // notifies listeners once, and ignores duplicate error callbacks for the same stream.
    let live_err = Arc::clone(&error_callbacks.lock().expect("lock")[1]);
    live_err();
    assert_eq!(
        notify_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("first stream error should notify immediately"),
        None
    );
    live_err();
    assert!(notify_rx.recv_timeout(Duration::from_millis(50)).is_err());
    assert!(drop_flags.lock().expect("lock")[1].load(Ordering::Acquire));
    assert_eq!(host.active_stream_info(), None);

    // Following a default-output change after stream invalidation re-opens on the new OS default.
    let recovered = host
        .handle_default_output_changed(Arc::clone(&renderer))
        .expect("recover default");
    assert_eq!(
        recovered.map(|info| info.device_name),
        Some("Default #2".to_string())
    );

    // Invalidating stream #2 and then calling ensure_open (e.g., user presses Play)
    // re-opens the stream and notifies listeners with the recovered AudioStreamInfo.
    let second_err = Arc::clone(&error_callbacks.lock().expect("lock")[2]);
    second_err();
    assert_eq!(
        notify_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("second stream error should notify"),
        None
    );
    let reopened = host
        .ensure_open(Arc::clone(&renderer))
        .expect("ensure_open recovery");
    assert_eq!(reopened.device_name, "Default #3");
    assert_eq!(
        notify_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("ensure_open after error should notify recovered stream info"),
        Some(reopened)
    );

    // Dropping the host shuts down its worker and drops the active stream cleanly.
    drop(host);
    assert!(drop_flags.lock().expect("lock")[3].load(Ordering::Acquire));
}

#[test]
fn decide_default_output_action_reopens_only_when_following_system_default_with_active_or_invalidated_stream()
 {
    assert_eq!(
        decide_default_output_action(None, true, false),
        DefaultOutputAction::ReopenDefault
    );
    assert_eq!(
        decide_default_output_action(None, false, true),
        DefaultOutputAction::ReopenDefault
    );
    assert_eq!(
        decide_default_output_action(None, false, false),
        DefaultOutputAction::KeepCurrent
    );
    assert_eq!(
        decide_default_output_action(Some("Scarlett 2i2"), true, false),
        DefaultOutputAction::KeepCurrent
    );
    assert_eq!(
        decide_default_output_action(Some("Scarlett 2i2"), false, true),
        DefaultOutputAction::KeepCurrent
    );
}

#[test]
fn audio_change_coalescer_merges_burst_and_drop_cancels_pending_work() {
    let (tx, rx) = mpsc::channel();
    let coalescer = AudioChangeCoalescer::new(
        Duration::from_millis(40),
        Arc::new(move |change| {
            let _ = tx.send(change);
        }),
    )
    .expect("start audio coalescer");

    // Empty signals must never schedule a callback.
    coalescer.signal(AudioDeviceChange::default());
    assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());

    coalescer.signal(AudioDeviceChange::DEVICES);
    thread::sleep(Duration::from_millis(5));
    coalescer.signal(AudioDeviceChange::DEFAULT_OUTPUT);

    assert_eq!(
        rx.recv_timeout(Duration::from_secs(2))
            .expect("merged burst should fire"),
        AudioDeviceChange {
            default_output_changed: true,
            devices_changed: true,
        }
    );
    assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());

    // Dropping with a pending signal cancels it cleanly without waiting or firing.
    let calls = Arc::new(AtomicUsize::new(0));
    let calls_cb = Arc::clone(&calls);
    let drop_coalescer = AudioChangeCoalescer::new(
        Duration::from_millis(300),
        Arc::new(move |_| {
            calls_cb.fetch_add(1, Ordering::AcqRel);
        }),
    )
    .expect("start drop coalescer");
    let signal = drop_coalescer.signal_handle();

    signal.trigger(AudioDeviceChange::DEFAULT_OUTPUT);
    let started = Instant::now();
    drop(drop_coalescer);

    assert!(started.elapsed() < Duration::from_millis(150));
    thread::sleep(Duration::from_millis(380));
    assert_eq!(calls.load(Ordering::Acquire), 0);

    signal.trigger(AudioDeviceChange::DEVICES);
    thread::sleep(Duration::from_millis(120));
    assert_eq!(calls.load(Ordering::Acquire), 0);
}

#[test]
fn handle_audio_device_change_reopens_only_on_default_output_change_and_not_devices_only() {
    let default_name = Arc::new(Mutex::new("Built-in Speakers".to_string()));
    let default_name_cb = Arc::clone(&default_name);
    let opened_targets = Arc::new(Mutex::new(Vec::<Option<String>>::new()));
    let opened_targets_cb = Arc::clone(&opened_targets);

    let host = AudioOutputHost::with_stream_opener(move |device_name, _renderer, _on_error| {
        opened_targets_cb
            .lock()
            .expect("lock")
            .push(device_name.map(str::to_string));
        Ok(OpenedAudioStream::new(
            AudioStreamInfo {
                device_name: default_name_cb.lock().expect("lock").clone(),
                sample_rate: 48_000,
                channels: 2,
            },
            (),
        ))
    })
    .expect("spawn audio host");

    let state = AppState::in_memory_with_audio_host(host).expect("in-memory state");
    let renderer = state
        .with_audio_session(|session| Ok(session.renderer()))
        .expect("renderer");
    state
        .audio_host()
        .open(None, renderer)
        .expect("open initial default");
    assert_eq!(opened_targets.lock().expect("lock").len(), 1);

    // Device-list-only changes must not reopen the active stream; they emit current info.
    *default_name.lock().expect("lock") = "AirPods Pro".to_string();
    let devices_only_payload = Mutex::new(None);
    handle_audio_device_change_with(&state, AudioDeviceChange::DEVICES, |info| {
        *devices_only_payload.lock().expect("lock") = Some(info);
    });
    assert_eq!(opened_targets.lock().expect("lock").len(), 1);
    assert_eq!(
        *devices_only_payload.lock().expect("lock"),
        Some(Some(AudioStreamInfo {
            device_name: "Built-in Speakers".to_string(),
            sample_rate: 48_000,
            channels: 2,
        }))
    );

    // Default-output changes reopen the stream on None and emit the new default info.
    let default_change_payload = Mutex::new(None);
    handle_audio_device_change_with(&state, AudioDeviceChange::DEFAULT_OUTPUT, |info| {
        *default_change_payload.lock().expect("lock") = Some(info);
    });
    assert_eq!(*opened_targets.lock().expect("lock"), vec![None, None]);
    assert_eq!(
        *default_change_payload.lock().expect("lock"),
        Some(Some(AudioStreamInfo {
            device_name: "AirPods Pro".to_string(),
            sample_rate: 48_000,
            channels: 2,
        }))
    );
}

#[test]
fn stream_error_classification_treats_transient_and_advisory_errors_as_non_fatal() {
    use cpal::ErrorKind;

    for non_fatal in [
        ErrorKind::Xrun,
        ErrorKind::DeviceChanged,
        ErrorKind::RealtimeDenied,
    ] {
        assert!(
            !is_fatal_stream_error(non_fatal),
            "{non_fatal:?} must not tear down an active audio stream"
        );
    }

    for fatal in [
        ErrorKind::DeviceNotAvailable,
        ErrorKind::StreamInvalidated,
        ErrorKind::HostUnavailable,
        ErrorKind::DeviceBusy,
        ErrorKind::PermissionDenied,
        ErrorKind::ResourceExhausted,
        ErrorKind::UnsupportedConfig,
        ErrorKind::UnsupportedOperation,
        ErrorKind::InvalidInput,
        ErrorKind::BackendError,
        ErrorKind::Other,
    ] {
        assert!(
            is_fatal_stream_error(fatal),
            "{fatal:?} must invalidate the broken audio stream"
        );
    }
}
