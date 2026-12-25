# Agent & Contributor Guidelines

## Standalone Public Repository

- Keep this repository 100% standalone and organization-agnostic.
- Never commit internal infrastructure references, private CI or workflow dependencies, proprietary hostnames, or internal issue-tracker IDs.
- Public text — commit messages, PR titles, PR bodies, and documentation — uses plain behavioral language only: no internal review-artifact IDs, no decision labels, no internal plan or slice numbering. The one exception is agent-to-agent review findings, which keep the `[MUTATION]`/`[PROBE]`/`[TRACE]` labels required by the review rules; that vocabulary stays in review reports, never in repo text.
- Keep all public documentation self-contained and truthful to what is currently implemented.

## Module Boundaries

- Enforce strict separation across `src-tauri/src/{audio,midi,library,commands}` and `src/lib/api.ts` (see `ARCHITECTURE.md`).
- Whenever adding or renaming a Rust `AppErrorCode`, update `shared/ipc-error-codes.json` and `src/lib/api.ts` (enforced by both `cargo test` and `npm test`). Keep `shared/chord-window-contract.json`, `shared/factory-defaults.json`, and `src-tauri/tests/ipc_command_contract.rs` synchronized whenever MIDI chord-window bounds, factory defaults, or registered IPC command names change.

## PR Craft & Readability

- Always format code idiomatically (`cargo fmt`, Prettier); never hand-compress lines to fit a LOC budget.
- Target ≤ 500 non-generated LOC per behavioral PR (split by concern when larger). Pure mechanical file moves or extractions may exceed this target when splitting would obscure the move.
- Fill out the Mental Model Delta (write `None` or `N/A` for inapplicable bullets instead of forcing filler).
- Run an independent multi-perspective review (spec fidelity, security/stack practices, code quality/accessibility/tests) before requesting merge. In review, run the full test suite at the PR head in an isolated worktree, mutation-sample hazard-guarding tests, and label findings `[MUTATION]`, `[PROBE]`, or `[TRACE]` so severity claims are auditable.
- Require explicit mutation evidence (`breaking X makes test Y fail`) for tests guarding concurrency, data-loss, or trust-boundary invariants (such as overlapping in-flight edits, stale-load guards, or IPC validation); use reviewer-discretion sampling for other tests.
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
- The human user performs ALL merges; agents may linearly rebase an open PR branch onto `origin/main` and push with `--force-with-lease` solely to bring an open PR up to date for strict CI checks — agents still never merge without explicit human authorization, never touch repo settings, rulesets, or the release-please/dependabot PRs, and never rewrite history for any other reason without explicit human authorization.
- The repo owner squash-merges without editing the dialog message — the repository default prefills the full branch commit bodies, so every commit message on a stack branch must be plain-language clean before merge (verified in review); the owner may reword and force-push branch commits when needed.

## Behavioral Testing

