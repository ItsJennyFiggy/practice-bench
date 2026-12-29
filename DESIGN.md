---
version: 0.2.0
name: PracticeBench Studio
description: Calm, dark-first tactile desktop and music-stand design system for local audio practice, checkpoints, hands-free MIDI control, and planned tempo/looping/score workflows.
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
    border-hairline: "#1E2126"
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
    surface-midi-banner: "#1E182B"
    border-midi-banner: "rgba(176, 136, 255, 0.4)"
    accent-step-ramp: "#3CC98D"
    accent-on-step-ramp: "#091A12"
    accent-error: "#F25F61"
    accent-on-error: "#1A0808"
    waveform-peak: "#464E5E"
    waveform-rms: "#848DA0"
    score-paper-dimmed: "#D8D3C6"
    score-paper-sepia: "#F4EFE2"
  light:
    surface-canvas: "#F5F4F0"
    surface-panel: "#ECEAE4"
    surface-elevated: "#FFFFFF"
    surface-hover: "#E2DFD7"
    border-hairline: "#E2DFD7"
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
    surface-midi-banner: "#F2ECFC"
    border-midi-banner: "rgba(105, 56, 212, 0.35)"
    accent-step-ramp: "#11744B"
    accent-on-step-ramp: "#FFFFFF"
    accent-error: "#BD2628"
    accent-on-error: "#FFFFFF"
    waveform-peak: "#C9C5BB"
    waveform-rms: "#858A96"
typography:
  headline-display:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.015em
  headline-lg:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.01em
  headline-md:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: 0em
  body-lg:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: 0em
  body-md:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: 0em
  body-sm:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.35
    letterSpacing: 0.005em
  label-lg:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0em
  label-md:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0.01em
  label-sm:
    fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0.04em
  timecode-hero:
    fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
    fontFeature: '"tnum" 1, "zero" 1'
  timecode-compact:
    fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0em
    fontFeature: '"tnum" 1, "zero" 1'
  bpm-readout:
    fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.01em
    fontFeature: '"tnum" 1, "zero" 1'
  keycap:
    fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1
    letterSpacing: 0.02em
    fontFeature: '"tnum" 1, "zero" 1'
  stand:
    readout-hero:
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace"
      fontSize: 52px
      fontWeight: 700
      lineHeight: 1.05
      letterSpacing: -0.02em
      fontFeature: '"tnum" 1, "zero" 1'
    headline:
      fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
      fontSize: 32px
      fontWeight: 600
      lineHeight: 1.15
      letterSpacing: -0.015em
    body:
      fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
      fontSize: 28px
      fontWeight: 500
      lineHeight: 1.25
      letterSpacing: 0em
    label:
      fontFamily: "'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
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
    height: 30px
  button-secondary:
    backgroundColor: "{colors.dark.surface-elevated}"
    textColor: "{colors.dark.ink-primary}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 30px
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
    height: 30px
  button-midi-active:
    backgroundColor: "{colors.dark.accent-midi}"
    textColor: "{colors.dark.accent-on-midi}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 28px
  button-step-ramp-active:
    backgroundColor: "{colors.dark.accent-step-ramp}"
    textColor: "{colors.dark.accent-on-step-ramp}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 30px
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
    typography: "{typography.keycap}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs}"
    height: 30px
  badge-checkpoint:
    backgroundColor: "{colors.dark.accent-primary}"
    textColor: "{colors.dark.accent-on-primary}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xxs}"
    height: 16px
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
    height: 20px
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

# PracticeBench Design System

This file is the **single source of truth** for PracticeBench's visual tokens, layout contracts, component behavior, and accessibility guardrails. Production CSS custom properties live in `src/styles/tokens.css` (plus shared settings-row utilities in `src/styles/rows.css`). Foundational sections mark planned tokens inline, while feature-level sections distinguish **Implemented (`v0.1.0+`)** behavior from **Planned Roadmap Specifications** so contributors never confuse future specs with shipped UI.

## Overview

PracticeBench looks and behaves like a precision acoustic studio instrument rather than a web application. Its personality is calm, tactile, keyboard-first, and visually quiet: low-glare neutral surfaces hold the structural chrome so the musician's eye locks effortlessly onto the audio waveform, playhead position, checkpoints, and tempo readout. Designed dark-first for dim practice rooms and stage setups—while maintaining a first-class warm-paper light mode for sunlit studios—the system balances high information density on desktop monitors with future oversized, glanceable controls for companion music-stand tablets.

Every element earns its screen space through functional grammar. Colors signal audio state rather than brand decoration, numbers align rigidly in tabular monospace so live playback ticks never jitter horizontally, and hands-free MIDI bindings appear directly atop the controls they trigger. PracticeBench rejects SaaS dashboards, marketing headers, translucent blur effects, and ornamental animations in favor of zero-latency feedback that respects a musician's focus mid-phrase.

## Colors

PracticeBench uses a semantic, mode-aware color system designed dark-first and calibrated independently for light mode rather than mechanically inverted. Dark mode rests on a charcoal-slate canvas (`#111214`) rather than pure `#000000`, and sets primary text in soft off-white (`#ECEEF2`) instead of pure `#FFFFFF` to curb halation during long sessions. Light mode shifts to warm archival paper tones (`#F5F4F0` and `#ECEAE4`) with deep neutral ink (`#16181C`).

Functional accents are strictly partitioned so each workflow owns one semantic slot: **Warm Studio Amber** for primary transport actions, count-in cues, and checkpoints; **High-Luminance Neutral** (`#F5F6F8` dark / `#16181C` light) for the moving playhead needle; **MIDI Violet** for MIDI Map overlays and live controller triggers; **Studio Crimson** strictly for offline/missing audio files and destructive removals; plus reserved tokens for planned **Studio Cerulean** (A–B loop regions) and **Studio Emerald** (Speed Ramp and hardware/LAN connected indicators).

