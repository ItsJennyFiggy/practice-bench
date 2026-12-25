# Contributing to PracticeBench

## Issues & Milestones

- For quick exploratory fixes or small polish, feel free to open a pull request directly without creating an issue first.
- For deferred, planned, or multi-session work, open a GitHub Issue using the matching template under `.github/ISSUE_TEMPLATE/` (bug report, feature request, or engineering task). Larger efforts can be tracked as a parent issue split into sub-issues.
- Browse **Milestones** to see how planned work is grouped into upcoming releases.

## Pull Requests & Formatting

- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, `docs:`).
- Always format code idiomatically (`cargo fmt` and Prettier); never compress or hand-minify lines to satisfy a line-count limit.
- Target **≤ 500 non-generated lines changed** per behavioral PR (excluding lockfiles and binary assets). Pure mechanical file moves or extractions may exceed this target when splitting would obscure the move; otherwise split the work by concern into smaller PRs.
- Complete the **Mental Model Delta** in `.github/PULL_REQUEST_TEMPLATE.md` (`Modules changed & why`, `Invariants added/modified`, and `Behavioral tests proving the change`).

## Testing Policy

- Write **3–10 focused behavioral tests** per PR covering real state transitions, invariants, and failure modes.
- Avoid tautological tests on constants, trivial getters, thin IPC wrappers, CSS substring greps, mock mirrors, or third-party crate/library internals.

## Local Checks

Verify changes locally before opening a PR (run `npm run build` before `cargo check --features custom-protocol` so `dist/` exists):

```sh
npm run format:check
npm run check
npm test
npm run build
npm run test:e2e
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo check --manifest-path src-tauri/Cargo.toml --locked --features custom-protocol
```
