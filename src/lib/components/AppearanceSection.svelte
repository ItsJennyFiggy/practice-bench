<script lang="ts">
  import type { ThemeMode } from '../theme';
  import SegmentedControl from './SegmentedControl.svelte';

  // The settings-v1 export depicts a third "System" option; it is deferred
  // (DESIGN_DELTAS.md, 7C-3a) because ThemeMode today is exactly dark|light.
  const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
    { value: 'dark', label: 'Dark Studio' },
    { value: 'light', label: 'Warm Paper Light' },
  ];

  interface Props {
    theme: ThemeMode;
    onSelectTheme: (theme: ThemeMode) => void;
  }

  let { theme, onSelectTheme }: Props = $props();
</script>

<section
  data-section="appearance"
  aria-label="Appearance"
  class="settings-section"
>
  <h3 class="section-header">Appearance</h3>

  <div class="row">
    <span class="row-label">Theme</span>
    <SegmentedControl
      options={THEME_OPTIONS}
      value={theme}
      onSelect={onSelectTheme}
      label="Appearance theme"
      width={320}
    />
  </div>
</section>
