# PracticeBench

Fast, local-first desktop music practice workstation built with Tauri v2 (Rust) and Svelte 5 (TypeScript). PracticeBench opens local or network-mounted **FLAC**, **MP3**, **WAV**, and **OGG (Vorbis)** files read-only in place with a sample-accurate metronome, checkpoints, and hands-free MIDI control.

> **Status:** `v0.1.0+` shipped for local practice workflows with automated multi-OS release installers. See [GitHub Milestones](https://github.com/ItsJennyFiggy/practice-bench/milestones) for upcoming work.

## Key Features

- **Read-only audio library:** Import local or NAS-mounted **FLAC**, **MP3**, **WAV**, and **OGG (Vorbis)** files in place (via file picker or drag-and-drop onto the empty library, active song, or rail row) without copying, moving, or modifying user media on disk.
- **Multi-version songs:** Group alternate takes, keys, or mixes as versions under a single song, with non-destructive song/version renaming, drag-to-move versions across songs, and atomic removal when deleting the last track.
- **Dual-waveform timeline:** Interactive overview scrubber and zoomed waveform view with smooth playhead tracking and keyboard scrubbing.
- **Checkpoints & tempo control:** Save named checkpoints with per-checkpoint **BPM override**, **Tap** tempo, **Count-in** (including pre-`0:00` pre-roll), and **Cue during playback** toggle.
- **Procedural metronome & live mixer:** Sample-accurate **Woodblock**, **Soft**, and **Digital** click sounds, output device switching, live session Track/Cue sliders and mute toggles, and persisted default volumes in Settings.
- **Hands-free MIDI control:** Raw MIDI capture and mapping with configurable chord window (default `80 ms`, range `0–500 ms`), chords (2+ keys), **CC64/CC66/CC67** pedals, **Global Defaults** vs. per-song overrides/disable/reset, normal-mode trigger feedback (pulse, status-dot flash, and action-bar echo), hot-plug auto-reconnect, and an explicit **Disconnect** latch.
- **Offline recovery & JSON backup:** Offline track detection with **Retry**, **Relocate file…**, and sibling-folder relinking, plus JSON library export and merge import.
- **Studio themes:** **Dark Studio** and **Warm Paper Light** themes with persistent preference.

## Keyboard Shortcuts

All global shortcuts are ignored while a confirmation dialog is open or focus is inside text inputs, dialogs, or menus. `Space` also yields to focused interactive controls (such as menus, switches, or keyboard-focused buttons).

### Global Shortcuts

| Shortcut           | Action                                                                  |
| ------------------ | ----------------------------------------------------------------------- |
| `Cmd+O` / `Ctrl+O` | Open audio import dialog                                                |
| `Cmd+M` / `Ctrl+M` | Toggle MIDI Map Mode                                                    |
| `Esc`              | Cancel armed MIDI capture, or exit MIDI Map Mode                        |
| `Space`            | Play / Pause (when a track is ready)                                    |
| `M`                | Add checkpoint at playhead (when a track is ready)                      |
| `R`                | Restart active checkpoint (when a track is ready and checkpoints exist) |
| `[` / `]`          | Jump to previous / next checkpoint (when ready and checkpoints exist)   |

### Waveform & Overview Scrubbing (When Focused)

| Shortcut                               | Action                        |
| -------------------------------------- | ----------------------------- |
| `ArrowLeft` / `ArrowRight`             | Scrub backward / forward 5 s  |
| `Shift+ArrowLeft` / `Shift+ArrowRight` | Scrub backward / forward 15 s |
| `Home` / `End`                         | Jump to start / end of track  |

## Roadmap & Non-Goals

Upcoming milestones (through `v2.0.0`, including pitch-preserved tempo/pitch shifting, A–B loops & Speed Ramp, LAN Companion Mode, and local PDF sheet music) are tracked in [GitHub Milestones](https://github.com/ItsJennyFiggy/practice-bench/milestones) and [GitHub Issues](https://github.com/ItsJennyFiggy/practice-bench/issues).

### Not Planned (Non-Goals)

- **Custom user plugin or scripting systems** — keep the desktop runtime focused and predictable.
- **AI stem separation or stereo-isolation DSP** — import externally split stems as separate track versions under a song.
- **DAW recording, audio editing, or live instrument mixing** — PracticeBench is strictly a read-only practice workstation.
- **Cloud accounts, backend servers, or built-in cloud sync** — libraries stay local-first with portable JSON backups.
- **Google Drive or music streaming integrations (Spotify, Apple Music)** — local and LAN/NAS audio files only.
- **Standalone offline iOS/Android apps before v2** — tablet music-stand use is planned via an opt-in LAN Companion browser remote first.

## Installers & Releases

Tagged releases automatically build native desktop installers for **macOS**, **Windows**, and **Linux** and attach them to the corresponding GitHub Release.

> **Unsigned binary notice:** Release installers are currently unsigned until Apple notarization and Windows code signing are configured. Your OS may display a warning on first launch (for example, macOS Gatekeeper or Windows SmartScreen).

## Development Prerequisites

- Rust `1.92+` (`stable` toolchain with `rustfmt` and `clippy`)
- Node.js `24+`
- [Tauri v2 OS prerequisites](https://v2.tauri.app/start/prerequisites/)

## Local Development & Packaging

Start the desktop development app:

```sh
npm install
npm run tauri dev
```

Build the packaged desktop application:

```sh
npm run tauri build
```

## Verification

Run local checks before opening a PR (run `npm run build` before `cargo check --features custom-protocol` so `dist/` exists):

```sh
npm run format:check && npm run check && npm test && npm run build
npm run test:e2e
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo check --manifest-path src-tauri/Cargo.toml --locked --features custom-protocol
```

> `npm run test:e2e` runs Playwright smoke tests against **mocked IPC** (no audio or MIDI hardware required). For real macOS + USB Audio/MIDI validation, follow the [Hardware Verification Checklist](docs/HARDWARE_CHECKLIST.md).

## Documentation

- [docs/feature-map.md](docs/feature-map.md) — user-POV map of primary surfaces, how to reach each, and what proves it works
- [docs/HARDWARE_CHECKLIST.md](docs/HARDWARE_CHECKLIST.md) — pre-release automated pre-flight and manual hardware checklist for macOS, USB Audio, and USB MIDI hardware
- [ARCHITECTURE.md](ARCHITECTURE.md) — module boundaries, IPC surface, and invariants
- [DESIGN.md](DESIGN.md) — canonical design tokens, component contracts, and accessibility guardrails
- [CONTRIBUTING.md](CONTRIBUTING.md) — PR sizing, formatting, Conventional Commits, and test policy
- [SECURITY.md](SECURITY.md) — vulnerability reporting

Licensed under the [MIT License](LICENSE).
