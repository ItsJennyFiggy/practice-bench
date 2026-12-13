# **PracticeBench Design System Specification**

PracticeBench is a cross-platform, open-source desktop music practice workstation built with Tauri and Svelte, engineered to compete with Anytune while eliminating the visual clutter and flat per-file library limitations of legacy transcription utilities. This specification pairs the comparative ergonomic research behind PracticeBench with a complete, lint-compliant DESIGN.md payload formatted directly for Google Stitch and AI coding agents under the open-source Google Labs DESIGN.md alpha schema. Every foreground/background text pair across both dark and light modes has been computationally audited to clear WCAG 2.1 AA (≥ 4.5:1) contrast and WCAG 1.4.11 (≥ 3.0:1) non-text control contrast on worst-case surfaces, evaluated under Viénot color-vision-deficiency (CVD) simulations, and calibrated against ISO 9241-303 angular legibility thresholds spanning a 55 cm desktop desk to a 2–3 foot music stand.  
The aesthetic direction is **Calm Studio Instrument**: dark-first, flat-vector, border-disciplined, and mechanically responsive. Musicians practice with an instrument in hand or fingers on keys; the interface must recede while they play and answer instantaneously when they glance up or tap a foot pedal. To make this specification immediately usable in Google Stitch, Cursor, or Claude Code, the canonical DESIGN.md payload—beginning with the YAML token frontmatter and progressing through all ten Google Labs schema sections plus three audio-domain appendices—can be copied directly into the repository root as DESIGN.md.  
Two technical and perceptual caveats govern the design rules below. First, because PracticeBench ships via Tauri across macOS (WKWebView), Windows (WebView2), and Linux (WebKitGTK), CSS glassmorphism (backdrop-filter: blur()) and WebGL2-dependent waveform shaders are prohibited to avoid documented Linux NVIDIA/Wayland compositing failures, silent WebGL software-rasterizer fallbacks, and macOS transparent-window backdrop-filter regressions. Second, while the color palette provides strong separation for typical trichromatic vision, simulated tritanopia compresses cerulean loop accents and emerald Step-It-Up ramp accents below an ideal perceptual threshold (ΔE 13.1 in dark mode and 9.2 in light mode); consequently, shape, iconography, and textual status labels are mandatory co-equal state carriers throughout the system.

## **Comparative Studio Ergonomics and Anti-Slop Foundations**

Respected audio and developer applications earn daily trust by protecting sustained visual focus and muscle memory rather than chasing visual novelty. Synthesizing interaction patterns across eight benchmark audio and creative tools—the seven core desktop references plus forScore for synced sheet-music ergonomics—establishes a clear product grammar for PracticeBench and flags specific pitfalls to avoid.

| Reference Tool | Pattern Adopted for PracticeBench | Anti-Pattern Rejected |
| :---- | :---- | :---- |
| Anytune | Dual-waveform architecture (full-song overview scrubber \+ playhead-centered zoomed waveform); live draggable A–B loop handles and ruler selection; Step-It-Up auto-speed-ramp with start/end tempo, step count, inter-loop delay, and completion action; double-click/double-tap value reset; hands-free MIDI/foot-pedal control. | Flat single-file song library that cannot group multiple recordings or arrangements under one piece; dated skeuomorphic chrome that crowds the waveform canvas. |
| MuseScore Studio 4 | Clean workspace isolation between library and active practice views; collapsible docked side panels; bottom status bar pairing left contextual metadata with right display/zoom controls; full Tab/F6 keyboard region cycling; distinct paper-vs-background tinting for scores. | Oversized left drawers that user critiques in composer communities describe as slowing down rapid navigation for experienced musicians. |
| Ableton Live | Flat, neutral studio-gray canvas where saturated hue is reserved strictly for functional states; global Cmd/Ctrl+M MIDI Map Mode highlighting all mappable controls simultaneously with inline channel/value badges and a unified mappings list; non-intrusive bottom status bar coordinates. | Project-bound default MIDI mappings that, as practitioner guides note, require template workarounds or extensions to persist across separate songs. |
| Logic Pro | Track Alternatives mental model for grouping multiple audio versions (Original Master, Piano Cover, Live Take, Backing Track) inside one Song container with rapid switching and expandable audition lanes; fast keyboard marker creation and renaming. | Hiding Track Alternatives behind opt-in "Show Advanced Tools" preferences. |
| Transcribe\! | Clean functional separation between named point checkpoints and active A–B loop selections; dedicated color-coded loop lane above the waveform; seamless PlayLoopRelease command to exit a loop without losing its bounds; direct numeric typing of timestamps. | Burying saved loops and recall controls inside multi-tabbed modal "Fx/Misc" utility dialogs. |
| Linear | Inverted-L persistent chrome; dark-first perceptually uniform surface stepping without heavy drop shadows; restrained border contrast ("every explicit border consumes contrast"); one semantic action layer feeding menus, shortcuts, buttons, and MIDI triggers. | Over-subdued muted text that risks falling below WCAG AA contrast on elevated dark panels. |
| Raycast | Keyboard-first list density; crisp 4px–8px hardware radii; physical keycap badges; bottom contextual Action Bar pairing active state/toasts on the left with live context shortcuts on the right; explicit background fill shift on active dark-mode rows. | Dim 40%-opacity dark-mode shortcut hints, which command-palette design guides warn disappear first on dark monitors. |
| forScore | Future synced-PDF ergonomics: per-page saved half-page turn dividers, dark-mode page dimming and sepia paper modes to suppress stage glare, Bluetooth foot-pedal page turns, and tap-to-toggle fullscreen chrome. | Touch-only hidden menus that lack persistent visual anchors when read from 2–3 feet away. |

Translating these lessons into PracticeBench requires an explicit **anti-slop manifesto** that prevents AI UI generators like Google Stitch from slipping into generic SaaS templates. First, the application opens directly into the functional inverted-L practice workstation rather than a marketing hero banner, welcome dashboard, streak tracker, or KPI card grid. Second, every pane is 100% opaque—relying on calibrated tonal surface steps and 1px hairlines rather than CSS backdrop-filter glassmorphism, decorative gradients, or ambient neon glows. Saturated color is rationed exclusively to operational audio signals: warm amber for primary transport and checkpoints, cerulean for A–B loops, emerald for Step-It-Up ramps, violet for MIDI Learn, and crimson for missing local files.  
Equally important are tactile physics and unified command semantics. Tempo and pitch encoders behave like studio hardware rather than fragile web sliders—supporting smooth pointer scrubbing, fine-adjustment modifier keys (Shift), discrete step buttons, direct numeric typing, and double-click instant reset (100% tempo / 0 st pitch). Behind the surface, every command—Play/Pause, Jump to Checkpoint, Toggle Loop, Nudge Tempo \-5%, Trigger Step-It-Up, or Release Loop—routes through one shared semantic action layer so desktop clicks, keyboard shortcuts, MIDI notes and foot pedals, and the future LAN tablet remote produce identical state transitions and visual confirmation.

## **Stitch-Ready DESIGN.md Token Frontmatter**

