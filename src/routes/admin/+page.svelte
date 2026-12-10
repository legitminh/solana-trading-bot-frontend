<!--
  Admin: every trade the server has tracked, whether it reaches the home-screen
  feed and why not, plus discovery runs and data-source usage. Admins sign in
  with Google or GitHub on an address in the server's ADMIN_EMAILS.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Button, Document, LineText, LineTextBox, NumberBox } from '@legitminh/keyflow';
  import TopBar from '../../lib/components/TopBar.svelte';
  import Go from '../../lib/components/Go.svelte';
  import Act from '../../lib/components/Act.svelte';
  import Ext from '../../lib/components/Ext.svelte';
  import Choice from '../../lib/components/Choice.svelte';
  import Pager from '../../lib/components/Pager.svelte';
  import { api, oauthStart, type AdminStats, type AdminTrade, type Paged } from '../../lib/api';
  import { requireUser } from '../../lib/session';
  import { account } from '../../lib/me.svelte';
  import { money, ratio, short, ago } from '../../lib/format';

  let stats = $state<AdminStats | null>(null);
  let trades = $state<Paged<AdminTrade> | null>(null);
  let error = $state('');
  let notice = $state('');
  let page = $state(1);
  let show = $state<'all' | 'shown' | 'hidden'>('all');
  let source = $state<'' | 'discovery' | 'watch' | 'follow'>('');
  let minUsd = $state(0);
  let wallet = $state('');
  let tracked = $state(new Set<string>());

  const isAdmin = $derived(!!account.me?.is_admin);

  async function load() {
    if (!isAdmin) return;
    try {
      [stats, trades] = await Promise.all([
        api.adminStats(),
        api.adminTrades({ page, per_page: 50, show, source: source || undefined, wallet: wallet || undefined, min_usd: minUsd > 0 ? minUsd : undefined })
      ]);
      error = '';
    } catch (e) {
      error = (e as Error).message;
    }
  }

  onMount(() => {
    let t: ReturnType<typeof setInterval>;
    requireUser().then(() => {
      load();
      t = setInterval(load, 15_000);
    });
    return () => clearInterval(t);
  });
  // Filters return to page 1 and reload.
  $effect(() => { void [show, source, minUsd, wallet]; page = 1; load(); });

  async function runNow() {
    const runs = await api.adminRunDiscovery();
    const plural = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
    notice = runs.map((r) => r.error ? `${short(r.program)}: ${r.error}` : `${short(r.program)}: ${plural(r.fetched, 'swap')} fetched, ${plural(r.new_trades, 'new trade')}, ${plural(r.promoted, 'wallet')} promoted`).join(' · ');
    await load();
  }
  async function track(address: string) {
    await api.adminTrack(address);
    tracked = new Set([...tracked, address]);
    notice = `tracking ${short(address)}: its history loads in the background, then it is ranked.`;
  }
  const n = (v: number) => v.toLocaleString('en-US');
  const every = (secs: number) => (secs === 0 ? 'only when run by hand' : secs < 120 ? `every ${secs} s` : `every ${Math.round(secs / 60)} min`);
</script>

<svelte:head><title>Admin · Tallyhand</title></svelte:head>

