---
version: alpha
name: PracticeBench Studio
description: Calm, dark-first tactile desktop and music-stand design system for local audio practice, waveform looping, Speed Ramp tempo training, and hands-free MIDI control.
colors:
  primary: "#E59A38"
  on-primary: "#111214"
  secondary: "#38A8D8"
  on-secondary: "#0A1318"
  tertiary: "#3CC98D"
  on-tertiary: "#091A12"
  neutral: "#17191C"
  surface: "#111214"
  on-surface: "#ECEEF2"
  error: "#F25F61"
  on-error: "#1A0808"
  dark:
    surface-canvas: "#111214"
    surface-panel: "#17191C"
    surface-elevated: "#1E2126"
    surface-hover: "#262A31"
    border-subtle: "#2A2E37"
    border-strong: "#3E4451"
    border-control: "#646D80"
    ink-primary: "#ECEEF2"
    ink-muted: "#A0A7B5"
    ink-subtle: "#858D9D"
    accent-primary: "#E59A38"
    accent-on-primary: "#111214"
    accent-loop: "#38A8D8"
    accent-on-loop: "#0A1318"
    accent-playhead: "#F5F6F8"
    accent-midi: "#B088FF"
    accent-on-midi: "#120C1F"
    accent-step-ramp: "#3CC98D"
    accent-on-step-ramp: "#091A12"
    accent-error: "#F25F61"
    accent-on-error: "#1A0808"
    waveform-peak: "#464E5E"
    waveform-rms: "#848DA0"
    score-paper-dimmed: "#D8D3C6"
  light:
    surface-canvas: "#F5F4F0"
    surface-panel: "#ECEAE4"
    surface-elevated: "#FFFFFF"
    surface-hover: "#E2DFD7"
    border-subtle: "#D5D1C8"
    border-strong: "#A8A398"
    border-control: "#767268"
    ink-primary: "#16181C"
    ink-muted: "#4D525E"
    ink-subtle: "#5E6472"
    accent-primary: "#9C5200"
    accent-on-primary: "#FFFFFF"
    accent-loop: "#006794"
    accent-on-loop: "#FFFFFF"
    accent-playhead: "#16181C"
    accent-midi: "#6938D4"
    accent-on-midi: "#FFFFFF"
    accent-step-ramp: "#11744B"
    accent-on-step-ramp: "#FFFFFF"
    accent-error: "#BD2628"
    accent-on-error: "#FFFFFF"
    waveform-peak: "#B8B4AA"
    waveform-rms: "#6C717D"
    score-paper-sepia: "#F4EFE2"
typography:
  headline-display:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.015em
  headline-lg:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.01em
  headline-md:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: 0em
  body-lg:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: 0em
  body-md:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: 0em
  body-sm:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.35
    letterSpacing: 0.005em
  label-lg:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0em
  label-md:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0.01em
  label-sm:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0.04em
  timecode-hero:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
    fontFeature: '"tnum" 1, "zero" 1'
  timecode-compact:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0em
    fontFeature: '"tnum" 1, "zero" 1'
  bpm-readout:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.01em
    fontFeature: '"tnum" 1, "zero" 1'
  keycap:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1
    letterSpacing: 0.02em
    fontFeature: '"tnum" 1, "zero" 1'
  stand:
    readout-hero:
      fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"
      fontSize: 52px
      fontWeight: 700
      lineHeight: 1.05
      letterSpacing: -0.02em
      fontFeature: '"tnum" 1, "zero" 1'
    headline:
      fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
      fontSize: 32px
      fontWeight: 600
      lineHeight: 1.15
      letterSpacing: -0.015em
    body:
      fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
      fontSize: 28px
      fontWeight: 500
      lineHeight: 1.25
      letterSpacing: 0em
    label:
      fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
      fontSize: 22px
      fontWeight: 600
      lineHeight: 1.2
      letterSpacing: 0.01em
spacing:
  base: 4px
  xxs: 2px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
  gutter: 12px
  margin: 16px
  stand:
    gutter: 16px
    padding: 20px
rounded:
  none: 0px
  xs: 2px
  sm: 4px
  md: 6px
  lg: 8px
  xl: 12px
  full: 9999px
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: "cubic-bezier(0.2, 0, 0, 1)"
  surface-enter:
    duration: 160ms
    delay: 0ms
    timingFunction: "cubic-bezier(0.16, 1, 0.3, 1)"
  surface-exit:
    duration: 120ms
    delay: 0ms
    timingFunction: "ease-in"
  midi-pulse:
    duration: 180ms
    delay: 0ms
    timingFunction: "ease-out"
  count-in-beat:
    duration: 90ms
    delay: 0ms
    timingFunction: "cubic-bezier(0, 0, 0.2, 1)"
