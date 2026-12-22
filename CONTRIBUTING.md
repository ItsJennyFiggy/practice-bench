# Contributing to PracticeBench

## Issues & Milestones

- For quick exploratory fixes or small polish, feel free to open a pull request directly without creating an issue first.
- For deferred, planned, or multi-session work, open a GitHub Issue using the matching template under `.github/ISSUE_TEMPLATE/` (bug report, feature request, or engineering task). Larger efforts can be tracked as a parent issue split into sub-issues.
- Browse **Milestones** to see how planned work is grouped into upcoming releases.

## Pull Requests & Formatting

- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, `docs:`).
- Always format code idiomatically (`cargo fmt` and Prettier); never compress or hand-minify lines to satisfy a line-count limit.
- Target **≤ 500 non-generated lines changed** per PR (excluding lockfiles and binary assets). If an idiomatically formatted diff exceeds ~500 lines, split the work by concern into smaller PRs.
- Complete the **Mental Model Delta** in `.github/PULL_REQUEST_TEMPLATE.md` (`Modules changed & why`, `Invariants added/modified`, and `Behavioral tests proving the change`).

## Testing Policy

- Write **one focused behavioral test (`it()` / `#[test]`) per invariant, failure mode, or cohesive stateful flow**. Multiple assertions in one test are encouraged when verifying coupled outputs of a single transition (e.g., DOM + ARIA + persistence); do **not** pack unrelated preconditions or mid-test global mocks into a compound `"A, B, and C"` test just to reduce test count.
- **Right-size by layer:** Keep Rust unit tests and Vitest/Svelte component tests atomic and fast; reserve multi-step user journeys for Rust integration tests (`tests/*.rs`) and Playwright E2E specs (using `test.step()`).
- Avoid tautological tests on constants, trivial getters, thin IPC wrappers, CSS substring greps, mock mirrors, or third-party crate/library internals.
- Typical focused PRs land around **3–12 behavioral tests**; if a change requires significantly more, split the PR by concern rather than merging unrelated assertions into fewer tests.

## Local Checks

Verify changes locally before opening a PR:

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run format:check
npm run check
npm test
npm run build
```
