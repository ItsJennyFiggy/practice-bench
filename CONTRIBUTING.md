# Contributing to PracticeBench

- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `chore:`, `docs:`).
- Target **≤ 500 non-generated lines changed** per PR (excluding lockfiles and binary assets) and fill out the **Mental Model Delta** in `.github/PULL_REQUEST_TEMPLATE.md`.
- Write **3–10 focused behavioral tests** per PR covering real state transitions and failure modes; avoid tautological tests on constants, getters, thin IPC wrappers, CSS rules, or third-party internals.
- Run `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `npm run check`, `npm test`, and `npm run build` before opening a PR.
