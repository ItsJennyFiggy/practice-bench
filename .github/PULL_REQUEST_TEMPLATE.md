## Mental Model Delta

- **Modules changed & why:**
- **Invariants added/modified (`ARCHITECTURE.md`):** _(write `None` if unchanged)_
- **Behavioral tests proving the change:** _(write `N/A` if docs/config only)_

## Checklist

- [ ] Idiomatically formatted (`cargo fmt` / Prettier) and ≤ 500 non-generated lines changed (or split/justified)
- [ ] `cargo fmt --manifest-path src-tauri/Cargo.toml --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings`, `cargo test --manifest-path src-tauri/Cargo.toml --locked`, and `cargo check --manifest-path src-tauri/Cargo.toml --locked --features custom-protocol` pass
- [ ] `npm run format:check`, `npm run check`, `npm test`, `npm run build`, and `npm run test:e2e` pass
- [ ] Zero tautological tests or internal references committed
