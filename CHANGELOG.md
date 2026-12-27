# Changelog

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
