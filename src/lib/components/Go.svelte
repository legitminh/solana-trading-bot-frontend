<!-- Keyflow button that floods the screen, then navigates inside the app. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { ButtonPositional, flood_covered } from '@legitminh/keyflow';
  let { href, children }: { href: string; children: Snippet } = $props();
</script>

<ButtonPositional flood on_close={async () => { await flood_covered(); await goto(href); }}>
  {@render children()}
</ButtonPositional>
