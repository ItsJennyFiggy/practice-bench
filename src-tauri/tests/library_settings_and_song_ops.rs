use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

use practice_bench_lib::audio::{
    LoopRepeatMode, LoopSettings, RampCompletionMode, SpeedRampConfig,
};
use practice_bench_lib::library::{LibraryError, LibraryStore};
use rusqlite::params;
use tempfile::TempDir;

struct TestEnv {
    dir: TempDir,
    store: LibraryStore,
}

impl TestEnv {
    fn new() -> Self {
        Self {
            dir: TempDir::new().expect("tempdir"),
            store: LibraryStore::open_in_memory().expect("in-memory store"),
        }
    }

    fn audio(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.dir.path().join(name);
        fs::write(&path, bytes).expect("fixture audio should write cleanly");
        path
    }
}

#[test]
fn set_track_default_bpm_updates_and_clears_track_bpm() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");

    let updated = env
        .store
        .set_track_default_bpm(&track.id, Some(118.5))
        .expect("set bpm");
    assert_eq!(updated.default_bpm, Some(118.5));
    assert!(updated.updated_at > song.updated_at);
    assert_eq!(
        env.store.get_song(&song.id).expect("song").updated_at,
        updated.updated_at
    );

    let cleared = env
        .store
        .set_track_default_bpm(&track.id, None)
        .expect("clear bpm");
    assert_eq!(cleared.default_bpm, None);
    assert_eq!(
        env.store.get_track(&track.id).expect("track").default_bpm,
        None
    );
}

#[test]
fn set_track_default_bpm_rejects_invalid_values_leaving_track_unchanged() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, Some(100.0))
        .expect("import");

    for invalid in [0.0, -0.0, -10.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let err = env
            .store
            .set_track_default_bpm(&track.id, Some(invalid))
            .expect_err("invalid BPM must fail");
        assert!(matches!(err, LibraryError::InvalidInput(_)));
    }
    assert_eq!(
        env.store.get_track(&track.id).expect("track").default_bpm,
        Some(100.0)
    );
}

#[test]
fn set_track_default_bpm_returns_not_found_for_unknown_track_leaving_existing_unchanged() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, Some(100.0))
        .expect("import");

    let err = env
        .store
        .set_track_default_bpm("missing-track", Some(120.0))
        .expect_err("unknown track must return NotFound");

    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));
    assert_eq!(
        env.store.get_track(&track.id).expect("track").default_bpm,
        Some(100.0)
    );
}

#[test]
fn set_track_volume_override_accepts_boundary_values_and_clears_override() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    assert_eq!(track.volume_override, None);

    let mut last_updated_at = track.updated_at;
    for candidate in [Some(0.0), Some(0.5), Some(1.0), None] {
        let updated = env
            .store
            .set_track_volume_override(&track.id, candidate)
            .expect("valid volume override should succeed");
        assert_eq!(updated.volume_override, candidate);
        assert!(updated.updated_at > last_updated_at);
        last_updated_at = updated.updated_at;
        assert_eq!(
            env.store
                .get_track(&track.id)
                .expect("persisted track")
                .volume_override,
            candidate
        );
    }

    let normalized = env
        .store
        .set_track_volume_override(&track.id, Some(-0.0))
        .expect("negative zero should normalize to positive zero");
    let level = normalized
        .volume_override
        .expect("normalized override present");
    assert_eq!(level, 0.0);
    assert!(level.is_sign_positive());
    let persisted = env
        .store
        .get_track(&track.id)
        .expect("persisted track")
        .volume_override
        .expect("persisted override present");
    assert!(persisted.is_sign_positive());
}

#[test]
fn set_track_volume_override_rejects_out_of_range_and_non_finite_values_without_mutating_track() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    env.store
        .set_track_volume_override(&track.id, Some(0.75))
        .expect("seed override");

    for invalid in [-0.01, 1.01, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let err = env
            .store
            .set_track_volume_override(&track.id, Some(invalid))
            .expect_err("invalid volume override must fail");
        assert!(matches!(err, LibraryError::InvalidInput(_)));
    }
    assert_eq!(
        env.store
            .get_track(&track.id)
            .expect("track")
            .volume_override,
        Some(0.75)
    );
}

