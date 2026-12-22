# PracticeBench

Fast, local-first desktop music practice workstation built with Tauri v2 (Rust) and Svelte 5 (TypeScript). PracticeBench opens local or network-mounted FLAC, MP3, and WAV files read-only in place with a sample-accurate metronome, checkpoints, and hands-free MIDI control.

> **Status:** `v0.1` feature-complete for local practice workflows and desktop packaging.

## What's in v0.1

- **Read-only audio library:** Import local or NAS-mounted **FLAC**, **MP3**, and **WAV** files in place (via file picker or drag-and-drop onto the empty library, active song, or rail row) without copying, moving, or modifying user media on disk.
- **Multi-version songs:** Group alternate takes, keys, or mixes as versions under a single song, with non-destructive song/version renaming and atomic removal when deleting the last track.
- **Dual-waveform timeline:** Interactive overview scrubber and zoomed waveform view with smooth playhead tracking and keyboard scrubbing.
- **Checkpoints & tempo control:** Save named checkpoints with per-checkpoint **BPM override**, **Tap** tempo, **Count-in** (including pre-`0:00` pre-roll), and **Cue during playback** toggle.
- **Procedural metronome & live mixer:** Sample-accurate **Woodblock**, **Soft**, and **Digital** click sounds, output device switching, live session Track/Cue sliders and mute toggles, and persisted default volumes in Settings.
- **Hands-free MIDI control:** Raw MIDI capture and mapping with configurable chord window (default `80 ms`, range `0–500 ms`), chords (2+ keys), **CC64/CC66/CC67** pedals, **Global Defaults** vs. per-song overrides/disable/reset, normal-mode trigger feedback (pulse, status-dot flash, and action-bar echo), hot-plug auto-reconnect, and an explicit **Disconnect** latch.
- **Offline recovery & JSON backup:** Offline track detection with **Retry**, **Relocate file…**, and sibling-folder relinking, plus JSON library export and merge import.
- **Studio themes:** **Dark Studio** and **Warm Paper Light** themes with persistent preference.

## Keyboard Shortcuts

Global playback shortcuts are ignored while focus is inside text inputs, dialogs, or menus.

| Shortcut           | Action                                                      |
| ------------------ | ----------------------------------------------------------- |
| `Cmd+O` / `Ctrl+O` | Open audio import dialog                                    |
| `Cmd+M` / `Ctrl+M` | Toggle MIDI Map Mode                                        |
| `Esc`              | Cancel armed MIDI capture, or exit MIDI Map Mode            |
| `Space`            | Play / Pause (when a track is ready)                        |
| `M`                | Add checkpoint at playhead (when a track is ready)          |
| `R`                | Restart active checkpoint (when checkpoints exist)          |
| `[` / `]`          | Jump to previous / next checkpoint (when checkpoints exist) |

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

Run local checks before opening a PR:

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run format:check && npm run check && npm test && npm run build
npm run test:e2e
```

> `npm run test:e2e` runs Playwright smoke tests against **mocked IPC** (no audio or MIDI hardware required). For real macOS + USB Audio/MIDI validation, follow the [Hardware Verification Checklist](docs/HARDWARE_CHECKLIST.md).

## Documentation

- [docs/HARDWARE_CHECKLIST.md](docs/HARDWARE_CHECKLIST.md) — pre-release automated pre-flight and manual hardware checklist for macOS, USB Audio, and USB MIDI hardware
- [ARCHITECTURE.md](ARCHITECTURE.md) — module boundaries and invariants
- [DESIGN.md](DESIGN.md) — canonical design tokens and visual contracts
- [design/DESIGN_DELTAS.md](design/DESIGN_DELTAS.md) — implementation overrides and accessibility guardrails
- [CONTRIBUTING.md](CONTRIBUTING.md) — PR sizing, formatting, Conventional Commits, and test policy
- [SECURITY.md](SECURITY.md) — vulnerability reporting

Licensed under the [MIT License](LICENSE).
