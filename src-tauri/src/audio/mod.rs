pub mod decoder;
pub mod metronome;
pub mod output;
pub mod session;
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
pub use transport::{
    CheckpointMarker, ScheduledClick, TransportController, compute_jump_count_in,
    compute_playback_cues, resolve_checkpoint_bpm,
};
pub use watcher::{
    AudioChangeCoalescer, AudioChangeSignal, AudioDeviceChange, AudioDeviceWatcher,
    DEFAULT_AUDIO_CHANGE_DEBOUNCE, DefaultOutputAction, decide_default_output_action,
};
pub use waveform::{AudioError, WaveformOverview, compute_waveform_overview};