#[test]
fn set_track_volume_override_returns_not_found_for_unknown_track_leaving_existing_unchanged() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    env.store
        .set_track_volume_override(&track.id, Some(0.4))
        .expect("seed override");

    let err = env
        .store
        .set_track_volume_override("missing-track", Some(0.8))
        .expect_err("unknown track must return NotFound");

    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));
    assert_eq!(
        env.store
            .get_track(&track.id)
            .expect("track")
            .volume_override,
        Some(0.4)
    );
}

#[test]
fn set_track_volume_override_preserves_song_timestamp_and_list_order() {
    let mut env = TestEnv::new();
    let older_audio = env.audio("older.wav", b"older");
    let newer_audio = env.audio("newer.wav", b"newer");
    let (older_song, older_track) = env
        .store
        .import_track_as_song(&older_audio, Some("Older Song"), None, None)
        .expect("import older");
    let (newer_song, _) = env
        .store
        .import_track_as_song(&newer_audio, Some("Newer Song"), None, None)
        .expect("import newer");

    let before_order: Vec<String> = env
        .store
        .list_songs()
        .expect("list songs")
        .into_iter()
        .map(|s| s.id)
        .collect();
    assert_eq!(
        before_order,
        vec![newer_song.id.clone(), older_song.id.clone()]
    );

    env.store
        .set_track_volume_override(&older_track.id, Some(0.6))
        .expect("set volume override on older song");

    assert_eq!(
        env.store
            .get_song(&older_song.id)
            .expect("older song")
            .updated_at,
        older_song.updated_at
    );
    let after_order: Vec<String> = env
        .store
        .list_songs()
        .expect("list songs")
        .into_iter()
        .map(|s| s.id)
        .collect();
    assert_eq!(after_order, before_order);
}

#[test]
fn update_track_dsp_accepts_boundary_values_and_clears_overrides() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    assert_eq!(track.tempo_ratio, None);
    assert_eq!(track.pitch_semitones, None);
    assert_eq!(track.fine_tune_cents, None);

    let mut last_updated_at = track.updated_at;
    let cases = [
        (Some(0.3), Some(-12), Some(-50)),
        (Some(1.0), Some(0), Some(0)),
        (Some(1.5), Some(12), Some(50)),
        (Some(0.75), None, Some(-15)),
        (None, None, None),
    ];
    for (tempo, pitch, cents) in cases {
        let updated = env
            .store
            .update_track_dsp(&track.id, tempo, pitch, cents)
            .expect("valid DSP override should succeed");
        assert_eq!(updated.tempo_ratio, tempo);
        assert_eq!(updated.pitch_semitones, pitch);
        assert_eq!(updated.fine_tune_cents, cents);
        assert!(updated.updated_at > last_updated_at);
        last_updated_at = updated.updated_at;

        let persisted = env.store.get_track(&track.id).expect("persisted track");
        assert_eq!(persisted.tempo_ratio, tempo);
        assert_eq!(persisted.pitch_semitones, pitch);
        assert_eq!(persisted.fine_tune_cents, cents);
    }
}

#[test]
fn update_track_dsp_rejects_out_of_range_and_non_finite_values_without_mutating_track() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    env.store
        .update_track_dsp(&track.id, Some(0.8), Some(-2), Some(15))
        .expect("seed DSP override");

    let invalid_cases = [
        (Some(0.29), None, None),
        (Some(1.51), None, None),
        (Some(0.0), None, None),
        (Some(-0.0), None, None),
        (Some(f64::NAN), None, None),
        (Some(f64::INFINITY), None, None),
        (Some(f64::NEG_INFINITY), None, None),
        (None, Some(-13), None),
        (None, Some(13), None),
        (None, None, Some(-51)),
        (None, None, Some(51)),
    ];
    for (tempo, pitch, cents) in invalid_cases {
        let err = env
            .store
            .update_track_dsp(&track.id, tempo, pitch, cents)
            .expect_err("invalid DSP override must fail");
        assert!(matches!(err, LibraryError::InvalidInput(_)));
    }

    let persisted = env.store.get_track(&track.id).expect("track");
    assert_eq!(persisted.tempo_ratio, Some(0.8));
    assert_eq!(persisted.pitch_semitones, Some(-2));
    assert_eq!(persisted.fine_tune_cents, Some(15));
}

