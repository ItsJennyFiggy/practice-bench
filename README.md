# PracticeBench

Fast, local-first desktop music practice workstation built with Tauri v2 (Rust) and Svelte 5 (TypeScript). PracticeBench is designed to open local or network-mounted FLAC, MP3, and WAV files read-only in place with a sample-accurate metronome, checkpoints, and hands-free MIDI control.

> **Status:** Early development (`v0.1` in progress). Repository hygiene, architecture invariants, and design specifications are in place; the application scaffold and core audio/MIDI/library modules are being added incrementally.

## Development Prerequisites

- Rust `1.92+` (`stable` toolchain with `rustfmt` and `clippy`)
- Node.js `24+`
- [Tauri v2 OS prerequisites](https://v2.tauri.app/start/prerequisites/)

Once the application scaffold lands in the next PR:

```sh
npm install
npm run tauri dev
```

## Verification

Once the application scaffold is in place, run:

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run format:check && npm run check && npm test && npm run build
```

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — module boundaries and invariants
- [DESIGN.md](DESIGN.md) — canonical design tokens and visual contracts
- [design/DESIGN_DELTAS.md](design/DESIGN_DELTAS.md) — implementation overrides and accessibility guardrails
- [CONTRIBUTING.md](CONTRIBUTING.md) — PR sizing, formatting, Conventional Commits, and test policy
- [SECURITY.md](SECURITY.md) — vulnerability reporting

Licensed under the [MIT License](LICENSE).
