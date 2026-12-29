# PracticeBench

PracticeBench is a local-first desktop music practice workstation for learning songs from audio files you already own—without copying them into another library or modifying them on disk.

![PracticeBench workstation in Dark Studio theme showing a multi-version song, dual waveform, checkpoints, and tempo/pitch controls](docs/images/workstation.png)

Built with Tauri v2 (Rust) and Svelte 5 (TypeScript) for macOS, Windows, and Linux.

## What it does

PracticeBench opens local or network-mounted **FLAC**, **MP3**, **WAV**, and **OGG (Vorbis)** files read-only in place. Alternate takes, keys, backing tracks, or stems live as versions under a single song, so you can rename them or move versions between songs without touching the source files.

- **Dual waveform and checkpoints.** A full-song overview scrubber with a resizable viewport lens sits above a zoomed waveform with continuous pinch/wheel zoom and an optional beat-grid overlay. Save named checkpoints, drag flags directly on the timeline, and give any checkpoint its own BPM, tap tempo, pre-`0:00` count-in, and playback cue toggle. The procedural metronome ships with `Woodblock`, `Soft`, and `Digital` click sounds.
- **Tempo and pitch.** Adjust playback speed from `30%` to `150%` with pitch preservation, transpose `-12` to `+12` semitones, and fine-tune `-50` to `+50` cents live during playback. Double-click the **Tempo** readout or click its trailing `×` button to reset to `100%`; click the **Pitch** readout to open the **Pitch & Fine-tune** popover for fine-tuning and its **Reset** button. Tempo, pitch, and fine-tune persist per track.
- **A–B loops and Speed Ramp.** Set loop bounds with `I` / `O`, drag the `A` / `B` handles, or click **Loop section** on any checkpoint. Repeat behavior can be `Seamless`, `Gap` (`500–5000 ms`), or `Count-in` (`1–16` beats). Speed Ramp steps a loop from a starting tempo up to a target tempo by a chosen increment and repeat count, then holds, stops, or restarts the cycle.
- **Hands-free MIDI control.** Bind single keys, multi-note chords (configurable `0–500 ms` window, default `80 ms`), `CC64` / `CC66` / `CC67` pedals, and pedal + key combos to transport and loop actions. Bindings apply as global defaults with per-song overrides, disable, or reset. Ports reconnect automatically on hot-plug unless you click **Disconnect**.
- **Offline recovery and backups.** Missing or unmounted files stay in your library with their checkpoints intact. Use **Retry**, **Relocate file…**, or sibling-folder relinking when a drive returns or a folder moves. Library data exports and merge-imports as plain JSON.
- **Themes and output routing.** Switch between Dark Studio and Warm Paper Light, route audio to a pinned output device or follow the system default, and keep separate Track and Cue levels with per-track volume overrides.

## Keyboard shortcuts

Global shortcuts are ignored while a confirmation dialog is open or focus is inside inputs, dialogs, or menus. `Space` also yields to focused controls such as switches, menu items, and keyboard-focused buttons.

### Global

Single-key shortcuts (`Space`, `M`, `R`, `[`, `]`, `I`, `O`, `L`) require a ready track.

| Shortcut           | Action                                             |
| ------------------ | -------------------------------------------------- |
| `Cmd+O` / `Ctrl+O` | Open audio import dialog                           |
| `Cmd+M` / `Ctrl+M` | Toggle MIDI Map Mode                               |
| `Esc`              | Cancel armed MIDI capture, or exit MIDI Map Mode   |
| `Space`            | Play / Pause                                       |
| `M`                | Add checkpoint at playhead                         |
| `R`                | Restart active checkpoint (when checkpoints exist) |
| `[` / `]`          | Jump to prev / next checkpoint (when any exist)    |
| `I` / `O`          | Set loop start (`A`) / end (`B`) at playhead       |
| `L`                | Toggle A–B loop (when bounds are set)              |

### Focused timeline controls

