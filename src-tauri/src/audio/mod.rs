pub mod decoder;
pub mod loop_ramp;
pub mod metronome;
pub mod output;
pub mod session;
pub mod stretcher;
pub mod transport;
pub mod watcher;
pub mod waveform;

pub use decoder::{DecodedAudio, decode_audio_file, decode_waveform_overview, read_audio_title};
pub use loop_ramp::{
    DEFAULT_LOOP_COUNT_IN_BEATS, DEFAULT_LOOP_COUNT_IN_BPM, DEFAULT_LOOP_GAP_MS,
    DEFAULT_RAMP_START_RATIO, DEFAULT_RAMP_STEP_RATIO, DEFAULT_RAMP_TARGET_RATIO,
    DEFAULT_REPEATS_PER_STEP, LoopBounds, LoopRepeatMode, LoopSettings, LoopStateSnapshot,
    MAX_LOOP_COUNT_IN_BEATS, MAX_LOOP_GAP_MS, MAX_RAMP_STEP_RATIO, MAX_REPEATS_PER_STEP,
    MIN_LOOP_COUNT_IN_BEATS, MIN_LOOP_GAP_MS, MIN_LOOP_SPAN_MS, MIN_RAMP_STEP_RATIO,
    MIN_REPEATS_PER_STEP, RampBoundaryAction, RampCompletionMode, SpeedRampConfig,
    SpeedRampSnapshot, SpeedRampState, auto_snap_loop_bounds, resolve_loop_bpm,
};
pub use metronome::{ClickSound, MixerSettings, mix_sample, synthesize_click};
pub use output::{
    AudioOutputDeviceInfo, AudioOutputHost, AudioStreamInfo, LiveAudioStream, OpenedAudioStream,
    PlaybackRenderer, is_fatal_stream_error, list_output_devices, open_output_stream,
};
pub use session::{LoadedTrackAudio, PlaybackSession, TransportSnapshot};
pub use stretcher::{
    AudioStretcher, DEFAULT_FINE_TUNE_CENTS, DEFAULT_PITCH_SEMITONES, DEFAULT_TEMPO_RATIO,
    MAX_AUDIO_CHANNELS, MAX_FINE_TUNE_CENTS, MAX_PITCH_SEMITONES, MAX_TEMPO_RATIO,
    MIN_FINE_TUNE_CENTS, MIN_PITCH_SEMITONES, MIN_TEMPO_RATIO, PlaybackDspParams,
};
pub use transport::{
    CheckpointMarker, ScheduledClick, TransportController, compute_jump_count_in,
    compute_playback_cues, resolve_checkpoint_bpm,
};
pub use watcher::{
    AudioChangeCoalescer, AudioChangeSignal, AudioDeviceChange, AudioDeviceWatcher,
    DEFAULT_AUDIO_CHANGE_DEBOUNCE, DefaultOutputAction, decide_default_output_action,
};
pub use waveform::{AudioError, WaveformOverview, compute_waveform_overview};
