<!-- Navigation button: a persistent Keyflow button (its keypath does not change
     while scrolling) that floods the screen, then navigates inside the app. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { Interactable, ButtonDisplay, flood_covered, type InputToken } from '@legitminh/keyflow';
  let { href, children, priority = undefined }: { href: string; children: Snippet; priority?: number } = $props();
  let token = $state<InputToken | undefined>();
</script>

<Interactable bind:priority bind:myToken={token} on_close={async () => { await flood_covered(); await goto(href); }}>
  <ButtonDisplay {token} flood {children} />
</Interactable>
