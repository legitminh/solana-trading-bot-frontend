<!--
  Live trades by wallets that meet the default rule, newest first. Refreshes
  every 10 seconds; new rows are marked briefly.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import Go from './Go.svelte';
  import { api, type FeedRow } from '../api';
  import { money, ratio, short, ago } from '../format';

  let { limit = 20, compact = false }: { limit?: number; compact?: boolean } = $props();
  let rows = $state<FeedRow[] | null>(null);
  let error = $state('');
  let seen = new Set<string>();
  let fresh = $state(new Set<string>());

  async function load() {
    try {
      const next = await api.feed(limit);
      const first = rows === null;
      fresh = new Set(first ? [] : next.map((r) => r.signature).filter((s) => !seen.has(s)));
      next.forEach((r) => seen.add(r.signature));
      rows = next;
      error = '';
    } catch (e) {
      error = (e as Error).message;
    }
  }
  onMount(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  });
</script>

<div class="feed" aria-live="polite" aria-busy={rows === null}>
  {#if error}<p class="notice error small">{error}</p>{/if}
  {#if rows && rows.length === 0}
    <p class="small muted">no trades from qualifying wallets in the last 7 days yet. the server checks them every couple of minutes.</p>
  {:else if rows}
    <div class="scroll">
      <table class="small mono-nums">
        <thead><tr><th>when</th><th>wallet</th><th>side</th><th>token</th><th>size</th>{#if !compact}<th>wallet's 1-year return</th>{/if}</tr></thead>
        <tbody>
          {#each rows as r (r.signature + r.wallet)}
            <tr class:fresh={fresh.has(r.signature)}>
              <td>{ago(r.ts)}</td>
              <td class="who"><Go href="/wallets/{r.wallet}">{r.label ?? short(r.wallet)}</Go></td>
              <td class:gain={r.side === 'buy'} class:loss={r.side === 'sell'}>{r.side}</td>
              <td>{short(r.mint)}</td>
              <td>{money(r.usd)}</td>
              {#if !compact}<td>{r.roi == null ? '–' : ratio(r.roi)}</td>{/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else if !error}
    <p class="small muted">loading live trades…</p>
  {/if}
</div>

<style>
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; min-width: 30em; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding: .3em .8em .3em 0; border-bottom: 1px solid var(--tertiary); }
  td { padding: .15em .8em .15em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
  td.who { font-size: 1.6em; }
  tr.fresh td { animation: flash 2.5s var(--ease); }
  @keyframes flash { from { background: color-mix(in srgb, var(--gain) 22%, transparent); } }
</style>
