<!-- Keyflow action button with a busy state; ignores presses while running. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ButtonPositional } from '@legitminh/keyflow';
  let { run, disabled = false, children }: { run: () => unknown | Promise<unknown>; disabled?: boolean; children: Snippet } = $props();
  let busy = $state(false);
  async function press() {
    if (busy || disabled) return;
    busy = true;
    try { await run(); } finally { busy = false; }
  }
</script>

<span class="act" class:busy aria-busy={busy}>
  <ButtonPositional on_close={press} disabled={disabled || busy}>{@render children()}{#if busy}<span class="spin" aria-hidden="true">…</span>{/if}</ButtonPositional>
</span>

<style>
  .act { display: inline-flex; max-width: 100%; }
  .spin { display: inline-block; animation: blink 1s steps(2) infinite; }
  @keyframes blink { 50% { opacity: 0; } }
</style>