#[test]
fn update_track_dsp_returns_not_found_for_unknown_track_and_preserves_song_order() {
    let mut env = TestEnv::new();
    let older_audio = env.audio("older.wav", b"older");
    let newer_audio = env.audio("newer.wav", b"newer");
    let (older_song, older_track) = env
        .store
        .import_track_as_song(&older_audio, Some("Older Song"), None, None)
        .expect("import older");
    let (newer_song, _) = env
        .store
        .import_track_as_song(&newer_audio, Some("Newer Song"), None, None)
        .expect("import newer");

    let err = env
        .store
        .update_track_dsp("missing-track", Some(0.9), Some(1), Some(0))
        .expect_err("unknown track must return NotFound");
    assert!(matches!(
        err,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));

    let before_order: Vec<String> = env
        .store
        .list_songs()
        .expect("list songs")
        .into_iter()
        .map(|s| s.id)
        .collect();
    assert_eq!(
        before_order,
        vec![newer_song.id.clone(), older_song.id.clone()]
    );

    env.store
        .update_track_dsp(&older_track.id, Some(0.85), Some(-1), Some(5))
        .expect("set DSP override on older song");

    assert_eq!(
        env.store
            .get_song(&older_song.id)
            .expect("older song")
            .updated_at,
        older_song.updated_at
    );
    let after_order: Vec<String> = env
        .store
        .list_songs()
        .expect("list songs")
        .into_iter()
        .map(|s| s.id)
        .collect();
    assert_eq!(after_order, before_order);
}

#[test]
fn update_track_loop_accepts_boundaries_clears_and_preserves_song_order() {
    let mut env = TestEnv::new();
    let older_audio = env.audio("older.wav", b"older");
    let newer_audio = env.audio("newer.wav", b"newer");
    let (older_song, track) = env
        .store
        .import_track_as_song(&older_audio, Some("Older"), None, None)
        .expect("import older");
    let (newer_song, _) = env
        .store
        .import_track_as_song(&newer_audio, Some("Newer"), None, None)
        .expect("import newer");

    let cases = [
        (
            Some(0),
            Some(500),
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Seamless,
                gap_ms: 500,
                count_in_beats: 1,
            }),
        ),
        (
            Some(10_000),
            Some(42_000),
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::CountIn,
                gap_ms: 5_000,
                count_in_beats: 16,
            }),
        ),
        (
            None,
            None,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Gap,
                gap_ms: 1_500,
                count_in_beats: 4,
            }),
        ),
        (None, None, None),
    ];

    let mut last_updated_at = track.updated_at;
    for (start_ms, end_ms, settings) in cases {
        let updated = env
            .store
            .update_track_loop(&track.id, start_ms, end_ms, settings)
            .expect("valid loop update should succeed");
        assert_eq!(updated.loop_start_ms, start_ms);
        assert_eq!(updated.loop_end_ms, end_ms);
        assert_eq!(updated.loop_repeat_mode, settings.map(|s| s.repeat_mode));
        assert_eq!(updated.loop_gap_ms, settings.map(|s| s.gap_ms));
        assert_eq!(
            updated.loop_count_in_beats,
            settings.map(|s| s.count_in_beats)
        );
        assert!(updated.updated_at > last_updated_at);
        last_updated_at = updated.updated_at;
    }

    assert_eq!(
        env.store.get_song(&older_song.id).unwrap().updated_at,
        older_song.updated_at
    );
    let order: Vec<String> = env
        .store
        .list_songs()
        .unwrap()
        .into_iter()
        .map(|s| s.id)
        .collect();
    assert_eq!(order, vec![newer_song.id, older_song.id]);
}

