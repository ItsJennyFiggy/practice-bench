# PracticeBench

Fast, local-first desktop music practice workstation built with Tauri v2 (Rust) and Svelte 5 (TypeScript). Opens local or network-mounted FLAC, MP3, and WAV files read-only in place with a sample-accurate metronome, checkpoints, and hands-free MIDI control.

## Development & Verification

Prerequisites: Rust (`stable` with `rustfmt` and `clippy`), Node.js 24+, and Tauri v2 OS prerequisites.

```sh
npm install && npm run tauri dev
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
npm run check && npm test && npm run build
```

See [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md), and [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under [MIT](LICENSE).
