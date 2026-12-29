# Agent & Contributor Guidelines

## Standalone Public Repository

- Keep this repository 100% standalone and organization-agnostic.
- Never commit internal infrastructure references, private CI or workflow dependencies, proprietary hostnames, or internal issue-tracker IDs.
- Public text — commit messages, PR titles, PR bodies, and documentation — uses plain behavioral language only: no internal review-artifact IDs, no decision labels, and no internal plan or slice numbering.
- Keep all public documentation self-contained and truthful to what is currently implemented.

## Module Boundaries & Automated Checks

- Enforce strict separation across `src-tauri/src/{audio,midi,library,commands}` and `src/lib/api.ts` (see `ARCHITECTURE.md`).
- `npm run check` runs `scripts/check-invariants.mjs` (UI/WebView bans, Tauri/SQLite/`localStorage` boundaries, and fragile timer test checks) alongside Svelte and TypeScript checks, and `src-tauri/Cargo.toml` enforces Rust/Clippy lints (`clippy ... -D warnings`). Do not duplicate those checks manually in PR checklists.
- Whenever adding or renaming a Rust `AppErrorCode`, update `shared/ipc-error-codes.json` and `src/lib/api.ts` (enforced by both `cargo test` and `npm test`). Keep `shared/chord-window-contract.json`, `shared/factory-defaults.json`, and `src-tauri/tests/ipc_command_contract.rs` synchronized whenever MIDI chord-window bounds, factory defaults, or registered IPC command names change.

## PR Craft & Readability

- Always format code idiomatically (`cargo fmt`, Prettier); never hand-compress lines to fit a LOC budget.
- Target ≤ 500 non-generated LOC per behavioral PR (split by concern when larger). Pure mechanical file moves or extractions may exceed this target when splitting would obscure the move.
- Fill out the Mental Model Delta (write `None` or `N/A` for inapplicable bullets instead of forcing filler).
- Run an independent review (logic correctness, concurrency/state races, security/stack practices, UX/accessibility, and tests) with the full test suite at the PR head in an isolated worktree before requesting merge. Focus targeted probes on concurrency branches, state transitions, and SQL/IPC wiring.
- For Rust changes, `npm run test:mutants:diff` provides optional local diff-scoped mutation checking (uses `cargo-mutants` with `src-tauri/.cargo/mutants.toml`; not a blocking CI gate).
- Audit every PR's tests against a 5-point checklist: (1) mock contracts match real module exports, (2) every clause in a test title maps to a fallible assertion, (3) negative assertions await quiescence and absence-only tests include a positive control, (4) dispatched events carry realistic browser properties and handle happy-dom gaps explicitly, and (5) global stubs are restored unconditionally and `mockResolvedValueOnce` chains are calibrated.
- Verify that every new component prop has a production caller; drive real UI triggers in tests rather than adding test-only props.

## Issue & Project Hygiene

- Immediate exploratory fixes and quick polish do not need an issue or board card — open a PR directly.
- Use GitHub Issues (with milestones and sub-issues) as the single source of truth for deferred, multi-session, or planned work.
- Update Project board status only at human/agent handoff boundaries (`Ready` → `In progress` → `Needs human` or `Ready to merge`; let `Closes #N` auto-move items to `Done` on merge). Keep internal implement/review/fix loops inside `In progress`.

## Merge Policy

- Stacked PRs are merged with GitHub's native whole-stack squash: merging a contiguous group or the whole stack at once runs as one coordinated bottom-up operation producing one squash commit per PR (not one giant commit), under the Protect Main branch ruleset (linear history required; the sole strict required status check is `ci-gate`, which requires `changes` and `format` to succeed and every triggered domain workflow — `frontend`, `e2e`, and `rust-linux` — to finish as `success` or `skipped`, while `rust-macos` runs on `main`, release tags, and manual `workflow_dispatch`; no merge queue; auto-merge disabled).
- Merging stack PRs one at a time forces GitHub to rebase the remaining upper PRs and re-run CI after every merge — avoid it; use the whole-stack operation.
- Rebase-and-merge always rewrites commit SHAs, and squash-merging stack PRs one at a time breaks stack ancestry — hygiene rule: rebase linearly and never update a mid-stack PR with a merge commit or the Update-branch button.
- The human user performs ALL merges; agents never merge, never touch repo settings, rulesets, or the release-please/dependabot PRs, and never rewrite history without explicit human authorization — except to linearly rebase an open PR branch onto `origin/main` and push with `--force-with-lease` solely to bring an open PR up to date for strict CI checks.
- The repo owner squash-merges without editing the dialog message — the repository default prefills the full branch commit bodies, so every commit message on a stack branch must be plain-language clean before merge (verified in review); the owner may reword and force-push branch commits when needed.

