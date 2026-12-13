# Agent & Contributor Guidelines

- **Standalone Public Repository:** Keep this repository 100% standalone and organization-agnostic. Never commit internal infrastructure references, private CI or workflow dependencies, proprietary hostnames, or internal issue-tracker IDs.
- **Module Boundaries:** Enforce strict separation across `src-tauri/src/{audio,midi,library,commands}` and `src/lib/api.ts` (see `ARCHITECTURE.md`).
- **Behavioral Testing:** Keep PRs focused (~3–10 behavior-driven tests per PR). Never add tautological tests for constants, getters, thin IPC wrappers, CSS rules, or third-party library internals.
- **PR Size & Mental Model Delta:** Target ≤ 500 non-generated LOC per PR and summarize modules changed, invariants updated, and verifying tests in the PR description.
- **Design System Contract:** Style strictly from `DESIGN.md` and `src/styles/tokens.css`. Never use `backdrop-filter`, pure `#000000` button ink, or `focus:ring-0`. Enforce `:focus-visible` outlines (`2px solid`), `11px` minimum font size, sentence-case UI labels, and `"tnum" 1, "zero" 1` on numeric readouts.