#[test]
fn update_track_loop_rejects_invalid_bounds_settings_and_unknown_track() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    let seeded_settings = LoopSettings {
        repeat_mode: LoopRepeatMode::Gap,
        gap_ms: 2_000,
        count_in_beats: 4,
    };
    env.store
        .update_track_loop(&track.id, Some(2_000), Some(8_000), Some(seeded_settings))
        .expect("seed loop");

    let invalid_cases = [
        (Some(1_000), None, None),
        (None, Some(2_000), None),
        (Some(1_000), Some(1_499), None),
        (Some(2_000), Some(2_000), None),
        (Some(2_000), Some(1_000), None),
        (Some(0), Some(u64::MAX), None),
        (
            None,
            None,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Gap,
                gap_ms: 499,
                count_in_beats: 4,
            }),
        ),
        (
            None,
            None,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::Gap,
                gap_ms: 5_001,
                count_in_beats: 4,
            }),
        ),
        (
            None,
            None,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::CountIn,
                gap_ms: 1_500,
                count_in_beats: 0,
            }),
        ),
        (
            None,
            None,
            Some(LoopSettings {
                repeat_mode: LoopRepeatMode::CountIn,
                gap_ms: 1_500,
                count_in_beats: 17,
            }),
        ),
    ];
    for (start_ms, end_ms, settings) in invalid_cases {
        let err = env
            .store
            .update_track_loop(&track.id, start_ms, end_ms, settings)
            .expect_err("invalid loop update must fail");
        assert!(matches!(err, LibraryError::InvalidInput(_)));
    }

    let missing = env
        .store
        .update_track_loop("missing-track", None, None, None)
        .expect_err("unknown track must return NotFound");
    assert!(matches!(
        missing,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));

    let persisted = env.store.get_track(&track.id).unwrap();
    assert_eq!(persisted.loop_start_ms, Some(2_000));
    assert_eq!(persisted.loop_end_ms, Some(8_000));
    assert_eq!(persisted.loop_repeat_mode, Some(LoopRepeatMode::Gap));
    assert_eq!(persisted.loop_gap_ms, Some(2_000));
    assert_eq!(persisted.loop_count_in_beats, Some(4));
}

#[test]
fn update_track_speed_ramp_accepts_boundaries_clears_and_preserves_song_order() {
    let mut env = TestEnv::new();
    let older_audio = env.audio("older.wav", b"older");
    let newer_audio = env.audio("newer.wav", b"newer");
    let (older_song, track) = env
        .store
        .import_track_as_song(&older_audio, Some("Older"), None, None)
        .expect("import older");
    let (newer_song, _) = env
        .store
        .import_track_as_song(&newer_audio, Some("Newer"), None, None)
        .expect("import newer");

    let cases = [
        Some(SpeedRampConfig {
            start_ratio: 0.3,
            target_ratio: 1.5,
            step_ratio: 0.01,
            repeats_per_step: 1,
            bump_mode: LoopRepeatMode::Seamless,
            completion_mode: RampCompletionMode::HoldTempo,
        }),
        Some(SpeedRampConfig {
            start_ratio: 0.7,
            target_ratio: 1.0,
            step_ratio: 0.5,
            repeats_per_step: 20,
            bump_mode: LoopRepeatMode::CountIn,
            completion_mode: RampCompletionMode::RestartCycle,
        }),
        None,
    ];

    let mut last_updated_at = track.updated_at;
    for config in cases {
        let updated = env
            .store
            .update_track_speed_ramp(&track.id, config)
            .expect("valid speed ramp update should succeed");
        assert_eq!(updated.ramp_start_ratio, config.map(|c| c.start_ratio));
        assert_eq!(updated.ramp_target_ratio, config.map(|c| c.target_ratio));
        assert_eq!(updated.ramp_step_ratio, config.map(|c| c.step_ratio));
        assert_eq!(
            updated.ramp_repeats_per_step,
            config.map(|c| c.repeats_per_step)
        );
        assert_eq!(updated.ramp_bump_mode, config.map(|c| c.bump_mode));
        assert_eq!(
            updated.ramp_completion_mode,
            config.map(|c| c.completion_mode)
        );
        assert!(updated.updated_at > last_updated_at);
        last_updated_at = updated.updated_at;
    }

    assert_eq!(
        env.store.get_song(&older_song.id).unwrap().updated_at,
        older_song.updated_at
    );
    let order: Vec<String> = env
        .store
        .list_songs()
        .unwrap()
        .into_iter()
        .map(|s| s.id)
        .collect();
    assert_eq!(order, vec![newer_song.id, older_song.id]);
}

