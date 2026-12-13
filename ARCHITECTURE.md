# Architecture

```text
src-tauri/src/{audio,midi,library,commands}   # Core Rust engines + thin Tauri IPC marshaling
src/{styles/tokens.css,lib/api.ts,lib/,components/} # DESIGN.md tokens, typed IPC seam, Svelte 5 UI
```

## Invariants

- **`audio/` isolation:** Pure playback state machine, sample clock, decoding, and procedural metronome; zero Tauri, SQLite, or UI imports.
- **`midi/` isolation:** Parser, chord/pedal matcher, and override resolver contain zero OS hardware calls and test via raw-byte fixtures.
- **`library/` media safety:** User audio files remain strictly read-only in place; never move, modify, or rename user media on disk.
- **`commands/` thinness:** IPC handlers only marshal requests into core modules; zero business logic in `commands/`.
- **Single IPC seam:** Frontend stores and components communicate with Rust exclusively through `src/lib/api.ts`.
- **Opaque studio chrome:** Never use CSS `backdrop-filter` or translucent blur (prevents macOS WKWebView and Linux WebKitGTK regressions).
