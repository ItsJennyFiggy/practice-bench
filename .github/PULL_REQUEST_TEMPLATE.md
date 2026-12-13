## Mental Model Delta

- **Modules changed & why:**
- **Invariants added/modified (`ARCHITECTURE.md`):** _(write `None` if unchanged)_
- **Behavioral tests proving the change:** _(write `N/A` if docs/config only)_

## Checklist

- [ ] Idiomatically formatted (`cargo fmt` / Prettier) and ≤ 500 non-generated lines changed (or split/justified)
- [ ] `cargo fmt --manifest-path src-tauri/Cargo.toml --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings`, and `cargo test --manifest-path src-tauri/Cargo.toml --locked` pass
- [ ] `npm run format:check`, `npm run check`, `npm test`, and `npm run build` pass
- [ ] Zero tautological tests or internal references committed
