<!--
  Ranked wallets under a set of rules, paginated. With `onpick`, each row gets
  a checkbox to choose it as a leader.
-->
<script lang="ts">
  import { api, type BoardRow, type Paged, type RankBy } from '../api';
  import { money, ratio, short, windowName } from '../format';
  import Pager from './Pager.svelte';

  let { window: win, full, rank, minTrades = 0, minWinRate = 0, search = '', perPage = 10, picked = [], maxPick = 10, onpick }: {
    window: number; full: boolean; rank: RankBy; minTrades?: number; minWinRate?: number; search?: string; perPage?: number;
    picked?: string[]; maxPick?: number; onpick?: (wallet: string, on: boolean) => void;
  } = $props();

  let page = $state(1);
  let data = $state<Paged<BoardRow> | null>(null);
  let error = $state('');
  let loading = $state(false);

  // Back to page 1 whenever the rules change.
  $effect(() => { void [win, full, rank, minTrades, minWinRate, search]; page = 1; });
  $effect(() => {
    const q = { window: win, full, rank, min_trades: minTrades, min_win_rate: minWinRate, q: search, page, per_page: perPage };
    loading = true;
    api.leaderboard(q).then((d) => { data = d; error = ''; }, (e) => (error = (e as Error).message)).finally(() => (loading = false));
  });

  const rankName: Record<RankBy, string> = { pnl: 'PnL', roi: 'return on capital', win_rate: 'win rate', profit_factor: 'profit factor' };
</script>

<div class="board" aria-busy={loading}>
  {#if error}<p class="notice error">{error}</p>{/if}
  {#if data}
    <p class="small muted">
      Ranked by {rankName[rank]} over {windowName(win)}{full ? ', full history only' : ''}.
      {#if data.excluded_young}{data.excluded_young} younger {data.excluded_young === 1 ? 'wallet is' : 'wallets are'} hidden because {data.excluded_young === 1 ? 'it has' : 'they have'} less than {windowName(win)} of history.{/if}
    </p>
    {#if data.items.length === 0}
      <p class="notice small">No tracked wallet meets these rules. Loosen them, or add wallets on the <a class="text-link" href="/wallets">wallets page</a>.</p>
    {:else}
      <div class="scroll">
        <table class="small mono-nums">
          <thead>
            <tr>
              {#if onpick}<th><span class="visually-hidden">Copy</span></th>{/if}
              <th>#</th><th>Wallet</th><th>PnL</th><th>Return</th><th>Win rate</th><th>Trades</th><th>Worst drop</th><th>History</th>
            </tr>
          </thead>
          <tbody>
            {#each data.items as r, i (r.address)}
              {@const on = picked.includes(r.address)}
              <tr class:picked={on}>
                {#if onpick}
                  <td><input type="checkbox" checked={on} disabled={!on && picked.length >= maxPick} aria-label="Copy {r.label ?? r.address}"
                    onchange={(e) => onpick?.(r.address, (e.currentTarget as HTMLInputElement).checked)} /></td>
                {/if}
                <td class="muted">{(data.page - 1) * data.per_page + i + 1}</td>
                <td><a class="text-link" href="/wallets/{r.address}">{r.label ?? short(r.address)}</a>{#if r.label}<span class="muted"> {short(r.address)}</span>{/if}</td>
                {#if r.sync_state !== 'ready'}
                  <td colspan="6" class="muted">{r.sync_state === 'error' ? 'history could not be read' : 'reading history…'}</td>
                {:else}
                  <td class:gain={(r.pnl_usd ?? 0) > 0} class:loss={(r.pnl_usd ?? 0) < 0}>{money(r.pnl_usd)}</td>
                  <td>{r.roi == null ? '–' : ratio(r.roi)}</td>
                  <td>{ratio(r.win_rate)}</td>
                  <td>{r.trades ?? 0}</td>
                  <td>{money(r.max_drawdown_usd)}</td>
                  <td>{r.full_history ? 'full' : `${Math.round(r.span_days ?? 0)} days`}</td>
                {/if}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <Pager page={data.page} total={data.total} per_page={data.per_page} noun="wallets" onpage={(p) => (page = p)} />
    {/if}
  {:else if !error}
    <p class="small muted">Loading wallets…</p>
  {/if}
</div>

<style>
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; min-width: 44em; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding: .3em .6em; border-bottom: 1px solid var(--tertiary); }
  td { padding: .35em .6em; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
  tr.picked td { background: color-mix(in srgb, var(--gain) 10%, transparent); }
  input[type='checkbox'] { width: 1.2em; min-height: 1.2em; height: 1.2em; }
</style>