<Document>
  <TopBar />
  <main class="page">
    <LineText><h1>admin</h1></LineText>

    {#if !account.loaded}
      <p class="small muted">checking your account…</p>
    {:else if !isAdmin}
      <p class="notice">
        admin pages need a google or github sign-in on an admin address.
        {account.me?.signed_in_with === 'password' ? 'you signed in with a password, which does not prove you own the address.' : ''}
      </p>
      <LineText><Button on_close={() => oauthStart('google')}>sign in with google</Button></LineText>
    {:else}
      {#if error}<p class="notice error" role="alert">{error}</p>{/if}
      {#if notice}<p class="notice ok" role="status">{notice}</p>{/if}

      {#if stats}
        <section aria-labelledby="overview-h">
          <h2 id="overview-h" class="visually-hidden">overview</h2>
          <div class="tiles mono-nums">
            <div><span class="small muted">trades seen, 24 h</span><b>{n(stats.trades.last_day)}</b><span class="small muted">{n(stats.trades.total)} kept in all</span></div>
            <div><span class="small muted">shown on home, 24 h</span><b>{n(stats.trades.shown_last_day)}</b><span class="small muted">from {n(stats.qualifying_wallets)} qualifying wallets</span></div>
            <div><span class="small muted">traders seen, 24 h</span><b>{n(stats.trades.traders_last_day)}</b></div>
            <div>
              <span class="small muted">data use ({stats.usage.source})</span>
              <b>{stats.usage.credits_per_day_estimate == null ? `${n(stats.usage.credits_used)} credits` : `${n(stats.usage.credits_per_day_estimate)} a day`}</b>
              <span class="small muted">{stats.usage.credits_per_day_estimate == null ? 'used since the server started; a daily pace shows after an hour' : 'credits at this pace'} · {n(stats.usage.enhanced_calls)} parsed + {n(stats.usage.rpc_calls)} rpc calls</span>
            </div>
          </div>
          <p class="small muted">
            discovery samples {stats.settings.programs.map(short).join(', ')} {every(stats.settings.discovery_every_secs)};
            a trade over {money(stats.settings.promote_min_usd)} puts its wallet on the tracked list (up to {stats.settings.promote_per_day} a day);
            qualifying wallets are checked {every(stats.settings.watch_every_secs)}. the helius free tier is about 33,000 credits a day.
          </p>
        </section>

        <section class="panel" aria-labelledby="disc-h">
          <LineText><h2 id="disc-h">discovery</h2></LineText>
          <div class="row">
            <Act run={runNow}>run discovery now</Act>
            <span class="small muted">
              wallets: {#each stats.wallets as w, i}{i ? ' · ' : ''}{w.count} {w.origin} {w.state}{/each}
            </span>
          </div>
          {#if stats.runs.length}
            <div class="scroll">
              <table class="small mono-nums">
                <thead><tr><th>when</th><th>program</th><th>swaps fetched</th><th>trades</th><th>new</th><th>promoted</th><th>error</th></tr></thead>
                <tbody>
                  {#each stats.runs as r}
                    <tr><td>{ago(r.at)}</td><td>{short(r.program)}</td><td>{r.fetched}</td><td>{r.trades}</td><td>{r.new_trades}</td><td>{r.promoted}</td><td class="loss">{r.error ?? ''}</td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="small muted">no discovery runs yet.</p>
          {/if}
        </section>
      {/if}

      <section class="panel" aria-labelledby="trades-h">
        <LineText><h2 id="trades-h">all tracked trades</h2></LineText>
        <p class="small muted">every trade the server has seen, newest first. shown trades reach the home-screen feed; the others say why not.</p>
        <div class="filters">
          <Choice label="show" value={show} onchange={(v) => (show = v)} options={[
            { value: 'all', label: 'all trades' }, { value: 'shown', label: 'shown on home' }, { value: 'hidden', label: 'not shown' }
          ]} />
          <Choice label="seen by" value={source} onchange={(v) => (source = v)} options={[
            { value: '', label: 'any source' }, { value: 'discovery', label: 'discovery sample' },
            { value: 'watch', label: 'watching a qualifying wallet' }, { value: 'follow', label: "an agent's leader" }
          ]} />
          <span class="f"><span class="name">at least</span>
            <NumberBox bind:value={minUsd} min={0} step={1} digits={0} label="minimum trade size in usd" width="8ch" format={(v) => money(v)} autoSelectAllContent /></span>
          <span class="f"><LineTextBox bind:value={wallet} label="search wallet" placeholder="search wallet or label" /></span>
        </div>
        {#if trades && trades.items.length}
          <div class="scroll">
            <table class="small mono-nums">
              <thead><tr><th>when</th><th>wallet</th><th>seen by</th><th>side</th><th>token</th><th>size</th><th>1-year return</th><th>on home</th><th></th></tr></thead>
              <tbody>
                {#each trades.items as t (t.signature + t.wallet)}
                  <tr class:shown={!t.reason}>
                    <td title={new Date(t.ts).toLocaleString()}>{ago(t.ts)}</td>
                    <td class="who">
                      {#if t.sync_state}<Go href="/wallets/{t.wallet}">{t.label ?? short(t.wallet)}</Go>{:else}{short(t.wallet)}{/if}
                      {#if t.origin === 'discovered'}<span class="tag">found</span>{/if}
                    </td>
                    <td>{t.source}</td>
                    <td class:gain={t.side === 'buy'} class:loss={t.side === 'sell'}>{t.side}</td>
                    <td>{short(t.mint)}</td>
                    <td>{money(t.usd)}</td>
                    <td>{t.roi == null ? '–' : ratio(t.roi)}</td>
                    <td>{t.reason ? t.reason : '✓ shown'}</td>
                    <td class="act">
                      {#if !t.sync_state && !tracked.has(t.wallet)}<Button on_close={() => track(t.wallet)}>track</Button>{/if}
                      <Ext href="https://solscan.io/tx/{t.signature}">tx</Ext>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          <Pager page={trades.page} total={trades.total} per_page={trades.per_page} noun="trades" onpage={(p) => { page = p; load(); }} />
        {:else if trades}
          <p class="small muted">no tracked trades match. discovery runs every few minutes; run it now above.</p>
        {/if}
      </section>
    {/if}
  </main>
</Document>

<style>
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: calc(var(--min-box) / 2); margin: .4em 0; }
  .tiles > div { display: flex; flex-direction: column; gap: .1em; border-top: 1px solid var(--tertiary); padding-top: .3em; }
  .tiles b { font-weight: 500; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0 calc(var(--min-box) / 2); }
  .filters { display: flex; flex-wrap: wrap; align-items: center; gap: 0 calc(var(--min-box) / 2); }
  .name { font-size: .55em; color: var(--tertiary); }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; min-width: 56em; width: 100%; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding: .3em .8em .3em 0; border-bottom: 1px solid var(--tertiary); }
  td { padding: .15em .8em .15em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
  td.who, td.act { font-size: 1.6em; }
  td.act { display: flex; gap: .3em; }
  tr.shown td:nth-last-child(2) { color: var(--gain); }
  .tag { font-size: .5em; color: var(--tertiary); border: 1px solid var(--tertiary); padding: 0 .3em; margin-left: .4em; vertical-align: middle; }
</style>
