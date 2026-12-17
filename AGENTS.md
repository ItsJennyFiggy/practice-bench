# Agent & Contributor Guidelines

## Standalone Public Repository

- Keep this repository 100% standalone and organization-agnostic.
- Never commit internal infrastructure references, private CI or workflow dependencies, proprietary hostnames, or internal issue-tracker IDs.
- Keep all public documentation self-contained and truthful to what is currently implemented.

## Module Boundaries

- Enforce strict separation across `src-tauri/src/{audio,midi,library,commands}` and `src/lib/api.ts` (see `ARCHITECTURE.md`).
- Whenever adding or renaming a Rust `AppErrorCode`, update `shared/ipc-error-codes.json` and `src/lib/api.ts` (enforced by both `cargo test` and `npm test`).

## PR Craft & Readability

- Always format code idiomatically (`cargo fmt`, Prettier); never hand-compress lines to fit a LOC budget.
- Target ≤ 500 non-generated LOC per PR (split by concern when larger).
- Fill out the Mental Model Delta (write `None` or `N/A` for inapplicable bullets instead of forcing filler).
- Run an independent multi-perspective review (spec fidelity, security/stack practices, code quality/accessibility/tests) before requesting merge.

## Behavioral Testing

- Write one focused `it()` / `#[test]` per behavioral invariant, failure mode, or cohesive stateful flow (such as `issue → fail → still accept next` or `race → last-writer-wins`).
- Never stuff unrelated edge cases or mid-test global stubs into a compound test to keep test counts low.
- Compound `"and"` names are acceptable only when the second clause is a direct consequence of the first in the same flow, or when listing inputs of one table-driven invariant; otherwise split the test.
- Never add tautological tests for constants, getters, thin IPC wrappers, CSS substring greps, mock mirrors, or third-party library internals.
- Stub only external IPC or process boundaries (`src/lib/api.ts`) in frontend tests rather than building stateful fake backends whose domain rules can diverge from Rust and SQLite.
- Treat a PR needing far more than ~10–12 distinct behavioral tests as a signal to split the PR by concern, not to collapse tests.
- Name tests after the observable behavior rather than the internal mechanism—use `<outcome> when <trigger>` for a single outcome (e.g., `"keeps the previous song selected when switching fails"` over `"rolls back the selection queue"`), and lead with `when <trigger>, <outcome 1> and <outcome 2>` whenever a causal `"and"` joins two outcomes so the trigger unambiguously scopes both clauses.
- Keep test titles self-contained in plain, user-level feature language so someone skimming only the test list knows what is protected without reading code.
- In test titles, avoid method names, store field names, internal error codes (unless the exact wire code is under test), and ambiguous shorthand (such as `override`, `disarms`, or `stops listening` without saying what it listens for); being a few words longer for clarity is preferred.
- Use contrast phrasing (`even if` / `even when`) to spotlight the specific hazard or race condition guarded against (e.g., `"keeps listening for the newly selected action even if the previous MIDI binding is still saving"`).
- Never leak internal mechanism jargon in test names (such as `queue`, `lane`, `hydrates`, `mutex`, `poisoned`, `send_sync`, `pcm`, `foreign_key`, `state machine`).
- In concurrency tests, name the caller-visible guarantee (`"applies overlapping edits in call order"`, `"ignores an out-of-order response"`), not `"serializes"` or `"recovers queue"`.
- Seed pre-existing state when asserting non-mutation on failure.

## Design System & UI Quality

- Style strictly from `DESIGN.md` and `src/styles/tokens.css`.
- Port layout geometry, hierarchy, spacing, and visual styling directly from `design/exports/*/code.html` and `screen.png`, translating only raw palette/radius values to `src/styles/tokens.css` and explicit `design/DESIGN_DELTAS.md` overrides (never build rough approximations).
- Verify completed UI screens against `design/exports/*/screen.png` using real `1280×800` browser screenshots before final review.
- Use Pointer Events (`pointerdown` / `pointermove` / `elementsFromPoint` / `pointerup`) for internal UI dragging; never use HTML5 `draggable` inside Tauri, where macOS WKWebView OS file-drop handling intercepts HTML5 drag events.
- Never use `backdrop-filter`, pure `#000000` button ink, or `focus:ring-0`.
- Enforce `:focus-visible` outlines (`2px solid`), `11px` minimum font size, sentence-case UI labels, and `"tnum" 1, "zero" 1` on numeric readouts.
- Never ship dead/unwired shortcut hints or unguarded `localStorage` calls.