components:
  button-primary:
    backgroundColor: "{colors.dark.accent-primary}"
    textColor: "{colors.dark.accent-on-primary}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 32px
  button-secondary:
    backgroundColor: "{colors.dark.surface-elevated}"
    textColor: "{colors.dark.ink-primary}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 32px
  button-ghost:
    backgroundColor: "{colors.dark.surface-panel}"
    textColor: "{colors.dark.ink-muted}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs}"
    height: 28px
  button-loop-active:
    backgroundColor: "{colors.dark.accent-loop}"
    textColor: "{colors.dark.accent-on-loop}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 32px
  button-midi-active:
    backgroundColor: "{colors.dark.accent-midi}"
    textColor: "{colors.dark.accent-on-midi}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 32px
  button-step-ramp-active:
    backgroundColor: "{colors.dark.accent-step-ramp}"
    textColor: "{colors.dark.accent-on-step-ramp}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 32px
  button-stand-transport:
    backgroundColor: "{colors.dark.accent-primary}"
    textColor: "{colors.dark.accent-on-primary}"
    typography: "{typography.stand.headline}"
    rounded: "{rounded.xl}"
    padding: "{spacing.stand.padding}"
    height: 72px
  input-numeric:
    backgroundColor: "{colors.dark.surface-canvas}"
    textColor: "{colors.dark.ink-primary}"
    typography: "{typography.bpm-readout}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs}"
    height: 32px
  badge-checkpoint:
    backgroundColor: "{colors.dark.accent-primary}"
    textColor: "{colors.dark.accent-on-primary}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xs}"
    height: 22px
  badge-keycap:
    backgroundColor: "{colors.dark.surface-elevated}"
    textColor: "{colors.dark.ink-muted}"
    typography: "{typography.keycap}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xs}"
    height: 20px
  badge-midi-binding:
    backgroundColor: "{colors.dark.accent-midi}"
    textColor: "{colors.dark.accent-on-midi}"
    typography: "{typography.keycap}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs}"
    height: 20px
  badge-error-offline:
    backgroundColor: "{colors.dark.accent-error}"
    textColor: "{colors.dark.accent-on-error}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs}"
    height: 22px
  panel-rail:
    backgroundColor: "{colors.dark.surface-panel}"
    textColor: "{colors.dark.ink-primary}"
    padding: "{spacing.md}"
    width: 248px
  bar-transport:
    backgroundColor: "{colors.dark.surface-elevated}"
    textColor: "{colors.dark.ink-primary}"
    padding: "{spacing.sm}"
    height: 52px
  bar-action:
    backgroundColor: "{colors.dark.surface-panel}"
    textColor: "{colors.dark.ink-muted}"
    typography: "{typography.body-sm}"
    padding: "{spacing.xs}"
    height: 28px
---

## Overview

PracticeBench looks and behaves like a precision acoustic studio instrument rather than a web application. Its personality is calm, tactile, keyboard-first, and visually quiet: low-glare neutral surfaces hold the structural chrome so the musician's eye locks effortlessly onto the audio waveform, playhead position, loop boundaries, and tempo readout. Designed dark-first for dim practice rooms, bedrooms, and stage setups—while maintaining a first-class warm-paper light mode for sunlit studios and printed-score workflows—the system balances high information density on desktop monitors with oversized, glanceable controls on companion music-stand tablets.  
Every element earns its screen space through functional grammar. Colors signal audio state rather than brand decoration, numbers align rigidly in tabular monospace so live playback ticks never jitter horizontally, and hands-free MIDI bindings appear directly atop the controls they trigger. PracticeBench rejects SaaS dashboards, marketing headers, translucent blur effects, and ornamental animations in favor of zero-latency feedback that respects a musician's focus mid-phrase.

## Colors