The YAML frontmatter below conforms strictly to the Google Labs DESIGN.md alpha schema (@google/design.md). Top-level recommended color roles (primary, surface, on-surface, error) bind to PracticeBench's dark-first defaults for single-mode parsers, while non-colliding dark and light nested sub-maps declare the full dual-theme token tree. Every component entry uses exclusively the eight spec-recognized component properties (backgroundColor, textColor, typography, rounded, padding, size, height, width) with zero empty declarations. To import directly into Google Stitch, save everything from the opening \--- delimiter below through the final appendix into a root-level DESIGN.md file.  
`---`  
`version: alpha`  
`name: PracticeBench Studio`  
`description: Calm, dark-first tactile desktop and music-stand design system for local audio practice, waveform looping, Step-It-Up tempo ramping, and hands-free MIDI control.`  
`colors:`  
  `primary: "#E59A38"`  
  `on-primary: "#111214"`  
  `secondary: "#38A8D8"`  
  `on-secondary: "#0A1318"`  
  `tertiary: "#3CC98D"`  
  `on-tertiary: "#091A12"`  
  `neutral: "#17191C"`  
  `surface: "#111214"`  
  `on-surface: "#ECEEF2"`  
  `error: "#F25F61"`  
  `on-error: "#1A0808"`  
  `dark:`  
    `surface-canvas: "#111214"`  
    `surface-panel: "#17191C"`  
    `surface-elevated: "#1E2126"`  
    `surface-hover: "#262A31"`  
    `border-subtle: "#2A2E37"`  
    `border-strong: "#3E4451"`  
    `border-control: "#646D80"`  
    `ink-primary: "#ECEEF2"`  
    `ink-muted: "#A0A7B5"`  
    `ink-subtle: "#858D9D"`  
    `accent-primary: "#E59A38"`  
    `accent-on-primary: "#111214"`  
    `accent-loop: "#38A8D8"`  
    `accent-on-loop: "#0A1318"`  
    `accent-playhead: "#F5F6F8"`  
    `accent-midi: "#B088FF"`  
    `accent-on-midi: "#120C1F"`  
    `accent-step-ramp: "#3CC98D"`  
    `accent-on-step-ramp: "#091A12"`  
    `accent-error: "#F25F61"`  
    `accent-on-error: "#1A0808"`  
    `waveform-peak: "#464E5E"`  
    `waveform-rms: "#848DA0"`  
    `score-paper-dimmed: "#D8D3C6"`  
  `light:`  
    `surface-canvas: "#F5F4F0"`  
    `surface-panel: "#ECEAE4"`  
    `surface-elevated: "#FFFFFF"`  
    `surface-hover: "#E2DFD7"`  
    `border-subtle: "#D5D1C8"`  
    `border-strong: "#A8A398"`  
    `border-control: "#767268"`  
    `ink-primary: "#16181C"`  
    `ink-muted: "#4D525E"`  
    `ink-subtle: "#5E6472"`  
    `accent-primary: "#9C5200"`  
    `accent-on-primary: "#FFFFFF"`  
    `accent-loop: "#006794"`  
    `accent-on-loop: "#FFFFFF"`  
    `accent-playhead: "#16181C"`  
    `accent-midi: "#6938D4"`  
    `accent-on-midi: "#FFFFFF"`  
    `accent-step-ramp: "#11744B"`  
    `accent-on-step-ramp: "#FFFFFF"`  
    `accent-error: "#BD2628"`  
    `accent-on-error: "#FFFFFF"`  
    `waveform-peak: "#B8B4AA"`  
    `waveform-rms: "#6C717D"`  
    `score-paper-sepia: "#F4EFE2"`  
`typography:`  
  `headline-display:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 22px`  
    `fontWeight: 600`  
    `lineHeight: 1.2`  
    `letterSpacing: -0.015em`  
  `headline-lg:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 16px`  
    `fontWeight: 600`  
    `lineHeight: 1.25`  
    `letterSpacing: -0.01em`  
  `headline-md:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 14px`  
    `fontWeight: 600`  
    `lineHeight: 1.3`  
    `letterSpacing: 0em`  
  `body-lg:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 14px`  
    `fontWeight: 400`  
    `lineHeight: 1.45`  
    `letterSpacing: 0em`  
  `body-md:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 13px`  
    `fontWeight: 400`  
    `lineHeight: 1.4`  
    `letterSpacing: 0em`  
  `body-sm:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 12px`  
    `fontWeight: 400`  
    `lineHeight: 1.35`  
    `letterSpacing: 0.005em`  
  `label-lg:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 13px`  
    `fontWeight: 500`  
    `lineHeight: 1.2`  
    `letterSpacing: 0em`  
  `label-md:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 12px`  
    `fontWeight: 500`  
    `lineHeight: 1.2`  
    `letterSpacing: 0.01em`  
  `label-sm:`  
    `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
    `fontSize: 11px`  
    `fontWeight: 600`  
    `lineHeight: 1.2`  
    `letterSpacing: 0.04em`  
  `timecode-hero:`  
    `fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"`  
    `fontSize: 22px`  
    `fontWeight: 600`  
    `lineHeight: 1.1`  
    `letterSpacing: -0.02em`  
    `fontFeature: '"tnum" 1, "zero" 1'`  
  `timecode-compact:`  
    `fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"`  
    `fontSize: 12px`  
    `fontWeight: 500`  
    `lineHeight: 1.2`  
    `letterSpacing: 0em`  
    `fontFeature: '"tnum" 1, "zero" 1'`  
  `bpm-readout:`  
    `fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"`  
    `fontSize: 16px`  
    `fontWeight: 600`  
    `lineHeight: 1.15`  
    `letterSpacing: -0.01em`  
    `fontFeature: '"tnum" 1, "zero" 1'`  
  `keycap:`  
    `fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"`  
    `fontSize: 11px`  
    `fontWeight: 600`  
    `lineHeight: 1`  
    `letterSpacing: 0.02em`  
    `fontFeature: '"tnum" 1, "zero" 1'`  
  `stand:`  
    `readout-hero:`  
      `fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Consolas, monospace"`  
      `fontSize: 52px`  
      `fontWeight: 700`  
      `lineHeight: 1.05`  
      `letterSpacing: -0.02em`  
      `fontFeature: '"tnum" 1, "zero" 1'`  
    `headline:`  
      `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
      `fontSize: 32px`  
      `fontWeight: 600`  
      `lineHeight: 1.15`  
      `letterSpacing: -0.015em`  
    `body:`  
      `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
      `fontSize: 28px`  
      `fontWeight: 500`  
      `lineHeight: 1.25`  
      `letterSpacing: 0em`  
    `label:`  
      `fontFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"`  
      `fontSize: 22px`  
      `fontWeight: 600`  
      `lineHeight: 1.2`  
      `letterSpacing: 0.01em`  
`spacing:`  
  `base: 4px`  
  `xxs: 2px`  
  `xs: 4px`  
  `sm: 8px`  
  `md: 12px`  
  `lg: 16px`  
  `xl: 24px`  
  `xxl: 32px`  
  `gutter: 12px`  
  `margin: 16px`  
  `stand:`  
    `gutter: 16px`  
    `padding: 20px`  
`rounded:`  
  `none: 0px`  
  `xs: 2px`  
  `sm: 4px`  
  `md: 6px`  
  `lg: 8px`  
  `xl: 12px`  
  `full: 9999px`  