| Control                       | Shortcut                               | Action                                       |
| ----------------------------- | -------------------------------------- | -------------------------------------------- |
| Waveform or overview scrubber | `ArrowLeft` / `ArrowRight`             | Scrub backward / forward 5 s                 |
| Waveform or overview scrubber | `Shift+ArrowLeft` / `Shift+ArrowRight` | Scrub backward / forward 15 s                |
| Waveform or overview scrubber | `Home` / `End`                         | Jump to start / end of track                 |
| Loop handle (`A` or `B`)      | `ArrowLeft` / `ArrowRight`             | Nudge bound backward / forward 100 ms        |
| Loop handle (`A` or `B`)      | `Shift+ArrowLeft` / `Shift+ArrowRight` | Nudge bound backward / forward 1 s           |
| Overview viewport resize edge | `ArrowLeft` / `ArrowRight`             | Resize window edge by 5 s (`Shift` for 15 s) |
| Overview viewport resize edge | `Home` / `End`                         | Move edge to track limit or minimum window   |

## Installing

Tagged releases attach native installers for **macOS**, **Windows**, and **Linux** to the corresponding [GitHub Release](https://github.com/ItsJennyFiggy/practice-bench/releases).

### First launch (unsigned builds)

Release installers are currently unsigned until Apple notarization and Windows code signing are configured, so your OS will warn you the first time you open the app.

- **macOS (Gatekeeper):** Try opening PracticeBench once and click **Done** to dismiss the warning. Open **System Settings → Privacy & Security**, scroll to **Security**, click **Open Anyway** next to PracticeBench, and confirm. (On older macOS versions, right-click → **Open** still works.)
- **Windows (SmartScreen):** Click **More info**, then **Run anyway**.

## Limitations & non-goals

PracticeBench intentionally stays small and local. A few things it does not do and does not plan to do:

- **Audio files only:** No DAW recording, destructive audio editing, or live instrument mixing.
- **No plugins or scripting:** No VST/AU hosting or custom user scripting runtime.
- **No stem separation:** Import externally split stems as separate track versions under a song.
- **No cloud accounts or streaming:** No backend server, cloud sync, Google Drive, Spotify, or Apple Music integration. Libraries stay local with portable JSON backups.
- **No standalone mobile apps yet:** Tablet music-stand use is planned through an opt-in LAN remote before any native mobile app.

### Roadmap

Planned future milestones are tracked in [GitHub Milestones](https://github.com/ItsJennyFiggy/practice-bench/milestones):

- `v1.5.0` — LAN Companion Mode (opt-in browser remote for a phone or tablet on the same network)
- `v2.0.0` — Local PDF sheet music viewer

## Building from source

### Prerequisites

- Rust `1.92+` (`stable` toolchain with `rustfmt` and `clippy`)
- Node.js `24+`
- [Tauri v2 OS prerequisites](https://v2.tauri.app/start/prerequisites/)

### Development & packaging

```sh
npm install
npm run tauri dev
```

Build a native installer:

```sh
npm run tauri build
```

### Verification

Run these checks locally before opening a pull request. Run `npm run build` before `cargo check --features custom-protocol` so `dist/` exists:

```sh
npm run format:check && npm run check && npm test && npm run build
npm run test:e2e
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo check --manifest-path src-tauri/Cargo.toml --locked --features custom-protocol
```

`npm run test:e2e` runs Playwright tests against **mocked IPC** (no audio or MIDI hardware required). To drive the compiled desktop binary end-to-end via WebDriver against an isolated temp data directory, run `npm run test:e2e:tauri`. For real USB audio and MIDI hardware checks, follow the [Hardware Verification Checklist](docs/HARDWARE_CHECKLIST.md).

## Documentation

- [docs/feature-map.md](docs/feature-map.md) — user-facing map of every primary surface and how to verify it
- [docs/HARDWARE_CHECKLIST.md](docs/HARDWARE_CHECKLIST.md) — automated pre-flight and manual hardware checklist
- [ARCHITECTURE.md](ARCHITECTURE.md) — module boundaries, IPC surface, and invariants
- [DESIGN.md](DESIGN.md) — design tokens, component contracts, and accessibility rules
- [CONTRIBUTING.md](CONTRIBUTING.md) — PR sizing, formatting, commits, and testing guidelines
- [SECURITY.md](SECURITY.md) — vulnerability reporting

Licensed under the [MIT License](LICENSE).
