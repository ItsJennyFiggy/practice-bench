# Changelog

## [0.3.0](https://github.com/ItsJennyFiggy/practice-bench/compare/v0.2.0...v0.3.0) (2026-12-29)


### Features

* **e2e:** add visual verification workflow, feature map, and mock validation alignment ([#158](https://github.com/ItsJennyFiggy/practice-bench/issues/158)) ([3679160](https://github.com/ItsJennyFiggy/practice-bench/commit/36791601fe78af9cc8cac4555b4703a1b51b7592))
* **midi:** capture pedal + key combos in MIDI Map Mode ([#166](https://github.com/ItsJennyFiggy/practice-bench/issues/166)) ([b497d79](https://github.com/ItsJennyFiggy/practice-bench/commit/b497d798e791eef393bfe920a3a8d24f3e45e2e4))
* **midi:** support PedalCombo triggers in Rust MIDI matcher ([#165](https://github.com/ItsJennyFiggy/practice-bench/issues/165)) ([4a1b032](https://github.com/ItsJennyFiggy/practice-bench/commit/4a1b0324865e1e22f64acbec8c3216482ba7b077))
* **ui:** add beat-grid overlay toggle and checkpoint dragging on timeline ([#161](https://github.com/ItsJennyFiggy/practice-bench/issues/161)) ([2721acb](https://github.com/ItsJennyFiggy/practice-bench/commit/2721acb34609cb137f66e4b4a60da8da5fac247d))


### Bug Fixes

* popover dialog roles and targeted visual polish ([#187](https://github.com/ItsJennyFiggy/practice-bench/issues/187)) ([07d7aeb](https://github.com/ItsJennyFiggy/practice-bench/commit/07d7aebfed9e6c04190f0bbeac128e7a4f0a15b7))
* **waveform:** remove floating count-in pre-roll badge ([#204](https://github.com/ItsJennyFiggy/practice-bench/issues/204)) ([9e37517](https://github.com/ItsJennyFiggy/practice-bench/commit/9e37517669e7649902cb3511e70aef827de92bf9))
* **waveform:** separate Cmd/Ctrl+scroll from trackpad pinch routing ([#203](https://github.com/ItsJennyFiggy/practice-bench/issues/203)) ([dd2c4e5](https://github.com/ItsJennyFiggy/practice-bench/commit/dd2c4e5aa2eee4d5e7d855ad1df8ef8c09ab252d))

## [0.2.0](https://github.com/ItsJennyFiggy/practice-bench/compare/v0.1.2...v0.2.0) (2026-12-27)


### Features

* **audio:** add macOS CoreAudio device-change listener and stream recovery ([#152](https://github.com/ItsJennyFiggy/practice-bench/issues/152)) ([f41b795](https://github.com/ItsJennyFiggy/practice-bench/commit/f41b7954b4c4e1103e3cdd0c1772b6ea9f74ae9c))
* **audio:** refine procedural metronome click synthesis ([#150](https://github.com/ItsJennyFiggy/practice-bench/issues/150)) ([da1e74e](https://github.com/ItsJennyFiggy/practice-bench/commit/da1e74eec556f0edac8ac527a5b367d68400748f))
* **library:** add per-track volume override persistence and backup support ([#142](https://github.com/ItsJennyFiggy/practice-bench/issues/142)) ([128a43a](https://github.com/ItsJennyFiggy/practice-bench/commit/128a43a31d9581cee404c521b907967ef185bf6f))
* **midi:** add macOS CoreMIDI topology listener and event-driven refresh ([#151](https://github.com/ItsJennyFiggy/practice-bench/issues/151)) ([dc17800](https://github.com/ItsJennyFiggy/practice-bench/commit/dc17800080bcbf9c01c54f627d95624c33adcad1))
* **ui,audio:** apply per-track volume overrides with popover indicator and reset ([#143](https://github.com/ItsJennyFiggy/practice-bench/issues/143)) ([f131688](https://github.com/ItsJennyFiggy/practice-bench/commit/f1316884b0cbc2f58f6b4f69fd04f0b03d839cb9))


### Bug Fixes

* **commands,midi:** reap reveal child processes and cancel MIDI init retries on disconnect ([#141](https://github.com/ItsJennyFiggy/practice-bench/issues/141)) ([5c47b68](https://github.com/ItsJennyFiggy/practice-bench/commit/5c47b68e76aa583b9deaffae7c7bf7a030e6c6b7))
* **ui:** add BPM clear button, rail drop routing, and transient backup status ([#140](https://github.com/ItsJennyFiggy/practice-bench/issues/140)) ([f57a51c](https://github.com/ItsJennyFiggy/practice-bench/commit/f57a51c5be4abaaf63a7f6ebac493cf776d86e21))

## [0.1.2](https://github.com/ItsJennyFiggy/practice-bench/compare/v0.1.1...v0.1.2) (2026-12-26)


### Bug Fixes

* **ui,audio:** separate live mixer state from persisted Practice defaults ([#136](https://github.com/ItsJennyFiggy/practice-bench/issues/136)) ([7357bee](https://github.com/ItsJennyFiggy/practice-bench/commit/7357beebb6f1546837042d78e9ac61cd6ad6d67c))
* **ui:** move Settings hydration to per-field loading with interaction epochs ([#137](https://github.com/ItsJennyFiggy/practice-bench/issues/137)) ([bd17252](https://github.com/ItsJennyFiggy/practice-bench/commit/bd17252e244be9738882881f876be4ded5c637de))

## [0.1.1](https://github.com/ItsJennyFiggy/practice-bench/compare/v0.1.0...v0.1.1) (2026-12-25)


### Bug Fixes

* **release:** use .name.value JSONPath for Cargo.lock in Release Please ([#116](https://github.com/ItsJennyFiggy/practice-bench/issues/116)) ([9a180c3](https://github.com/ItsJennyFiggy/practice-bench/commit/9a180c3524fef3bf05dba4f05da75adb4ded8145))