`motion:`  
  `state-change:`  
    `duration: 100ms`  
    `delay: 0ms`  
    `timingFunction: "cubic-bezier(0.2, 0, 0, 1)"`  
  `surface-enter:`  
    `duration: 160ms`  
    `delay: 0ms`  
    `timingFunction: "cubic-bezier(0.16, 1, 0.3, 1)"`  
  `surface-exit:`  
    `duration: 120ms`  
    `delay: 0ms`  
    `timingFunction: "ease-in"`  
  `midi-pulse:`  
    `duration: 180ms`  
    `delay: 0ms`  
    `timingFunction: "ease-out"`  
  `count-in-beat:`  
    `duration: 90ms`  
    `delay: 0ms`  
    `timingFunction: "cubic-bezier(0, 0, 0.2, 1)"`  
`components:`  
  `button-primary:`  
    `backgroundColor: "{colors.dark.accent-primary}"`  
    `textColor: "{colors.dark.accent-on-primary}"`  
    `typography: "{typography.label-lg}"`  
    `rounded: "{rounded.md}"`  
    `padding: "{spacing.sm}"`  
    `height: 32px`  
  `button-secondary:`  
    `backgroundColor: "{colors.dark.surface-elevated}"`  
    `textColor: "{colors.dark.ink-primary}"`  
    `typography: "{typography.label-lg}"`  
    `rounded: "{rounded.md}"`  
    `padding: "{spacing.sm}"`  
    `height: 32px`  
  `button-ghost:`  
    `backgroundColor: "{colors.dark.surface-panel}"`  
    `textColor: "{colors.dark.ink-muted}"`  
    `typography: "{typography.label-md}"`  
    `rounded: "{rounded.md}"`  
    `padding: "{spacing.xs}"`  
    `height: 28px`  
  `button-loop-active:`  
    `backgroundColor: "{colors.dark.accent-loop}"`  
    `textColor: "{colors.dark.accent-on-loop}"`  
    `typography: "{typography.label-md}"`  
    `rounded: "{rounded.md}"`  
    `padding: "{spacing.sm}"`  
    `height: 32px`  
  `button-midi-active:`  
    `backgroundColor: "{colors.dark.accent-midi}"`  
    `textColor: "{colors.dark.accent-on-midi}"`  
    `typography: "{typography.label-md}"`  
    `rounded: "{rounded.md}"`  
    `padding: "{spacing.sm}"`  
    `height: 32px`  
  `button-step-ramp-active:`  
    `backgroundColor: "{colors.dark.accent-step-ramp}"`  
    `textColor: "{colors.dark.accent-on-step-ramp}"`  
    `typography: "{typography.label-md}"`  
    `rounded: "{rounded.md}"`  
    `padding: "{spacing.sm}"`  
    `height: 32px`  
  `button-stand-transport:`  
    `backgroundColor: "{colors.dark.accent-primary}"`  
    `textColor: "{colors.dark.accent-on-primary}"`  
    `typography: "{typography.stand.headline}"`  
    `rounded: "{rounded.xl}"`  
    `padding: "{spacing.stand.padding}"`  
    `height: 72px`  
  `input-numeric:`  
    `backgroundColor: "{colors.dark.surface-canvas}"`  
    `textColor: "{colors.dark.ink-primary}"`  
    `typography: "{typography.bpm-readout}"`  
    `rounded: "{rounded.md}"`  
    `padding: "{spacing.xs}"`  
    `height: 32px`  
  `badge-checkpoint:`  
    `backgroundColor: "{colors.dark.accent-primary}"`  
    `textColor: "{colors.dark.accent-on-primary}"`  
    `typography: "{typography.label-sm}"`  
    `rounded: "{rounded.sm}"`  
    `padding: "{spacing.xs}"`  
    `height: 22px`  
  `badge-keycap:`  
    `backgroundColor: "{colors.dark.surface-elevated}"`  
    `textColor: "{colors.dark.ink-muted}"`  
    `typography: "{typography.keycap}"`  
    `rounded: "{rounded.sm}"`  
    `padding: "{spacing.xs}"`  
    `height: 20px`  
  `badge-midi-binding:`  
    `backgroundColor: "{colors.dark.accent-midi}"`  
    `textColor: "{colors.dark.accent-on-midi}"`  
    `typography: "{typography.keycap}"`  
    `rounded: "{rounded.sm}"`  
    `padding: "{spacing.xs}"`  
    `height: 20px`  
  `badge-error-offline:`  
    `backgroundColor: "{colors.dark.accent-error}"`  
    `textColor: "{colors.dark.accent-on-error}"`  
    `typography: "{typography.label-sm}"`  
    `rounded: "{rounded.sm}"`  
    `padding: "{spacing.xs}"`  
    `height: 22px`  
  `panel-rail:`  
    `backgroundColor: "{colors.dark.surface-panel}"`  
    `textColor: "{colors.dark.ink-primary}"`  
    `padding: "{spacing.md}"`  
    `width: 248px`  
  `bar-transport:`  
    `backgroundColor: "{colors.dark.surface-elevated}"`  
    `textColor: "{colors.dark.ink-primary}"`  
    `padding: "{spacing.sm}"`  
    `height: 52px`  
  `bar-action:`  
    `backgroundColor: "{colors.dark.surface-panel}"`  
    `textColor: "{colors.dark.ink-muted}"`  
    `typography: "{typography.body-sm}"`  
    `padding: "{spacing.xs}"`  
    `height: 28px`  
`---`

## **Overview**

PracticeBench looks and behaves like a precision acoustic studio instrument rather than a web application. Its personality is calm, tactile, keyboard-first, and visually quiet: low-glare neutral surfaces hold the structural chrome so the musician's eye locks effortlessly onto the audio waveform, playhead position, loop boundaries, and tempo readout. Designed dark-first for dim practice rooms, bedrooms, and stage setups—while maintaining a first-class warm-paper light mode for sunlit studios and printed-score workflows—the system balances high information density on desktop monitors with oversized, glanceable controls on companion music-stand tablets.  
Every element earns its screen space through functional grammar. Colors signal audio state rather than brand decoration, numbers align rigidly in tabular monospace so live playback ticks never jitter horizontally, and hands-free MIDI bindings appear directly atop the controls they trigger. PracticeBench rejects SaaS dashboards, marketing headers, translucent blur effects, and ornamental animations in favor of zero-latency feedback that respects a musician's focus mid-phrase.

## **Colors**