| Semantic Token | Dark Mode | Light Mode | Status | Functional Role | Worst-Case Contrast (Dark / Light) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `surface-canvas` | `#111214` | `#F5F4F0` | Implemented | Primary waveform stage, numeric wells, Settings detail pane | Base canvas |
| `surface-panel` | `#17191C` | `#ECEAE4` | Implemented | Left Songs rail, Right Inspector, Bottom Action Bar, Settings modal shell, segmented-control wells | Subtle tonal step |
| `surface-elevated` | `#1E2126` | `#FFFFFF` | Implemented | Transport Dock, Settings modal header, floating popovers, secondary buttons | Elevated layer |
| `surface-hover` | `#262A31` | `#E2DFD7` | Implemented | Row hover and selected list items | Distinct row shift |
| `border-hairline` | `#1E2126` | `#E2DFD7` | Implemented | Subtle checkpoint row dividers and waveform zero-crossing line | Subtle divider |
| `border-subtle` | `#2A2E37` | `#D5D1C8` | Implemented | Default `1px` structural pane dividers and interactive control outlines | Low-noise containment |
| `border-strong` | `#3E4451` | `#A8A398` | Implemented | Popover, modal, and menu borders (plus popover caret), and modified Tempo/Pitch encoder wells; waveform beat grid planned | Overlay containment |
| `border-control` | `#646D80` | `#767268` | Implemented | Higher-contrast borders on empty-state dropzone, `Configure MIDI`, and empty-library `Import audio` | `3.11:1` / `3.99:1` |
| `ink-primary` | `#ECEEF2` | `#16181C` | Implemented | Primary titles, active timecode, BPM readouts | `13.90:1` / `14.77:1` (AAA) |
| `ink-muted` | `#A0A7B5` | `#4D525E` | Implemented | Secondary labels, inactive versions, sub-copy | `6.68:1` / `6.50:1` (AA+) |
| `ink-subtle` | `#858D9D` | `#5E6472` | Implemented | Timestamps, keycaps, metadata captions | `4.84:1` / `4.93:1` (AA) |
| `accent-primary` | `#E59A38` | `#9C5200` | Implemented | Play/Pause CTA, checkpoint flags, active-row indicator, focus rings | `6.93:1` / `4.82:1` (AA+) |
| `accent-on-primary` | `#111214` | `#FFFFFF` | Implemented | Text/icon ink atop primary amber buttons | `8.04:1` / `5.80:1` (AA+) |
| `accent-playhead` | `#F5F6F8` | `#16181C` | Implemented | `2px` vertical playhead needle and top cap | `17.33:1` / `17.77:1` (AAA) |
| `accent-midi` | `#B088FF` | `#6938D4` | Implemented | MIDI Map outlines/tints (15% alpha), bound dots, binding pills, live trigger pulse | `6.01:1` / `5.60:1` (AA) |
| `accent-on-midi` | `#120C1F` | `#FFFFFF` | Implemented | Ink inside filled MIDI controls and badges | `7.11:1` / `6.74:1` (AA+) |
| `surface-midi-banner` | `#1E182B` | `#F2ECFC` | Implemented | Slim `24px` `MIDI MAP MODE` status strip background | Tinted banner surface |
| `border-midi-banner` | `rgba(176,136,255,0.4)` | `rgba(105,56,212,0.35)` | Implemented | `MIDI MAP MODE` status strip bottom hairline | Tinted banner hairline |
| `accent-step-ramp` | `#3CC98D` | `#11744B` | Implemented | Speed Ramp chip, docked panel, progress bar, and connected status dot (planned LAN sync dot) | `7.64:1` / `4.82:1` (AA+) |
| `accent-on-step-ramp` | `#091A12` | `#FFFFFF` | Implemented | Ink inside filled Speed Ramp badges | `8.50:1` / `5.80:1` (AA+) |
| `accent-loop` | `#38A8D8` | `#006794` | Implemented | A–B loop region fill (14% alpha), handles, and active pill | `5.97:1` / `5.18:1` (AA) |
| `accent-on-loop` | `#0A1318` | `#FFFFFF` | Implemented | Ink inside A–B handles and active loop pill | `6.93:1` / `6.24:1` (AA) |
| `accent-error` | `#F25F61` | `#BD2628` | Implemented | Offline/missing audio alerts and destructive removals | `5.06:1` / `5.03:1` (AA) |
| `accent-on-error` | `#1A0808` | `#FFFFFF` | Implemented | Ink inside error pills and relocate buttons | `6.08:1` / `6.05:1` (AA) |
| `waveform-peak` | `#464E5E` | `#C9C5BB` | Implemented | Outer peak transient envelope on canvas (softened light-mode peak) | Context peak silhouette |
| `waveform-rms` | `#848DA0` | `#858A96` | Implemented | Inner RMS perceived-loudness waveform core (softened light-mode core) | `5.62:1` / `3.14:1` (canvas) |
| `score-paper-dimmed` | `#D8D3C6` | `#D8D3C6` | Planned (v2.0) | Stage-dimmed PDF sheet music paper filter | Dimmed score surface |
| `score-paper-sepia` | `#F4EFE2` | `#F4EFE2` | Planned (v2.0) | Warm sepia PDF sheet music paper filter | Warm score surface |

Interactive controls intentionally use `border-subtle` (`#2A2E37` dark / `#D5D1C8` light) to prioritize low-glare studio chrome over 3:1 control-border contrast, while `border-control` (`#646D80` / `#767268`) is reserved for the empty-state dropzone, `Configure MIDI`, and empty-library `Import audio`. Worst-case contrast ratios above are measured against `surface-elevated` (`#1E2126`) in dark mode and `surface-panel` (`#ECEAE4`) in light mode, with playhead contrast measured against `#111214` (dark) and `#FFFFFF` (light), `accent-on-*` ink measured against its paired accent fill, and `waveform-rms` measured against `surface-canvas`.

Two color-engineering findings justify these semantic assignments. Early testing of a vermilion playhead (`#FF6B4A`) against amber checkpoints (`#E59A38`) produced a CIELAB `ΔE` of only `10.1` under Viénot deuteranopia simulation, making the moving playhead hard to separate from stationary checkpoint flags for red-green color-blind musicians. Moving the playhead to high-luminance neutral (`#F5F6F8` dark / `#16181C` light) lifts contrast to `17.33:1` / `17.77:1` and raises minimum deuteranopia separation across all accents to `ΔE 17.2`. Because tritanopia still compresses cerulean (`accent-loop`) and emerald (`accent-step-ramp`) to `ΔE 13.1` in dark mode and `9.2` in light mode, planned Speed Ramp and loop elements must always pair hue with shape and text (loop brackets, ascending ramp icon `↗`, and explicit `Pass N/M` copy).

## Typography

PracticeBench bundles two open-source variable typefaces via `@fontsource-variable/*` for cross-platform optical clarity across macOS CoreText, Windows ClearType, and Linux FreeType: **Inter Variable** for UI chrome, song titles, and checkpoint labels, and **JetBrains Mono Variable** for temporal, rhythmic, and shortcut readouts.

