# PracticeBench Design Deltas (Canonical Implementation Overrides)

This file tracks every intentional implementation override and audit guardrail paired with [`DESIGN.md`](../DESIGN.md) for the production Tauri/Svelte application.

> **For implementation agents:** Use [`DESIGN.md`](../DESIGN.md) as the token and layout baseline, never introduce generic Tailwind defaults or `backdrop-filter`, and always apply the overrides below.

> **Public-text rule for new entries:** plain behavioral language only — no internal review-artifact IDs, decision labels, or internal plan/slice numbering (see AGENTS.md); agent-to-agent review findings keep their [`MUTATION`]/[`PROBE`]/[`TRACE`] labels in review reports, not in repo text.

---

## Screen Coverage

| Screen | Scope | Status |
|---|---|---|
| **Screen 1 — Workstation (Active Loop + Speed Ramp)** | Main studio layout, 3-lane timeline, inline checkpoint accordion, Speed Ramp | Approved baseline (with deltas below) |
| **Screen 2 — MIDI Map Mode** | `MIDI MAP MODE` strip, `MIDI MAPPINGS` drawer, `LIVE MIDI MONITOR` | Approved baseline (with deltas below) |
| **Screen 3 — Popovers & Top Chrome** | macOS overlay chrome, Stage Header, `Loop Settings` & `Volume & Output` popovers | Approved top chrome & popover contents (with deltas below) |
| **Screen 4A — Offline / Missing Audio File** | Full unobstructed chrome, Stage Header `Track BPM [Tap]`, Offline Recovery Banner | Approved recovery behavior (with deltas below) |
| **Screen 4B — First-Launch Empty State** | Calm empty workstation shell and uniformly dimmed transport controls | Approved empty shell (with copy/dimming cleanup below) |
| **Screen 5 — Settings Modal** | Studio settings modal categories, appearance theme switcher, JSON backup | Approved modal structure & controls (with deltas below) |

---

## Audit-Verified Token & Accessibility Guardrails (Non-Negotiable in Svelte)

> **Amendment (2026-12-20):** The 2026-12-19 Stitch-fidelity decision supersedes any `border-control` (`#646D80`) mandate on interactive controls: systemic tokens follow Stitch fidelity (`border-subtle`, `#2A2E37`), and WCAG 1.4.11 non-text contrast is deferred to a future optional accessibility mode. This note records an already-made decision so this section is never read as still mandating `#646D80` — it is not new policy and required no code change.

