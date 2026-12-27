# Feature Map

A user-POV map of PracticeBench's primary surfaces: how to reach each one and what proves it works. Pair this with `npm run test:visual` for scripted `1280×800` screenshot evidence across all `?preview=` routes in both light and dark themes (output: `test-results/screenshots/`).

## Surface Index

| Surface                                             | How to reach it                                                           | What proves it works                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [Empty & Import](#empty--import)                    | Launch with no library; drop audio or press `Cmd+O` / `Ctrl+O`            | Empty-state heading and import dropzone render; imported song appears in the rail                   |
| [Songs Rail & Drag/Drop](#songs-rail--dragdrop)     | Left rail lists all songs; drag audio onto the stage, rail, or a song row | Songs and versions render; drag/drop imports into the targeted song                                 |
| [Playback & Checkpoints](#playback--checkpoints)    | Select a track; press `Space` to play; `M` to add a checkpoint            | Transport dock shows play/pause state; checkpoints panel lists timed markers; `[` / `]` navigate    |
| [Volume & Output Popover](#volume--output-popover)  | Click the volume speaker icon in the transport dock                       | Popover shows Track/Cue sliders, mute toggles, click sound, and output device picker                |
| [MIDI Map & Learn/Trigger](#midi-map--learntrigger) | Press `Cmd+M` / `Ctrl+M` or click MIDI Map                                | Map Mode banner appears; bindings can be armed, learned from live MIDI input, and disabled per-song |
| [Offline Relink](#offline-relink)                   | Load a track whose file has moved; banner appears automatically           | Offline banner offers Retry, Relocate file…, and sibling relink suggestions                         |
| [Settings & JSON Backup](#settings--json-backup)    | Click the gear icon in the transport dock                                 | Settings modal shows audio/MIDI defaults, theme picker, and JSON export/import                      |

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

**Reach:** Select a track, then use the transport dock at the bottom. `Space` toggles play/pause, `M` adds a checkpoint at the playhead, `R` restarts the active checkpoint, `[` / `]` jump to previous/next checkpoint.

**Prove:**

- Play button toggles to Pause during playback; the waveform playhead advances.
- The Checkpoints panel (right inspector) lists named checkpoints with timestamps.
- Clicking a checkpoint seeks to its timestamp; the main timecode updates.
- Preview route: `?preview=workstation`.

## Volume & Output Popover

**Reach:** Click the speaker/volume icon in the transport dock to open the Volume & Output popover.

**Prove:**

- Track and Cue volume sliders adjust live mixer levels; mute toggles silence each channel.
- Click sound selector switches between Woodblock, Soft, and Digital.
- Output device picker lists available audio devices and switches the active output.
- Per-track volume overrides persist per track without altering global defaults.
- Preview route: `?preview=popover`.

## MIDI Map & Learn/Trigger

**Reach:** Press `Cmd+M` / `Ctrl+M` or click the MIDI Map button in the transport dock. In Map Mode, click any highlighted control or action row to arm it, then press a MIDI key, chord, pedal, or pedal + keys to bind.

**Prove:**

- MIDI Map Mode banner appears at the top; the inspector switches to the MIDI Mappings drawer.
- Arming an action shows `Press key, chord, or pedal + keys…`; incoming MIDI input binds the trigger.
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

**Reach:** Click the gear icon in the transport dock to open the Settings modal.

**Prove:**

- Practice defaults: default Track/Cue volumes for future sessions.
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
