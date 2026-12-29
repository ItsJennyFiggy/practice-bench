# Feature Map

A user-POV map of PracticeBench's primary surfaces: how to reach each one and what proves it works. Pair this with `npm run test:visual` for scripted `1280×800` screenshot evidence across all `?preview=` routes in both light and dark themes (output: `test-results/screenshots/`).

## Surface Index

| Surface                                                            | How to reach it                                                            | What proves it works                                                                                |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [Empty & Import](#empty--import)                                   | Launch with no library; drop audio or press `Cmd+O` / `Ctrl+O`             | Empty-state heading and import dropzone render; imported song appears in the rail                   |
| [Songs Rail & Drag/Drop](#songs-rail--dragdrop)                    | Left rail lists all songs; drag audio onto the stage, rail, or a song row  | Songs and versions render; drag/drop imports into the targeted song                                 |
| [Playback & Checkpoints](#playback--checkpoints)                   | Select a track; press `Space` to play; `M` to add a checkpoint             | Top transport bar shows play/pause state; checkpoints panel lists timed markers; `[` / `]` navigate |
| [Tempo & Pitch](#tempo--pitch)                                     | Tempo and Pitch controls in the top transport bar                          | Speed/BPM readout, inline editing, reset, and pitch/fine-tune popover adjust playback and persist   |
| [A–B Loops & Speed Ramp](#ab-loops--speed-ramp)                    | `I` / `O`, `Loop A–B` split button, `Speed Ramp` toggle, or `Loop section` | Loop bounds drag on the timeline, repeat modes apply, and Speed Ramp increments tempo across passes |
| [Beat-Grid & Checkpoint Dragging](#beat-grid--checkpoint-dragging) | Beat-grid toggle in Checkpoints panel; waveform and overview timeline      | Beat grid draws on the waveform; checkpoints drag in time; overview lens resizes and wheel zooms    |
| [Volume & Output Popover](#volume--output-popover)                 | Click the volume speaker icon in the top transport bar                     | Popover shows Track/Cue sliders, mute toggles, click sound, and output device picker                |
| [MIDI Map & Learn/Trigger](#midi-map--learntrigger)                | Press `Cmd+M` / `Ctrl+M` or click MIDI Map                                 | Map Mode banner appears; bindings learn keys, chords, pedals, and pedal + key combos                |
| [Offline Relink](#offline-relink)                                  | Load a track whose file has moved; banner appears automatically            | Offline banner offers Retry, Relocate file…, and sibling relink suggestions                         |
| [Settings & JSON Backup](#settings--json-backup)                   | Click the gear icon in the top transport bar                               | Settings modal shows audio/MIDI defaults, theme picker, and JSON export/import                      |

## Empty & Import

**Reach:** Launch PracticeBench with an empty library, or delete all songs. The center stage shows the empty-state dropzone.

**Prove:**

- Heading `Drop audio files to start` is visible with subtitle `FLAC, MP3, WAV, or OGG`.
- Clicking **Import audio…** (or pressing `Cmd+O` / `Ctrl+O`) opens a file picker; selecting a file imports it as a new song.
- Dragging audio files onto the dropzone imports them.
- Preview route: `?preview=empty`.

## Songs Rail & Drag/Drop

**Reach:** The left rail lists every song in the library. Each song expands to show its track versions. Drag audio files from the OS onto empty rail space (imports as a new song), onto a specific song row (adds a version to that song), or onto the stage (adds a version to the open song, or imports as a new song when no song is open).

**Prove:**

- Songs render with title and version count; the active song is highlighted.
- Expanded songs show version rows in the left rail, while version tabs appear in the stage header; clicking either switches the active track.
- Drag-over states highlight valid drop targets.
- Preview route: `?preview=workstation`.

## Playback & Checkpoints

**Reach:** Select a track, then use the top transport bar. `Space` toggles play/pause, `M` adds a checkpoint at the playhead, `R` restarts the active checkpoint, `[` / `]` jump to previous/next checkpoint.

**Prove:**

- Play button toggles to Pause during playback; the waveform playhead advances.
- The Checkpoints panel (right inspector) lists named checkpoints with timestamps.
- Clicking a checkpoint seeks to its timestamp; the main timecode updates.
- Preview route: `?preview=workstation`.

## Tempo & Pitch

**Reach:** Use the **Tempo** and **Pitch** controls in the top transport bar once a track is loaded.

**Prove:**

- **Tempo** shows percentage speed (`30%–150%`) alongside effective BPM when the active checkpoint or track has a BPM. Use `−` / `+` (hold `Shift` for `1%` steps), drag or click the readout to edit inline, double-click the readout or click the trailing `×` button to reset to `100%`.
- **Pitch** steps semitones (`-12` to `+12`) directly with `−` / `+`, and clicking the readout opens the **Pitch & Fine-tune** popover for fine-tuning (`-50` to `+50` cents) and reset.
- Tempo, pitch, and fine-tune changes apply live during playback and persist per track across restarts and track switches.
- Preview route: `?preview=workstation`.

## A–B Loops & Speed Ramp

**Reach:** Press `I` / `O` at the playhead to place loop bounds, click **Loop section** on any checkpoint card, or use the **Loop A–B** split button and **Speed Ramp** button in the top transport bar.

**Prove:**

- Pressing `L` or clicking **Loop A–B** toggles looping on/off; disabling keeps the bounds ghosted on the timeline.
- Drag the `A` and `B` badges on the loop lane (or focus them and use `ArrowLeft` / `ArrowRight`, `Shift` for 1 s steps) to adjust bounds. Seeking past `B` disarms Speed Ramp and lets playback continue freely while keeping Loop A–B enabled and its bounds intact; seeking at or before `B` keeps looping armed.
- The Loop settings popover configures repeat mode (`Seamless`, `Gap` `500–5000 ms`, or `Count-In` `1–16` beats).
- Opening **Speed Ramp** reveals start/target/step/repeats controls, bump mode (`Count-in`, `Gap`, or `Seamless`), completion mode (`Hold tempo`, `Stop playback`, or `Restart cycle`), and a live pass readout. Ramp settings lock while playing and pause-edit safely.
- Preview route: `?preview=workstation`.

## Beat-Grid & Checkpoint Dragging

**Reach:** Use the **Show beat grid on waveform** toggle at the top of the Checkpoints panel, drag checkpoint flags along the waveform checkpoint lane, resize the overview lens edges, or scroll/pinch over the zoomed waveform.

**Prove:**

- Enabling the beat grid draws beat lines from track/checkpoint BPM across the waveform; the toggle persists across sessions.
- Dragging a checkpoint flag in the lane updates its timestamp smoothly and persists on drop; clicking without dragging still seeks.
- Dragging the overview lens handles (or using `ArrowLeft` / `ArrowRight`, `Home`, `End` when focused) resizes the zoomed viewport.
- Continuous pinch/wheel scrolling over the waveform zooms or pans according to **Vertical scroll on waveform** (`Zoom timeline` or `Pan timeline`) in **Settings → Practice defaults**.
- Preview route: `?preview=workstation`.

## Volume & Output Popover

**Reach:** Click the speaker/volume icon in the top transport bar to open the Volume & Output popover.

**Prove:**

- Track and Cue volume sliders adjust live mixer levels; mute toggles silence each channel.
- Click sound selector switches between Woodblock, Soft, and Digital.
- Output device picker lists available audio devices and switches the active output.
- Per-track volume overrides persist per track without altering global defaults.
- Preview route: `?preview=popover`.

## MIDI Map & Learn/Trigger

**Reach:** Press `Cmd+M` / `Ctrl+M` or click **MIDI Map** in the top transport bar. In Map Mode, click any highlighted control or action row to arm it, then press a MIDI key, chord, pedal (`CC64`/`CC66`/`CC67`), or pedal + key combo (`CC64`/`CC66`/`CC67` held with a note or chord) to bind.

**Prove:**

- MIDI Map Mode banner appears at the top; the inspector switches to the MIDI Mappings drawer.
- Arming an action shows `Press key, chord, or pedal + keys…`; incoming MIDI input binds single keys, chords, pedals, or pedal + key combos.
- Global bindings apply to all songs; per-song overrides can disable or rebind specific actions.
- In normal mode, bound MIDI triggers fire actions with visual dispatch feedback (status-dot pulse, action-bar echo).
- Preview route: `?preview=midi-map`.

## Offline Relink

**Reach:** When the active track's audio file is missing (moved, renamed, or unmounted), an offline banner appears automatically below the stage header.

**Prove:**

- Banner shows `Audio file offline:` with the truncated file path.
- **Retry** re-checks the file; **Relocate file…** opens a picker to point to the new location.
- If sibling files are found in the same folder, a toast offers **Relink all**.
- Checkpoints are preserved while the track is offline.
- Preview route: `?preview=offline`.

## Settings & JSON Backup

**Reach:** Click the gear icon in the top transport bar to open the Settings modal.

**Prove:**

- Practice defaults: default Track/Cue volumes for future sessions and **Vertical scroll on waveform** (`Zoom timeline` / `Pan timeline`).
- Audio: click sound and output device selection.
- MIDI: port selection, disconnect, and chord window (`0–500 ms`, default `80 ms`).
- Appearance: Dark Studio and Warm Paper Light theme picker.
- Library: JSON export writes a portable backup; JSON import merges a backup into the current library.
- Preview route: `?preview=settings`.

## Scripted Visual Verification

```sh
npm run test:visual
```

Captures deterministic `1280×800` screenshots for every preview route in both light and dark themes into `test-results/screenshots/` (gitignored). Files are named `<mode>-<theme>.png` (e.g. `empty-light.png`, `workstation-dark.png`).

Preview routes are only active in dev mode (`npm run dev`) and never touch real user library data — they render from in-memory fixtures.
