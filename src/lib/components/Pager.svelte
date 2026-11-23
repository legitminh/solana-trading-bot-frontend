<!-- Page controls: previous / next with "page 2 of 12 · 230 items". -->
<script lang="ts">
  import { ButtonPositional } from '@legitminh/keyflow';
  let { page, total, per_page, noun = 'items', onpage }: { page: number; total: number; per_page: number; noun?: string; onpage: (p: number) => void } = $props();
  const pages = $derived(Math.max(1, Math.ceil(total / per_page)));
</script>

{#if total > per_page}
  <nav class="pager" aria-label="Pages">
    <ButtonPositional on_close={() => onpage(page - 1)} disabled={page <= 1}>← previous</ButtonPositional>
    <span class="small muted" aria-live="polite">page {page} of {pages} · {total} {noun}</span>
    <ButtonPositional on_close={() => onpage(page + 1)} disabled={page >= pages}>next →</ButtonPositional>
  </nav>
{:else if total > 0}
  <p class="small muted">{total} {noun}</p>
{/if}

<style>
  .pager { display: flex; align-items: center; gap: calc(var(--min-box) / 2); flex-wrap: wrap; margin: .4em 0; }
</style>