1. **Canonical `DESIGN.md` Tokens Only (Never Copy Stitch's Tailwind Config):**
   - Use audited studio inks (`#ECEEF2` primary text, `#A0A7B5` muted, `#858D9D` subtle, `#111214`/`#0A1318`/`#091A12`/`#1A0808` dark button inks, `#F25F61` crimson error) — never pure `#000000`, generic `#ef4444`/`#9ca3af`, or reusing playhead `#F5F6F8` on body text.
   - Match Stitch border fidelity: interactive inputs, selects, and secondary button outlines use `border-subtle` (`#2A2E37`, Stitch's `border-border`). **Stitch-fidelity decision (2026-12-19):** visual fidelity to the Stitch exports takes priority over WCAG 1.4.11 non-text contrast (≥ 3:1), which is explicitly deferred — a future optional accessibility mode may reintroduce `border-control` (`#646D80`) as a switchable brighter-border theme. Exception: `empty-state-v1` literally specifies `#646D80` for the import dropzone (dashed), `Configure MIDI`, and the empty-library `Import audio` button — those keep `border-control`.
   - Standardize Level-3 popover/modal surfaces cleanly (`#1E2126` with `#3E4451` border). The alternative `#262A31` surface paired with brighter control borders (≥ `#6C7589`, ≥ 3:1 contrast) is reserved for the future optional accessibility mode per the 2026-12-19 Stitch-fidelity decision above — not the default.
   - Enforce `font-feature-settings: "tnum" 1, "zero" 1` (tabular numerals + slashed zeros) on all timecodes, BPM, tempo %, pitch, keycaps, and pass readouts.
   - Map Stitch Tailwind radius classes to project tokens exactly when porting from an export — `rounded-sm` (2px) → `--radius-xs`, `rounded` (4px) → `--radius-sm`, `rounded-md` (6px) → `--radius-md`, `rounded-lg` (8px) → `--radius-lg`, `rounded-xl` (12px) → `--radius-xl` — never approximate up a step (Stitch-fidelity decision, 2026-12-19). Enforce the **11px minimum font floor** (no `10px` badges).
   - Enforce consistent **sentence case** across UI buttons/controls (`Import audio`, `Hold tempo`, `Click sound`, `Previous checkpoint`, `Restart checkpoint`).
2. **Keyboard Focus Rings:**
   - Never strip focus rings (`focus:ring-0` banned). Every focusable control must render a crisp `:focus-visible` ring (`2px solid accent-primary`, `2px` offset) supporting full `Tab`/`F6` navigation.
3. **True 2D Canvas 6-Layer Z-Order:**
   - Replace Stitch's ~960 SVG `<rect>` bars with HiDPI `devicePixelRatio` HTML5 2D `<canvas>` respecting the canonical 6-layer Z-order so outside-loop dimming (65% opacity) visibly dims waveform bars outside active A–B bounds.

---

## Global / Cross-Screen Deltas

1. **Viewport Fit & Pinned Bottom Action Bar:**
   - Root shell uses `h-screen w-screen overflow-hidden flex flex-col` so the Top Dock (`52px`) and Bottom Action Bar (`28px`) remain pinned at all supported desktop heights (`≥ 640px`).
   - Remove the legacy `L Release` keycap hint from the Bottom Action Bar (since `Toggle Loop A–B` already preserves bounds when turned off).
2. **Optical Button Text Vertical Alignment:**
   - Use balanced `inline-flex items-center justify-center` with clean vertical optical alignment across all buttons, toggles, and badges (fixing Stitch's slightly top-heavy text baseline).
3. **macOS Window Chrome & Center Stage Header:**
   - Reserve the top-left of the `248px` Left Rail for macOS traffic lights (`● ● ●`) + sidebar collapse toggle.
   - Place the slim `36px` **Stage Header** directly above the Overview Scrubber in the fluid Center Stage:
     - **Left:** Song Title (`Alicia`) + inline Version Switcher pills (`Original Master · MP3` | `Piano Transcription · FLAC` | `+ Version`).
     - **Right:** **`Track BPM: 112 [Tap]`** (eliminating any hidden popover under the top-bar `Tempo` encoder).
4. **Song & Version Naming, Inline Rename & Multi-File Import:**
   - Audio files are strictly **read-only in-place**. On import, `Song.title` and `Track.label` default cleanly from audio metadata / filename (without extension), and both are freely renameable in the UI (stored in SQLite) without ever renaming files on disk/NAS.
   - **Discoverable inline rename (no hidden context menus):** Song renaming lives strictly inside the Left Rail (`⋯` menu → `Rename`, or double-click on a Song row); the Stage Header renders the Song title as plain non-editable semibold text separated cleanly from the version tabs. Hovering the active Version pill in Stage Header reveals a subtle `⋯` menu (`Rename version`, `Reveal in Finder`, `Remove version`). Hovering any Song or Version row in the Left Rail reveals a subtle `⋯` menu (`Rename`, `Add version`, `Move to song…` on Versions, `Reveal in Finder`, `Remove`); double-click also works.
   - **Multi-file import:** Dropping/selecting 1+ files into the Empty State or empty Left Rail space creates one 1-track Song per file. Dropping 1+ files onto a Song — the *open Song* on the stage, or any Song row in the Left Rail (the row highlights while files hover over it) — or clicking `+ Version` adds them as new Versions under that Song.
   - **Moving versions:** An existing Version moves to another Song by dragging its row onto that Song in the Left Rail or via its `⋯` menu (`Move to song…`). Songs are never merged wholesale.
5. **Adobe-Style Draggable Numeric Inputs (Scrubber Physics):**
   - All numeric studio inputs (`Tempo`, `Pitch`, `Track BPM`, checkpoint `BPM` & `Timestamp`) support click-and-drag scrubbing (`ew-resize` cursor: drag left/down to decrease, right/up to increase; hold `Shift` for fine increments; single-click to type; double-click to reset). Sensitivity tuned during implementation (~4px/step normal, ~16px/fine-step).
6. **Version Pills Overflow Behavior in Stage Header:**
   - Individual version pills cap at `max-width: 220px` with ellipsis truncation and full-name hover tooltip; overflow collapses into a compact `+N ▾` menu right before `+ Version` so `Track BPM [112] [Tap]` stays pinned cleanly on the right edge.

---

## Top Transport Dock Deltas

1. **Transport vs. Checkpoint Navigation Grouping:**
   - Separate primary playback from checkpoint navigation: **`[ || ]`** (solid amber Play/Pause, first on left) → `8px` gap → symmetric 3-button segmented group **`[ ⏮ | ↺ | ⏭ ]`** (Previous checkpoint · **Restart checkpoint** · Next checkpoint). Always label `↺` explicitly as **`Restart checkpoint`** (never bare `"Restart"`).
2. **Tinted Active Toggle Parity (`Count-In`, `Loop A–B`, `Speed Ramp`):**
   - Keep solid high-intensity amber strictly for Play/Pause; render active `Count-In`, `Loop A–B`, and `Speed Ramp` as calmer tinted studio toggles (12–15% accent fill + 1px accent border + high-contrast accent text/icon, ensuring cerulean `Loop A–B` clears ≥ 5:1).
3. **Tempo/Pitch Encoder Readout Size:**
   - Use `13px–14px` JetBrains Mono Semibold in the `52px` top dock (instead of bulky `16px`) so readouts stay spacious without crowding.
4. **Volume / Metronome Icon:**
   - Use a standard **speaker icon (`volume_up`)** to open the Track/Metronome Volume & Output popover.

---

## Screen 1 (`workstation-v2`) Specific Deltas

1. **Timeline Math Accuracy:**
   - Zoomed Checkpoint Lane renders only flags whose timestamps fall inside the visible zoomed viewport (all checkpoints remain visible as tiny ticks on the full-song Overview Scrubber).
2. **Plain-English Cue Label:**
   - Use **`Cue during playback`** consistently (instead of `"Pre-Cue"`) with tooltip: *"Plays audible beats right before continuous playback reaches this checkpoint; leave off for rubato or tempo changes"*, keeping **`Count-in`** strictly for starting/jumping to a checkpoint.
3. **7D Active MIDI Trigger dispatch feedback (2026-12-20):** the DESIGN.md:483 state row is implemented for normal-mode MIDI dispatch as follows:
   - **Transient state:** a small renderable `DispatchFeedbackStore` (`src/lib/dispatch-feedback.svelte.ts`) holds `{ seq, action, triggerLabel }` for 180ms (`--motion-midi-pulse`). The monotonic `seq` makes repeated triggers distinguishable: every fire starts its own decay timer, and each timer clears the state only when its captured sequence still owns it (epoch guard), so a retrigger re-fires the full window instead of being swallowed as a duplicate or cut short by a stale decay.
   - **Invoked-control pulse:** an absolutely-positioned overlay span inside the invoked dock control, keyed on `seq` so a retrigger recreates the span and the CSS animation restarts; the button itself is never recreated, so focus is preserved. Rings are box-shadow (never border/outline) per the 7B-3 pattern — outset 2px violet for the solid amber Play/Pause, inset 2px for the segmented checkpoint nav buttons — so zero layout shift and no collision with the `:focus-visible` outline. Under `prefers-reduced-motion: reduce`, `animation: none` leaves the static high-contrast 2px violet ring for the window (the canonical 7B-3 armed-ring pattern).
   - **Bottom MIDI status dot:** DESIGN.md:448 places live MIDI device status on the bottom bar's right side, but the shipped bottom bar showed the MIDI port block only inside Map Mode (PR #58 swapped it with the audio-output block). Interpretation recorded here: in normal mode the MIDI status block (violet dot + port name) now renders **alongside** the audio-output block whenever a MIDI input is connected, and the dispatch flash targets that dot (keyed on `seq`, same reduced-motion static-halo alternative). When no MIDI input is connected the bottom bar is byte-identical to before; Map Mode rendering is unchanged. A normal-mode dispatch implies a connected input in production, so the flash always has its target.
   - **Action-bar echo:** DESIGN.md:483's "Action Bar momentarily echoes trigger (`Sostenuto (CC66) → Play / Pause`)" is read together with DESIGN.md:448's "Left displays cursor timestamp/beat **or transient confirmation toast**": the bottom bar's left slot momentarily shows `<bound trigger label> → <action label>` (action labels mirror the MIDI Mappings drawer wording; `Play / Pause` matches the design example verbatim) instead of the cursor readout, then reverts when the pulse decays. When no trigger label resolves (defensive; production dispatches only fire for bound actions), the echo falls back to the bare action label. The echo is not aria-live (a 180ms transient would never finish announcing); the transport effect itself remains the accessible confirmation.
   - **Gating:** feedback fires only from the normal-mode dispatch path, only for the four routed transport actions, and only when the action is available — mirroring the transport handlers' own guards (ready track; checkpoints exist for navigation) — so Map Mode input, open confirmation dialogs, loading/offline/no-track states, and disabled controls never pulse. Keyboard shortcuts and pointer clicks never pulse (the pulse confirms hardware input only). The dispatch gate now reads the preview-aware `midiMapOpen` derived (identical to the store flag in production) so preview-dispatched input respects fixture Map Mode.
   - **Preview probe hook (dev-only):** in `?preview=` modes, keys `1`–`4` route PlayPause / PrevCheckpoint / RestartCheckpoint / NextCheckpoint through the real `dispatchMidiActions` path (backend-free: preview transport handlers mutate fixture state), so the pulse, dot flash, and echo are verifiable in a plain browser with zero IPC. The workstation fixture models a connected controller (`Roland FP-60X (USB)`) with four bound transport triggers (`dispatchBindings`) to make the status block and echo labels probe-able; other fixtures are unchanged.

---

## Screen 2 (`midi-map-v2`) Specific Deltas

1. **MIDI Mappings Panel — 2-Line Row Layout (Fixes Overflow & Removes Tiny `⊘`):**
   - Commit to a clean **2-line row** for every action in the `280px` `MIDI MAPPINGS` panel:
     - **Line 1:** Action name (left) + crisp text action on right (`Global · Disable`, `Override · Reset`, `Clear`, or `Cancel` when armed — no microscopic `⊘` glyph).
     - **Line 2:** Binding pill cleanly left-aligned underneath (`Sostenuto (CC66)`, `A0 + B0`, `+ Bind`, `Disabled for song`, or when armed: **`● Press key, chord, or pedal…`** — drop `"Listening —"` preamble so it never truncates).
2. **Bound Top-Bar Indicator Contrast:**
   - Give any mapped violet corner dot a `1px` dark `#111214` halo ring (and drop the violet dot on top of solid amber Play/Pause, relying on the crisp violet outline + right-drawer hover sync so contrast never collapses to `1.15:1`).
3. **Live MIDI Monitor Timestamps:**
   - Drop `"now"` and `"1.2s"` completely; show only the latest 1–2 raw incoming MIDI events (`● CH1 · Note A0 (Vel 64)`) with a brief violet pulse on the status dot when a message arrives.
4. **Modal-Open Transport Suppression:**
   - While any modal is open (Map Mode, the confirmation dialog, or Settings), MIDI transport actions are suppressed. The MIDI device listener keeps running the whole time, so the live input monitor still appends raw messages behind any modal. Learn capture is cancelled only when Settings opens: the armed target and any pending chord buffer are abandoned synchronously, so no binding commits while the Settings modal is open. Map Mode and the confirmation dialog keep their existing capture behavior.
5. **Map Mode Exit Pending-Note Clear:**
   - Exiting Map Mode asks the backend to discard chord-member notes buffered while the map was open (a fire-and-forget IPC call), so Map Mode input never dispatches after exit; fresh input after exit still dispatches. Known residual: an in-flight poll response captured during Map Mode could theoretically be delivered in the sub-roundtrip window just after the gate reopens — the dominant hazard window is closed by the clear.
6. **Dock Arm Scope:**
   - The dock arms a binding at the drawer's current scope setting — the `Global Defaults` tab arms globally, the `This Song` tab arms for the song; the stored scope governs even while the drawer is closed; there is no auto tab-switch and no hidden arm; `Escape` and switching the drawer's scope tab both cancel the arm.

---

## Screen 3 (`popovers-v1`) Specific Deltas

1. **Popover Anchoring & Single-Open Behavior:**
   - Only **one** popover opens at a time, anchored directly beneath its trigger button with a crisp upward pointer caret (`▲`) and click-outside / `Esc` / re-click dismissal.
2. **Eliminate Hidden `TRACK TEMPO` Popover:**
   - `Track BPM: 112 [Tap]` lives on the right side of the Center Stage Header. Top-bar `Tempo` stays a pure playback speed control.
3. **Explicit Split-Button Divider on `[ Loop A–B | ▾ ]`:**
   - Crisp `1px` vertical hairline separating toggle (`Loop A–B`) from settings dropdown (`▾`).
4. **Loop BPM Inheritance Hint Clarity:**
   - Display explicit muted helper line beneath the input when inheriting: **`Inherited from Theme A`** (or **`Inherited from Track BPM`**), clearing if manually overridden.
5. **`VOLUME & OUTPUT` Stray Green Dot & Procedural Click Synthesis:**
   - Remove the header dot; place the emerald connected dot beside the active device name (`Output: ● Roland FP-60X (USB)`). Synthesize click sounds (`Woodblock`, `Soft`, `Digital`) procedurally in Rust (`audio/metronome.rs`) — zero external audio samples or third-party licenses.

---

## Screen 4A (`offline-v1`) Specific Deltas

1. **Offline Indicator Glyph (CVD-Safe):**
   - Replace Stitch's murky hollow crimson circle (`Clair de Lune`) and `10px` filled `!` circles with one consistent, CVD-safe **warning triangle (`⚠` / SVG triangle-exclamation ≥ 12px)** paired with hover tooltip (*"Audio file offline"* / *"1 offline track"*). Do **not** use a bare colored dot.
2. **`Switch to <Version>` Link Rule & Middle-Truncation:**
   - Show `Switch to <Label>` (truncated at `max-width: 180px`) only when ≥1 other version under the same Song is currently available (first available; omit if none online). Use **middle-truncation** on the missing file path (`/Volumes/music/…/Alicia_Piano_Transcription.flac`).
3. **Inactive Loop Visuals When Offline:**
   - When `Loop A–B` is OFF (or track is offline), render loop bounds only as dimmed ghosted handles with **zero** blue wash.
4. **Consistent `Cue during playback` Label:**
   - Use `"Cue during playback"` consistently on both the checkpoint tag and the accordion toggle.
5. **NAS Volume Re-Check & Sibling Relink:**
   - Clicking `Retry` re-checks all offline tracks; relocating one moved file via `Relocate file…` detects sibling missing files in the same new directory and offers a 1-click toast (*"Found N other missing files in this folder — Relink all?"*).

---

## Screen 4B (`empty-state-v1`) Specific Deltas

1. **Remove Defensive / Slop Copy:**
   - *Stitch prototype:* Included `"FLAC, MP3, or WAV — read-only in place, never copied or modified."`, `"Files are referenced read-only in place."`, and the `"Tip: Drop multiple versions..."` footer.
   - *Desired:* Keep empty-state copy terse and studio-like: Left Rail shows only `"No songs yet"`; Center dropzone shows `"Drop audio files to start"`, `"FLAC, MP3, or WAV"`, `[Import audio…]`, and `[Configure MIDI]` (zero em-dash prose or tutorial tips).
2. **Uniformly Dimmed Playback Controls:**
   - *Stitch prototype:* Left `00:00.0`, `Tempo`, and `Pitch` bright/active while `Play`, `Count-In`, and `Loop A–B` were dimmed.
   - *Desired:* When no track is loaded, dim and disable **all** playback controls uniformly (`00:00.0` / `--:--.-`, `Tempo`, `Pitch`, `Play`, checkpoint nav, `Count-In`, `Loop A–B`, `Speed Ramp`).

---

## Screen 5 (`settings-v1`) Specific Deltas

1. **Left Category Nav Width & `Preview` Pill:**
   - *Stitch prototype:* `"Preview"` pill next to `"Tablet Companion"` clipped against the `180px` left nav divider.
   - *Desired:* Widen the Settings category rail to `200px` (or shorten label to **`Companion`** + compact `Preview` pill) so it never clips.
2. **7C-2 Settings Modal Shell Deltas (2026-12-20):** the shipped modal shell (`SettingsModal.svelte`) intentionally deviates from the `settings-v1` export as follows:
   - **Output device:** native `<select>` (the repo's existing native-select pattern — the shared `SelectRow` primitive used by the TransportDock volume popover) instead of the export's custom dropdown button.
   - **`Test Sound` / `Preview Click` omitted:** no IPC exists for them; unwired controls are never shipped.
   - **Mute toggle buttons added** (`Mute track` / `Mute cues` on each volume row): the export has no mute controls, but the approved scope requires gain/mute. Buttons keep a constant visible label with `aria-pressed` conveying state (WAI-ARIA toggle-button pattern).
   - **Tablet Companion category omitted** from the rail: no companion client exists. This also resolves the item-1 clipping concern without shortening any label.
   - **Four categories header-only on an interim basis:** MIDI controller, Practice defaults, Appearance, and Library & backups render as anchored section headers only; their content lands in slices 7C-3/7C-4.
   - **Category rail width `200px`** (item 1's widened option).
   - **Sentence-case labels** per AGENTS.md.
   - **Per-row hairline dividers not reproduced:** sections carry per-section dividers only.

3. **7C-3a Settings Sections & Shared Primitives Deltas (2026-12-20):** the 7C-3a slice (refactoring + MIDI Controller + Appearance sections) intentionally deviates from the `settings-v1` export and records cross-cutting decisions as follows:
   - **MIDI port row not in the export:** the static export depicts no MIDI port selector; the port row (status dot + native `<select>` + refresh button), the Connection row with its `Disconnect` control, and the reconnect wiring are approved scope, implemented with the repo's existing native-select pattern rather than an invented dropdown.
   - **Chord-window control reconciliation:** the export depicts a static `− 80 ms +` stepper; per the approved design it is implemented as the export's `−`/`+` stepper buttons flanking the existing `NumericScrubber` (drag-scrub physics per Global Delta 5), step 10ms (Shift 1ms), clamped to the shared `chord-window-contract.json` range 0–500ms. The scrubber sits flush inside the attached stepper group (its own border/min-size removed only within that container).
   - **System theme option deferred:** the export's 3-option theme segmented control (320px) is implemented with 2 options (`Dark Studio` / `Warm Paper Light`) because `ThemeMode` is exactly `dark | light`; a System option would require OS-preference tracking that does not exist. Deferred to a later slice.
   - **Theme persistence seam:** the Appearance section writes through App's existing theme state + `persistTheme` (localStorage key `pb-theme`, guarded) — the same seam the TransportDock theme toggle uses; no new storage key and no `app_settings` row for theme in this slice.
   - **Shared row-styles home:** row/section/select/dot primitives live in the global `src/styles/rows.css` (imported in `main.ts`; `tokens.css` remains the only other global sheet) because Svelte scoped styles do not cross the new section-component boundaries. Shared control primitives (`StudioSlider`, `SegmentedControl`, `MuteButton`, `SelectRow`, `RefreshButton`) are components under `src/lib/components/` used by both the TransportDock popover and the modal sections.
   - **Segmented-control well color unified:** the dock popover's click-sound pills previously used a `--color-surface-canvas` well; the shared `SegmentedControl` uses `--color-surface-panel` everywhere (the modal's value). One-step surface difference on the popover's elevated background; accepted for de-duplication.
   - **Explicit MIDI disconnect policy:** an explicit `Disconnect` drops the live session (`disconnect_midi_port`), clears the saved port preference (`midi.preferredPort` key deleted), clears the runtime's in-memory preferred-port pin, and sets a session latch — the port selector resets to Auto, explicitly selecting the same port again reconnects, and a later status refresh cannot resurrect the stale pin. An unexpected unplug does not set the latch and can reconnect on a later refresh; explicitly selecting a port or Auto clears the latch. The next launch starts with no latch (session-scoped in-memory state, never persisted). Persist-only-after-runtime-accepts on both port selection and disconnect.
   - **Chord-window dual-write policy:** UI changes persist first via `SettingsStore.setChordWindowMs` (validated against the shared contract, serialized per key, last-known-good, increments the applied-write sequence), then apply to the runtime via `midi.setChordWindow` — mirroring the 7C-1 startup ordering. A failed persist leaves the runtime untouched; a runtime failure after a successful persist leaves the saved value in place to apply on the next launch.
   - **Scroll-spy:** implemented in 7C-3b (see the 7C-3b scroll-spy entry below); the 7C-3a measurement (530px content vs 474px pane) is superseded by the re-measurement there.

4. **7C-3b Disconnect latch (2026-12-20):** the transient within-session reconnect flagged by all three 7C-3a reviewers is fixed with a mechanism change in the Rust MIDI bridge (`MidiBridgeState.reconnect_suppressed`), not docs:
   - **Latch set only by the explicit disconnect IPC:** `disconnect_midi_port` marks a user-initiated disconnect; while latched, every reconcile trigger (modal refresh, Map Mode entry, mount, drawer refresh, hot-plug return) stays `Disconnected` — including the no-preference auto-connect-first-port branch.
   - **Latch cleared only by explicit port selection:** any `select_midi_port` call (port selector, including the Auto option) clears the latch before reconciling, so an explicit user connect works normally.
   - **Hot-unplug disconnects never latch:** a reconcile-driven disconnect (active port vanishes) leaves the latch clear, so a genuine hot-plug return still auto-reconnects per the standing hot-plug policy. Policy choice: while latched, a hot-plug return of the same port does NOT silently reconnect — the user's explicit disconnect wins within the session.
   - **Cross-launch behavior unchanged:** the persisted pin is still cleared on disconnect, so the next launch does not re-pin; the latch is session-scoped in-memory bridge state and is never persisted.

5. **7C-3b Practice Defaults persistence & dock/defaults split (2026-12-20):**
   - **Slider move:** the `Default track volume` / `Metronome & cues` sliders moved from the Audio & output section into the previously header-only Practice defaults category (new `PracticeDefaultsSection.svelte`). The settings-v1 export stacks all controls in one pane with the rail as pure anchors, so section assignment follows the approved product decision rather than the export.
   - **Dock ≠ defaults (binding product decision):** TransportDock popover sliders remain the LIVE SESSION mixer (session-only, no persistence); the modal `Default…` sliders are the PERSISTED DEFAULTS (`app_settings` keys `practice.defaultTrackVolume` / `practice.defaultCueVolume`, dotted-family convention), applied over the factory mixer at startup and live-applied on change. The two previously shared `handleUpdateMixer`; they are now separate handlers so the dock never writes defaults and the modal sliders never silently act as a live-mixer control.
   - **Dual-write policy:** modal default-volume changes persist first via `SettingsStore.setDefaultTrackVolume` / `setDefaultCueVolume` (validated 0–1, serialized per key, last-known-good, increments the applied-write sequence), then live-apply via `audioSettings.updateMixer` — mirroring the chord-window policy. A failed persist leaves the mixer untouched; a mixer failure after a successful persist leaves the saved value in place for the next launch.
   - **Mute toggles stay session-only:** the `Mute track` / `Mute cues` buttons moved with the rows but still write the live mixer only; mute persistence is deferred (no mandated keys in this slice).
   - **Encoding:** volumes persist as plain decimal strings (`"0.82"`); malformed or out-of-range values fall back to the factory defaults (track 1.0, cue 0.8) on hydration — the same constants `DEFAULT_MIXER_SETTINGS` is built from.

6. **7C-3b Scroll-spy (2026-12-20):** manually scrolling the detail pane now moves the rail `aria-current` highlight, and rail clicks keep working. Mechanism and measured rationale:
   - **Mechanism:** a scroll listener on the detail pane (chosen over IntersectionObserver for deterministic tests and an explicit trigger policy) highlighting the last section whose top has crossed the pane's upper-quarter trigger line (25% of client height).
   - **Measured at 1280×800 (`?preview=settings`, real Chrome):** pane 474px client vs 530px content (56px overflow); section heights audio 152.6 / midi 179.4 / practice 96.4 / appearance 74.4 / library 27.4. With only 56px of overflow, a top-edge-only rule can never move the highlight on manual scroll, and a scrolled-to-bottom rule misfires (any wheel tick clamps to the bottom and would highlight the last section); the quarter line (118.5px) sits inside the observable boundary range (96.6–152.6px), so a manual wheel scroll moves the highlight Audio ↔ MIDI.
   - **Rail clicks win:** clicking a category sets the highlight directly and suppresses the handler while the programmatic scroll settles (250ms window, cleared early by any wheel/pointer interaction inside the pane), so a click keeps its highlight even when the pane cannot scroll far enough to put that section at the trigger line.
   - **Verified in real Chrome:** wheel down/up moves the highlight Audio ↔ MIDI; every rail click keeps its clicked highlight; preview disconnect → refresh stays disconnected → explicit reselect reconnects; both themes render; zero backend calls in preview.
   - **Superseded by 7C-4 (below):** the fixed 25% ratio could not reach all sections once the Library section populated the pane.

7. **7C-4 Library & backups section + JSON backup dialogs + scroll-spy reachability (2026-12-20):**
   - **Library section:** the last header-only rail category now mounts `LibrarySection.svelte` — the export's `Library Data` row (label, description `Songs & checkpoints stored locally (read-only audio files)`, buttons `Export library JSON…` / `Import…`). Button labels are sentence-cased per AGENTS.md (`Export library JSON…` vs the export's `Export Library JSON…`); all other copy matches the export verbatim.
   - **Picker helpers:** `pickJsonSavePath` / `pickJsonOpenPath` in `src/lib/api.ts` (thin `save`/`open` wrappers with `.json` filters, named after the existing `pickAudioFiles` pattern; null on dismiss). The only new Tauri capability is `dialog:allow-save` in `src-tauri/capabilities/default.json` (`dialog:allow-open` already existed). Pickers are invoked by the App-level handlers (`handleExportLibrary` / `handleImportLibrary`), not by the section — the section stays pure props/callbacks like every other settings section, and preview mode never touches Tauri dialogs.
   - **Preview pattern (fixture-state simulation):** in `?preview=settings` the handlers return fixture results (export → `practice-bench-library.json`; import → `{songs_imported: 2, songs_skipped: 1}`) instead of opening pickers, so the section's confirmation/summary states are visually verifiable in preview with zero IPC (probed: no `__TAURI_INTERNALS__`, no backend calls, no page errors). A dismissed picker resolves null end-to-end — a clean no-op with no error surface.
   - **Feedback UI (addition beyond the export):** an inline status line under the row shows the export confirmation (`Exported to <file name>`), the import summary (`Imported N songs · skipped M already in library`, singular-aware), or an error alert (`Export/Import failed: <message>`, `role="alert"`); confirmations use `role="status"`. The export depicts no status line; it appears only after an action. Both buttons disable while an action is in flight (double-activation guard). Post-import refreshes mirror the store's own `#syncLibraryState` plus the app-level `syncAllSongTracks`/`refreshOfflineStatus` every other library mutation performs.
   - **Scroll-spy mechanism change (binding reviewer carryover):** the fixed 25% trigger line is replaced by a **sweeping trigger line** — offset from the pane top = `clientHeight × clamp01(scrollTop / (scrollHeight − clientHeight))`, i.e. the line rests on the pane's top edge at scrollTop 0 (first section highlighted) and sweeps monotonically to the bottom edge at full scroll (last section highlighted). Why the fixed ratio could not work: keeping the first section highlighted at rest requires `ratio < midi.top / clientHeight ≈ 0.32`, while reaching the last section by wheel requires `ratio ≥ 1 − library.height / clientHeight ≈ 0.80` — a contradiction at any geometry where the first sections plus the last section are shorter than the pane; a bottom-section rule alone still leaves the middle sections unreachable. The sweeping line also degrades gracefully: for long content (overflow ≫ pane height) it converges to the conventional top-edge rule.
   - **Measured at 1280×800 (`?preview=settings`, real Chrome, after the Library section landed):** pane 474px client vs 597px content (123px overflow); section heights audio 152.6 / midi 179.4 / practice 96.4 / appearance 74.4 / library 94.4; content tops audio 0 / midi 152.6 / practice 331.9 / appearance 428.3 / library 502.7. **Reachability acceptance verified in real Chrome:** wheel-scroll highlights every populated section (audio @0%, midi @30%, practice @60%, appearance @75%, library @90–100% of scroll range); every rail click keeps its clicked highlight; click-then-wheel yields to wheel intent (click Library → wheel to top → Audio); keyboard rail navigation (Tab + Enter) works; `aria-current` conveyed. The old fixed 25% line could only ever highlight audio/midi at this geometry (max reachable line position 241.5px < practice top 331.9px).
   - **Shell extraction:** the scroll-spy machinery (suppression timer, trigger policy, pane listeners) moved from `SettingsModal.svelte` into `src/lib/components/settings-scroll-spy.ts` (pure `scrollTriggerOffset` function unit-tested separately); the shell is 399 lines at the 7C-4 head (was 465, target ≤400).
   - **Deferred (follow-up work, not expanded here):** the factory-default drift guard (metronome 1.0 / cue 0.8 duplicated across `src-tauri/src/audio/metronome.rs:56-57` vs `src/lib/settings-contract.ts:38-39` with no sync test) — this change does not touch `settings-contract.ts`, so per the approved scope no shared-contract mirror was added; logged for follow-up work.