Any numeric value that ticks during playback or aligns vertically in lists—timecodes (`02:14.38`), BPM (`112 BPM`), chord windows (`80 ms`), and MIDI bindings (`CH1 · C2`)—must enforce OpenType tabular figures and slashed zeros (`font-feature-settings: "tnum" 1, "zero" 1`, applied via `.tabular-nums`) so counters never jitter horizontally. Because Windows ClearType subpixel rendering makes labels below `11px` look muddy compared to macOS antialiasing, **`11px` is the strict minimum font size** across the app, while `12px–13px` governs standard desktop copy. In dark mode, medium weights (`400–500`) and slightly open tracking on uppercase micro-headers (`+0.04em`) prevent stroke halation on high-contrast panels.

| Token | Font Family | Size | Weight | Line Height | Tracking | Usage & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `headline-display` | Inter Variable | `22px` | `600` | `1.20` | `-0.015em` | Reserved display heading token (Stage Header song title currently renders at `15px` semibold) |
| `headline-lg` | Inter Variable | `16px` | `600` | `1.25` | `-0.010em` | Modal titles (`Settings`) |
| `headline-md` | Inter Variable | `14px` | `600` | `1.30` | `0em` | Panel section headings, Settings section titles |
| `body-lg` | Inter Variable | `14px` | `400` | `1.45` | `0em` | Reserved for longer descriptions |
| `body-md` | Inter Variable | `13px` | `400` | `1.40` | `0em` | Default Song/Version list rows, inspector controls, Settings copy |
| `body-sm` | Inter Variable | `12px` | `400` | `1.35` | `+0.005em` | Action bar status, secondary file metadata (`FLAC · 48 kHz`) |
| `label-lg` | Inter Variable | `13px` | `500` | `1.20` | `0em` | Primary and secondary transport buttons |
| `label-md` | Inter Variable | `12px` | `500` | `1.20` | `+0.010em` | Compact toolbar toggles, checkpoint list labels |
| `label-sm` | Inter Variable | `11px` | `600` | `1.20` | `+0.040em` | Uppercase rail headers (`SONGS`, `CHECKPOINTS`), checkpoint flag chips |
| `timecode-hero` | JetBrains Mono Variable | `22px` | `600` | `1.10` | `-0.020em` | `"tnum" 1, "zero" 1` — Main transport clock (`01:42.8`) |
| `timecode-compact` | JetBrains Mono Variable | `12px` | `500` | `1.20` | `0em` | `"tnum" 1, "zero" 1` — Checkpoint start times, ruler ticks |
| `bpm-readout` | JetBrains Mono Variable | `16px` | `600` | `1.15` | `-0.010em` | Reserved readout token (Stage Header & Checkpoint BPM scrubbers currently render compact at `11px`) |
| `keycap` | JetBrains Mono Variable | `11px` | `600` | `1.00` | `+0.020em` | `"tnum" 1, "zero" 1` — Keyboard shortcuts, MIDI binding pills, compact numeric scrubbers |
| `stand.*` | Inter / JetBrains Mono | `22–52px` | `500–700` | `1.05–1.25` | see YAML | **Planned (v1.5)** — Music-Stand tablet companion scale |

## Layout (Implemented `v0.1.0+`)

PracticeBench organizes its desktop viewport on a strict **4px base grid** (`4, 8, 12, 16, 24, 32px`) inside a persistent **inverted-L studio frame** (`height: 100%; width: 100%; overflow: hidden`) so the Top Transport Dock (`52px`) and Bottom Action Bar (`28px`) remain pinned at every supported window size down to `1120×640px`. Rather than constraining content to a fixed-width column, the workstation fills 100% of the window and allocates every extra horizontal pixel directly to the audio waveform stage.

| Workspace Region | Implemented Dimensions & Behavior | Functional Contents |
| :--- | :--- | :--- |
| **Top Chrome & Transport Dock** | `52px` high, full width, pinned | Left `248px` rail-header slot reserves `68px` for macOS overlay traffic lights plus the sidebar collapse toggle. Transport cluster: solid amber Play/Pause (`34×30px`) first on left, `8px` gap, symmetric 3-button Checkpoint Nav (`[⏮ \| ↺ \| ⏭]` — `Previous checkpoint`, `Restart checkpoint`, `Next checkpoint`), and static `timecode-hero` clock. Right: Speaker icon (`Volume & Output` popover), `MIDI Map` (`28px`), and Settings gear. |
| **Left Song & Version Rail** | `248px` fixed width, button-collapsible | `32px` Song rows (disclosure chevron, title, version count, `⋯` menu: `Rename`, `Add version`, `Delete song`; double-click renames inline) and `32px` indented Version rows (active `2px` amber left rail, CVD-safe `12px` warning triangle if offline, Pointer-Events drag-to-move onto another Song, `⋯` menu: `Rename`, `Move to song…`, `Reveal in Finder`, `Remove`). Bottom `+ Import audio` button. |
| **Center Practice Stage** | Fluid canvas (`flex: 1; min-width: 0`) | Stacked top-to-bottom: (a) `36px` **Stage Header** (left: plain non-editable `15px` semibold Song title + up to 3 visible Version pills capped at `max-width: 220px` with `+N ▾` overflow + `+ Version`, active pill `⋯` menu; right: `Track BPM` numeric scrubber + `Tap`); (b) optional `40px` **Offline Recovery Banner**; (c) `44px` full-song **Overview Scrubber**; (d) **2-Lane Timeline** (`18px` Time Ruler + `24px` Checkpoint Lane = `42px`); and (e) `flex: 1` **Zoomed 2D Canvas Waveform** + unobtrusive `− + Fit` zoom cluster. |
| **Right Inspector / MIDI Drawer** | `280px` fixed width; hidden in empty state unless MIDI Map Mode is open | Default: ordered **Checkpoints** list for the active version with single-open inline accordion under any inspected checkpoint (`Name`, `Timestamp`, `BPM` + `Tap`, `Count-in`, `Cue during playback`, `Delete checkpoint`). In MIDI Map Mode: swaps to **`MIDI MAPPINGS`** (`Global Defaults` / `This Song` tabs, 2-line rows) + docked **`LIVE MIDI MONITOR`**. |
| **Bottom Contextual Action Bar** | `28px` high, full width, pinned inside `100vh` | Left: `Ready` (empty state), `Cursor MM:SS.d` (active), or transient `1200ms` MIDI trigger echo (`<trigger> → <action>`, intentionally not `aria-live`). Right: context-sensitive OS-aware keycaps (`⌘O`/`Ctrl+O Import`; when ready: `Space Play`, `M Checkpoint`, `R Restart`, `[ / ] Checkpoints`; in Map Mode: `Esc Exit MIDI Map`) plus **both** `[Audio Output]` and `[MIDI Input]` (when connected) in normal mode, or `[MIDI Input]` only in Map Mode. |

## Elevation & Depth

