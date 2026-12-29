# Hardware Verification Checklist

A two-stage pre-release verification guide for **PracticeBench** across **macOS**, **Windows**, and **Linux** with USB Audio and USB MIDI hardware. Complete **Part 1** before starting the physical pass in **Part 2**.

A digital piano such as the **Roland FP-60X** is used below as the example device, though any class-compliant USB Audio interface or USB MIDI controller/pedal works.

## Prerequisites

- macOS, Windows, or Linux with Rust `1.92+`, Node.js `24+`, and [Tauri v2 OS prerequisites](https://v2.tauri.app/start/prerequisites/).
- One USB Audio output device (for example, digital piano speakers, audio interface, or headphones).
- One USB MIDI keyboard or controller (for example, a Roland FP-60X or MIDI keyboard with sustain/sostenuto/soft pedals).
- Sample local **FLAC**, **MP3**, **WAV**, and **OGG (Vorbis)** audio files (plus an optional test file on a removable volume or NAS share).

---

## Part 1 — Automated Pre-Flight (Run First)

Run these CLI checks before touching physical hardware to confirm Rust, frontend, mocked-IPC E2E, real-binary WebDriver E2E, and desktop packaging are all green.

### Frontend & E2E

```sh
npm run format:check
npm run check
npm test
npm run test:e2e
npm run build
```

> `npm run test:e2e` runs Playwright smoke tests against **mocked IPC in Chromium** (no audio or MIDI hardware required).

### Real Tauri Binary E2E (WebDriver)

```sh
npm run test:e2e:tauri
```

> `npm run test:e2e:tauri` builds the debug desktop binary with `--features custom-protocol,webdriver-test` (embedded WebDriver server via `tauri-plugin-wdio-webdriver`, never enabled in release builds) and drives the real Tauri app against an isolated temporary `PRACTICE_BENCH_DATA_DIR` covering empty launch + WAV import, playback + checkpoints, per-track volume override + reset, and JSON backup export/import round-trip.

### Rust

Run `npm run build` first so `dist/` exists for `--features custom-protocol`:

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo check --manifest-path src-tauri/Cargo.toml --locked --features custom-protocol
cargo check --manifest-path src-tauri/Cargo.toml --locked --features webdriver-test
```

### Packaged Build Smoke Check

```sh
npm run tauri build
```

---

## Part 2 — Human-Only Hardware & Ears Pass (Run Second)

Launch the packaged app (`PracticeBench.app` on macOS, the NSIS/MSI install or `practice-bench.exe` on Windows, or AppImage/deb binary on Linux), then work through the physical, auditory, and interactive checks that automated suites cannot replace.

> **macOS note:** Native CoreMIDI and CoreAudio listeners automatically detect USB MIDI topology changes and OS default audio output switches without requiring a manual refresh in **Settings**.

### Audio Playback, Metronome, DSP & Loops

- [ ] Play, pause, and seek across local **FLAC**, **MP3**, **WAV**, and **OGG (Vorbis)** tracks without audible pops or clicks.
- [ ] Switch audio output devices (for example, built-in speakers ↔ USB Audio / digital piano) and confirm audio reroutes cleanly.
- [ ] **macOS default audio output switching:** with **System default** selected, change the macOS default output device in System Settings or Control Center (or plug/unplug headphones or USB audio) during active playback and confirm audio fades over and resumes automatically on the new default device with the active device and sample-rate readout updating immediately; then pin a specific output device and confirm changing the macOS default leaves the pinned stream untouched while updating the device list.
- [ ] **Metronome listening pass:** audition **Woodblock**, **Soft**, and **Digital** click sounds against real tracks across hardware sample rates (such as `44.1 kHz` and `48 kHz`), confirming distinct timbres, clear accent vs. regular beat contrast, crisp attack without clipping or harshness, and natural timing feel.
- [ ] **Tempo & Pitch DSP listening check:** adjust **Speed** (`0.50x`–`1.50x`), **Transpose** (`-12` to `+12` semitones), and **Fine tune** (`-50` to `+50` cents) during active playback and confirm clean time-stretching/pitch-shifting without zipper noise, drift, or metronome desync, then reset back to `1.00x / 0 st / 0 ¢`.
- [ ] **A–B Loops & Speed Ramp trainer:** set an **A–B** loop region on the waveform, verify seamless wrap with **Immediate**, **Gap**, and **Count-in** repeat modes, enable **Speed Ramp** (for example `70% → 100%` in `+5%` steps every 2 repeats), and confirm speed increments cleanly at loop boundaries and honors the chosen completion behavior.
- [ ] Adjust live **Track** and **Metronome & cues** volume sliders and mute toggles independently during playback and confirm immediate audible balance changes.
- [ ] Test **Count-in** lead-in near `0:00` (including the pre-`0:00` pre-roll readout `-00:XX.X` in the top transport bar timecode, with no floating badge over the waveform) and toggle **Cue during playback** on vs. off against real music to verify timing feel.

### USB MIDI Controller & Hot-Plug

- [ ] With a class-compliant USB MIDI controller connected (for example, **Roland FP-60X**), enter MIDI Map Mode and bind:
  - [ ] A **single-key** trigger.
  - [ ] A **multi-note chord** trigger (2+ keys pressed within the default `80 ms` chord window).
  - [ ] Standard pedals: **Sustain (CC64)**, **Sostenuto (CC66)**, and **Soft Pedal (CC67)**.
- [ ] Bind an action in **Global Defaults**, then switch to **This Song** to verify a per-song override, **Disable**, and **Reset** back to the global default.
- [ ] Exit MIDI Map Mode and trigger a bound action in normal mode; confirm **Active MIDI Trigger** feedback renders (dock button pulse, bottom-bar status-dot flash, and momentary action-bar echo).
- [ ] **macOS USB MIDI unplug/replug:** physically unplug the USB MIDI cable while running and confirm the UI transitions immediately to **Disconnected** without manually refreshing in **Settings**, then replug and confirm the preferred port **auto-reconnects** immediately and reappears in the port list.
- [ ] **Explicit Disconnect latch:** click **Disconnect** in Settings and confirm the connection stays **Disconnected** across background ticks and port-list refreshes until you explicitly reselect a port.

### Input, Visual & UI Feel

- [ ] Verify the macOS **overlay titlebar** renders cleanly with hidden window title and unobstructed window controls, and confirm the window enforces minimum bounds (`1120×640`).
- [ ] Test real Finder **drag-and-drop routing**:
  - [ ] Drop onto the **empty library** → imports as new song(s).
  - [ ] Drop onto the **open song stage** → adds as new version(s) of the active song.
  - [ ] Drop onto a specific **song row in the left rail** → adds as new version(s) of that target song.
- [ ] Compare **trackpad wheel-zoom** smoothness against a **mouse wheel** on the zoomed waveform, and pan smoothly using the overview waveform.
- [ ] Open the **right-click** context menu on a song and a version, rename each in place, and confirm names update immediately without modifying source filenames on disk.
- [ ] Click **Reveal in Finder** from a version action menu (left rail or stage header) and confirm Finder opens with the source audio file selected.
- [ ] Switch between **Dark Studio** and **Warm Paper Light** in **Settings → Appearance** and confirm instant waveform theme switching with clean contrast.
- [ ] Quit and relaunch the app and confirm the chosen theme (**Settings → Appearance**) and default **Track** / **Metronome & cues** volumes (**Settings → Practice defaults**) persist on startup.
- [ ] Navigate **Settings** tabs and confirm modal layout, spacing, and keyboard focus feel clean across window sizes (including near `1120×640`).

### Optional: NAS Offline Recovery & JSON Backup

- [ ] Unmount a NAS/removable volume (or temporarily move an imported file) and refresh/select the track:
  - [ ] Confirm the **offline warning triangle** appears.
  - [ ] Restore the mount/file and click **Retry** to verify playback recovers.
  - [ ] Move the file to a new folder, use **Relocate file…** to relink it, and confirm **sibling-folder relink** offers to relink matching tracks in the same folder.
- [ ] In **Settings → Library & backups**, export a JSON backup with **Export library JSON…**, remove a song (or use a secondary library), and run **Import…** to confirm merge import restores missing songs/checkpoints while skipping existing ones.

---

## Part 3 — Platform-Specific Manual Verification (Windows & Linux)

Run `npm run test:e2e:tauri` on the target OS first to verify the compiled desktop binary, IPC, and SQLite end-to-end, then complete the platform-specific hardware and native WebView checks below.

### Windows (WebView2 / WASAPI / WinMM)

- [ ] **Automated binary E2E:** run `npm run test:e2e:tauri` on Windows and confirm all 4 core journeys pass against the compiled `.exe`.
- [ ] **Audio output switching (WASAPI):** play a track, switch between speakers/headphones and a USB Audio interface in **Volume & output**, and verify clean rerouting without buffer underruns or stale sample-rate readouts; verify behavior when changing the Windows default playback device while **System default** is selected.
- [ ] **USB MIDI hot-plug & disconnect (WinMM):** bind a key, chord, and sustain pedal in MIDI Map Mode, trigger actions in normal mode, unplug and replug the USB MIDI controller, verify port recovery (via polling/refresh), and confirm the **Disconnect** latch stays disconnected until a port is explicitly reselected.
- [ ] **Native WebView2 pointer & focus:** verify Pointer Events track dragging (reordering versions and dragging tracks onto another song in the left rail), wheel-zoom and overview panning on the waveform, keyboard `:focus-visible` outlines, Escape-to-close popovers/modals, minimum window bounds (`1120×640`), and **Reveal in Explorer**.
- [ ] **Tempo/Pitch DSP & A–B Loops / Speed Ramp:** perform an ears-on listening pass at `0.75x`, `1.25x`, and transposed pitch (`±2` semitones), and run a multi-step **Speed Ramp** inside an **A–B** loop with **Count-in** and **Gap** modes to confirm steady timing on WASAPI.

### Linux (WebKitGTK / ALSA-PipeWire / ALSA-MIDI)

- [ ] **Automated binary E2E:** run `npm run test:e2e:tauri` on Linux and confirm all 4 core journeys pass against the compiled binary.
- [ ] **Audio output switching (PipeWire / PulseAudio / ALSA):** play a track, switch audio output sinks/devices in **Volume & output**, and verify clean audio routing and sample-rate reporting across built-in and USB Audio outputs.
- [ ] **USB MIDI hot-plug & disconnect (ALSA Sequencer):** connect a class-compliant USB MIDI controller, bind a key, chord, and pedal in MIDI Map Mode, unplug and replug the controller to confirm port list reconciliation and reconnection, and verify the explicit **Disconnect** latch holds until a port is reselected.
- [ ] **Native WebKitGTK pointer & focus:** verify Pointer Events track dragging (reordering and moving versions across songs), wheel-zoom and overview panning on the waveform, keyboard `:focus-visible` outlines, modal/popover focus trapping and Escape handling, minimum window bounds (`1120×640`), and file-manager reveal.
- [ ] **Tempo/Pitch DSP & A–B Loops / Speed Ramp:** perform an ears-on listening pass across tempo/pitch changes and run an **A–B** loop with **Speed Ramp** (**Immediate**, **Gap**, and **Count-in** modes) to confirm glitch-free playback and click alignment on PipeWire/ALSA.
