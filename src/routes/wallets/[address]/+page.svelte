<script lang="ts">
  import { onMount } from 'svelte';
  import { page as route } from '$app/state';
  import { Document, LineText } from '@legitminh/keyflow';
  import TopBar from '../../../lib/components/TopBar.svelte';
  import Ext from '../../../lib/components/Ext.svelte';
  import Go from '../../../lib/components/Go.svelte';
  import Act from '../../../lib/components/Act.svelte';
  import Pager from '../../../lib/components/Pager.svelte';
  import { api, session, type WalletDetail } from '../../../lib/api';
  import { money, ratio, short, windowName } from '../../../lib/format';

  const address = route.params.address as string;
  let data = $state<WalletDetail | null>(null);
  let error = $state('');
  let page = $state(1);

  async function load() {
    try { data = await api.wallet(address, page); error = ''; } catch (e) { error = (e as Error).message; }
  }
  onMount(() => {
    load();
    const t = setInterval(() => { if (data && data.wallet.sync_state !== 'ready') load(); }, 3000);
    return () => clearInterval(t);
  });
  const date = (s: string | null) => (s ? new Date(s).toLocaleDateString() : '–');
  const sol = (d: WalletDetail) => d.history_source === 'helius';
</script>

<svelte:head><title>{data?.wallet.label ?? short(address)} · Tallyhand</title></svelte:head>

<Document>
  <TopBar />
  <main class="page">
    <LineText><Go href="/wallets">← wallet rankings</Go></LineText>
    <LineText><h1>{data?.wallet.label ?? short(address)}</h1></LineText>
    <p class="small muted mono-nums addr">{address}</p>
    <LineText><Ext href="https://solscan.io/account/{address}">solscan</Ext></LineText>
    {#if error}<p class="notice error">{error}</p>{/if}

    {#if data}
      {@const w = data.wallet}
      <dl class="rows small">
        <dt>active since</dt><dd>{date(w.known_since)}{w.known_since && sol(data) ? ' (proven)' : ' or earlier'}</dd>
        <dt>swaps read from</dt><dd>{date(w.covered_from)}</dd>
        <dt>status</dt><dd>{w.sync_state === 'ready' ? `up to date ${date(w.synced_at)}` : w.sync_state === 'error' ? `could not read history: ${w.sync_error}` : 'reading history…'}</dd>
      </dl>
      {#if session.token && w.sync_state !== 'syncing'}<LineText><Act run={async () => { await api.resyncWallet(address); await load(); }}>read history again</Act></LineText>{/if}

      <section class="panel" aria-labelledby="perf-h">
        <LineText><h2 id="perf-h">performance</h2></LineText>
        {#if data.stats.length === 0}
          <p class="small muted">Stats appear once the history is read.</p>
        {:else}
          <div class="scroll">
            <table class="small mono-nums">
              <thead><tr><th></th>{#each data.stats as s}<th>{windowName(s.window_days)}</th>{/each}</tr></thead>
              <tbody>
                <tr><th>PnL</th>{#each data.stats as s}<td class:gain={s.pnl_usd > 0} class:loss={s.pnl_usd < 0}>{money(s.pnl_usd)}</td>{/each}</tr>
                <tr><th>realized</th>{#each data.stats as s}<td>{money(s.realized_usd)}</td>{/each}</tr>
                <tr><th>open positions</th>{#each data.stats as s}<td>{money(s.unrealized_usd)}</td>{/each}</tr>
                <tr><th>return on capital</th>{#each data.stats as s}<td>{s.roi == null ? '–' : ratio(s.roi)}</td>{/each}</tr>
                <tr><th>win rate</th>{#each data.stats as s}<td>{ratio(s.win_rate)} of {s.closed}</td>{/each}</tr>
                <tr><th>profit factor</th>{#each data.stats as s}<td>{s.profit_factor == null ? '–' : s.profit_factor.toFixed(2)}</td>{/each}</tr>
                <tr><th>worst drop</th>{#each data.stats as s}<td>{money(s.max_drawdown_usd)}</td>{/each}</tr>
                <tr><th>trades</th>{#each data.stats as s}<td>{s.trades}</td>{/each}</tr>
                <tr><th>volume</th>{#each data.stats as s}<td>{money(s.volume_usd)}</td>{/each}</tr>
                <tr><th>history</th>{#each data.stats as s}<td>{s.full_history ? 'full' : `only ${Math.round(s.span_days)} days`}</td>{/each}</tr>
              </tbody>
            </table>
          </div>
          <p class="small muted">"Only N days" means the wallet is younger than the period, so that column covers less time. Turn on "require full history" to leave such wallets out.</p>
        {/if}
      </section>

      <section class="panel" aria-labelledby="trades-h">
        <LineText><h2 id="trades-h">swaps</h2></LineText>
        {#if data.trades.items.length === 0}
          <p class="small muted">No swaps read yet.</p>
        {:else}
          <div class="scroll">
            <table class="small mono-nums">
              <thead><tr><th>when</th><th>side</th><th>token</th><th>amount</th><th>paid / got</th><th>usd</th><th></th></tr></thead>
              <tbody>
                {#each data.trades.items as t (t.signature)}
                  <tr>
                    <td>{new Date(t.ts).toLocaleString()}</td>
                    <td class:gain={t.side === 'buy'} class:loss={t.side === 'sell'}>{t.side}</td>
                    <td>{short(t.mint)}</td>
                    <td>{t.token_amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
                    <td>{t.quote_amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} {t.quote}</td>
                    <td>{money(t.usd, 2)}</td>
                    <td class="tx"><Ext href="https://solscan.io/tx/{t.signature}">tx</Ext></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          <Pager page={data.trades.page} total={data.trades.total} per_page={data.trades.per_page} noun="swaps" onpage={(p) => { page = p; load(); }} />
        {/if}
      </section>
    {/if}
  </main>
</Document>

<style>
  .addr { overflow-wrap: anywhere; margin: .2em 0 .6em; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; min-width: 36em; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding: .3em .8em .3em 0; }
  thead th { border-bottom: 1px solid var(--tertiary); }
  td.tx { font-size: 1.6em; }
  td { padding: .3em .8em .3em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
</style>