#[test]
fn update_track_speed_ramp_rejects_invalid_configs_and_unknown_track() {
    let mut env = TestEnv::new();
    let audio = env.audio("song.wav", b"audio");
    let (_, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    let valid = SpeedRampConfig {
        start_ratio: 0.7,
        target_ratio: 1.0,
        step_ratio: 0.05,
        repeats_per_step: 2,
        bump_mode: LoopRepeatMode::CountIn,
        completion_mode: RampCompletionMode::StopPlayback,
    };
    env.store
        .update_track_speed_ramp(&track.id, Some(valid))
        .expect("seed ramp");

    let invalid_cases = [
        SpeedRampConfig {
            start_ratio: 0.29,
            ..valid
        },
        SpeedRampConfig {
            target_ratio: 1.51,
            ..valid
        },
        SpeedRampConfig {
            start_ratio: 1.0,
            target_ratio: 1.0,
            ..valid
        },
        SpeedRampConfig {
            start_ratio: 1.1,
            target_ratio: 1.0,
            ..valid
        },
        SpeedRampConfig {
            start_ratio: f64::NAN,
            ..valid
        },
        SpeedRampConfig {
            target_ratio: f64::INFINITY,
            ..valid
        },
        SpeedRampConfig {
            step_ratio: f64::NEG_INFINITY,
            ..valid
        },
        SpeedRampConfig {
            step_ratio: 0.009,
            ..valid
        },
        SpeedRampConfig {
            step_ratio: 0.51,
            ..valid
        },
        SpeedRampConfig {
            repeats_per_step: 0,
            ..valid
        },
        SpeedRampConfig {
            repeats_per_step: 21,
            ..valid
        },
    ];
    for config in invalid_cases {
        let err = env
            .store
            .update_track_speed_ramp(&track.id, Some(config))
            .expect_err("invalid ramp config must fail");
        assert!(matches!(err, LibraryError::InvalidInput(_)));
    }

    let missing = env
        .store
        .update_track_speed_ramp("missing-track", None)
        .expect_err("unknown track must return NotFound");
    assert!(matches!(
        missing,
        LibraryError::NotFound {
            entity: "track",
            ..
        }
    ));

    let persisted = env.store.get_track(&track.id).unwrap();
    assert_eq!(persisted.ramp_start_ratio, Some(0.7));
    assert_eq!(persisted.ramp_target_ratio, Some(1.0));
    assert_eq!(persisted.ramp_step_ratio, Some(0.05));
    assert_eq!(persisted.ramp_repeats_per_step, Some(2));
    assert_eq!(persisted.ramp_bump_mode, Some(LoopRepeatMode::CountIn));
    assert_eq!(
        persisted.ramp_completion_mode,
        Some(RampCompletionMode::StopPlayback)
    );
}

#[test]
fn delete_song_removes_tracks_checkpoints_and_song_bindings_without_touching_disk_file() {
    let mut env = TestEnv::new();
    let audio = env.audio("alicia.wav", b"keep me on disk");
    let (song, track) = env
        .store
        .import_track_as_song(&audio, Some("Alicia"), None, None)
        .expect("import");
    env.store
        .add_checkpoint(&track.id, "Bridge", 15_000, None, 4, false)
        .expect("checkpoint");
    env.store
        .connection()
        .execute(
            "INSERT INTO midi_bindings (id, song_id, action, trigger_spec, disabled)
             VALUES (?1, NULL, ?2, ?3, 0)",
            params!["global-1", "PlayPause", "cc:64"],
        )
        .expect("seed global binding");
    env.store
        .connection()
        .execute(
            "INSERT INTO midi_bindings (id, song_id, action, trigger_spec, disabled)
             VALUES (?1, ?2, ?3, ?4, 0)",
            params!["song-1", song.id, "NextCheckpoint", "note:60"],
        )
        .expect("seed song override");

    env.store.delete_song(&song.id).expect("delete song");

    assert!(matches!(
        env.store.get_song(&song.id),
        Err(LibraryError::NotFound { entity: "song", .. })
    ));
    assert!(matches!(
        env.store.get_track(&track.id),
        Err(LibraryError::NotFound {
            entity: "track",
            ..
        })
    ));
    assert!(env.store.list_songs().expect("songs").is_empty());

    let conn = env.store.connection();
    let checkpoint_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM checkpoints WHERE track_id = ?1",
            params![track.id],
            |row| row.get(0),
        )
        .expect("checkpoint count");
    let song_binding_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM midi_bindings WHERE song_id = ?1",
            params![song.id],
            |row| row.get(0),
        )
        .expect("song binding count");
    let global_binding_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM midi_bindings WHERE song_id IS NULL",
            [],
            |row| row.get(0),
        )
        .expect("global binding count");

    assert_eq!(checkpoint_count, 0);
    assert_eq!(song_binding_count, 0);
    assert_eq!(global_binding_count, 1);
    assert_eq!(
        fs::read(&audio).expect("disk file intact"),
        b"keep me on disk"
    );
}

