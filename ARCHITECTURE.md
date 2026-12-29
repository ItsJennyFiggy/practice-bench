# Architecture

PracticeBench separates deterministic Rust core engines from Tauri IPC handlers and a reactive Svelte 5 studio shell:

```text
src-tauri/
├── tauri.conf.json             # Explicit CSP, window bounds (1280×800 default, 1120×640 min), macOS overlay titlebar
├── capabilities/default.json   # Explicit Tauri v2 window & dialog capability allowlist
├── src/
│   ├── audio/                  # Playback state machine, sample clock, Signalsmith Stretch DSP (`stretcher.rs`), procedural metronome, decoding
│   ├── midi/                   # Raw MIDI parser, chord/pedal matcher, override resolver, device bridge
│   ├── library/                # Domain model, SQLite migrations, fingerprinting, relink, JSON backup I/O
│   └── commands/               # Tauri IPC handlers (65 commands across library, preferences, audio, midi)
└── tests/                      # Rust integration & IPC command-contract test suites

shared/
├── ipc-error-codes.json        # 14 AppErrorCode wire strings shared by Rust and TypeScript
├── chord-window-contract.json  # MIDI chord window min/max/default bounds shared by Rust and TypeScript
├── playback-dsp-contract.json  # Tempo ratio, pitch semitones, and fine-tune cents bounds shared by Rust and TypeScript
├── loop-ramp-contract.json     # A–B loop span/repeat/gap/count-in and Speed Ramp bounds shared by Rust and TypeScript
└── factory-defaults.json       # Audio, MIDI, and theme factory defaults shared by Rust and TypeScript

src/
├── App.svelte                  # Top-level studio shell composing domain controllers, modals, and layout chrome
├── styles/                     # Canonical DESIGN.md tokens (tokens.css) and shared row utilities (rows.css)
├── test/                       # Shared App shell test harness (used across App*.test.ts)
└── lib/
    ├── api.ts                  # Typed IPC bridge (65 commands, 3 dialog helpers, MIDI & audio event streams)
    ├── *-controller.svelte.ts  # Svelte 5 domain controllers (playback, workspace, midi-session)
    ├── stores/                 # Svelte 5 rune stores (library, transport, audio-settings, midi, midi-bindings, settings)
    ├── components/             # Studio UI components (including VolumeOutputPopover, ActionMenu, ConfirmDialog) styled strictly from DESIGN.md tokens
    └── *.ts / *.svelte.ts      # Frontend utilities & reactive helpers (keyboard shortcuts, native file drop, track-drag.svelte.ts, waveform math, MIDI capture/learn/trigger, dispatch feedback, preview session, contracts)

e2e/                            # Playwright smoke tests and mocked IPC harness
e2e-tauri/                      # WebdriverIO real-binary Tauri desktop E2E tests
scripts/                        # Local developer tooling (format.mjs, check-invariants.mjs, mutants-diff.mjs)
```

## Invariants (Smell -> Rule)

- **`audio/` isolation:** Zero Tauri, SQLite, or UI imports; deterministic unit tests without hardware streams.
- **`audio/` DSP clock & cue alignment:** `src-tauri/src/audio/stretcher.rs` encapsulates `signalsmith-stretch-rust` behind `AudioStretcher` (pre-allocated planar buffers, 1–16 channel stack slices, `block_samples + interval_samples` seek priming, and `output_latency()` pre-roll/feed compensation). `PlaybackRenderer::position_ms()` always reports source-audio milliseconds regardless of `tempo_ratio`, while metronome/cue clicks are synthesized and mixed outside the stretcher so clicks sound un-pitch-shifted at tempo-scaled wall-clock intervals aligned with heard stretched audio and full track tails.
- **`midi/` isolation:** Parser, chord/pedal matcher, and override resolution contain zero OS hardware calls and test via raw-byte fixtures (`bridge.rs` isolates `midir`).
- **`library/` media safety:** User audio files are strictly read-only in place; never move, modify, or rename user media on disk.
- **`library/` SQLite invariants:** Enforce `PRAGMA foreign_keys = ON`, `WAL` + `busy_timeout`, `CHECK (... IN (0, 1))` booleans, and `created_at`/`updated_at` on aggregate and media entities (`songs`, `tracks`) rather than child markers or config tables.
- **`commands/` thinness:** Keep domain rules in `audio/`, `midi/`, and `library/`; `commands/` handles IPC marshaling plus thin cross-module or OS orchestration (such as stale-load fencing, live MIDI event reconciliation, and OS reveal-in-file-manager).
- **Single IPC seam & shared contracts:** Frontend `invoke()`, `listen()`, and dialog calls go exclusively through `src/lib/api.ts` (the only direct Tauri webview hooks outside `api.ts` are native OS drag-and-drop via `@tauri-apps/api/webview` in `src/lib/native-file-drop.ts`, `data-tauri-drag-region` window dragging in `TransportDock.svelte`, and test-only `window.__TAURI_INTERNALS__.invoke` calls in `e2e-tauri/` for file-path commands whose native OS file pickers WebDriver cannot drive and read-only `get_transport_snapshot` polling during real-binary playback progression checks). Keep the 65 registered command names pinned 1:1 via `src-tauri/tests/ipc_command_contract.rs`, and keep `shared/ipc-error-codes.json`, `shared/chord-window-contract.json`, `shared/playback-dsp-contract.json`, `shared/loop-ramp-contract.json`, and `shared/factory-defaults.json` synchronized across Rust and TypeScript.
- **Explicit Tauri v2 security:** Always configure a strict explicit CSP in `src-tauri/tauri.conf.json` (never `csp: null`) and explicitly allowlist every required window and dialog capability in `src-tauri/capabilities/default.json` (never assume `core:default` includes window drag or resize actions).
- **Browser/Node TypeScript isolation:** Keep Node type definitions out of browser source (`tsconfig.app.json` vs. `tsconfig.node.json`, `tsconfig.e2e.json`, and `tsconfig.wdio.json`).
- **Opaque studio chrome:** Never use CSS `backdrop-filter` or translucent blur (avoids macOS WKWebView and Linux WebKitGTK regressions).