PracticeBench uses a semantic, mode-aware color system designed dark-first and calibrated independently for light mode rather than mechanically inverted. Dark mode rests on a charcoal-slate canvas (\#111214) rather than pure \#000000, and sets primary text in soft off-white (\#ECEEF2) instead of pure \#FFFFFF to curb halation and ocular fatigue during multi-hour transcription sessions. Light mode shifts to warm archival paper tones (\#F5F4F0 and \#ECEAE4) with deep neutral ink (\#16181C) so synced sheet music and waveform containers sit comfortably in daylight.  
Functional audio accents are strictly partitioned so each workflow owns one unmistakable semantic slot: Warm Studio Amber for primary transport actions, count-in cues, and checkpoints; Studio Cerulean for A–B loop regions and handles; High-Luminance Neutral (\#F5F6F8 dark / \#16181C light) for the moving playhead needle; MIDI Violet for MIDI Learn overlays and live controller triggers; Studio Emerald for Step-It-Up auto-ramp progression and LAN sync status; and Studio Crimson strictly for missing/offline local audio files and destructive removals.

| Semantic Token | Dark Mode Hex | Light Mode Hex | Functional Role | Worst-Case Contrast (Dark / Light) |
| :---- | :---- | :---- | :---- | :---- |
| surface-canvas | \#111214 | \#F5F4F0 | Primary waveform stage and deepest backdrop | Base canvas |
| surface-panel | \#17191C | \#ECEAE4 | Song/Version sidebar, inspector rail, action bar | Subtle tonal step |
| surface-elevated | \#1E2126 | \#FFFFFF | Transport dock, cards, inputs, popovers | Elevated layer |
| surface-hover | \#262A31 | \#E2DFD7 | Row hover and keyboard-selected list items | Distinct row shift |
| border-subtle | \#2A2E37 | \#D5D1C8 | 1px structural pane dividers | Low-noise containment |
| border-strong | \#3E4451 | \#A8A398 | Waveform beat grid and ruler ticks | Ruler legibility |
| border-control | \#646D80 | \#767268 | Non-text input/button outlines (WCAG 1.4.11) | 3.11:1 / 3.99:1 (≥ 3:1) |
| ink-primary | \#ECEEF2 | \#16181C | Primary titles, active timecode, BPM readouts | 13.90:1 / 14.77:1 (AAA) |
| ink-muted | \#A0A7B5 | \#4D525E | Secondary labels, inactive versions, sub-copy | 6.68:1 / 6.50:1 (AA+) |
| ink-subtle | \#858D9D | \#5E6472 | Timestamps, keycaps, metadata captions | 4.84:1 / 4.93:1 (AA) |
| accent-primary | \#E59A38 | \#9C5200 | Play CTA, checkpoint flags, count-in flash | 6.93:1 / 4.82:1 (AA+) |
| accent-on-primary | \#111214 | \#FFFFFF | Text/icon ink atop primary amber buttons | 8.04:1 / 5.80:1 (AA+) |
| accent-loop | \#38A8D8 | \#006794 | A–B loop region fill (14% alpha), handles, pill | 5.97:1 / 5.18:1 (AA) |
| accent-on-loop | \#0A1318 | \#FFFFFF | Text/icon ink inside A–B handles and active pill | 6.93:1 / 6.24:1 (AA) |
| accent-playhead | \#F5F6F8 | \#16181C | 2px vertical playhead needle and top triangle | 17.33:1 / 17.77:1 (AAA) |
| accent-midi | \#B088FF | \#6938D4 | MIDI Learn overlay (16% alpha), binding badges | 6.01:1 / 5.60:1 (AA) |
| accent-on-midi | \#120C1F | \#FFFFFF | Ink inside MIDI binding badges and active button | 7.11:1 / 6.74:1 (AA+) |
| accent-step-ramp | \#3CC98D | \#11744B | Step-It-Up active ramp, synced companion dot | 7.64:1 / 4.82:1 (AA+) |
| accent-on-step-ramp | \#091A12 | \#FFFFFF | Ink inside Step-It-Up active badges | 8.50:1 / 5.80:1 (AA+) |
| accent-error | \#F25F61 | \#BD2628 | Missing local FLAC/MP3 file, destructive alerts | 5.06:1 / 5.03:1 (AA) |
| accent-on-error | \#1A0808 | \#FFFFFF | Ink inside error pills and relocate buttons | 6.08:1 / 6.05:1 (AA) |
| waveform-peak | \#464E5E | \#B8B4AA | Outer peak transient envelope on canvas | Context peak silhouette |
| waveform-rms | \#848DA0 | \#6C717D | Inner RMS perceived-loudness waveform core | 5.62:1 / 4.89:1 (AA) |

Two color-engineering findings directly justify the semantic assignments above. Early testing of a vermilion playhead (\#FF6B4A) against amber checkpoints (\#E59A38) produced a CIELAB ΔE of only 10.1 under Viénot deuteranopia simulation, making the moving playhead difficult to separate from stationary checkpoint flags for red-green color-blind musicians. Moving the playhead to high-luminance neutral (\#F5F6F8 on the dark canvas, \#16181C on the light waveform well) lifts contrast to 17.33:1 and 17.77:1 respectively and raises minimum deuteranopia separation across all accents to ΔE 17.2. Because tritanopia still compresses cerulean (accent-loop) and emerald (accent-step-ramp) to ΔE 13.1 in dark mode and 9.2 in light mode, Step-It-Up elements must always pair hue with an ascending ramp icon (↗) and explicit pass typography (Pass 2/6).

## **Typography**

PracticeBench pairs two open-source typefaces chosen for cross-platform optical clarity across macOS CoreText, Windows ClearType, and Linux FreeType: **Inter** for UI chrome, song titles, and checkpoint labels, and **JetBrains Mono** for every temporal, rhythmic, pitch, and shortcut value. Any numeric value that ticks during playback or aligns vertically in lists—timecodes (02:14.38), BPM (112.5 BPM), tempo percentage (75%), pitch shift (-2 st, \+15¢), loop durations, and MIDI channel/note bindings (CH1 · C2)—must enforce OpenType tabular figures and slashed zeros (font-feature-settings: "tnum" 1, "zero" 1\) so live counters never shift horizontally.  
Because Windows ClearType subpixel rendering makes small labels below 11px look muddy compared to macOS antialiasing, 11px is the strict floor for micro-labels and keycaps, while 12px–13px governs standard desktop copy. In dark mode, medium weights (400–500) and slightly open tracking on uppercase micro-headers (+0.04em) prevent stroke halation on high-contrast panels.

| Token | Font Family | Size | Weight | Line Height | Tracking | OpenType / Usage |
| :---- | :---- | :---- | :---- | :---- | :---- | :---- |
| headline-display | Inter | 22px | 600 | 1.20 | \-0.015em | Active Song title in workspace header |
| headline-lg | Inter | 16px | 600 | 1.25 | \-0.010em | Modal titles, MIDI Learn sheet header |
| headline-md | Inter | 14px | 600 | 1.30 | 0em | Panel section headings, Checkpoint detail title |
| body-lg | Inter | 14px | 400 | 1.45 | 0em | Settings descriptions, Song notes |
| body-md | Inter | 13px | 400 | 1.40 | 0em | Default Song/Version list rows, inspector controls |
| body-sm | Inter | 12px | 400 | 1.35 | \+0.005em | Action bar status, secondary file metadata (FLAC · 48 kHz) |
| label-lg | Inter | 13px | 500 | 1.20 | 0em | Primary and secondary transport buttons |
| label-md | Inter | 12px | 500 | 1.20 | \+0.010em | Compact toolbar toggles, checkpoint list badges |
| label-sm | Inter | 11px | 600 | 1.20 | \+0.040em | Uppercase rail headers, checkpoint flag chips |
| timecode-hero | JetBrains Mono | 22px | 600 | 1.10 | \-0.020em | "tnum" 1, "zero" 1 — Main transport clock (01:42.8) |
| bpm-readout | JetBrains Mono | 16px | 600 | 1.15 | \-0.010em | "tnum" 1, "zero" 1 — Tempo (75% / 96 BPM) & Pitch (-2 st) |
| timecode-compact | JetBrains Mono | 12px | 500 | 1.20 | 0em | "tnum" 1, "zero" 1 — Loop A/B bounds, ruler ticks |
| keycap | JetBrains Mono | 11px | 600 | 1.00 | \+0.020em | "tnum" 1, "zero" 1 — Keyboard shortcuts & MIDI bindings |
| stand.readout-hero | JetBrains Mono | 52px | 700 | 1.05 | \-0.020em | "tnum" 1, "zero" 1 — Music-stand Tempo/BPM/Count-in digits |
| stand.headline | Inter | 32px | 600 | 1.15 | \-0.015em | Music-stand Song/Checkpoint banner & Play label |
| stand.body | Inter | 28px | 500 | 1.25 | 0em | Music-stand Checkpoint jump buttons |
| stand.label | Inter | 22px | 600 | 1.20 | \+0.010em | Music-stand secondary toggles (Loop, Step-It-Up, Pitch) |

## **Layout**

PracticeBench organizes its desktop viewport on a strict **4px base grid** (4, 8, 12, 16, 24, 32px) inside a persistent **inverted-L studio frame** adapted from Linear and MuseScore Studio 4\. Rather than constraining content inside a fixed-width marketing column, the workstation fills 100% of the desktop window from a minimum supported size of 960×640px up to ultrawide monitors, allocating every extra horizontal pixel directly to the audio waveform stage.

| Workspace Region | Dimensions & Collapsibility | Functional Contents & Keyboard Access |
| :---- | :---- | :---- |
| Top Transport Dock | 52px high, full width, pinned | Left: Song title \+ inline **Version Switcher** pill (Original FLAC ▾) modeled on Logic Pro Track Alternatives. Center: Play/Pause, Count-In toggle, timecode-hero, scrubbed Tempo (%/BPM) and Pitch (st/¢) encoders. Right: Loop A–B, Step-It-Up pill, MIDI Learn (Cmd/Ctrl+M), and Companion/PDF view switches. |
| Left Song & Version Rail | 248px wide (200–320px resizable), collapsible via Cmd/Ctrl+\\ | Compact 32px library rows modeled on Raycast's scannable list density. Each **Song** expands inline to reveal its grouped **Versions** (Original, Piano Cover, Live Take, Slow Backing) at 16px indent with an active 2px amber bar and \[ / \] instant cycling. |
| Center Practice Stage | Fluid canvas (min-width: 520px) | Vertically stacked with zero filler: (a) 44px full-song **Overview Scrubber**; (b) 36px **Checkpoint & Loop Ruler**; (c) flex: 1 (min-height: 220px) **Zoomed Dual-Layer Waveform**; and (d) optional 50/50 collapsible **Synced PDF Score** split pane. |
| Right Checkpoint & Trainer Inspector | 280px wide, collapsible via Cmd/Ctrl+I | Ordered named checkpoints for the active version, per-checkpoint overrides (Target BPM, Count-In beats, Auto-Loop), and the **Step-It-Up Auto-Ramp Panel** (Start %, End %, Step/Pass count, Inter-Loop Delay, and Completion Action: Hold, Loop, Stop, or Next Checkpoint). |
| Bottom Contextual Action & MIDI Bar | 28px high, full width, pinned | Inspired by Raycast and Ableton Live's status bar. Left: cursor timecode/beat coordinate or non-blocking toast (Loop saved: Solo). Right: 3–4 context-sensitive keycap hints (Space Play, I/O Set A–B, L Release Loop, M MIDI) plus live MIDI connection status dot. |

## **Elevation & Depth**

PracticeBench communicates hierarchy through **tonal surface stepping and 1px hairline containment** rather than heavy drop shadows or translucent blur. Avoiding backdrop-filter is both an aesthetic and platform-stability mandate: Tauri builds face documented backdrop-filter failures on transparent macOS WKWebView windows and NVIDIA/Wayland compositing regressions on Linux WebKitGTK.

| Elevation Level | Surface Token (Dark / Light) | Containment Treatment | Assigned UI Zones |
| :---- | :---- | :---- | :---- |
| Level 0 (Stage Well) | \#111214 / \#F5F4F0 | Recessed canvas; no shadow | Zoomed waveform canvas, numeric encoder wells |
| Level 1 (Docked Rails) | \#17191C / \#ECEAE4 | 1px solid border-subtle along inner pane edge only | Left Song/Version rail, Right Inspector, Bottom Action Bar |
| Level 2 (Active Chrome) | \#1E2126 / \#FFFFFF | 1px solid border-subtle (dark); 1px solid border-subtle \+ subtle 0 1px 2px rgba(22,24,28,0.06) (light) | Top Transport Dock, Waveform Well (light mode), inline parameter cards |
| Level 3 (Floating Overlays) | \#262A31 / \#FFFFFF | 1px solid border-strong \+ tight crisp shadow (0 8px 24px rgba(0,0,0,0.45) dark / 0 6px 20px rgba(22,24,28,0.12) light) | Command Palette (Cmd/Ctrl+K), Version Switcher menu, MIDI Learn popover, Context menus |

In dark mode, surfaces step progressively lighter (\#111214 → \#17191C → \#1E2126 → \#262A31) to preserve physical console depth without relying on shadows that disappear on dark backgrounds. Where an adjacent tonal contrast already separates two panes, share a single 1px border rather than doubling stroke lines.

## **Shapes**

PracticeBench applies a restrained, machined radius hierarchy modeled on precision studio hardware and Raycast's compact radii. Rectilinear edges anchor time-domain audio canvases so beat markers and playheads read with geometric exactness, while interactive controls soften slightly for tactile grip.

| Radius Token | Dimension | Assigned Surfaces & Components |
| :---- | :---- | :---- |
| none | 0px | Full-bleed waveform canvases, docked sidebars, split-pane dividers, top/bottom chrome bars |
| xs | 2px | Loop ruler range bars, vertical A–B bracket grips, overview viewport frame, progress ticks |
| sm | 4px | Keyboard keycap badges, MIDI binding tags (CH1·CC64), ruler checkpoint flag chips |
| md | 6px | Workhorse radius for all desktop buttons, transport toggles, numeric encoder wells, dropdown rows |
| lg | 8px | Modals, context menus, Step-It-Up parameter cards, search inputs |
| xl | 12px | Music-stand tablet companion touch pads (56–72px tall) for unmistakable peripheral touch zones |
| full | 9999px | Strictly reserved for live status dots (MIDI pulse, LAN companion sync, count-in beat pips) and slider thumbs—never generic rectangular desktop buttons |

## **Motion & Micro-interaction**

Motion in PracticeBench operates under two strict regimes: **audio-clock canvas rendering** and **crisp mechanical UI state changes**. Decorative entrance choreography, spring overshoots, and parallax motion are prohibited.  
During playback, the playhead needle, zoomed waveform scrolling, live RMS meters, and visual count-in beat pips synchronize directly to the audio engine clock (currentTime) inside a requestAnimationFrame canvas loop rather than CSS transitions. Following real-time HTML5 Canvas rendering best practices, the canvas backing buffer scales by window.devicePixelRatio for Retina sharpness and clamps deltaTime to ≤ 100ms upon window focus recovery so the waveform never jumps violently after switching apps.  
Interface controls respond with tight mechanical timing: button state fills, toggles, and active row shifts settle in 100ms (cubic-bezier(0.2, 0, 0, 1)), while floating menus and command palettes enter in 160ms with a 4px vertical shift and exit in 120ms. Incoming MIDI notes or foot-pedal presses trigger a 180ms ease-out violet pulse along the bound control border and bottom MIDI indicator, confirming hardware input from across the room without altering layout geometry. Visual count-in pips flash on each beat (1 · 2 · 3 · 4\) with 90ms decay and a visually accented downbeat. Under prefers-reduced-motion: reduce, panel slides are removed, continuous smooth waveform scrolling switches to crisp page-turn jumps at the viewport edge, and pulsing MIDI Learn rings replace motion with a high-contrast static 2px violet outline.

## **Voice & Content Strategy**

PracticeBench communicates like a focused studio engineer: terse, exact, and free of consumer cheerleading. All buttons, menu items, and inspector controls use **sentence case** (Set loop start, Step-It-Up trainer, Relocate audio file), reserving uppercase strictly for 11px structural rail headers (SONGS, CHECKPOINTS) and standard audio abbreviations (BPM, MIDI, FLAC, A–B). Button copy stays within one to two words.  
Musical values follow canonical formatting across every surface: timecodes render as MM:SS.d during playback and MM:SS.dd during fine loop adjustment; tempo displays integer percentages paired with derived BPM whenever a checkpoint tempo is defined (75% · 90 BPM); pitch shifts always include explicit polarity (+2 st, \-1 st · \-12¢, or 0 st); and MIDI bindings display concise hardware tokens (Pedal CC64, C\#2, Chord C–E–G). Rather than interrupting practice with onboarding tours, PracticeBench teaches shortcuts passively in the bottom Action Bar (Space Play · I/O Set Loop · L Release Loop · ⌘M MIDI Learn). When a local FLAC or MP3 file moves or sits on an unmounted drive, error copy avoids raw OS stack traces and states the exact broken path alongside an inline recovery trigger (Audio file moved or offline — Relocate file…) while keeping all saved checkpoints, loops, and notes intact.

## **Components**

Every component shares a single token contract across dark and light modes, enforces visible keyboard focus rings (2px solid accent-primary with 2px offset), and specifies pointer, keyboard, and MIDI-mapped states uniformly.

| Component | Anatomy & Dimensions | Interaction & State Contract |
| :---- | :---- | :---- |
| Transport Dock (bar-transport) | 52px elevated bar; Play/Pause amber button (36×32px), timecode-hero (22px mono), Tempo/Pitch scrubbers, Loop & Step-It-Up pills, MIDI Learn toggle. | Play swaps to Pause with active amber outline while playing; clicking the timecode switches inline to direct keyboard timestamp entry. |
| Tactile Scrubber Encoder (input-numeric) | 32px recessed well (surface-canvas) with border-control, flanking \- / \+ step buttons (24×32px), and centered bpm-readout. | Drag horizontally or vertically to scrub; hold Shift for 0.1% / 1¢ fine resolution; double-click value to reset instantly (100% / 0 st); click once to type exact numbers. |
| Song & Version Tree Row | 32px parent Song row (disclosure chevron, title, version count pill); 28px indented Version child row (codec tag FLAC/MP3, active 2px left amber bar). | Single-click switches active version immediately while preserving proportional position (optional) and loading version-specific checkpoints; context menu offers Duplicate checkpoints to version and Show in folder. |
| Checkpoint List Item & Flag | 36px inspector row with amber index (1–9 shortcut), editable name, monospace start time, optional BPM chip (118 BPM), and Count-In chip (4b). | Click jumps playhead (and initiates looping if stored as a Loopmark); double-click renames inline; dragging waveform flags updates timestamps live. |
| Step-It-Up Ramp Panel | Collapsible inspector card with emerald header, 2-column numeric grid (Start %, End %, Step %, Repeats/Step, Gap sec), completion dropdown, and segmented pass-progress bar (Pass 2 of 6 · 80%). | When armed inside a loop, segmented emerald blocks track completed passes; pressing R or a mapped foot pedal holds the current tempo tier if the musician stumbles. |
| MIDI Learn Overlay & Binding Badge | Full-window 8% violet wash \+ 1px solid accent-midi outline on every mappable control; badge-midi-binding (20px high) pinned top-right of bound controls (CC64, C2, C+E+G). | Toggle via Cmd/Ctrl+M. Click any control to arm (Listening… pulsing violet ring), press a MIDI key, hold a chord, or tap a foot pedal to bind; press Backspace to clear. |
| Missing File Banner (badge-error-offline) | Inline 36px crimson-tinted bar anchored atop the waveform stage when a Version's local FLAC/MP3 is unreachable. | Preserves cached waveform silhouette dimmed to 30% opacity plus all checkpoints; surfaces Relocate file… primary CTA and Switch Version fallback. |
| Bottom Action Bar (bar-action) | 28px bottom strip (surface-panel), 1px top hairline. | Left displays cursor timestamp/beat or transient confirmation toast; right displays 3–4 dynamic badge-keycap shortcuts \+ live MIDI status dot. |

## **Do's and Don'ts**

> * **Do** validate every foreground/background token pair against both colors.dark.\* and colors.light.\* surfaces so normal text stays ≥ 4.5:1 WCAG AA and non-text control outlines stay ≥ 3.0:1.  
> * **Do** pair every semantic color accent with a secondary shape, glyph, or text label (A/B loop brackets, ↗ Step-It-Up icon, MIDI badge, \! offline alert) so musicians with deuteranopia, protanopia, or tritanopia never depend on hue alone.  
> * **Do** enforce font-feature-settings: "tnum" 1, "zero" 1 on every timecode, BPM, tempo percentage, pitch shift, and pass counter.  
> * **Do** render waveforms via HiDPI-scaled HTML5 2D Canvas backed by cached peak/RMS buffers rather than hundreds of DOM div elements or WebGL2 shaders prone to silent Linux software fallback.  
> * **Do** pair an explicit background fill shift (surface-hover) with crisp foreground contrast on selected dark-mode rows, and keep shortcut hints at ≥ 4.5:1 (ink-subtle), never faint 30–40% opacity.  
> * **Don't** use CSS backdrop-filter: blur(), glassmorphism, or semi-transparent window chrome—they cause rendering regressions on macOS Tauri transparent windows and compositing instability on Linux WebKitGTK.  
> * **Don't** introduce SaaS dashboards, hero marketing headers, onboarding carousels, decorative neon gradients, or gamified streak widgets inside PracticeBench.  
> * **Don't** use pure \#000000 canvas backgrounds or pure \#FFFFFF body text in dark mode.  
> * **Don't** allow MIDI bindings, keyboard shortcuts, or companion-remote buttons to drift from desktop button logic; every input modality must invoke the same semantic action layer.  
> * **Don't** assign red or vermilion to the moving playhead needle, as it collapses perceptually into amber checkpoint flags under red-green color blindness.  
> * **Don't** shrink music-stand tablet touch targets below 56px or primary button labels below 28px when designed for 2–3 foot viewing.

## **Waveform and Checkpoint Visual Language**

The interactive waveform is PracticeBench's primary visual instrument and must read cleanly at a peripheral glance mid-phrase. Every waveform renders two concentric amplitude envelopes per horizontal pixel column from precomputed Rust DSP peak buffers: a wider, lower-contrast **Peak silhouette** (waveform-peak) exposing sharp transients such as drum attacks and piano strikes, layered beneath a denser, higher-contrast **RMS loudness core** (waveform-rms, 5.62:1 dark / 4.89:1 light) representing perceived loudness and musical phrasing. Stereo audio sums to a clean mono envelope by default to preserve vertical screen real estate, with an optional split L/R toggle in the bottom bar.  
Adapted directly from Anytune, a 44px full-song **Overview Scrubber** remains pinned above the 36px Ruler and Zoomed Waveform. A 1px framed viewport lens indicates the magnified time slice below; dragging the lens pans smoothly across the piece while clicking anywhere in the overview repositions playback immediately.  
To prevent visual clutter when grids, loops, checkpoints, and playback needles stack together, the canvas and overlay stack renders in a strict six-layer Z-order from back to front: (1) surface-canvas well and subtle border-strong (35% alpha) beat/time ticks; (2) Dual-layer Peak \+ RMS waveform; (3) Active A–B loop cerulean wash (accent-loop at 14% alpha), dimming audio outside the A–B region to 65% opacity while looping is active; (4) Vertical amber checkpoint hairlines (1px, 55% alpha) topped by clickable named badge-checkpoint flags inside the ruler; (5) Cerulean A and B draggable bracket handles (14×24px grip targets) linked by a solid 3px span bar in the ruler; and (6) The 2px high-luminance neutral playhead needle (\#F5F6F8 dark / \#16181C light) with a 10px top cap always drawn on top. Clicking and dragging directly across the ruler defines an A–B loop without changing tools, dragging the cerulean span bar slides the entire loop while locking its length, and pressing L triggers Transcribe\!-style PlayLoopRelease so playback continues smoothly past point B without destroying the carefully tuned loop bounds.

## **Interaction State Contracts and MIDI Learn Flow**

Musicians routinely glance at the screen for less than half a second between measures, so every operational state pairs an unmistakable focal change with peripheral confirmation and deterministic audio behavior.

| System State | Primary Visual Indicator | Secondary / Peripheral Cue | Exit / Recovery Interaction |
| :---- | :---- | :---- | :---- |
| Idle / Paused | Solid amber Play button (accent-primary); stationary playhead needle; full neutral waveform brightness. | Bottom Action Bar shows Space Play · I/O Set Loop. | Space, Play button, or bound MIDI/pedal trigger. |
| Playing | Play swaps to Pause icon with active amber ring; smooth 60–120 fps playhead sweep and ticking timecode-hero. | Active checkpoint row highlights with surface-hover and left amber rail as playhead crosses it. | Space pauses in place; Shift+Space returns to last start/checkpoint. |
| Count-In Active | Amber beat pips (1 · 2 · 3 · 4\) flash in transport dock (and full-width banner in Music-Stand mode) synced to audible clicks. | Playhead holds armed at start/A-marker with an amber dashed lead-in line until beat 1 enters. | Completing count-in launches audio seamlessly; Space cancels immediately. |
| A–B Looping | Loop toggle filled solid cerulean (button-loop-active); 14% cerulean wash inside A–B bounds; outer waveform dimmed to 65%. | Action Bar reports loop duration (Loop 0:14.2 · L Release). | L invokes PlayLoopRelease; toggling Loop disables repeat while keeping markers. |
| Step-It-Up Ramping | Step-It-Up pill filled solid emerald (button-step-ramp-active) with ↗ icon and live tempo target (75% → 80%). | Segmented emerald pass-progress bar advances along bottom of the loop ruler (Pass 2 of 6); brief emerald tick flash on each speed bump. | Runs configured completion action (Hold, Loop, Stop, Next Checkpoint); R or foot pedal repeats current speed tier. |
| MIDI Learn Listening | Global 8% violet canvas wash; 1px solid accent-midi outline on all mappable controls; armed control pulses a 2px violet ring \+ Listening… chip. | MIDI Mappings drawer opens with a live raw MIDI monitor (CH1 · Note D2 · Vel 94 or CC64 \= 127\) so users confirm hardware signal immediately. | Press any MIDI key, hold a chord, or tap a foot pedal to bind; Esc or Cmd/Ctrl+M exits. |
| Active MIDI Trigger | 180ms violet pulse outline on the invoked UI control \+ brief violet flash on bottom MIDI dot. | Action Bar momentarily echoes trigger (Pedal CC64 → Jump to Solo). | Auto-decays in 180ms without stealing keyboard focus. |
| Offline / Missing Audio | Crimson inline banner (badge-error-offline) atop dimmed cached waveform; Play button disabled. | Missing Version row displays crimson \! icon and italic path; all checkpoints and notes remain readable and editable. | Click Relocate file… to relink local FLAC/MP3 or select an available Version under the same Song. |

To make hands-free practice practical across pianos, guitars, and orchestral instruments, PracticeBench extends Ableton Live's direct-overlay MIDI Map Mode with three practice-oriented capabilities. First, **Chord Triggers** apply a configurable 80ms simultaneity window so pianists can bind extreme-register clusters (such as A0 \+ B♭0) to Play/Pause or Step-It-Up Hold without triggering accidentally during normal repertoire. Second, **Pedal Polarity & Latch Detection** automatically distinguishes momentary sustain switches (CC64 ≥ 64), latching stompboxes, and continuous expression pedals mapped to tempo or gain. Third, **Global vs. Song-Scoped Profiles** persist standard foot-pedal transport bindings globally across every piece while allowing optional per-song overrides—eliminating the per-project mapping reset common in traditional DAWs.

## **Desktop vs. Music-Stand Legibility and Synced PDF Guidelines**

When PracticeBench projects its future **LAN Tablet Companion Remote** onto an iPad or Android tablet sitting on a music stand **2 to 3 feet (61 to 91 cm)** away, standard desktop typography becomes unreadable. Under ISO 9241-303 and ANSI/HFES 100 ergonomic standards, text legibility depends on subtended visual angle rather than raw CSS pixels: **16 arcminutes** sets the absolute floor for accurate reading, **20–22 arcminutes** defines comfortable sustained reading, and **30 arcminutes** represents glanceable signage read mid-motion. Calculating required capital height via h \= 2D \\tan(\\theta / 2\) and converting through Inter and JetBrains Mono's cap-height ratio (0.727) across typical desktop and tablet pixel densities yields the exact scaling curve below:  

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
| Primary Controls & Touch Size | 28–32px buttons, 32px numeric scrubbers, 4–12px gutters | 72px-tall primary pads (Play/Pause, Loop A–B, \-5% / \+5% Tempo, Checkpoint jump pills), 56×56px minimum secondary toggles, 16px minimum gutters |
| Typography Tier | 13px body, 16px BPM, 22px hero clock | 22px secondary labels, 28px checkpoint pads, 32px headers, 52px bold tabular tempo/BPM & count-in readout |
| Persistent Status Telemetry | Bottom 28px Action Bar (keycaps \+ hover coordinates \+ MIDI dot) | Top high-contrast thin status bar with emerald LAN Synced dot and violet Pedal Ready badge |

Finally, PracticeBench's future **Synced PDF Sheet Music** pane incorporates stage-tested reading ergonomics from forScore and MuseScore Studio 4 so bright white pages never blind musicians in dim rooms. Independent of the application theme, the PDF renderer offers three paper filters—**True White** for daylight, **Warm Sepia** (\#F4EFE2) to soften prolonged desktop reading, and **Stage Dimmed / Inverted** (\#D8D3C6 dimmed paper or inverted dark staves)—so raw white PDFs never blast glare inside the \#111214 dark workspace. Each audio checkpoint can bind to a PDF page number and a **per-page saved horizontal half-page turn divider**; when playback crosses a checkpoint or the musician taps a Bluetooth/MIDI foot pedal, the upper half of the upcoming page replaces the upper half already played while the bottom half stays stationary for seamless sight-reading. In fullscreen Music-Stand view, tapping the center of the page toggles header chrome cleanly without misfiring a turn, while the left and right 18% edge margins—or a mapped foot pedal—remain reserved solely for backward and forward turns.  
*Implementation Note for Google Stitch & Svelte/Tauri Teams:* Copy the YAML frontmatter and canonical \#\# Overview through \#\# Desktop vs. Music-Stand Legibility and Synced PDF Guidelines sections directly into the repository root as DESIGN.md, run @google/design.md lint to guard against token collisions and contrast regressions, and compile the grouped colors.dark and colors.light maps into Svelte CSS custom properties (@theme / \[data-theme="light"\]) so both desktop and LAN companion interfaces remain locked to one single source of truth.

#### **Works cited**

1\. What is DESIGN.md? Spec, Sections and Examples \- Design Extractor, https\://www\.design-extractor.com/docs/design-md 2\. What is DESIGN.md?, https\://designmd-store.com/docs 3\. design.md/docs/spec.md at main · google-labs-code/design ... \- GitHub, https\://github.com/google-labs-code/design.md/blob/main/docs/spec.md 4\. Viewing Distance Text Size: Letter Height Chart \| AltFTool, https\://www\.altftool.com/tools/all/text-legibility-distance-calculator 5\. \[bug\] Backdrop blur not working when enabling window ... \- GitHub, https\://github.com/tauri-apps/tauri/issues/12804 6\. Linux Graphics Issues \- Tauri, https\://v2.tauri.app/develop/debug/linux-graphics/ 7\. Audio Plugin UI Design Workflow: A 2026 Developer Guide, https\://vector-dsp.com/blog/audio-plugin-ui-design-workflow/ 8\. How we redesigned the Linear UI (part Ⅱ), https\://linear.app/now/how-we-redesigned-the-linear-ui 9\. Decoding Linear UI: How One of Software's Most Admired Teams, https\://medium.com/@shreysampat/linear-and-the-architecture-of-feels-right-cbfff9922e6c 10\. Contrast & Balance: The Foundation of Accessible UI Design, https\://www\.marcfriedmanportfolio.com/blog/contrast-balance-ui-design/ 11\. Ableton Live MIDI mapping tutorial \- Remotify.io, https\://remotify.io/midi-mapping-ableton-live/ 12\. Anytune User Guide, http\://files.anytune.us/Documentation/AnytuneUserGuide3.0-v1.pdf 13\. FAQ 3 \- Using Transcribe\! \- Seventh String Software, https\://www\.seventhstring.com/xscribe/faq3.html 14\. How to get tokens Light and Dark with mcp server from a Design, https\://discuss.ai.google.dev/t/how-to-get-tokens-light-and-dark-with-mcp-server-from-a-design-system/137257 15\. Stitch v0.1 design.md format reference \- GitHub, https\://github.com/CaesiumY/ko-design-md/blob/main/.claude/skills/design-md/references/stitch-format.md 16\. Dark Mode Design Systems: A Complete Guide to Patterns, Tokens, https\://muz.li/blog/dark-mode-design-systems-a-complete-guide-to-patterns-tokens-and-hierarchy/ 17\. Inside Raycast's Design System \- AI Skill Market Blog, https\://aiskill.market/blog/inside-raycasts-design-system 18\. Design System Inspired by Raycast, https\://design.hagicode.com/previews/raycast/light.html 19\. Raycast design system \- DesignMD, https\://designmd.me/discover/raycast 20\. The DESIGN.md specification \- Stitch Prompt, https\://stitchprompt.com/docs/design-md/specification/ 21\. Dark Mode vs Light Mode — How to Handle Both in a Single, https\://designmd.app/blog/dark-mode-vs-light-mode-design-md 22\. Raycast design system — palette, typography & tokens for your agent, https\://open-design.ai/plugins/design-system-raycast/ 23\. What is a DAW and How Can You Create Music in a Browser?, https\://pochanglab.com/en/blog/daw 24\. Building Ramble \#3: Visualizing the Waveform \- Todoist Engineering, https\://www\.doist.dev/building-ramble-3-visualizing-the-waveform/ 25\. What Is the Design.md File in Google Stitch? How AI ... \- MindStudio, https\://www\.mindstudio.ai/blog/what-is-design-md-google-stitch 26\. A fresh look and feel \- Raycast Blog, https\://www\.raycast.com/blog/a-fresh-look-and-feel 27\. Live Concepts — Ableton Reference Manual Version 12, https\://www\.ableton.com/en/manual/live-concepts/ 28\. Design tokens for coding agents \| Strict \- StrictThemes, https\://strictthemes.com/guides/design-tokens-for-coding-agents/ 29\. maximux13/waveform-renderer \- GitHub, https\://github.com/maximux13/waveform-renderer 30\. Command Palette UI Design, 8 States and 10 Teardowns \- Setproduct, https\://www\.setproduct.com/blog/command-palette-ui-design-guide 31\. Understanding Success Criterion 2.5.8: Target Size (Minimum) \| WAI, https\://www\.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html 32\. What's new in Anytune for MacOS, https\://anytune.zendesk.com/hc/en-us/articles/360032862831-What-s-new-in-Anytune-for-MacOS 33\. Making custom MIDI Mappings \- Ableton, https\://help.ableton.com/hc/en-us/articles/360000038859-Making-custom-MIDI-Mappings 34\. Viewing distance requires large characters to ensure legibility on TV, https\://hal.science/hal-01578483/document 35\. Designing Text for the People Who Read It, https\://m3.material.io/blog/designing-text-visual-acuity-research 36\. Ableton MIDI Mapping Guide, https\://blog.abletondrummer.com/ableton-midi-mapping-guide/ 37\. Letter Height Visibility Chart: Understanding Maximum Outdoor Sign, https\://www\.panniergraphics.com/blog/letter-height-visibility-chart-for-outdoor-sign-readability 38\. Size of letters required for visibility as a function of viewing distance, https\://www\.govinfo.gov/content/pkg/GOVPUB-C13-ff8dc22d75e66f29ebdb2bb2085ee683/pdf/GOVPUB-C13-ff8dc22d75e66f29ebdb2bb2085ee683.pdf 39\. Appearance \- MuseScore Studio Handbook, https\://handbook.musescore.org/customization/appearance 40\. Settings \- forScore, https\://forscore.co/documentation/settings/ 41\. Half-page turns \- forScore, https\://forscore.co/kb/half-page-turns/ 42\. Design \- forScore, https\://forscore.co/about-design/ 43\. forScore 14.4 User Guide, https\://forscore.co/forScore14-4.pdf 44\. Devices and Accessories \- forScore \| Support, https\://forscore.co/kb/category/17-devices-and-accessories/ 45\. Use DESIGN.md \- Portfolio Website, https\://portfolio-website-template.getdesign.md/docs/use-design-md
