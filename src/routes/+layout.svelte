<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Keyflow, key_presets } from '@legitminh/keyflow';
  import '@legitminh/keyflow/styles.css';
  import '../app.css';
  let { children }: { children: Snippet } = $props();
</script>

<Keyflow options={{ keys: key_presets.letters, themeId: 'system' }}>
  {@render children()}
</Keyflow>
