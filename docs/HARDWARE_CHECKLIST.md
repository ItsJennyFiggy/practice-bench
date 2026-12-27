# Hardware Verification Checklist

A two-stage pre-release verification guide for **PracticeBench** on macOS with USB Audio and USB MIDI hardware. Complete **Part 1** before starting the physical pass in **Part 2**.

A digital piano such as the **Roland FP-60X** is used below as the example device, though any class-compliant USB Audio interface or USB MIDI controller/pedal works.

## Prerequisites

- macOS with Rust `1.92+`, Node.js `24+`, and [Tauri v2 OS prerequisites](https://v2.tauri.app/start/prerequisites/).
- One USB Audio output device (for example, digital piano speakers, audio interface, or headphones).
- One USB MIDI keyboard or controller (for example, a Roland FP-60X or MIDI keyboard with sustain/sostenuto/soft pedals).
- Sample local **FLAC**, **MP3**, **WAV**, and **OGG (Vorbis)** audio files (plus an optional test file on a removable volume or NAS share).

---

## Part 1 — Automated Pre-Flight (Run First)

Run these CLI checks before touching physical hardware to confirm Rust, frontend, mocked-IPC E2E, and desktop packaging are all green.

### Frontend & E2E

```sh
npm run format:check
npm run check
npm test
npm run test:e2e
npm run build
```

> `npm run test:e2e` runs Playwright smoke tests against **mocked IPC in Chromium** (no audio or MIDI hardware required).

### Rust

Run `npm run build` first so `dist/` exists for `--features custom-protocol`:

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo check --manifest-path src-tauri/Cargo.toml --locked --features custom-protocol
```

### Packaged Build Smoke Check

```sh
npm run tauri build
```

---

## Part 2 — Human-Only Hardware & Ears Pass (Run Second)

Launch the packaged app from `src-tauri/target/release/bundle/macos/PracticeBench.app`, then work through only the physical, auditory, and interactive checks that automated suites cannot replace.

> **macOS note:** Native CoreMIDI and CoreAudio listeners automatically detect USB MIDI topology changes and OS default audio output switches without requiring a manual refresh in **Settings**.

### Audio Playback, Metronome & Timing Feel

- [ ] Play, pause, and seek across local **FLAC**, **MP3**, **WAV**, and **OGG (Vorbis)** tracks without audible pops or clicks.
- [ ] Switch audio output devices (for example, built-in speakers ↔ USB Audio / digital piano) and confirm audio reroutes cleanly.
- [ ] **macOS default audio output switching:** with **System default** selected, change the macOS default output device in System Settings or Control Center (or plug/unplug headphones or USB audio) during active playback and confirm audio fades over and resumes automatically on the new default device with the active device and sample-rate readout updating immediately; then pin a specific output device and confirm changing the macOS default leaves the pinned stream untouched while updating the device list.
- [ ] **Metronome listening pass:** audition **Woodblock**, **Soft**, and **Digital** click sounds against real tracks across hardware sample rates (such as `44.1 kHz` and `48 kHz`), confirming distinct timbres, clear accent vs. regular beat contrast, crisp attack without clipping or harshness, and natural timing feel.
- [ ] Adjust live **Track** and **Metronome & cues** volume sliders and mute toggles independently during playback and confirm immediate audible balance changes.
- [ ] Test **Count-in** lead-in near `0:00` (including the pre-`0:00` pre-roll readout `Count-in -00:XX.X`) and toggle **Cue during playback** on vs. off against real music to verify timing feel.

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

- [ ] Verify the macOS **overlay titlebar** renders cleanly with hidden window title and unobstructed window controls, and confirm the window enforces minimum bounds (`960×640`).
- [ ] Test real Finder **drag-and-drop routing**:
  - [ ] Drop onto the **empty library** → imports as new song(s).
  - [ ] Drop onto the **open song stage** → adds as new version(s) of the active song.
  - [ ] Drop onto a specific **song row in the left rail** → adds as new version(s) of that target song.
- [ ] Compare **trackpad wheel-zoom** smoothness against a **mouse wheel** on the zoomed waveform, and pan smoothly using the overview waveform.
- [ ] Open the **right-click** context menu on a song and a version, rename each in place, and confirm names update immediately without modifying source filenames on disk.
- [ ] Click **Reveal in Finder** from a version action menu (left rail or stage header) and confirm Finder opens with the source audio file selected.
- [ ] Switch between **Dark Studio** and **Warm Paper Light** in **Settings → Appearance** and confirm instant waveform theme switching with clean contrast.
- [ ] Quit and relaunch the app and confirm the chosen theme (**Settings → Appearance**) and default **Track** / **Metronome & cues** volumes (**Settings → Practice defaults**) persist on startup.
- [ ] Navigate **Settings** tabs and confirm modal layout, spacing, and keyboard focus feel clean across window sizes (including near `960×640`).

### Optional: NAS Offline Recovery & JSON Backup

- [ ] Unmount a NAS/removable volume (or temporarily move an imported file) and refresh/select the track:
  - [ ] Confirm the **offline warning triangle** appears.
  - [ ] Restore the mount/file and click **Retry** to verify playback recovers.
  - [ ] Move the file to a new folder, use **Relocate file…** to relink it, and confirm **sibling-folder relink** offers to relink matching tracks in the same folder.
- [ ] In **Settings → Library & backups**, export a JSON backup with **Export library JSON…**, remove a song (or use a secondary library), and run **Import…** to confirm merge import restores missing songs/checkpoints while skipping existing ones.
