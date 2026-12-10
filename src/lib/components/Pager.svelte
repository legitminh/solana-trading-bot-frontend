<!-- Page controls: previous / next with "page 2 of 12 · 230 items". -->
<script lang="ts">
  import { Button } from '@legitminh/keyflow';
  let { page, total, per_page, noun = 'items', onpage }: { page: number; total: number; per_page: number; noun?: string; onpage: (p: number) => void } = $props();
  const pages = $derived(Math.max(1, Math.ceil(total / per_page)));
  // "1 wallet", "2 wallets": nouns are passed in the plural.
  const label = $derived(total === 1 ? noun.replace(/s$/, '').replace(/s \(/, ' (') : noun);
</script>

{#if total > per_page}
  <nav class="pager" aria-label="Pages">
    <Button on_close={() => onpage(page - 1)} disabled={page <= 1}>← previous</Button>
    <span class="small muted" aria-live="polite">page {page} of {pages} · {total} {label}</span>
    <Button on_close={() => onpage(page + 1)} disabled={page >= pages}>next →</Button>
  </nav>
{:else if total > 0}
  <p class="small muted">{total} {label}</p>
{/if}

<style>
  .pager { display: flex; align-items: center; gap: calc(var(--min-box) / 2); flex-wrap: wrap; margin: .4em 0; }
</style>
