<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Keyflow, key_presets, get_current_theme, state_theme } from '@legitminh/keyflow';
  import '@legitminh/keyflow/styles.css';
  import '../app.css';
  let { children }: { children: Snippet } = $props();

  // Keyflow sets the palette and color-scheme but no attribute, so mirror the chosen
  // scheme as data-theme for the app's own dark-mode colors (gain/loss, charts).
  $effect(() => {
    void state_theme.theme_id;
    const scheme = get_current_theme().colorScheme;
    if (scheme) document.documentElement.dataset.theme = scheme;
    else delete document.documentElement.dataset.theme;
  });

  // Entering a number box selects its number, so typing replaces it. NumberBox puts the
  // cursor at the end and swaps the formatted text for the bare number just after focus,
  // so select on the next frame, once that text is in place.
  function selectNumber(event: FocusEvent) {
    const t = event.target;
    if (t instanceof HTMLTextAreaElement && t.closest('.keyflow-numberbox')) requestAnimationFrame(() => { if (document.activeElement === t) t.select(); });
  }
</script>

<svelte:document onfocusin={selectNumber} />

<!-- First-run defaults only: the user's saved theme, box size, keypath and
     scrolling choices (Settings) always win. -->
<Keyflow options={{
  storagePrefix: 'tallyhand:',
  keypathVisible: 'auto',
  themeId: 'system',
  minBox: 40,
  lockstep: true,
  keys: key_presets.letters
}}>
  {@render children()}
</Keyflow>