## Behavioral Testing

- Write one focused `it()` / `#[test]` per behavioral invariant, failure mode, or cohesive stateful flow (such as `issue → fail → still accept next` or `race → last-writer-wins`).
- Never stuff unrelated edge cases or mid-test global stubs into a compound test to keep test counts low.
- Never add tautological tests for constants, getters, thin IPC wrappers, CSS substring greps, mock mirrors, or third-party library internals.
- Stub only external IPC or process boundaries (`src/lib/api.ts`) in frontend tests rather than building stateful fake backends whose domain rules can diverge from Rust and SQLite. Type frontend `src/lib/api.ts` mocks against the real module (e.g., `satisfies Partial<Record<keyof typeof import('./lib/api'), ReturnType<typeof vi.fn>>>`) so phantom keys fail `npm run check`, and never assert on a mock whose real export nothing calls.
- Treat a PR needing far more than ~10–12 distinct behavioral tests as a signal to split the PR by concern, not to collapse tests.
- Name tests after the observable user or caller behavior rather than internal mechanics, and ensure every clause in a test title maps to at least one fallible assertion (use `"requests …"` when asserting only a callback or IPC call).
- Test overlapping async behavior directly against the store or component by controlling when mock promises resolve, and seed pre-existing state when asserting non-mutation on failure.
- After dispatching events, await quiescence before any `not.toHaveBeenCalled()` assertion—default to `vi.waitFor` (reserving bare `await tick()` for handlers known to be strictly synchronous)—keep assertions on async continuations inside `vi.waitFor`, and pair absence-only tests with a positive control proving the handler is live.
- Dispatch events with realistic browser properties (`PointerEvent` with `pointerId`/`buttons`/`detail`, and a real DOM element—never `window` or `document`—for outside-click tests) and account explicitly for happy-dom's three gaps: `.click()` sets `detail === 0`, `document.elementsFromPoint` is absent, and there is no layout engine.
- Restore direct global property assignments (`document.elementsFromPoint = …`) unconditionally in `afterEach`/`finally` (`vi.restoreAllMocks()` does not undo them), avoid hardcoding varying entity IDs in shared default mocks or overlong `mockResolvedValueOnce` chains, and prefer `vi.useFakeTimers()` for clock control (checked by `scripts/check-invariants.mjs`).
- Cover validated domain boundaries (`min`, `max`, `max + 1`, invalid/empty) with table-driven tests at the layer owning the validation, exercising both accept and reject paths across every entry point (add, update, import).
- Add exhaustive `(mode × modifier)` matrix tests whenever adding or changing multi-mode input or gesture routing so sibling modes and sensitivities are verified alongside the modified path.

## Design System & UI Quality

- Style strictly from `DESIGN.md` and `src/styles/tokens.css`.
- Port layout geometry, hierarchy, spacing, and visual styling directly from `design/exports/*/code.html` and `screen.png`, translating raw palette/radius values and overrides to `src/styles/tokens.css` and `DESIGN.md` (never build rough approximations).
- Verify completed UI screens against `design/exports/*/screen.png` using real `1280×800` browser screenshots before final review.
- Use Pointer Events (`pointerdown` / `pointermove` / `elementsFromPoint` / `pointerup`) for internal UI dragging (macOS WKWebView intercepts HTML5 drag events).
- Enforce `:focus-visible` outlines (`2px solid`), sentence-case UI labels, and `"tnum" 1, "zero" 1` on numeric readouts; never ship dead/unwired shortcut hints. (Mechanical CSS, WebView, font-size, and `localStorage` bans are enforced by `scripts/check-invariants.mjs`.)
