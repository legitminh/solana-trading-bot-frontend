<!-- An outside link (explorers, Solscan) as a Keyflow button: it has a keypath
     and opens in a new tab, leaving the app where it is. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Button } from '@legitminh/keyflow';
  let { href, children }: { href: string; children: Snippet } = $props();
</script>

<span class="ext"><Button on_close={() => window.open(href, '_blank', 'noopener,noreferrer')}>{@render children()} ↗</Button></span>

<style>
  .ext { display: inline-flex; }
</style>
