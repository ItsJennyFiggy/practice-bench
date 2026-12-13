# Contributing to PracticeBench

## Pull Requests & Formatting

- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, `docs:`).
- Always format code idiomatically (`cargo fmt` and Prettier); never compress or hand-minify lines to satisfy a line-count limit.
- Target **≤ 500 non-generated lines changed** per PR (excluding lockfiles and binary assets). If an idiomatically formatted diff exceeds ~500 lines, split the work by concern into smaller PRs.
- Complete the **Mental Model Delta** in `.github/PULL_REQUEST_TEMPLATE.md` (`Modules changed & why`, `Invariants added/modified`, and `Behavioral tests proving the change`).

## Testing Policy

- Write **3–10 focused behavioral tests** per PR covering real state transitions, invariants, and failure modes.
- Avoid tautological tests on constants, trivial getters, thin IPC wrappers, CSS substring greps, mock mirrors, or third-party crate/library internals.

## Local Checks

Once the application scaffold is present, verify changes locally before opening a PR:

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run format:check
npm run check
npm test
npm run build
```
