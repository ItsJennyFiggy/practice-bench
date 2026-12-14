# Architecture

PracticeBench separates deterministic Rust core engines from thin Tauri IPC marshaling and a reactive Svelte 5 studio shell:

```text
src-tauri/src/
├── audio/      # Playback state machine, sample clock, procedural metronome, decoding
├── midi/       # Raw MIDI parser, chord/pedal matcher, override resolver, device bridge
├── library/    # Domain model, SQLite migrations, read-only fingerprinting, sidecar I/O
└── commands/   # Thin Tauri IPC handlers (marshaling only, zero business logic)

src/
├── styles/     # Canonical DESIGN.md CSS custom properties (tokens.css)
├── lib/api.ts  # Single typed IPC boundary (mocked in Vitest & Playwright)
├── lib/        # Pure frontend utilities and Svelte 5 rune stores
└── components/ # Studio UI components styled strictly from DESIGN.md tokens
```

## Invariants (Smell -> Rule)

- **`audio/` isolation:** Zero Tauri, SQLite, or UI imports; deterministic unit tests without hardware streams.
- **`midi/` isolation:** Matcher and override resolution contain zero OS hardware calls and test via raw-byte fixtures.
- **`library/` media safety:** User audio files are strictly read-only in place; never move, modify, or rename user media on disk.
- **`library/` SQLite invariants:** Enforce `PRAGMA foreign_keys = ON`, `WAL` + `busy_timeout`, `CHECK (... IN (0, 1))` booleans, and `created_at`/`updated_at` on aggregate and media entities (`songs`, `tracks`) rather than child markers or config tables.
- **`commands/` thinness:** IPC handlers only marshal requests into core modules; zero business logic lives in `commands/`.
- **Single IPC seam:** Frontend stores and components communicate with Rust exclusively through `src/lib/api.ts`; keep `AppErrorCode` synchronized across Rust, `shared/ipc-error-codes.json`, and `src/lib/api.ts`.
- **Explicit Tauri v2 security:** Always configure a strict explicit CSP in `tauri.conf.json` (never `csp: null`) and explicitly allowlist every required window capability (never assume `core:default` includes window drag or resize actions).
- **Browser/Node TypeScript isolation:** Keep Node type definitions out of browser source (`tsconfig.app.json` vs `tsconfig.node.json`).
- **Opaque studio chrome:** Never use CSS `backdrop-filter` or translucent blur (avoids macOS WKWebView and Linux WebKitGTK regressions).