PracticeBench communicates hierarchy through **tonal surface stepping and `1px` containment** rather than translucent blur. Avoiding `backdrop-filter` is both an aesthetic and platform-stability rule (preventing macOS WKWebView and Linux WebKitGTK compositing regressions).

| Elevation Level | Surface Token (Dark / Light) | Containment & Shadow | Assigned UI Zones |
| :--- | :--- | :--- | :--- |
| **Level 0 (Stage Well)** | `#111214` / `#F5F4F0` | Recessed canvas, no shadow | Zoomed waveform canvas, numeric scrubber wells, Settings detail pane |
| **Level 1 (Docked Rails)** | `#17191C` / `#ECEAE4` | `1px solid border-subtle` along inner pane edge | Left Songs rail, Right Inspector, Bottom Action Bar, Settings modal shell |
| **Level 2 (Active Chrome)** | `#1E2126` / `#FFFFFF` | `1px solid border-subtle` (`--shadow-elevated` light token `0 1px 2px rgba(22,24,28,0.06)` defined in `tokens.css` for elevated cards) | Top Transport Dock, Settings modal header, inline cards |
| **Level 3 (Anchored Popovers & Menus)** | `#1E2126` / `#FFFFFF` | `1px solid border-strong` + `--shadow-popover` (`0 8px 24px rgba(0,0,0,0.45)` dark / `0 6px 20px rgba(22,24,28,0.12)` light) + anchored upward caret (`▲`). Keeping Level 3 on `#1E2126` preserves `#858D9D` `ink-subtle` at `4.84:1` (`≥ 4.5:1` WCAG AA). | `Volume & Output` popover, context/overflow menus, confirmation dialogs |
| **Centered Modal (Settings)** | Layered: `surface-panel` shell, `surface-elevated` header, `surface-canvas` detail pane | `1px solid border-strong` + deeper modal drop shadow (`0 18px 44px rgba(0,0,0,0.65)` dark / `rgba(22,24,28,0.22)` light) over dimmed `::backdrop` | `Settings` modal |

In dark mode, surfaces step progressively lighter (`#111214 → #17191C → #1E2126 → #262A31`) to preserve physical console depth without relying on drop shadows that disappear on dark backgrounds. Where adjacent tonal contrast already separates two panes, share a single `1px` border rather than doubling stroke lines.

## Shapes

Rectilinear edges anchor time-domain audio canvases so beat markers and playheads read cleanly, while interactive controls use a machined radius scale.

| Radius Token | Dimension | Export Class | Assigned Surfaces & Components |
| :--- | :--- | :--- | :--- |
| `none` | `0px` | `rounded-none` | Full-bleed waveform canvases, docked sidebars, split-pane dividers, top/bottom chrome bars |
| `xs` | `2px` | `rounded-sm` | Keyboard keycaps, checkpoint flag chips, checkpoint meta chips, slider tracks, segmented-control pills, overview viewport frame |
| `sm` | `4px` | `rounded` | Workhorse radius for desktop buttons, transport controls, numeric scrubber wells, text inputs, segmented-control containers, MIDI binding tags, version pills, zoom cluster |
| `md` | `6px` | `rounded-md` | Empty-state action buttons and empty-library `Import audio` button |
| `lg` | `8px` | `rounded-lg` | Modals, context menus, popovers, import dropzone |
| `xl` | `12px` | `rounded-xl` | **Planned (v1.5)** — Music-stand tablet touch pads (`56–72px` tall) |
| `full` | `9999px` | `rounded-full` | Strictly reserved for status dots (connected audio/MIDI, MIDI pulse) and slider thumbs—never rectangular desktop buttons |

Map design-export Tailwind radius classes to their exact pixel token—never approximate up a step.

## Motion & Micro-interaction

Motion operates under two regimes: **audio-clock canvas rendering** and **crisp mechanical UI transitions**. Decorative entrance choreography, spring overshoots, and parallax motion are prohibited.

- **Canvas rendering:** The playhead needle and zoomed waveform synchronize directly to the playback clock inside a HiDPI `devicePixelRatio`-scaled HTML5 2D `<canvas>` `requestAnimationFrame` loop, clamping `deltaTime ≤ 100ms` upon window focus recovery so the waveform never jumps violently after app switching. When the playhead advances past the visible zoomed viewport, the viewport jumps cleanly to recenter the playhead.
- **Mechanical UI timing:** State fills and row shifts settle in `100ms` (`--motion-state-change`); floating menus and popovers enter in `160ms` (`--motion-surface-enter`) with a `4px` vertical shift and exit in `120ms` (`--motion-surface-exit`).
- **Active MIDI trigger feedback:** Normal-mode hardware triggers fire a `180ms` (`--motion-midi-pulse`) ease-out violet ring on the invoked dock control (drawn with `box-shadow` so layout never shifts and `:focus-visible` outlines never collide) and flash the bottom MIDI status dot. Independently, the bottom bar's left slot dwells on `<trigger> → <action>` for `1200ms` before reverting to the cursor readout; `aria-live` is intentionally left off so rapid triggers do not spam screen readers.
- **Reduced motion (`prefers-reduced-motion: reduce`):** All `--motion-*` tokens drop to `0ms`, panel slides are removed, and pulsing MIDI rings switch to a static high-contrast `2px` violet outline.

## Voice & Content Strategy

PracticeBench communicates like a focused studio engineer: terse, exact, and free of consumer cheerleading.

- **Casing & copy length:** Use **sentence case** across buttons, menu items, and inspector controls (`Import audio`, `Click sound`, `Previous checkpoint`, `Restart checkpoint`, `Export library JSON…`, `Cue during playback`). Reserve uppercase strictly for `11px` structural rail headers (`SONGS`, `CHECKPOINTS`, `MIDI MAPPINGS`, `LIVE MIDI MONITOR`) and standard audio abbreviations (`BPM`, `MIDI`, `FLAC`, `MP3`, `WAV`, `OGG`, `A–B`). Keep button labels to one or two words.
- **Empty-state discipline:** Never add defensive prose ("read-only in place, never copied") or tutorial tips to empty-state screens. Left rail shows `No songs yet`; center dropzone shows `Drop audio files to start`, format list, `[Import audio…]`, and `[Configure MIDI]`.
- **Canonical formatting & passive shortcut teaching:** Timecodes render as `MM:SS.d` during playback (with pre-roll shown in the top transport bar timecode as `-00:XX.X` without a floating badge over the waveform, and `MM:SS.dd` for planned `v1.0.0` fine loop adjustment); BPM renders cleanly in tabular monospace; tempo displays integer percentages paired with derived BPM whenever the track default BPM is set (`75% · 90 BPM`) and pitch shifts always include explicit polarity (`+2 st`, `-1 st · -12¢`, `0 st`); MIDI bindings render concise hardware tokens (`Sustain (CC64)`, `Sostenuto (CC66)`, `Soft Pedal (CC67)`, `C#2`, `A0 + B0`, `Sustain (CC64) + C4`). Rather than interrupting practice with onboarding tours, PracticeBench teaches shortcuts passively in the bottom Action Bar.
- **Offline errors:** Avoid raw OS stack traces; show the middle-truncated broken path alongside inline recovery actions (`Retry`, `Relocate file…`, conditional `Switch to <Version>`) while keeping checkpoints readable and editable.

