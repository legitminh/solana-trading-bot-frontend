<!--
  Portfolio: balance summary first, then every agent's holding, then the
  transaction history across agents. Real, test and simulated money are shown
  apart and never added together.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Document, LineText } from '@legitminh/keyflow';
  import TopBar from '../../lib/components/TopBar.svelte';
  import Go from '../../lib/components/Go.svelte';
  import Pager from '../../lib/components/Pager.svelte';
  import Ext from '../../lib/components/Ext.svelte';
  import LiveFeed from '../../lib/components/LiveFeed.svelte';
  import { api, type Bucket, type HistoryRow, type Paged, type Portfolio } from '../../lib/api';
  import { requireUser } from '../../lib/session';
  import { money, pct, short } from '../../lib/format';

  let me = $state<{ email: string } | null>(null);
  let data = $state<Portfolio | null>(null);
  let history = $state<Paged<HistoryRow> | null>(null);
  let page = $state(1);
  let error = $state('');

  async function load() {
    try {
      [data, history] = await Promise.all([api.portfolio(), api.history(page)]);
      error = '';
    } catch (e) {
      error = (e as Error).message;
    }
  }
  onMount(() => {
    let timer: ReturnType<typeof setInterval>;
    requireUser().then((u) => {
      if (!u) return;
      me = u;
      load();
      timer = setInterval(load, 15_000);
    });
    return () => clearInterval(timer);
  });

  const buckets = $derived(data ? ([
    ['real', 'real funds', 'in mainnet vaults', data.real],
    ['test', 'test funds', `in ${data.cluster} vaults, not real money`, data.test],
    ['paper', 'paper money', 'simulated, while copy agents prove themselves', data.paper]
  ] as [string, string, string, Bucket][]).filter(([, , , b]) => b.agents > 0) : []);
  const change = (b: { value_usd: number; invested_usd: number | null }) => (b.invested_usd == null ? null : b.value_usd - b.invested_usd);
  const changePct = (b: { value_usd: number; invested_usd: number | null }) => (b.invested_usd ? ((b.value_usd - b.invested_usd) / b.invested_usd) * 100 : null);
  const when = (s: string) => new Date(s).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const txUrl = (r: HistoryRow) => {
    if (!r.tx) return null;
    if (r.source === 'paper') return `https://solscan.io/tx/${r.tx}`;
    const c = data?.cluster;
    return c === 'mainnet-beta' ? `https://solscan.io/tx/${r.tx}` : c === 'devnet' ? `https://solscan.io/tx/${r.tx}?cluster=devnet` : null;
  };
</script>

<svelte:head><title>Portfolio · Tallyhand</title></svelte:head>

<Document>
  <TopBar />
  <main class="page">
    <LineText><h1>portfolio</h1></LineText>
    <p class="small muted">{me?.email ?? ''}{data?.sol_price_usd ? ` · sol ${money(data.sol_price_usd, 2)}` : ''}</p>
    {#if error}<p class="notice error" role="alert">{error}</p>{/if}

    {#if data}
      <section aria-labelledby="balance-h">
        <h2 id="balance-h" class="visually-hidden">balance</h2>
        {#if buckets.length === 0}
          <div class="empty">
            <p>nothing is invested yet. create an agent, test its rules, and start it with paper money.</p>
            <LineText><Go href="/agents">set up an agent</Go></LineText>
          </div>
        {:else}
          <div class="tiles">
            {#each buckets as [id, title, about, b] (id)}
              {@const c = change(b)}
              <div class="tile" class:paper={id === 'paper'}>
                <span class="small muted">{title}</span>
                <b class="value mono-nums">{money(b.value_usd, 2)}</b>
                <span class="small mono-nums" class:gain={(c ?? 0) > 0} class:loss={(c ?? 0) < 0}>
                  {c == null ? 'change unknown' : `${c >= 0 ? '+' : '−'}${money(Math.abs(c), 2)} (${pct(changePct(b), 2)})`}
                </span>
                <span class="small muted">{about} · {b.agents} {b.agents === 1 ? 'agent' : 'agents'}</span>
              </div>
            {/each}
          </div>

          <h3>by agent</h3>
          <div class="scroll">
            <table class="small mono-nums">
              <thead><tr><th>agent</th><th>money</th><th>status</th><th>value</th><th>change</th><th>held as</th></tr></thead>
              <tbody>
                {#each data.holdings as h (h.agent_id)}
                  {@const c = change(h)}
                  <tr>
                    <td class="who"><Go href="/agents/{h.agent_id}">{h.name}</Go></td>
                    <td>{h.money}</td>
                    <td><span class="dot" class:running={h.status === 'running'} aria-hidden="true"></span>{h.status === 'running' ? 'running' : 'stopped'}</td>
                    <td>{money(h.value_usd, 2)}</td>
                    <td class:gain={(c ?? 0) > 0} class:loss={(c ?? 0) < 0}>{c == null ? '–' : `${pct(changePct(h), 2)}`}</td>
                    <td class="muted">{h.detail}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </section>

      <section class="panel" aria-labelledby="live-h">
        <LineText><h2 id="live-h">what top wallets are doing</h2></LineText>
        <LiveFeed limit={5} compact />
      </section>

      <section class="panel" aria-labelledby="history-h">
        <LineText><h2 id="history-h">transaction history</h2></LineText>
        {#if history && history.items.length > 0}
          <div class="scroll">
            <table class="small mono-nums">
              <thead><tr><th>when</th><th>agent</th><th>side</th><th>token</th><th>amount</th><th>money</th><th>note</th><th>tx</th></tr></thead>
              <tbody>
                {#each history.items as r, i (`${r.ts}-${r.agent_id}-${i}`)}
                  {@const url = txUrl(r)}
                  <tr>
                    <td>{when(r.ts)}</td>
                    <td>{r.agent}</td>
                    <td class:gain={r.side === 'buy'} class:loss={r.side === 'sell'}>{r.side}</td>
                    <td>{r.mint ? short(r.mint) : 'usdc'}</td>
                    <td>{money(r.usd, 2)}</td>
                    <td class="muted">{r.source === 'paper' ? 'paper' : data.cluster === 'mainnet-beta' ? 'real' : 'test'}</td>
                    <td class="note muted">{r.note}</td>
                    <td class="who">{#if url}<Ext href={url}>{r.source === 'paper' ? 'leader' : 'view'}</Ext>{/if}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          <Pager page={history.page} total={history.total} per_page={history.per_page} noun="transactions" onpage={(p) => { page = p; load(); }} />
        {:else}
          <p class="small muted">no trades yet. trades from every agent appear here, newest first.</p>
        {/if}
      </section>
    {:else if !error}
      <p class="small muted">loading your portfolio…</p>
    {/if}
  </main>
</Document>

<style>
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: calc(var(--min-box) / 2); margin: .4em 0 .8em; }
  .tile { display: flex; flex-direction: column; gap: .15em; padding: .6em .8em; border: 1px solid var(--tertiary); }
  .tile.paper { border-style: dashed; }
  .value { font-size: 1em; font-weight: 500; }
  .empty { font-size: .55em; line-height: 1.7; padding: .8em; border: 1px dashed var(--tertiary); max-width: 40em; }
  .empty :global(.line) { font-size: 1.8em; }
  h3 { font-size: .6em; font-weight: 500; margin: .8em 0 .2em; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; min-width: 40em; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding: .3em .8em .3em 0; border-bottom: 1px solid var(--tertiary); }
  td { padding: .25em .8em .25em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
  td.who { font-size: 1.6em; }
  td.note { white-space: normal; min-width: 12em; }
</style>