#[test]
fn delete_song_returns_not_found_for_unknown_id_leaving_existing_songs_untouched() {
    let mut env = TestEnv::new();
    let audio = env.audio("kept.wav", b"kept");
    let (existing, _) = env
        .store
        .import_track_as_song(&audio, Some("Kept"), None, None)
        .expect("import");

    let err = env
        .store
        .delete_song("missing-song-id")
        .expect_err("unknown song must return NotFound");

    assert!(matches!(err, LibraryError::NotFound { entity: "song", .. }));
    assert_eq!(env.store.list_songs().expect("songs"), vec![existing]);
}

#[test]
fn app_settings_persists_lists_and_deletes_keys_preserving_value_whitespace() {
    let mut env = TestEnv::new();
    env.store.set_setting("theme", "dark").expect("set theme");
    env.store
        .set_setting("output_device", "  USB Audio Codec  ")
        .expect("set device");
    env.store
        .set_setting("theme", "light")
        .expect("overwrite theme");

    assert_eq!(
        env.store.get_setting("output_device").expect("get"),
        Some("  USB Audio Codec  ".to_string())
    );
    assert_eq!(
        env.store.list_settings().expect("list"),
        BTreeMap::from([
            (
                "output_device".to_string(),
                "  USB Audio Codec  ".to_string()
            ),
            ("theme".to_string(), "light".to_string()),
        ])
    );

    env.store.delete_setting("theme").expect("delete theme");
    assert_eq!(env.store.get_setting("theme").expect("deleted"), None);
}

#[test]
fn app_settings_rejects_blank_key_without_mutating_existing_settings() {
    let mut env = TestEnv::new();
    env.store.set_setting("theme", "dark").expect("seed theme");

    let set_err = env
        .store
        .set_setting("   ", "light")
        .expect_err("blank key set must fail");
    let get_err = env
        .store
        .get_setting("")
        .expect_err("blank key get must fail");
    let del_err = env
        .store
        .delete_setting("\t")
        .expect_err("blank key delete must fail");

    assert!(matches!(set_err, LibraryError::InvalidInput(_)));
    assert!(matches!(get_err, LibraryError::InvalidInput(_)));
    assert!(matches!(del_err, LibraryError::InvalidInput(_)));
    assert_eq!(
        env.store.list_settings().expect("list"),
        BTreeMap::from([("theme".to_string(), "dark".to_string())])
    );
}