## Implemented Component Contracts (`v0.1.0+`)

Every interactive component shares the `tokens.css` contract across dark and light modes, maintains balanced optical alignment (`inline-flex; align-items: center; justify-content: center`), and enforces a `:focus-visible` ring (`2px solid accent-primary`, `2px` offset).

- **Transport Dock & Checkpoint Navigation:** Solid amber is reserved strictly for Play/Pause (`34×30px`), placed first on the left, separated by an `8px` gap from the symmetric 3-button Checkpoint Nav group (`[⏮ | ↺ | ⏭]`). Always label `↺` explicitly as `Restart checkpoint`. When no track is loaded, dim and disable all playback controls uniformly.
- **Tactile Numeric Scrubber (`NumericScrubber`):** Recessed `surface-canvas` well (`border-subtle`, `ew-resize` cursor). Drag left/down to decrease or right/up to increase (`~4px/step`), hold `Shift` for fine increments (`4×` drag distance + fine step), single-click to type an exact value (`Enter` commits, `Esc` cancels), and double-click to reset. Standalone scrubbers omit flanking `−`/`+` buttons; `ChordWindowControl` wraps the flush scrubber with flanking `−`/`+` stepper buttons (`10 ms` step, `Shift` `1 ms`, `0–500 ms`).
- **Song & Version Rail + Multi-File Drop Routing:** Audio files stay strictly read-only in place; renaming updates SQLite metadata without renaming files on disk. Dropping or selecting files into the empty state or empty rail creates one 1-track Song per file; dropping onto the active song stage or onto a Song row in the rail (which highlights on hover) adds new Versions under that Song. Moving a Version to another Song uses Pointer Events drag-to-move (`pointerdown`/`pointermove`/`elementsFromPoint`/`pointerup`, never HTML5 `draggable`) or the row's `⋯` menu (`Move to song…`).
- **Stage Header & Version Pills Overflow:** `36px` bar directly above the Overview Scrubber. Song title is plain non-editable `15px` semibold text (song renaming lives in the Left Rail). Up to 3 visible Version pills (`max-width: 220px`, ellipsis + full-name hover tooltip) collapse overflow into a `+N ▾` menu before `+ Version` so `Track BPM` + `Tap` stays pinned right. Hovering the active pill exposes `⋯` (`Rename version`, `Reveal in Finder`, `Remove version`).
- **Checkpoints List & Inline Accordion:** Compact rows with `16×16px` index badges (solid amber + `2px` left amber rail only for the current playhead checkpoint; outlined for others), name, start time, and metadata chips. Expanding a row opens one inline accordion directly beneath it (`Name`, `Timestamp`, `BPM` + `Tap`, `Count-in`, `Cue during playback` toggle with tooltip *"Plays audible beats right before continuous playback reaches this checkpoint; leave off for rubato or tempo changes"*, `Delete checkpoint`).
- **Tempo & Pitch Controls:** Recessed `30px` dock encoders for `Tempo` (flanking `−`/`+` steppers and `NumericScrubber`, `30%–150%`, `5%` step / `1%` with `Shift`, showing derived BPM from the active track's `default_bpm` when set, double-click reset to `100%`, plus a permanently mounted trailing `×` reset slot disabled at `100%` so stepper buttons never shift horizontally) and `Pitch` (flanking semitone steppers across `±12 st` with a trigger opening the `PITCH & FINE-TUNE` popover for `±12 st` semitones, `±50¢` fine-tune cents in `5¢`/`1¢` steps, and one-click `Reset`). Never conditionally mount or unmount buttons inside `[ − | value | + ]` steppers; keep reset affordances trailing in a fixed, disabled-when-default slot. Modified Tempo and Pitch wells indicate non-default values with a subtle neutral border (`border-strong`) rather than amber, reserving amber strictly for primary transport actions, selection, checkpoints, and focus rings. Edits persist per track (storing `null` across all three fields at default) and disable cleanly when no track is loaded.
- **Loop A–B & Speed Ramp (`TransportDock`, `WaveformTimeline`, `LoopSettingsPopover`, `SpeedRampPanel`):** The top dock adds a cerulean split-button (`Loop A–B` toggle + `▾` Loop Settings popover with `Seamless` / `Gap` / `Count-In`, gap ms or count-in beats, read-only Loop BPM, and `Clear A–B bounds`) and an emerald `↗ Speed Ramp` chip (`↗ Speed Ramp · X/Y` when active). The timeline renders a `20px` Loop Lane with draggable cerulean A/B bracket handles, a `14%` cerulean loop wash inside active bounds, and `65%` dimming outside; disabling Loop A–B preserves ghosted handles with no wash. When Speed Ramp is enabled, a bottom-docked emerald `SPEED RAMP` card appears below the Checkpoints list with a 2-column grid (`Start`, `End`, `Step`, `Repeats`, `On bump`, `Completion`), segmented progress bar (`role="progressbar"`), and `Pass X of Y · A% → B%` readout; toggling Speed Ramp on auto-snaps bounds if unset, enables the loop, and applies `start_ratio` without auto-starting playback. Editing ramp settings while paused restarts the ramp at the Start tempo; configuration controls lock during playback (`Pause to edit ramp settings`) while the turn-off button stays enabled so the musician can disarm Speed Ramp at any time. The Bottom Action Bar reports `Loop M:SS.d (M:SS.d – M:SS.d)` in tabular slashed-zero numerals whenever loop bounds exist. Both loop bounds/settings and Speed Ramp config persist per track (hydrating disabled on track load).
- **Volume & Output Popover:** Opened via the top-dock speaker icon (`volume_up`). Anchored directly beneath its trigger with upward caret (`▲`); only one popover opens at a time (dismisses on click-outside, `Esc`, or re-click). The header pairs `VOLUME & OUTPUT` with a compact `Reset to defaults` action (disabled when no track override is active and live volumes already match persisted Practice defaults; clicking it clears any active per-track volume override and restores live track and cue volumes to the persisted defaults without changing live mutes). Displays an emerald connected status dot beside the active output device `<select>`, procedural click-sound selector (`Woodblock`, `Soft`, `Digital`) using the shared `SegmentedControl` (`--color-surface-panel` well), and live session Track / Cue sliders with mute toggles (`Mute track` / `Mute cues` keep constant visible labels and convey state via WAI-ARIA `aria-pressed`). Adjusting the Track slider while a track is active persists a per-track volume override for that track, displays a compact `Override` badge and one-click `Reset` button beside the `Track` label, and applies `volume_override ?? defaultTrackVolume` cleanly on every track switch without leaking gain across tracks. **Live session mixer & per-track overrides ≠ persisted defaults:** adjusting sliders in the dock popover never overwrites persisted Practice defaults in Settings.
- **MIDI Map Mode & Drawer:** Pure neutral charcoal canvas (no full-screen wash) + slim `24px` `MIDI MAP MODE` strip (`surface-midi-banner`) + `15%` violet tint and `1px` `accent-midi` outline on mappable checkpoint nav buttons. Mapped corner dots carry a `1px` `surface-canvas` halo; Play/Pause keeps its solid amber fill with no corner dot (relying on its outset violet outline + drawer sync so violet-on-amber dot contrast never collapses to `1.15:1`). The `280px` `MIDI MAPPINGS` drawer provides `Global Defaults` / `This Song` scope tabs, **2-line rows** (Line 1: action name left + `Global · Disable`, `Override · Reset`, `Clear`, or `Cancel` right; Line 2: binding pill, `Disabled for song`, or `● Press key, chord, or pedal + keys…` when armed—never a `"Listening —"` preamble), and a docked `LIVE MIDI MONITOR` showing the latest 2 raw incoming events with no relative timestamps. Clicking a dock control arms at the drawer's active scope; modals suppress normal-mode MIDI transport dispatch (and opening Settings cancels learn capture); exiting Map Mode clears pending buffered chord notes.
- **Offline Recovery Banner & Indicators:** Inline `40px` crimson-tinted bar beneath the Stage Header when the active track is unreachable, preserving the cached waveform at `30%` opacity and keeping checkpoints editable. Uses a CVD-safe `≥ 12px` warning triangle (never a bare colored dot) on offline Song/Version rows, middle-truncates the missing file path, and offers `Retry` (re-checks all offline tracks), `Relocate file…` (with sibling-folder relink toast), and conditional `Switch to <Version>` (`max-width: 180px`, shown only when ≥ 1 sibling version is online).
- **Settings Modal:** Tabbed modal with a `200px` left category rail across five sections: **Audio & output** (native `<select>`, click sound), **MIDI controller** (port `<select>`, refresh, explicit session-latched `Disconnect`, `0–500 ms` chord-window scrubber+stepper), **Practice defaults** (persisted startup `Default track volume` / `Default metronome & cues` sliders with a launch-time helper note and no live mute toggles, plus the `Vertical scroll on waveform` (`Zoom timeline` / `Pan timeline`) segmented preference persisted under `waveform.wheelMode`; `Cmd + scroll` and discrete `Ctrl + mouse wheel` flip the active vertical scroll mode using standard wheel zoom sensitivity while trackpad pinch always zooms at pinch sensitivity, and during playback at zoom > 1×, the viewport continues to follow the playhead whenever it leaves the visible window), **Appearance** (2-option `Dark Studio` / `Warm Paper Light` switcher), and **Library & backups** (`Export library JSON…` / `Import…` with inline feedback line using `role="status"` for confirmations and `role="alert"` for errors, disabling both buttons while in flight, and treating a dismissed picker as a silent no-op). While persisted settings load at startup, each individual setting row sets `aria-busy="true"` without disabling controls or flashing a modal-wide loading state, and clears `aria-busy` immediately when the user edits that setting or when startup loading finishes/times out. Unwired preview buttons (`Test Sound`, `Preview Click`) and unimplemented categories (`Tablet Companion`) are omitted.
- **Active MIDI Trigger:** Fires only on normal-mode hardware dispatch for available routed actions (never keyboard shortcuts, pointer clicks, Map Mode, open dialogs, loading/offline/no-track states, or disabled controls); restarts the `180ms` dock pulse and status-dot flash via a sequence-keyed overlay without recreating the button (preserving focus), while the bottom-bar echo dwells independently for `1200ms` with `aria-live` intentionally off so rapid triggers do not spam screen readers.
- **Dock arm scope:** The stored drawer scope (`Global Defaults` / `This Song`) governs even while the drawer is closed; switching scope tabs or pressing `Esc` cancels the arm with no auto tab-switch.
- **Explicit MIDI disconnect latch:** Unexpected unplugs do not latch (auto-reconnecting on hot-plug return), whereas explicit `Disconnect` latches until explicit port or `Auto` selection (or next launch), persisting port preferences only after the runtime accepts them.

## Do's and Don'ts

- **Do** validate every foreground/background text pair against both `colors.dark.*` and `colors.light.*` surfaces so normal text clears `≥ 4.5:1` WCAG AA.
- **Do** pair every semantic accent with a secondary shape, glyph, or label (warning triangle, MIDI binding pill, planned loop brackets and `↗` ramp icon) so musicians with deuteranopia, protanopia, or tritanopia never rely on hue alone.
- **Do** enforce `font-feature-settings: "tnum" 1, "zero" 1` on every timecode, BPM, chord window, and numeric readout.
- **Do** render waveforms via HiDPI-scaled HTML5 2D `<canvas>` backed by precomputed Rust Peak/RMS buffers rather than hundreds of DOM elements or WebGL2 shaders prone to silent Linux software fallback.
- **Do** pair an explicit background fill shift (`surface-hover`) with crisp foreground contrast on selected dark-mode rows, and keep shortcut hints at `≥ 4.5:1` (`ink-subtle`), never faint `30–40%` opacity.
- **Do** enforce `:focus-visible` (`2px solid accent-primary`, `2px` offset) on every focusable control and use Pointer Events for internal UI dragging.
- **Do** keep desktop chrome non-selectable (`user-select: none`) so accidental drags never highlight headings or transport controls and blank WKWebView waveform canvases, while retaining `user-select: text` on editable inputs, textareas, `[contenteditable="true"]`, and copyable offline file paths.
- **Don't** use CSS `backdrop-filter: blur()`, glassmorphism, or semi-transparent window chrome—they cause rendering regressions on macOS Tauri windows and compositing instability on Linux WebKitGTK.
- **Don't** use HTML5 `draggable` inside Tauri, where macOS WKWebView OS file-drop handling intercepts HTML5 drag events.
- **Don't** use pure `#000000` canvas backgrounds or button ink, pure `#FFFFFF` body text in dark mode, `< 11px` font sizes, or `focus:ring-0`.
- **Don't** allow MIDI bindings, keyboard shortcuts, or future companion-remote buttons to drift from desktop button logic; every input modality must invoke the same semantic action layer.
- **Don't** ship dead/unwired controls, unwired shortcut hints, SaaS dashboards, hero marketing headers, onboarding carousels, decorative gradients, or gamified streak widgets.
- **Don't** assign red or vermilion to the moving playhead needle, as it collapses perceptually into amber checkpoint flags under red-green color blindness.
- **Don't** shrink Music-Stand Companion touch targets below `56px` or primary button labels below `28px` when designed for 2–3 foot viewing *(Planned `v1.5.0`)*.

## Waveform and Checkpoint Visual Language (Implemented `v0.1.0+`)

Every waveform renders two concentric amplitude envelopes per horizontal pixel column from precomputed Rust Peak/RMS buffers onto `surface-canvas`: a wider, lower-contrast outer **Peak silhouette** (`waveform-peak`: `#464E5E` dark / `#C9C5BB` light) exposing sharp transients such as drum attacks and piano strikes, layered beneath a denser inner **RMS loudness core** (`waveform-rms`: `#848DA0` dark / `#858A96` light) representing perceived loudness and musical phrasing, summed to mono with a `border-hairline` zero-crossing center line.

A `44px` full-song **Overview Scrubber** (showing all checkpoints as `6px` bottom ticks and a `1px` framed viewport lens; clicking or dragging anywhere seeks and recenters zoom) sits above the **2-Lane Timeline** (`18px` Time Ruler + `24px` Checkpoint Lane = `42px`) and the **Zoomed Waveform**. The zoomed Checkpoint Lane renders only flags within the visible zoomed window (truncating cleanly up to the next flag's `x` position). Checkpoint flags support horizontal Pointer Events drag-to-move (`4px` threshold to separate clicks from drags, `grab`/`grabbing` cursors, live preview clamped to the visible viewport, `Escape` to cancel and revert, single commit on release).

To prevent visual clutter as overlays stack, the waveform renders in a strict back-to-front Z-order (4 active layers today, expanding to 6 layers once `v1.0.0` Loop A–B ships):
1. `surface-canvas` well and `border-hairline` zero-crossing center line *(plus planned `v1.0.0` subtle `border-strong` at `35%` alpha beat/time ticks)*.
2. Dual-layer Peak + RMS waveform.
3. *(Planned `v1.0.0`)* Active A–B loop cerulean wash (`accent-loop` at `14%` alpha), dimming waveform bars outside A–B bounds to `65%` opacity (dropping to ghosted handles with zero blue wash when Loop A–B is OFF).
4. Vertical amber checkpoint hairlines (`1px`, `55%` alpha) and contextual dotted amber cue-during-playback beat ticks (pre-`0:00` count-in pre-roll is shown in the top transport bar timecode as `-00:XX.X` rather than a floating badge over the waveform).
5. *(Planned `v1.0.0`)* Cerulean A and B draggable bracket handles linked by a solid `3px` span bar in the Loop Lane.
6. The `2px` high-luminance neutral playhead needle (`#F5F6F8` dark / `#16181C` light) with an `8×6px` top cap always drawn on top.

## Interaction State Contracts (Implemented `v0.1.0+`)

| System State | Primary Visual Indicator | Secondary / Peripheral Cue | Exit / Recovery Interaction |
| :--- | :--- | :--- | :--- |
| **Empty / First Launch** | Calm dashed dropzone (`Drop audio files to start`, format list, `[Import audio…]`, `[Configure MIDI]`); all playback controls uniformly dimmed; right inspector hidden. | Left rail shows `No songs yet`; bottom bar shows `Ready` and `⌘O`/`Ctrl+O Import`. | Drag audio files anywhere or press `Cmd/Ctrl+O`. |
| **Idle / Paused** | Solid amber Play button; stationary playhead needle; full neutral waveform brightness. | Bottom bar shows cursor readout, active shortcuts, and connected audio/MIDI status. | `Space`, Play button, or bound MIDI/pedal trigger. |
| **Playing** | Play swaps to Pause (`||`); smooth playhead sweep and ticking `timecode-hero`. | Current playhead checkpoint highlights with solid amber `16×16px` badge, `surface-hover`, and `2px` left amber rail. | `Space` pauses; `Restart checkpoint` (`R`) returns to active checkpoint start. |
| **Count-In Active** | Procedural Rust clicks (`Woodblock`, `Soft`, `Digital`) count in before playback entry; pre-`0:00` count-in pre-roll appears in the top transport bar timecode (`-00:XX.X`) with no floating badge over the waveform. | Playhead holds armed at `0:00` during pre-`0:00` pre-roll (or sweeps forward through positive pre-roll) until beat 1 enters. | Completing count-in starts audio seamlessly; `Space` cancels immediately. |
| **MIDI Map Listening** | Neutral charcoal canvas + `24px` `MIDI MAP MODE` strip + `15%` violet tint & `1px` outline on mappable nav controls; armed control shows `2px` violet ring. | Right `MIDI MAPPINGS` drawer expands armed row with `● Press key, chord, or pedal + keys…`; docked `LIVE MIDI MONITOR` shows raw incoming events. | Press key, chord (`0–500 ms` window), pedal, or pedal + keys to bind; `Esc` or `Done` exits. |
| **Active MIDI Trigger** | `180ms` violet `box-shadow` pulse on invoked dock control (static ring under reduced motion) + bottom MIDI dot flash. | Bottom bar left slot dwells on `<trigger> → <action>` for `1200ms` (for example, `Sostenuto (CC66) → Play / Pause`) without stealing keyboard focus or setting `aria-live`. | Pulse and dot flash decay in `180ms`; echo reverts to cursor readout in `1200ms`. |
| **Offline / Missing Audio** | `40px` crimson-tinted banner beneath Stage Header with middle-truncated path; cached waveform dimmed to `30%`; Play disabled. | Offline Song/Version rows display a CVD-safe `≥ 12px` warning triangle; checkpoints remain readable and editable. | `Retry`, `Relocate file…` (with sibling relink toast), or conditional `Switch to <Version>`. |

Three practice-oriented MIDI capabilities govern hands-free control today:
- **Chord Triggers (Implemented):** A configurable `0–500 ms` simultaneity window (default `80 ms`) lets pianists bind extreme-register clusters (such as `A0 + B♭0`) to transport actions without misfiring during normal repertoire.
- **Pedal Triggers (Implemented):** Standard momentary sustain/sostenuto/soft pedals (`CC64`/`CC66`/`CC67`, threshold `≥ 64`) bind cleanly today, and Map Mode captures held-pedal + key/chord combinations (rendered as `Sustain (CC64) + C4`); latching stompbox polarity detection and continuous expression pedals remain planned.
- **Global vs. Song-Scoped Profiles (Implemented):** Persist standard foot-pedal transport bindings globally across every piece while allowing per-song overrides or disables—eliminating the per-project mapping reset common in traditional DAWs.

---

## Planned Roadmap Design Specifications (Not Yet Implemented)

The specifications below preserve approved design contracts for upcoming milestones (`v1.0.0`, `v1.5.0`, `v2.0.0`). **Do not treat these as shipped behavior.**

### Planned (`v1.0.0`) — Extended Hardware & Future Enhancements

Loop A–B regions, the Loop Settings popover, and the Speed Ramp trainer have shipped (see **Implemented Component Contracts** above). Remaining planned `v1.0.0+` enhancements include:

- **Extended MIDI Controls:** Latching stompbox polarity detection and continuous expression pedals mapped to tempo or gain.
- **Additional Waveform & Ramp polish:** Optional stereo split L/R waveform toggle, animated `Count-In ●●●●` dock beat pips, and one-click `Hold ramp speed` during active practice.

### Planned (`v1.5.0`) — LAN Tablet Music-Stand Companion Mode

When projecting an opt-in browser remote onto a tablet sitting **2 to 3 feet (`61–91 cm`)** away on a music stand, standard desktop typography becomes unreadable. Under **ISO 9241-303** and **ANSI/HFES 100** ergonomic standards, legibility depends on subtended visual angle rather than raw CSS pixels: **`16'`** (arcminutes) sets the absolute floor for accurate reading, **`20–22'`** defines comfortable sustained reading, and **`30'`** represents glanceable signage read mid-motion. Calculating required capital height via `h = 2D tan(θ / 2)` and converting through Inter and JetBrains Mono's cap-height ratio (`0.727`) across typical desktop and tablet pixel densities yields the scaling curve below:

| Viewing Context | Distance | CSS PPI | 16' Floor | 22' Comfortable | 30' Glance | Assigned Tokens |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Desktop Monitor | `55 cm` (`1.8 ft`) | `96` | `13.3px` | `18.3px` | `25.0px` | `13px` body, `16px` BPM, `22px` hero clock |
| Desktop HiDPI | `55 cm` (`1.8 ft`) | `114` | `15.8px` | `21.7px` | `29.6px` | `13–14px` body, `16px` BPM, `22px` hero clock |
| Music-Stand iPad @ `2.0 ft` | `61 cm` | `132` | `20.3px` | `27.9px` | `38.1px` | `22px` labels, `28px` buttons, `52px` readout |
| Music-Stand iPad @ `2.5 ft` | `76 cm` | `132` | `25.4px` | `34.9px` | `47.5px` | `28px` checkpoints, `32px` headers, `52px` readout |
| Music-Stand iPad @ `3.0 ft` | `91.4 cm` | `132` | `30.4px` | `41.8px` | `57.0px` | `32px` headers, `52–60px` hero BPM & count-in |
| Music-Stand Android @ `3.0 ft` | `91.4 cm` | `110` | `25.3px` | `34.8px` | `47.5px` | `28px` checkpoints, `52px` hero BPM |

These ISO benchmarks assume normal 6/6 visual acuity, head-on viewing, and even lighting. Because human-factors data notes that more than a quarter of adults have worse than 20/20 acuity even with their usual glasses—and music stands introduce off-axis tilt and dim stage lighting—Music-Stand Companion Mode targets the upper comfortable-to-glanceable band rather than the `16'` floor.

Touch targets and spatial density scale proportionally with viewing distance. While **WCAG 2.2 SC 2.5.8** permits `24×24px` minimum targets on pointer-driven desktops and **SC 2.5.5** sets `44×44px` as the enhanced handheld touch floor, reaching out to a music stand mid-phrase with a guitar pick or bow requires generous physical tolerance. Companion Mode preserves the exact same semantic color tokens while stripping editing chrome down to oversized performance pads:

| Ergonomic Dimension | Desktop Studio Mode (`~55 cm`) | Music-Stand Companion Mode (`2–3 ft` / `61–91 cm`) |
| :--- | :--- | :--- |
| **Primary Layout Split** | 3-pane inverted-L frame (Songs rail, dual waveform, Checkpoint/Speed Ramp inspector) | Portrait `60%` / `40%` split: top `60%` synced PDF score (or zoomed loop progress strip), bottom `40%` dark-slate oversized touch dock |
| **Primary Controls & Touch Size** | `28–32px` buttons, `24–30px` numeric scrubbers, `4–12px` gutters | `72px`-tall primary pads (`Play/Pause`, `Loop A–B`, `-5% / +5% Tempo`, checkpoint jump pills), `56×56px` minimum secondary toggles, `16px` minimum gutters, `12px` (`xl`) radius |
| **Typography Tier** | `13px` body, `11–16px` BPM, `22px` hero clock | `22px` secondary labels, `28px` checkpoint pads, `32px` headers, `52px` bold tabular tempo/BPM & count-in readout |
| **Persistent Status Telemetry** | Bottom `28px` Action Bar (keycaps + cursor coordinates + audio/MIDI status) | Top high-contrast thin status bar with emerald `LAN Synced` dot and violet `Pedal Ready` badge |

### Planned (`v2.0.0`) — Synced PDF Sheet Music Pane

- **Stage-Safe Paper Filters (independent of app theme):** **True White** for daylight, **Warm Sepia** (`#F4EFE2`) for prolonged desktop reading, and **Stage Dimmed / Inverted** (`#D8D3C6` dimmed paper or inverted dark staves) so bright white PDFs never blast glare inside `#111214` dark mode.
- **Half-Page Turns & Gesture Zones:** Audio checkpoints and markers can bind to a PDF page and a per-page saved horizontal half-page turn divider so the top half of the upcoming page replaces the played top half while the bottom half stays stationary. In fullscreen Music-Stand view, tapping the center toggles chrome while the left/right `18%` margins (or a mapped foot pedal) trigger backward/forward page turns.

### Deferred UI Enhancements (Unscheduled)

- Command Palette (`Cmd/Ctrl+K`), System OS theme tracking (`Appearance`), resizable Left Rail, and panel-toggle / focus-region keyboard shortcuts (`Cmd/Ctrl+\`, `Cmd/Ctrl+I`, `Cmd/Ctrl+,`, `F6`).
