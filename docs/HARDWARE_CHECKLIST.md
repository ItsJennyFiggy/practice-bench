# Hardware Verification Checklist (v0.1)

A practical pre-release manual verification pass for **PracticeBench v0.1** on macOS with USB Audio and USB MIDI hardware.

A digital piano such as the **Roland FP-60X** is used below as the example device, though any class-compliant USB Audio interface or USB MIDI controller/pedal works.

## Prerequisites

- macOS with Rust `1.92+`, Node.js `24+`, and [Tauri v2 OS prerequisites](https://v2.tauri.app/start/prerequisites/).
- One USB Audio output device (for example, digital piano speakers, audio interface, or headphones).
- One USB MIDI keyboard or controller (for example, a Roland FP-60X or MIDI keyboard with sustain/sostenuto/soft pedals).
- Sample local **FLAC**, **MP3**, and **WAV** audio files, plus at least one test file on a removable volume or NAS share.

---

## 1. Build & Packaged App Launch

- [ ] Run `npm run tauri build` locally and confirm it completes without errors.
- [ ] Launch the packaged app from `src-tauri/target/release/bundle/macos/PracticeBench.app`.
- [ ] Verify the macOS **overlay titlebar** renders cleanly with hidden window title and unobstructed window controls.
- [ ] Verify the initial window opens around `1280×800`, resizes smoothly, and enforces the minimum bounds (`960×640`).
- [ ] Open **Settings → Appearance**, switch between **Dark Studio** and **Warm Paper Light**, quit and relaunch the app, and confirm the chosen theme persists.

## 2. Audio Import & Read-Only Library

- [ ] Import **FLAC**, **MP3**, and **WAV** files from local storage and from a NAS-mounted/removable volume. Confirm playback and waveforms load without copying, moving, or modifying the source files on disk.
- [ ] Test drag-and-drop routing:
  - [ ] Drop onto the **empty library** → imports as new song(s).
  - [ ] Drop onto the **open song stage** → adds as new version(s) of the active song.
  - [ ] Drop onto a specific **song row in the left rail** → adds as new version(s) of that target song.
- [ ] Rename a **song** and a **version** in place; confirm the names update immediately in the app and the original audio filenames on disk are untouched.
- [ ] Remove the **last remaining track** of a song; confirm the confirmation dialog warns about removing the song atomically and removes both cleanly on confirmation.

## 3. Audio Engine, Metronome & Cues

- [ ] Switch **audio output devices** (for example, built-in speakers ↔ USB Audio / digital piano) in Settings or the transport output picker and confirm audio reroutes cleanly.
- [ ] Adjust the live **Track** and **Metronome & cues** volume sliders and mute toggles in the transport dock popover; confirm immediate audible changes during playback.
- [ ] Open **Settings → Practice defaults**, adjust default **Track** and **Metronome & cues** volumes, quit and relaunch, and confirm the persisted defaults apply on startup.
- [ ] Switch the metronome click sound between **Woodblock**, **Soft**, and **Digital** and confirm each sounds distinct and in time.
- [ ] Adjust **Track BPM** directly and via **Tap** tempo; confirm the metronome grid updates to the new tempo.
- [ ] Create a checkpoint near the start of a track (including near `0:00`) and test:
  - [ ] Checkpoint **BPM override** (and checkpoint **Tap** tempo).
  - [ ] **Count-in** lead-in, including pre-`0:00` pre-roll readout (`Count-in -00:XX.X`) before audio begins.
  - [ ] **Cue during playback** toggle on vs. off while playing past the checkpoint.

## 4. USB MIDI, MIDI Map Mode & Hot-Plug

- [ ] Connect your USB MIDI device (for example, Roland FP-60X) and confirm it appears in **Settings** and the **MIDI Map Mode** input selector.
- [ ] Press `Cmd+M` (or click **MIDI Map**) to enter MIDI Map Mode. Confirm pressing `Esc` cancels an armed capture first, then exits MIDI Map Mode on a second `Esc`.
- [ ] Verify the **80 ms chord window** (configurable `0–500 ms` in **Settings**):
  - [ ] Bind a single-note trigger and confirm it fires cleanly.
  - [ ] Bind a **multi-note chord (2+ keys)** trigger (for example, `A0 + B♭0`) and confirm pressing the keys within the window triggers the bound action rather than a single note.
- [ ] Bind and trigger standard pedals: **Sustain (CC64)**, **Sostenuto (CC66)**, and **Soft Pedal (CC67)**.
- [ ] Test **Global Defaults** vs. **This Song** overrides:
  - [ ] Bind an action in **Global Defaults** and confirm it works across songs.
  - [ ] Switch to **This Song**, override an action, **Disable** another for that song, and **Reset** back to the global default.
- [ ] Exit MIDI Map Mode and trigger a bound action in normal mode; confirm the **Active MIDI Trigger** feedback renders (dock button pulse, bottom-bar status-dot flash, and momentary action-bar echo).
- [ ] **Hot-plug:** physically unplug the USB MIDI cable while running, confirm the UI transitions to **Disconnected** cleanly without crashing or stalling, then replug and confirm the preferred port **auto-reconnects**.
- [ ] **Explicit Disconnect latch:** click **Disconnect** in Settings, refresh the port list and enter/exit MIDI Map Mode, and confirm the connection stays **Disconnected** across refreshes until you explicitly select a port again.

## 5. Offline Recovery & JSON Backup

- [ ] Unmount the NAS/removable volume or temporarily move an imported audio file, then refresh/select it:
  - [ ] Confirm the track displays the **offline warning triangle** indicator.
  - [ ] Restore the file/mount and click **Retry**; confirm the track recovers and plays again.
  - [ ] Move the file to a new folder, click **Relocate file…**, select the moved file, and confirm it relinks cleanly.
  - [ ] If other tracks were moved into the same folder, confirm **sibling-folder relink** offers to relink matching tracks.
- [ ] Open **Settings → Library & backups**:
  - [ ] Click **Export library JSON…** and save a backup file.
  - [ ] Remove a song (or start from a secondary library) and click **Import…** with that JSON file.
  - [ ] Confirm merge import restores missing songs/checkpoints and skips songs already in the library, reporting an accurate summary count.
