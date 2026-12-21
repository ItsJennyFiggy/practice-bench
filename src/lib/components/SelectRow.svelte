<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * Shared select row primitive: a connection status dot, a styled native
   * <select>, and an optional trailing action (e.g. a refresh button).
   * Used by the TransportDock volume popover and the settings modal sections
   * (audio output, MIDI input port). Row layout comes from the parent; the
   * dot/select styling lives in the global src/styles/rows.css sheet.
   */
  interface Props {
    connected: boolean;
    value: string;
    onChange: (raw: string) => void;
    id?: string;
    selectLabel?: string;
    dotTitle?: string;
    children?: Snippet;
    trailing?: Snippet;
  }

  let {
    connected,
    value,
    onChange,
    id,
    selectLabel,
    dotTitle,
    children,
    trailing,
  }: Props = $props();
</script>

<span
  class="status-dot"
  class:is-connected={connected}
  title={dotTitle}
  aria-hidden="true"
></span>
<select
  {id}
  class="select-control"
  aria-label={selectLabel}
  {value}
  onchange={(event) => onChange(event.currentTarget.value)}
>
  {@render children?.()}
</select>
{@render trailing?.()}
