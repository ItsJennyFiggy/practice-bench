pub mod decoder;
pub mod metronome;
pub mod output;
pub mod session;
pub mod stretcher;
pub mod transport;
pub mod watcher;
pub mod waveform;

pub use decoder::{DecodedAudio, decode_audio_file, decode_waveform_overview, read_audio_title};
pub use metronome::{ClickSound, MixerSettings, mix_sample, synthesize_click};
pub use output::{
    AudioOutputDeviceInfo, AudioOutputHost, AudioStreamInfo, LiveAudioStream, OpenedAudioStream,
    PlaybackRenderer, list_output_devices, open_output_stream,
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