- Write one focused `it()` / `#[test]` per behavioral invariant, failure mode, or cohesive stateful flow (such as `issue → fail → still accept next` or `race → last-writer-wins`).
- Never stuff unrelated edge cases or mid-test global stubs into a compound test to keep test counts low.
- Compound `"and"` names are acceptable only when the second clause is a direct consequence of the first in the same flow, or when listing inputs of one table-driven invariant; otherwise split the test.
- Never add tautological tests for constants, getters, thin IPC wrappers, CSS substring greps, mock mirrors, or third-party library internals.
- Stub only external IPC or process boundaries (`src/lib/api.ts`) in frontend tests rather than building stateful fake backends whose domain rules can diverge from Rust and SQLite. Type frontend `src/lib/api.ts` mocks against the real module (e.g., `satisfies Partial<Record<keyof typeof import('./lib/api'), ReturnType<typeof vi.fn>>>`) so phantom keys fail `npm run check`, and never assert on a mock whose real export nothing calls.
- Treat a PR needing far more than ~10–12 distinct behavioral tests as a signal to split the PR by concern, not to collapse tests.
- Name tests after the observable behavior rather than the internal mechanism—use `<outcome> when <trigger>` for a single outcome (e.g., `"keeps the previous song selected when switching fails"` over `"rolls back the selection queue"`), and lead with `when <trigger>, <outcome 1> and <outcome 2>` whenever a causal `"and"` joins two outcomes so the trigger unambiguously scopes both clauses. Every clause in a test title must map to at least one fallible assertion: use `"requests …"` when asserting only a callback or IPC call rather than claiming the downstream outcome, and avoid spatial/layout wording (`"beside"`, `"visible"`) unless asserting observable DOM or style state.
- Keep test titles self-contained in plain, user-level feature language so someone skimming only the test list knows what is protected without reading code.
- In test titles, avoid method names, store field names, internal error codes (unless the exact wire code is under test), and ambiguous shorthand (such as `override`, `disarms`, or `stops listening` without saying what it listens for); being a few words longer for clarity is preferred.
- Use contrast phrasing (`even if` / `even when`) to spotlight the specific hazard or race condition guarded against (e.g., `"keeps listening for the newly selected action even if the previous MIDI binding is still saving"`).
- Never leak internal mechanism jargon in test names (such as `queue`, `lane`, `hydrates`, `mutex`, `poisoned`, `send_sync`, `pcm`, `foreign_key`, `state machine`).
- In concurrency tests, name the caller-visible guarantee (`"applies overlapping edits in call order"`, `"ignores an out-of-order response"`), not `"serializes"` or `"recovers queue"`.
- Test overlapping async behavior (such as keeping a second edit while the first save is still pending, stale-load guards, or out-of-order responses) directly against the store or component by controlling when mock promises resolve, while keeping the test title phrased in user-visible terms (e.g., `"preserves a second checkpoint edit even if the first save is still in flight"`).
- Seed pre-existing state when asserting non-mutation on failure.
- After dispatching events, await quiescence before any `not.toHaveBeenCalled()` assertion—default to `vi.waitFor` (reserving bare `await tick()` for handlers known to be strictly synchronous)—keep assertions on async continuations inside `vi.waitFor`, and pair absence-only tests with a positive control proving the handler is live.
- Dispatch events with realistic browser properties (`PointerEvent` with `pointerId`/`buttons`/`detail`, and a real DOM element—never `window` or `document`—for outside-click tests) and let weakened fallbacks fail loudly. Account explicitly for happy-dom's three gaps: `.click()` sets `detail === 0`, `document.elementsFromPoint` is absent, and there is no layout engine.
- Restore direct global property assignments (`document.elementsFromPoint = …`) unconditionally in `afterEach`/`finally` (`vi.restoreAllMocks()` does not undo them), avoid hardcoding varying entity IDs in shared default mocks or overlong `mockResolvedValueOnce` chains, and use `vi.useFakeTimers()` (`setSystemTime` / `advanceTimersByTime`) instead of `Date.now` `mockReturnValueOnce` chains.
- Cover validated domain boundaries (`min`, `max`, `max + 1`, invalid/empty) with table-driven tests at the layer owning the validation, exercising both accept and reject paths across every entry point (add, update, import).

## Design System & UI Quality

- Style strictly from `DESIGN.md` and `src/styles/tokens.css`.
- Port layout geometry, hierarchy, spacing, and visual styling directly from `design/exports/*/code.html` and `screen.png`, translating raw palette/radius values and overrides to `src/styles/tokens.css` and `DESIGN.md` (never build rough approximations).
- Verify completed UI screens against `design/exports/*/screen.png` using real `1280×800` browser screenshots before final review.
- Use Pointer Events (`pointerdown` / `pointermove` / `elementsFromPoint` / `pointerup`) for internal UI dragging; never use HTML5 `draggable` inside Tauri, where macOS WKWebView OS file-drop handling intercepts HTML5 drag events.
- Never use `backdrop-filter`, pure `#000000` button ink, or `focus:ring-0`.
- Enforce `:focus-visible` outlines (`2px solid`), `11px` minimum font size, sentence-case UI labels, and `"tnum" 1, "zero" 1` on numeric readouts.
- Never ship dead/unwired shortcut hints or unguarded `localStorage` calls.