PracticeBench uses a semantic, mode-aware color system designed dark-first and calibrated independently for light mode rather than mechanically inverted. Dark mode rests on a charcoal-slate canvas (#111214) rather than pure #000000, and sets primary text in soft off-white (#ECEEF2) instead of pure #FFFFFF to curb halation and ocular fatigue during multi-hour transcription sessions. Light mode shifts to warm archival paper tones (#F5F4F0 and #ECEAE4) with deep neutral ink (#16181C) so synced sheet music and waveform containers sit comfortably in daylight.  
Functional audio accents are strictly partitioned so each workflow owns one unmistakable semantic slot: Warm Studio Amber for primary transport actions, count-in cues, and checkpoints; Studio Cerulean for A–B loop regions and handles; High-Luminance Neutral (#F5F6F8 dark / #16181C light) for the moving playhead needle; MIDI Violet for MIDI Map overlays and live controller triggers; Studio Emerald for Speed Ramp progression and LAN sync status; and Studio Crimson strictly for missing/offline local audio files and destructive removals.

| Semantic Token | Dark Mode Hex | Light Mode Hex | Functional Role | Worst-Case Contrast (Dark / Light) |
| :---- | :---- | :---- | :---- | :---- |
| surface-canvas | #111214 | #F5F4F0 | Primary waveform stage and deepest backdrop | Base canvas |
| surface-panel | #17191C | #ECEAE4 | Song/Version sidebar, inspector rail, action bar | Subtle tonal step |
| surface-elevated | #1E2126 | #FFFFFF | Transport dock, cards, inputs, popovers | Elevated layer |
| surface-hover | #262A31 | #E2DFD7 | Row hover and keyboard-selected list items | Distinct row shift |
| border-subtle | #2A2E37 | #D5D1C8 | 1px structural pane dividers and the default outline for interactive controls (Option A, 2026-12-19) | Low-noise containment |
| border-strong | #3E4451 | #A8A398 | Waveform beat grid and ruler ticks | Ruler legibility |
| border-control | #646D80 | #767268 | Literal `empty-state-v1` borders (import dropzone, `Configure MIDI`, empty-library `Import audio`); reserved for a future optional accessibility mode | 3.11:1 / 3.99:1 |
| ink-primary | #ECEEF2 | #16181C | Primary titles, active timecode, BPM readouts | 13.90:1 / 14.77:1 (AAA) |
| ink-muted | #A0A7B5 | #4D525E | Secondary labels, inactive versions, sub-copy | 6.68:1 / 6.50:1 (AA+) |
| ink-subtle | #858D9D | #5E6472 | Timestamps, keycaps, metadata captions | 4.84:1 / 4.93:1 (AA) |
| accent-primary | #E59A38 | #9C5200 | Play CTA, checkpoint flags, count-in flash | 6.93:1 / 4.82:1 (AA+) |
| accent-on-primary | #111214 | #FFFFFF | Text/icon ink atop primary amber buttons | 8.04:1 / 5.80:1 (AA+) |
| accent-loop | #38A8D8 | #006794 | A–B loop region fill (14% alpha), handles, pill | 5.97:1 / 5.18:1 (AA) |
| accent-on-loop | #0A1318 | #FFFFFF | Text/icon ink inside A–B handles and active pill | 6.93:1 / 6.24:1 (AA) |
| accent-playhead | #F5F6F8 | #16181C | 2px vertical playhead needle and top triangle | 17.33:1 / 17.77:1 (AAA) |
| accent-midi | #B088FF | #6938D4 | MIDI Map control outlines/tints (15% alpha), binding badges | 6.01:1 / 5.60:1 (AA) |
| accent-on-midi | #120C1F | #FFFFFF | Ink inside MIDI binding badges and active button | 7.11:1 / 6.74:1 (AA+) |
| accent-step-ramp | #3CC98D | #11744B | Speed Ramp active ramp, synced companion dot | 7.64:1 / 4.82:1 (AA+) |
| accent-on-step-ramp | #091A12 | #FFFFFF | Ink inside Speed Ramp active badges | 8.50:1 / 5.80:1 (AA+) |
| accent-error | #F25F61 | #BD2628 | Missing local FLAC/MP3 file, destructive alerts | 5.06:1 / 5.03:1 (AA) |
| accent-on-error | #1A0808 | #FFFFFF | Ink inside error pills and relocate buttons | 6.08:1 / 6.05:1 (AA) |
| waveform-peak | #464E5E | #B8B4AA | Outer peak transient envelope on canvas | Context peak silhouette |
| waveform-rms | #848DA0 | #6C717D | Inner RMS perceived-loudness waveform core | 5.62:1 / 4.89:1 (AA) |

Two color-engineering findings directly justify the semantic assignments above. Early testing of a vermilion playhead (#FF6B4A) against amber checkpoints (#E59A38) produced a CIELAB ΔE of only 10.1 under Viénot deuteranopia simulation, making the moving playhead difficult to separate from stationary checkpoint flags for red-green color-blind musicians. Moving the playhead to high-luminance neutral (#F5F6F8 on the dark canvas, #16181C on the light waveform well) lifts contrast to 17.33:1 and 17.77:1 respectively and raises minimum deuteranopia separation across all accents to ΔE 17.2. Because tritanopia still compresses cerulean (accent-loop) and emerald (accent-step-ramp) to ΔE 13.1 in dark mode and 9.2 in light mode, Step-It-Up elements must always pair hue with an ascending ramp icon (↗) and explicit pass typography (Pass 2/6).

## Typography

PracticeBench pairs two open-source typefaces chosen for cross-platform optical clarity across macOS CoreText, Windows ClearType, and Linux FreeType: **Inter** for UI chrome, song titles, and checkpoint labels, and **JetBrains Mono** for every temporal, rhythmic, pitch, and shortcut value. Any numeric value that ticks during playback or aligns vertically in lists—timecodes (02:14.38), BPM (112.5 BPM), tempo percentage (75%), pitch shift (-2 st, +15¢), loop durations, and MIDI channel/note bindings (CH1 · C2)—must enforce OpenType tabular figures and slashed zeros (font-feature-settings: "tnum" 1, "zero" 1) so live counters never shift horizontally.  
Because Windows ClearType subpixel rendering makes small labels below 11px look muddy compared to macOS antialiasing, 11px is the strict floor for micro-labels and keycaps, while 12px–13px governs standard desktop copy. In dark mode, medium weights (400–500) and slightly open tracking on uppercase micro-headers (+0.04em) prevent stroke halation on high-contrast panels.

| Token | Font Family | Size | Weight | Line Height | Tracking | OpenType / Usage |
| :---- | :---- | :---- | :---- | :---- | :---- | :---- |
| headline-display | Inter | 22px | 600 | 1.20 | -0.015em | Active Song title in workspace header |
| headline-lg | Inter | 16px | 600 | 1.25 | -0.010em | Modal titles, MIDI Learn sheet header |
| headline-md | Inter | 14px | 600 | 1.30 | 0em | Panel section headings, Checkpoint detail title |
| body-lg | Inter | 14px | 400 | 1.45 | 0em | Settings descriptions, Song notes |
| body-md | Inter | 13px | 400 | 1.40 | 0em | Default Song/Version list rows, inspector controls |
| body-sm | Inter | 12px | 400 | 1.35 | +0.005em | Action bar status, secondary file metadata (FLAC · 48 kHz) |
| label-lg | Inter | 13px | 500 | 1.20 | 0em | Primary and secondary transport buttons |
| label-md | Inter | 12px | 500 | 1.20 | +0.010em | Compact toolbar toggles, checkpoint list badges |
| label-sm | Inter | 11px | 600 | 1.20 | +0.040em | Uppercase rail headers, checkpoint flag chips |
| timecode-hero | JetBrains Mono | 22px | 600 | 1.10 | -0.020em | "tnum" 1, "zero" 1 — Main transport clock (01:42.8) |
| bpm-readout | JetBrains Mono | 13–14px (dock) / 16px (inspector) | 600 | 1.15 | -0.010em | "tnum" 1, "zero" 1 — Tempo (75% · 84 BPM) & Pitch (0 st) |
| timecode-compact | JetBrains Mono | 12px | 500 | 1.20 | 0em | "tnum" 1, "zero" 1 — Loop A/B bounds, ruler ticks |
| keycap | JetBrains Mono | 11px | 600 | 1.00 | +0.020em | "tnum" 1, "zero" 1 — Keyboard shortcuts & MIDI bindings |
| stand.readout-hero | JetBrains Mono | 52px | 700 | 1.05 | -0.020em | "tnum" 1, "zero" 1 — Music-stand Tempo/BPM/Count-in digits |
| stand.headline | Inter | 32px | 600 | 1.15 | -0.015em | Music-stand Song/Checkpoint banner & Play label |
| stand.body | Inter | 28px | 500 | 1.25 | 0em | Music-stand Checkpoint jump buttons |
| stand.label | Inter | 22px | 600 | 1.20 | +0.010em | Music-stand secondary toggles (Loop, Step-It-Up, Pitch) |

## Layout

PracticeBench organizes its desktop viewport on a strict **4px base grid** (4, 8, 12, 16, 24, 32px) inside a persistent **inverted-L studio frame** adapted from Linear and MuseScore Studio 4. Rather than constraining content inside a fixed-width marketing column, the workstation fills 100% of the desktop window from a minimum supported size of 960×640px up to ultrawide monitors, allocating every extra horizontal pixel directly to the audio waveform stage.

| Workspace Region | Dimensions & Collapsibility | Functional Contents & Keyboard Access |
| :---- | :---- | :---- |
| Top Chrome & Transport Dock | 52px high, full width, pinned | Top-left above 248px Left Rail: macOS traffic lights + sidebar collapse toggle. Transport Dock: primary solid amber Play/Pause (`||`) first on left, 8px gap, symmetric 3-button Checkpoint Nav `[⏮ | ↺ | ⏭]` (Previous checkpoint, Restart checkpoint, Next checkpoint), tinted amber `Count-In ●●●●` toggle, `timecode-hero`, labeled `Tempo` and `Pitch` scrubbers. Right: tinted cerulean split-button `[ Loop A–B | ▾ ]`, tinted emerald `↗ Speed Ramp` pill, Speaker icon (`volume_up`, Volume & Output popover), `MIDI Map` (`⌘M`), and Settings gear (`⌘,`). |
| Left Song & Version Rail | 248px wide (200–320px resizable), collapsible via Cmd/Ctrl+\\ | Compact 32px Song rows (expand inline to reveal 28px indented Version rows with active 2px amber left rail, hover `⋯` actions, and CVD-safe `⚠` offline warning triangle). Bottom `+ Import audio` button. |
| Center Practice Stage | Fluid canvas (min-width: 520px) | Vertically stacked with zero filler: (a) 36px **Stage Header** (left: Song title with hover `✎` inline rename + inline Version pills with `+N ▾` overflow + `+ Version`; right: `Track BPM [112] [Tap]`); (b) optional 40px **Offline Recovery Banner**; (c) 44px full-song **Overview Scrubber**; (d) **3-Lane Non-Overlapping Timeline** (`18px` Time Ruler + `24px` Checkpoint Lane + `20px` Loop Lane = `62px`); (e) `flex: 1` (min-height: 220px) **Zoomed Dual-Layer 2D Canvas Waveform** + unobtrusive `− + Fit` zoom cluster; and (f) optional future **Synced PDF Score** split pane. |
| Right Checkpoint & Speed Ramp Inspector | 280px wide, collapsible via Cmd/Ctrl+I (collapsed in empty state) | Ordered named checkpoints for the active version (only the current playhead checkpoint uses a solid amber index badge + 2px left rail), expandable **inline accordion** under any inspected checkpoint (Timestamp, BPM + `Tap`, `Count-in` beats, `Cue during playback` toggle, `Loop section`, Delete), and the docked **Speed Ramp** card shown only when Speed Ramp is toggled ON (Start %, End %, Step %, Repeats, On bump mode, Completion action, emerald pass bar). |
| Bottom Contextual Action & MIDI Bar | 28px high, full width, pinned inside `100vh` | Left: cursor timecode/beat coordinate or non-blocking status toast (e.g., Speed Ramp auto-loop echo). Right: 3–4 context-sensitive keycap hints (`Space Play`, `I/O Loop`, `⌘M MIDI Map`) plus live MIDI hardware connection status. |

## Elevation & Depth

PracticeBench communicates hierarchy through **tonal surface stepping and 1px hairline containment** rather than heavy drop shadows or translucent blur. Avoiding backdrop-filter is both an aesthetic and platform-stability mandate: Tauri builds face documented backdrop-filter failures on transparent macOS WKWebView windows and NVIDIA/Wayland compositing regressions on Linux WebKitGTK.

| Elevation Level | Surface Token (Dark / Light) | Containment Treatment | Assigned UI Zones |
| :---- | :---- | :---- | :---- |
| Level 0 (Stage Well) | #111214 / #F5F4F0 | Recessed canvas; no shadow | Zoomed waveform canvas, numeric encoder wells |
| Level 1 (Docked Rails) | #17191C / #ECEAE4 | 1px solid border-subtle along inner pane edge only | Left Song/Version rail, Right Inspector, Bottom Action Bar |
| Level 2 (Active Chrome) | #1E2126 / #FFFFFF | 1px solid border-subtle (dark); 1px solid border-subtle + subtle 0 1px 2px rgba(22,24,28,0.06) (light) | Top Transport Dock, Waveform Well (light mode), inline parameter cards |
| Level 3 (Floating Overlays & Popovers) | #1E2126 / #FFFFFF | 1px solid border-strong (#3E4451) + tight crisp shadow (0 8px 24px rgba(0,0,0,0.45) dark / 0 6px 20px rgba(22,24,28,0.12) light) + anchored upward caret (`▲`). Keeping Level 3 on `#1E2126` preserves `#858D9D` `ink-subtle` at `4.84:1` (≥ 4.5:1 WCAG AA); non-text outline contrast (WCAG 1.4.11) is deferred per `DESIGN_DELTAS.md` (Option A, 2026-12-19). | Loop Settings popover (`Loop A–B | ▾`), Volume & Output popover (`🔊`), Settings modal, Command Palette (`Cmd/Ctrl+K`), Context/overflow menus |

In dark mode, surfaces step progressively lighter (#111214 → #17191C → #1E2126 → #262A31) to preserve physical console depth without relying on shadows that disappear on dark backgrounds. Where an adjacent tonal contrast already separates two panes, share a single 1px border rather than doubling stroke lines.

## Shapes

PracticeBench applies a restrained, machined radius hierarchy modeled on precision studio hardware and Raycast's compact radii. Rectilinear edges anchor time-domain audio canvases so beat markers and playheads read with geometric exactness, while interactive controls soften slightly for tactile grip.

| Radius Token | Dimension | Assigned Surfaces & Components |
| :---- | :---- | :---- |
| none | 0px | Full-bleed waveform canvases, docked sidebars, split-pane dividers, top/bottom chrome bars |
| xs | 2px | Keyboard keycap badges, ruler checkpoint flag chips, checkpoint meta chips, slider tracks, segmented-control pills (scope tabs, click-sound pills), loop ruler range bars, vertical A–B bracket grips, overview viewport frame, progress ticks |
| sm | 4px | Workhorse radius for desktop buttons, transport toggles, numeric encoder wells, text inputs, segmented-control containers, MIDI binding tags (CH1·CC64), version pills, zoom cluster |
| md | 6px | Empty-state action buttons and the empty-library `Import audio` button (`empty-state-v1` `rounded-md`); reserved for larger desktop controls |
| lg | 8px | Modals, context menus, popovers, import dropzone |
| xl | 12px | Music-stand tablet companion touch pads (56–72px tall) for unmistakable peripheral touch zones |
| full | 9999px | Strictly reserved for live status dots (MIDI pulse, LAN companion sync, count-in beat pips) and slider thumbs—never generic rectangular desktop buttons |

## Motion & Micro-interaction

Motion in PracticeBench operates under two strict regimes: **audio-clock canvas rendering** and **crisp mechanical UI state changes**. Decorative entrance choreography, spring overshoots, and parallax motion are prohibited.  
During playback, the playhead needle, zoomed waveform scrolling, live RMS meters, and visual count-in beat pips synchronize directly to the audio engine clock (currentTime) inside a requestAnimationFrame canvas loop rather than CSS transitions. Following real-time HTML5 Canvas rendering best practices, the canvas backing buffer scales by window.devicePixelRatio for Retina sharpness and clamps deltaTime to ≤ 100ms upon window focus recovery so the waveform never jumps violently after switching apps.  
Interface controls respond with tight mechanical timing: button state fills, toggles, and active row shifts settle in 100ms (cubic-bezier(0.2, 0, 0, 1)), while floating menus and command palettes enter in 160ms with a 4px vertical shift and exit in 120ms. Incoming MIDI notes or foot-pedal presses trigger a 180ms ease-out violet pulse along the bound control border and bottom MIDI indicator, confirming hardware input from across the room without altering layout geometry. Visual count-in pips flash on each beat (1 · 2 · 3 · 4) with 90ms decay and a visually accented downbeat. Under prefers-reduced-motion: reduce, panel slides are removed, continuous smooth waveform scrolling switches to crisp page-turn jumps at the viewport edge, and pulsing MIDI Learn rings replace motion with a high-contrast static 2px violet outline.

## Voice & Content Strategy

PracticeBench communicates like a focused studio engineer: terse, exact, and free of consumer cheerleading. All buttons, menu items, and inspector controls use **sentence case** (Set loop start, Step-It-Up trainer, Relocate audio file), reserving uppercase strictly for 11px structural rail headers (SONGS, CHECKPOINTS) and standard audio abbreviations (BPM, MIDI, FLAC, A–B). Button copy stays within one to two words.  
Musical values follow canonical formatting across every surface: timecodes render as MM:SS.d during playback and MM:SS.dd during fine loop adjustment; tempo displays integer percentages paired with derived BPM whenever a checkpoint tempo is defined (75% · 90 BPM); pitch shifts always include explicit polarity (+2 st, -1 st · -12¢, or 0 st); and MIDI bindings display concise hardware tokens (Pedal CC64, C#2, Chord C–E–G). Rather than interrupting practice with onboarding tours, PracticeBench teaches shortcuts passively in the bottom Action Bar (Space Play · I/O Set Loop · L Release Loop · ⌘M MIDI Learn). When a local FLAC or MP3 file moves or sits on an unmounted drive, error copy avoids raw OS stack traces and states the exact broken path alongside an inline recovery trigger (Audio file moved or offline — Relocate file…) while keeping all saved checkpoints, loops, and notes intact.

## Components

Every component shares a single token contract across dark and light modes, enforces visible keyboard focus rings (2px solid accent-primary with 2px offset), and specifies pointer, keyboard, and MIDI-mapped states uniformly.

| Component | Anatomy & Dimensions | Interaction & State Contract |
| :---- | :---- | :---- |
| Transport Dock (bar-transport) | 52px elevated bar; solid amber Play/Pause (`||`) + 8px gap + symmetric `[⏮ | ↺ | ⏭]` Checkpoint Nav, tinted amber `Count-In ●●●●`, `timecode-hero`, labeled `Tempo`/`Pitch` scrubbers, tinted split `[ Loop A–B | ▾ ]`, tinted `↗ Speed Ramp`, Speaker icon (`🔊`), `MIDI Map`, Settings gear. | Solid amber reserved strictly for primary Play/Pause; active mode toggles use calm tinted fills (12–15% accent + 1px border, ≥ 5:1 contrast). Clicking timecode edits timestamp directly. |
| Tactile Scrubber Encoder (input-numeric) | 30–32px recessed well (`surface-canvas`) with `border-subtle` (`#2A2E37`), flanking `−`/`+` step buttons, and monospace readout. | Adobe-style scrubbing: drag left/down to decrease, right/up to increase (`ew-resize`); hold `Shift` for 0.1% / 1¢ fine resolution; click once to type exact value; double-click to reset (`100%` / `0 st`). |
| Song & Version Tree Row | 32px parent Song row (disclosure chevron, title, version count, hover `⋯` menu); 28px indented Version child row (codec tag `FLAC`/`MP3`, active 2px left amber bar, CVD-safe `⚠` warning triangle if offline). | Single-click switches active version immediately; hover `⋯` exposes Rename, Add version, Reveal in Finder, Remove (double-click also renames inline). Files remain read-only in place. |
| Checkpoint List Item & Inline Accordion | Compact inspector row with index badge (solid amber ONLY for current playhead checkpoint; outlined for others), name, monospace start time, readable chips (`112 BPM`, `4 beats`, `Cue during playback`). | Click jumps playhead; clicking edit/double-click expands a single **inline accordion** directly beneath that row (Timestamp, BPM + `Tap`, `Count-in` beats, `Cue during playback` toggle, `Loop section`, Delete). |
| Speed Ramp Panel | Docked inspector card shown **only when Speed Ramp is toggled ON**; emerald header (`↗ SPEED RAMP`), 2-column numeric grid (Start %, End %, Step %, Repeats, On bump mode, Completion action), and emerald pass-progress bar (`Pass 2 of 6 · 75% → 80%`). | Always ramps the active A–B loop (auto-enabling/snapping A–B with a bottom-bar toast if unset). Plays configured gap/count-in at the *new* tempo on each speed bump; `Hold ramp speed` keeps current tier if the musician stumbles. |
| MIDI Map Mode & Drawer | Pure neutral charcoal canvas (no muddy full-screen wash) + slim `24px` `MIDI MAP MODE` strip (`#1E182B`) below Top Dock + 15% violet tint & `1px` `#B088FF` outline on mappable controls (`1px` `#111214` halo on mapped corner dots; no overlapping text pills on cramped buttons). Right `MIDI MAPPINGS` drawer (`280px`) with `Global Defaults` / `This Song` scope and **2-line rows** + docked `LIVE MIDI MONITOR` (raw events only, no relative timestamps). | Toggle via `⌘M` or `MIDI Map`. Click any highlighted control or row (`+ Bind`) to arm (bold `2px` violet ring on control + expanded row showing `● Press key, chord, or pedal…`). Displays human-readable standard pedals (`Sostenuto (CC66)`, `Soft Pedal (CC67)`). Line 1 right shows explicit `Global · Disable`, `Override · Reset`, or `Cancel` actions. |
| Offline Recovery Banner | Inline 40px crimson-tinted bar (`#2A1618`, `1px` `#F25F61`/45% border) anchored beneath Stage Header when active track is unreachable. | Preserves dimmed cached waveform (30% opacity) and all editable checkpoints; ghosted loop bounds with zero blue wash. Middle-truncates path; offers `Retry` (re-checks all offline tracks), `Relocate file…` (with sibling-folder relink toast), and conditional `Switch to <Version>` when ≥1 sibling version is online. |
| Bottom Action Bar (bar-action) | 28px bottom strip (`surface-panel`), 1px top hairline, pinned inside `100vh`. | Left displays cursor timestamp/beat or transient confirmation toast; right displays 3–4 dynamic `badge-keycap` shortcuts + live MIDI device status. |

## Do's and Don'ts

> * **Do** validate every foreground/background token pair against both colors.dark.\* and colors.light.\* surfaces so normal text stays ≥ 4.5:1 WCAG AA. Non-text control-outline contrast (WCAG 1.4.11 ≥ 3:1) is explicitly deferred (Option A, 2026-12-19) — a future optional accessibility mode may reintroduce brighter outlines.  
> * **Do** pair every semantic color accent with a secondary shape, glyph, or text label (A/B loop brackets, ↗ Step-It-Up icon, MIDI badge, ! offline alert) so musicians with deuteranopia, protanopia, or tritanopia never depend on hue alone.  
> * **Do** enforce font-feature-settings: "tnum" 1, "zero" 1 on every timecode, BPM, tempo percentage, pitch shift, and pass counter.  
> * **Do** render waveforms via HiDPI-scaled HTML5 2D Canvas backed by cached peak/RMS buffers rather than hundreds of DOM div elements or WebGL2 shaders prone to silent Linux software fallback.  
> * **Do** pair an explicit background fill shift (surface-hover) with crisp foreground contrast on selected dark-mode rows, and keep shortcut hints at ≥ 4.5:1 (ink-subtle), never faint 30–40% opacity.  
> * **Don't** use CSS backdrop-filter: blur(), glassmorphism, or semi-transparent window chrome—they cause rendering regressions on macOS Tauri transparent windows and compositing instability on Linux WebKitGTK.  
> * **Don't** introduce SaaS dashboards, hero marketing headers, onboarding carousels, decorative neon gradients, or gamified streak widgets inside PracticeBench.  
> * **Don't** use pure #000000 canvas backgrounds or pure #FFFFFF body text in dark mode.  
> * **Don't** allow MIDI bindings, keyboard shortcuts, or companion-remote buttons to drift from desktop button logic; every input modality must invoke the same semantic action layer.  
> * **Don't** assign red or vermilion to the moving playhead needle, as it collapses perceptually into amber checkpoint flags under red-green color blindness.  
> * **Don't** shrink music-stand tablet touch targets below 56px or primary button labels below 28px when designed for 2–3 foot viewing.

## Waveform and Checkpoint Visual Language

The interactive waveform is PracticeBench's primary visual instrument and must read cleanly at a peripheral glance mid-phrase. Every waveform renders two concentric amplitude envelopes per horizontal pixel column from precomputed Rust DSP peak buffers: a wider, lower-contrast **Peak silhouette** (waveform-peak) exposing sharp transients such as drum attacks and piano strikes, layered beneath a denser, higher-contrast **RMS loudness core** (waveform-rms, 5.62:1 dark / 4.89:1 light) representing perceived loudness and musical phrasing. Stereo audio sums to a clean mono envelope by default to preserve vertical screen real estate, with an optional split L/R toggle in the bottom bar.  
Adapted directly from Anytune, a 44px full-song **Overview Scrubber** remains pinned above a **3-Lane Non-Overlapping Timeline** (`18px` Time Ruler + `24px` Checkpoint Lane + `20px` Loop Lane = `62px`) and the Zoomed Waveform. Separating the three lanes eliminates vertical collisions between timestamp ticks, checkpoint flags (which truncate cleanly up to the next flag's `x` position), and draggable A–B loop handles. A 1px framed viewport lens in the Overview indicates the magnified time slice below; dragging the lens pans smoothly while clicking anywhere repositions playback immediately.  
To prevent visual clutter when grids, loops, checkpoints, and playback needles stack together, the canvas and overlay stack renders in a strict six-layer Z-order from back to front: (1) surface-canvas well and subtle border-strong (35% alpha) beat/time ticks; (2) Dual-layer Peak + RMS waveform; (3) Active A–B loop cerulean wash (accent-loop at 14% alpha), dimming audio outside the A–B region to 65% opacity while looping is active (when Loop A–B is OFF, bounds drop to ghosted handles with zero blue wash); (4) Vertical amber checkpoint hairlines (1px, 55% alpha) plus contextual dotted amber beat-tick lines immediately preceding the active checkpoint when `Cue during playback` is enabled (and a dark pre-roll tick strip to the left of `0:00` in the zoomed waveform when an early count-in extends before track start); (5) Cerulean A and B draggable bracket handles linked by a solid 3px span bar in the Loop Lane; and (6) The 2px high-luminance neutral playhead needle (#F5F6F8 dark / #16181C light) with a 10px top cap always drawn on top. Toggling `Loop A–B` OFF during playback continues smoothly past point B without destroying the A–B bounds.

## Interaction State Contracts and MIDI Map Flow

Musicians routinely glance at the screen for less than half a second between measures, so every operational state pairs an unmistakable focal change with peripheral confirmation and deterministic audio behavior.

| System State | Primary Visual Indicator | Secondary / Peripheral Cue | Exit / Recovery Interaction |
| :---- | :---- | :---- | :---- |
| Empty / First Launch | Calm dashed dropzone (`Drop audio files to start` · `FLAC, MP3, or WAV` · `[Import audio…]` `[Configure MIDI]`); all playback controls uniformly dimmed; right inspector collapsed. | Left rail shows quiet `No songs yet`; bottom bar shows `Ready — drag audio files into the window or press ⌘O`. | Drag audio files anywhere or click `Import audio…` (`⌘O`). |
| Idle / Paused | Solid amber Play button (`accent-primary`); stationary playhead needle; full neutral waveform brightness. | Bottom Action Bar shows `Space Play · I/O Loop · ⌘M MIDI Map`. | `Space`, Play button, or bound MIDI/pedal trigger. |
| Playing | Play swaps to Pause icon (`||`); smooth 60–120 fps playhead sweep and ticking `timecode-hero`. | Current playhead checkpoint row highlights with solid amber index badge, `surface-hover`, and left amber rail. | `Space` pauses in place; `Restart checkpoint` (`↺`) returns to start of current checkpoint (or `A` if looping). |
| Count-In Active | Amber beat pips (`1 · 2 · 3 · 4`) flash in transport dock synced to procedurally synthesized Rust clicks (`Woodblock`, `Soft`, `Digital`). | Playhead holds armed at start/checkpoint (or glides across pre-roll strip before `0:00`) until beat 1 enters. | Completing count-in launches audio seamlessly; `Space` cancels immediately. |
| A–B Looping | Tinted cerulean split-button `[ Loop A–B | ▾ ]`; 14% cerulean wash inside A–B bounds; outer waveform visibly dimmed to 65%. | Action Bar reports loop duration; `▾` opens Loop Settings popover (`Seamless` / `Gap` / `Count-In` + inherited BPM). | Toggling `Loop A–B` OFF (or jumping to a checkpoint outside A–B) disables repeat while preserving ghosted bounds. |
| Speed Ramp Active | Tinted emerald `↗ Speed Ramp · 2/6` pill + docked right-inspector `SPEED RAMP` card with live pass bar (`Pass 2 of 6 · 75% → 80%`). | Always ramps active A–B loop (auto-enabling/snapping bounds with a bottom-bar echo if unset); plays configured count-in/gap at the *new* tempo on each speed bump. | Runs configured completion action (`Hold tempo` / `Stop`); `Hold ramp speed` keeps current tier. |
| MIDI Map Listening | Pure charcoal canvas + slim `24px` `MIDI MAP MODE` strip + 15% violet tint & 1px `#B088FF` outline on mappable controls; armed control has 2px violet ring. | Right `MIDI MAPPINGS` drawer (`Global Defaults` / `This Song`, 2-line rows) expands armed row with `● Press key, chord, or pedal…`; docked `LIVE MIDI MONITOR` shows raw incoming events. | Press key, chord (80ms window), or pedal to bind; `Esc` or `Done` exits. |
| Active MIDI Trigger | 180ms violet pulse outline on the invoked UI control + brief violet flash on bottom MIDI status dot. | Action Bar momentarily echoes trigger (`Sostenuto (CC66) → Play / Pause`). | Auto-decays in 180ms without stealing keyboard focus. |
| Offline / Missing Audio | 40px crimson-tinted inline banner beneath Stage Header with middle-truncated path; cached waveform dimmed to 30%; ghosted loop handles (zero blue wash); Play disabled. | Offline Song/Version rows display a CVD-safe `⚠` warning triangle (≥ 12px); all checkpoints remain readable and editable. | `Retry` (re-checks all offline tracks), `Relocate file…` (with sibling-folder relink toast), or conditional `Switch to <Version>`. |

To make hands-free practice practical across pianos, guitars, and orchestral instruments, PracticeBench extends Ableton Live's direct-overlay MIDI Map Mode with three practice-oriented capabilities. First, **Chord Triggers** apply a configurable 80ms simultaneity window so pianists can bind extreme-register clusters (such as A0 + B♭0) to Play/Pause or Step-It-Up Hold without triggering accidentally during normal repertoire. Second, **Pedal Polarity & Latch Detection** automatically distinguishes momentary sustain switches (CC64 ≥ 64), latching stompboxes, and continuous expression pedals mapped to tempo or gain. Third, **Global vs. Song-Scoped Profiles** persist standard foot-pedal transport bindings globally across every piece while allowing optional per-song overrides—eliminating the per-project mapping reset common in traditional DAWs.

## Desktop vs. Music-Stand Legibility and Synced PDF Guidelines

When PracticeBench projects its future **LAN Tablet Companion Remote** onto an iPad or Android tablet sitting on a music stand **2 to 3 feet (61 to 91 cm)** away, standard desktop typography becomes unreadable. Under ISO 9241-303 and ANSI/HFES 100 ergonomic standards, text legibility depends on subtended visual angle rather than raw CSS pixels: **16 arcminutes** sets the absolute floor for accurate reading, **20–22 arcminutes** defines comfortable sustained reading, and **30 arcminutes** represents glanceable signage read mid-motion. Calculating required capital height via h \= 2D \\tan(\\theta / 2) and converting through Inter and JetBrains Mono's cap-height ratio (0.727) across typical desktop and tablet pixel densities yields the exact scaling curve below:  

| Viewing Context | Distance | CSS PPI | 16' Floor | 22' Comfortable | 30' Glance Signage | PracticeBench Assigned Tokens |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Desktop 1080p/1440p Monitor | 55 cm (1.8 ft) | 96 | 13.3px | 18.3px | 25.0px | 13px body, 16px BPM, 22px hero clock |
| Desktop MacBook / 4K HiDPI | 55 cm (1.8 ft) | 114 | 15.8px | 21.7px | 29.6px | 13–14px body, 16px BPM, 22px hero clock |
| Music-Stand iPad @ 2.0 ft | 61 cm (2.0 ft) | 132 | 20.3px | 27.9px | 38.1px | 22px labels, 28px buttons, 52px BPM/count-in |
| Music-Stand iPad @ 2.5 ft | 76 cm (2.5 ft) | 132 | 25.4px | 34.9px | 47.5px | 28px checkpoint text, 32px headers, 52px readout |
| Music-Stand iPad @ 3.0 ft | 91.4 cm (3.0 ft) | 132 | 30.4px | 41.8px | 57.0px | 32px headers, 52–60px hero BPM & count-in |
| Music-Stand Android Tablet @ 3.0 ft | 91.4 cm (3.0 ft) | 110 | 25.3px | 34.8px | 47.5px | 28px checkpoint text, 52px hero BPM |

These ISO benchmarks assume normal 6/6 visual acuity, head-on viewing, and even lighting. Because U.S. human-factors data notes that more than a quarter of adults have worse than 20/20 acuity even with their usual glasses—and music stands introduce off-axis tilt and dim stage lighting—PracticeBench intentionally targets the upper comfortable-to-glanceable band rather than the 16-arcminute floor.  
Touch targets and spatial density scale proportionally with viewing distance. While WCAG 2.2 SC 2.5.8 permits 24×24px minimum targets on pointer-driven desktops and SC 2.5.5 sets 44×44px as the enhanced handheld touch floor, reaching out to a music stand mid-phrase with a guitar pick or bow requires generous physical tolerance. PracticeBench therefore swaps from its dense desktop chrome to a dedicated **Music-Stand Companion Mode** that preserves the exact same semantic color tokens while stripping editing controls down to oversized performance pads:

| Ergonomic Dimension | Desktop Studio Mode (\~55 cm) | Music-Stand Companion Mode (2–3 ft / 61–91 cm) |
| :---- | :---- | :---- |
| Primary Layout Split | 3-pane inverted-L frame (Songs rail, dual waveform, Checkpoint/Step-It-Up inspector) | Portrait 60% / 40% split: top 60% synced PDF score (or zoomed loop progress strip), bottom 40% dark-slate oversized touch dock |
| Primary Controls & Touch Size | 28–32px buttons, 32px numeric scrubbers, 4–12px gutters | 72px-tall primary pads (Play/Pause, Loop A–B, -5% / +5% Tempo, Checkpoint jump pills), 56×56px minimum secondary toggles, 16px minimum gutters |
| Typography Tier | 13px body, 16px BPM, 22px hero clock | 22px secondary labels, 28px checkpoint pads, 32px headers, 52px bold tabular tempo/BPM & count-in readout |
| Persistent Status Telemetry | Bottom 28px Action Bar (keycaps + hover coordinates + MIDI dot) | Top high-contrast thin status bar with emerald LAN Synced dot and violet Pedal Ready badge |

Finally, PracticeBench's future **Synced PDF Sheet Music** pane incorporates stage-tested reading ergonomics from forScore and MuseScore Studio 4 so bright white pages never blind musicians in dim rooms. Independent of the application theme, the PDF renderer offers three paper filters—**True White** for daylight, **Warm Sepia** (#F4EFE2) to soften prolonged desktop reading, and **Stage Dimmed / Inverted** (#D8D3C6 dimmed paper or inverted dark staves)—so raw white PDFs never blast glare inside the #111214 dark workspace. Each audio checkpoint can bind to a PDF page number and a **per-page saved horizontal half-page turn divider**; when playback crosses a checkpoint or the musician taps a Bluetooth/MIDI foot pedal, the upper half of the upcoming page replaces the upper half already played while the bottom half stays stationary for seamless sight-reading. In fullscreen Music-Stand view, tapping the center of the page toggles header chrome cleanly without misfiring a turn, while the left and right 18% edge margins—or a mapped foot pedal—remain reserved solely for backward and forward turns.
