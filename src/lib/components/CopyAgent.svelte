<!--
  A copy-trading agent, in four pages:
  1. Config     – where it trades (paper → test network → mainnet), then its rules:
                  guided steps for beginners, or every setting at once (advanced)
  2. Backtest   – walk-forward test against holding SOL, plus a hindsight replay
  3. Portfolio  – start/stop, results, holdings, what the vault allows, trade history
  4. Ledger     – every decision, hash-chained and signed by the agent's key
-->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Button, LineText, NumberBox, TextBox, scroll_to } from '@legitminh/keyflow';
  import Choice from './Choice.svelte';
  import Toggle from './Toggle.svelte';
  import Go from './Go.svelte';
  import Ext from './Ext.svelte';
  import Act from './Act.svelte';
  import EquityChart from './EquityChart.svelte';
  import Trades from './Trades.svelte';
  import Promote from './Promote.svelte';
  import Leaderboard from './Leaderboard.svelte';
  import Pager from './Pager.svelte';
  import { api, type Agent, type NetworkInfo, type Backtest, type CopyConfig, type CopyDefaults, type LedgerRow, type Paged, type PaperSummary, type ScriptCheck, type SimResult } from '../api';
  import { money, pct, ratio, short, windowName } from '../format';

  let { agent, onchange }: { agent: Agent; onchange?: () => void } = $props();

  type Tab = 'setup' | 'prove' | 'portfolio' | 'ledger';
  const onPaper = $derived(agent.network === 'paper');
  const tabs: [Tab, string][] = [['setup', 'config'], ['prove', 'backtest'], ['portfolio', 'portfolio'], ['ledger', 'ledger']];
  // "paper trading" on paper, "trading on devnet" on a chain.
  const trading = $derived(onPaper ? 'paper trading' : `trading on ${agent.network}`);
  let networks = $state<NetworkInfo[]>([]);
  // Initial page only; the user moves between pages afterwards.
  // svelte-ignore state_referenced_locally
  let tab = $state<Tab>(agent.paper_started_at ? 'portfolio' : 'setup');
  let mode = $state<'guided' | 'advanced'>('guided');
  let step = $state(1);
  const steps = ['starting point', 'strong performance', 'leaders and weights', 'trade rules'];

  let defaults = $state<CopyDefaults | null>(null);
  // svelte-ignore state_referenced_locally
  let cfg = $state<CopyConfig>(($state.snapshot(agent.copy_config) ?? {}) as CopyConfig);
  // svelte-ignore state_referenced_locally
  let pickMode = $state<'auto' | 'manual'>(cfg.leaders?.length ? 'manual' : 'auto');
  let error = $state('');
  let notice = $state('');
  let backtest = $state<Backtest | null>(null);
  let testDays = $state(90);
  let paper = $state<PaperSummary | null>(null);
  let ledger = $state<Paged<LedgerRow> | null>(null);
  let ledgerPage = $state(1);
  let verifyResult = $state<{ ok: boolean; message: string } | null>(null);
  let scriptCheck = $state<ScriptCheck | null>(null);
  // Trade-table page per result ('wf' walk-forward, 'picked' hindsight).
  let fillsPage = $state<Record<string, number>>({});
  // Trades picked from a chart marker, per result: highlighted and explained under the chart.
  let picked = $state<Record<string, number[]>>({});
  const FILLS_PER_PAGE = 10;
  /** A chart marker was clicked: open the page holding its trades and bring them into view. */
  async function showFills(key: string, ids: number[]) {
    if (!ids.length) return;
    picked[key] = ids;
    fillsPage[key] = Math.floor(Math.min(...ids) / FILLS_PER_PAGE) + 1;
    await tick();
    // Keyflow's Document scrolls its own viewport, so move that rather than the window.
    const el = document.getElementById(`why-${key}`);
    let view = el?.parentElement ?? null;
    while (view && !(view.scrollHeight > view.clientHeight && /auto|scroll/.test(getComputedStyle(view).overflowY))) view = view.parentElement;
    if (el && view) scroll_to(view.scrollTop + el.getBoundingClientRect().top - view.getBoundingClientRect().top - 8);
    else el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  let showCosts = $state(false);
  // TextBox edits a string; an empty script is stored as null.
  let scriptText = $state('');
  $effect(() => { scriptText = cfg.script ?? ''; });
  $effect(() => { const t = scriptText; cfg.script = t.trim() ? t : null; });

  const day = (s: string) => new Date(s).toLocaleDateString();
  const running = $derived(paper?.status === 'running' || agent.status === 'running');

  onMount(() => {
    try { mode = (localStorage.getItem('tallyhand.mode') as 'guided' | 'advanced') ?? 'guided'; } catch { /* storage blocked */ }
    api.copyDefaults().then((d) => {
      defaults = d;
      if (!cfg.window_days) cfg = structuredClone(d.default); // d is plain JSON here
    });
    api.config().then((c) => (networks = c.networks)).catch(() => {});
    api.latestBacktest(agent.id).then((b) => { if (b) backtest = b.result; }).catch(() => {});
    refreshPaper();
    const t = setInterval(() => { if (tab === 'portfolio' || tab === 'ledger') { refreshPaper(); if (tab === 'ledger') loadLedger(); } }, 5000);
    return () => clearInterval(t);
  });

  $effect(() => { try { localStorage.setItem('tallyhand.mode', mode); } catch { /* storage blocked */ } });
  $effect(() => { if (tab === 'ledger') loadLedger(); });

  async function refreshPaper() {
    try { paper = await api.paper(agent.id); } catch { /* not started */ }
  }
  async function loadLedger() {
    try { ledger = await api.ledger(agent.id, ledgerPage); } catch (e) { error = (e as Error).message; }
  }

  async function act(fn: () => Promise<unknown>, ok?: string) {
    error = '';
    notice = '';
    try { await fn(); if (ok) notice = ok; } catch (e) { error = (e as Error).message; }
  }

  function prepared(): CopyConfig {
    const c = $state.snapshot(cfg) as CopyConfig;
    if (pickMode === 'auto') { c.leaders = []; if (c.weighting === 'custom') c.weighting = 'equal'; }
    if (c.strategy !== 'script') c.script = c.script || null;
    return c;
  }
  const save = () => act(async () => { cfg = await api.saveCopy(agent.id, prepared()); onchange?.(); }, 'rules saved.');
  const runBacktest = () => act(async () => { backtest = await api.backtest(agent.id, testDays, prepared()); fillsPage = {}; picked = {}; });
  const start = () => act(async () => {
    await api.saveCopy(agent.id, prepared());
    const r = await api.paperStart(agent.id);
    cfg.leaders = r.leaders.map((l) => ({ wallet: l.wallet, weight: cfg.leaders.find((x) => x.wallet === l.wallet)?.weight ?? 1 }));
    await refreshPaper();
    onchange?.();
  }, onPaper ? 'Paper trading started. The agent copies your leaders\' next trades as they happen.' : `Trading on ${agent.network} started. Each copy is a swap in the vault.`);
  const stop = () => act(async () => { await api.paperStop(agent.id); await refreshPaper(); onchange?.(); }, 'stopped. results and ledger are kept.');
  const reset = () => act(async () => { await api.paperReset(agent.id); await refreshPaper(); ledger = null; onchange?.(); }, 'cleared. starting again begins a new record.');
  const verify = () => act(async () => { verifyResult = await api.verifyLedger(agent.id); });
  const exportLedger = () => act(async () => {
    const data = await api.exportLedger(agent.id);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `tallyhand-ledger-${agent.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
  const checkScript = () => act(async () => { scriptCheck = await api.checkScript(cfg.script ?? ''); });

  function applyPreset(id: string) {
    const p = defaults?.presets.find((x) => x.id === id);
    if (!p) return;
    cfg = { ...($state.snapshot(p.config) as CopyConfig), leaders: [], strategy: cfg.strategy, script: cfg.script };
    pickMode = 'auto';
    notice = `${p.title} rules loaded. review them in the next steps.`;
  }

  function pick(wallet: string, on: boolean) {
    cfg.leaders = on ? [...cfg.leaders, { wallet, weight: 1 }] : cfg.leaders.filter((l) => l.wallet !== wallet);
    if (cfg.leaders.length > cfg.max_leaders) cfg.max_leaders = cfg.leaders.length;
  }

  // ----- plain-language previews
  const weightShares = $derived.by(() => {
    const ls = pickMode === 'manual' ? cfg.leaders : Array.from({ length: cfg.max_leaders }, (_, i) => ({ wallet: `#${i + 1}`, weight: 1 }));
    const raw = ls.map((l, i) => (cfg.weighting === 'by_rank' ? ls.length - i : cfg.weighting === 'custom' && pickMode === 'manual' ? l.weight : 1));
    const sum = raw.reduce((a, b) => a + b, 0) || 1;
    return ls.map((l, i) => ({ wallet: l.wallet, share: raw[i] / sum }));
  });
  const laneBudget = $derived((weightShares[0]?.share ?? 1) * cfg.starting_usd);
  /** What a copy of a leader's buy costs, and which limit cut it down, if any. */
  function copySize(leaderUsd: number): { usd: number; raw: number; capped: string | null } | null {
    if (leaderUsd < cfg.min_leader_trade_usd) return null;
    const raw = cfg.sizing === 'fixed_usd' ? cfg.sizing_value : cfg.sizing === 'pct_of_leader' ? (leaderUsd * cfg.sizing_value) / 100 : (laneBudget * cfg.sizing_value) / 100;
    const position = (laneBudget * cfg.max_position_pct) / 100;
    const usd = Math.min(raw, cfg.max_trade_usd, position);
    const capped = usd >= raw ? null
      : usd === cfg.max_trade_usd ? `your ${money(cfg.max_trade_usd)} per-trade limit`
      : `${cfg.max_position_pct}% of the ${money(laneBudget)} budget in one token`;
    return { usd, raw, capped };
  }
</script>

<nav class="tabs" aria-label="agent pages">
  {#each tabs as [id, name], i}
    <span class="tab" class:on={tab === id} aria-current={tab === id ? 'page' : undefined}>
      <Button on_close={() => (tab = id)}>{i + 1} {name}</Button>
    </span>
  {/each}
</nav>

{#if error}<p class="notice error" role="alert">{error}</p>{/if}
{#if notice}<p class="notice ok" role="status">{notice}</p>{/if}

<!-- ============================================================ 1 SET UP -->
{#if tab === 'setup'}
  {#if networks.length}
    <Promote {agent} {networks} {running} onchange={() => { refreshPaper(); onchange?.(); }} />
  {/if}
  <section class="panel" aria-labelledby="setup-h">
    <LineText><h2 id="setup-h">copy rules</h2></LineText>
    <div class="setting">
      <Choice label="detail" value={mode} onchange={(v) => (mode = v)} options={[
        { value: 'guided', label: 'guided', hint: 'one step at a time' },
        { value: 'advanced', label: 'advanced', hint: 'every setting and custom code' }
      ]} />
    </div>
    {#if running}<p class="notice">{trading} is running. stop it on the portfolio page to change the rules or the network.</p>{/if}

    <fieldset disabled={running}>
      {#if mode === 'guided'}
        <ol class="stepper" aria-label="steps">
          {#each steps as s, i}
            <li class:on={step === i + 1} class:done={step > i + 1} aria-current={step === i + 1 ? 'step' : undefined}>
              <Button on_close={() => (step = i + 1)}>{i + 1} {s}</Button>
            </li>
          {/each}
        </ol>
        {#if step === 1}{@render startPoint()}{/if}
        {#if step === 2}{@render performance()}{/if}
        {#if step === 3}{@render leaders()}{/if}
        {#if step === 4}{@render rules()}{/if}
        <div class="nav">
          {#if step > 1}<Button on_close={() => step--}>← back</Button>{/if}
          {#if step < 4}<Button on_close={() => step++}>next: {steps[step]} →</Button>
          {:else}<Act run={async () => { await save(); if (!error) tab = 'prove'; }}>save and test the rules</Act>{/if}
        </div>
      {:else}
        {@render startPoint()}
        {@render performance()}
        {@render leaders()}
        {@render rules()}
        {@render code()}
        <div class="nav"><Act run={save}>save rules</Act><Button on_close={() => (tab = 'prove')}>go to backtest →</Button></div>
      {/if}
    </fieldset>
  </section>
{/if}

{#snippet startPoint()}
  <div class="block">
    <h3>starting point</h3>
    <p class="small muted">pick a preset to fill in sensible rules, then adjust anything. you can test any rules before using them.</p>
    <div class="presets">
      {#each defaults?.presets ?? [] as p (p.id)}
        <div class="preset">
          <Button on_close={() => applyPreset(p.id)}>{p.title.toLowerCase()}</Button>
          <p class="small muted">{p.about.toLowerCase()}</p>
        </div>
      {/each}
    </div>
    <div class="setting">
      <span class="name">practice balance</span>
      <NumberBox bind:value={cfg.starting_usd} min={10} step={1} digits={0} label="practice balance in usd" width="10ch" format={(v) => money(v)} onchange={save} autoSelectAllContent />
      <p class="hint">paper trading starts with this much simulated money. no real funds move.</p>
    </div>
  </div>
{/snippet}

{#snippet performance()}
  <div class="block">
    <h3>what counts as strong performance</h3>
    <div class="grid">
      <div class="setting">
        <Choice label="judge wallets over" value={cfg.window_days} onchange={(v) => (cfg.window_days = v)} options={[
          { value: 90, label: '3 months' }, { value: 180, label: '6 months' }, { value: 365, label: '1 year' }
        ]} />
        <p class="hint">longer periods favour steady traders over a lucky streak.</p>
      </div>
      <div class="setting">
        <Choice label="rank by" value={cfg.rank_by} onchange={(v) => (cfg.rank_by = v)} options={[
          { value: 'pnl', label: 'pnl in dollars' }, { value: 'roi', label: 'return on capital used' },
          { value: 'win_rate', label: 'win rate' }, { value: 'profit_factor', label: 'profit factor', hint: 'wins ÷ losses' }
        ]} />
        <p class="hint">return and profit factor compare small and large wallets fairly; pnl favours big ones.</p>
      </div>
      <div class="setting">
        <Toggle label="require full history" value={cfg.require_full_history} onchange={(v) => (cfg.require_full_history = v)} />
        <p class="hint">on: a wallet younger than {windowName(cfg.window_days)} is left out, not judged on fewer months. recommended.</p>
      </div>
      <div class="setting">
        <span class="name">at least</span>
        <NumberBox bind:value={cfg.min_trades} min={0} step={1} label="minimum trades" width="6ch" onchange={save} autoSelectAllContent />
        <span class="name">trades</span>
        <p class="hint">under about 20 trades, results are mostly luck.</p>
      </div>
      <div class="setting">
        <span class="name">win rate at least</span>
        <NumberBox value={Math.round(cfg.min_win_rate * 100)} min={0} max={100} step={1} label="minimum win rate in percent" width="6ch"
          onchange={(v) => { cfg.min_win_rate = v / 100; save(); }} format={(v) => `${v}%`} autoSelectAllContent />
        <p class="hint">0% keeps everyone. many profitable traders win under half their trades.</p>
      </div>
    </div>
    <p class="small muted">wallets that pass these rules today:</p>
    <Leaderboard window={cfg.window_days} full={cfg.require_full_history} rank={cfg.rank_by} minTrades={cfg.min_trades} minWinRate={cfg.min_win_rate} perPage={5} />
  </div>
{/snippet}

{#snippet leaders()}
  <div class="block">
    <h3>whom to copy, and how much each</h3>
    <div class="setting">
      <span class="name">copy</span>
      <NumberBox bind:value={cfg.max_leaders} min={1} max={10} step={1} label="number of wallets to copy" width="4ch" onchange={save} autoSelectAllContent />
      <span class="name">{cfg.max_leaders === 1 ? 'wallet' : 'wallets'}</span>
      <p class="hint">more wallets spread the risk; each gets a smaller slice of your balance.</p>
    </div>
    <div class="setting">
      <Choice label="choose wallets" value={pickMode} onchange={(v) => (pickMode = v)} options={[
        { value: 'auto', label: 'automatically', hint: `the top ${cfg.max_leaders} when i start` },
        { value: 'manual', label: 'myself', hint: `${cfg.leaders.length} chosen` }
      ]} />
    </div>
    {#if pickMode === 'manual'}
      <Leaderboard window={cfg.window_days} full={cfg.require_full_history} rank={cfg.rank_by} minTrades={cfg.min_trades} minWinRate={cfg.min_win_rate}
        perPage={10} picked={cfg.leaders.map((l) => l.wallet)} maxPick={10} onpick={pick} />
    {/if}
    <div class="setting">
      <Choice label="split the balance" value={cfg.weighting} onchange={(v) => (cfg.weighting = v)} options={[
        { value: 'equal', label: 'equally' },
        { value: 'by_rank', label: 'by rank', hint: 'the best wallet gets the most' },
        ...(pickMode === 'manual' ? [{ value: 'custom' as const, label: 'my own weights' }] : [])
      ]} />
      <p class="hint">each wallet gets its own budget. a losing wallet can only spend its own share.{pickMode === 'auto' ? ' choose wallets yourself to set your own weights.' : ''}</p>
    </div>
    {#if cfg.weighting === 'custom' && pickMode === 'manual'}
      <div class="weights">
        {#each cfg.leaders as l, i (l.wallet)}
          <div class="setting">
            <span class="name">{short(l.wallet)} weight</span>
            <NumberBox bind:value={cfg.leaders[i].weight} min={1} max={10} step={1} label="weight for {short(l.wallet)}" width="4ch" onchange={save} autoSelectAllContent />
          </div>
        {/each}
      </div>
    {/if}
    {#if weightShares.length}
      <table class="small mono-nums share">
        <tbody>
          {#each weightShares as w}
            <tr><td>{w.wallet.startsWith('#') ? `wallet ${w.wallet}` : short(w.wallet)}</td><td>{ratio(w.share)}</td><td>{money(w.share * cfg.starting_usd)}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
{/snippet}

{#snippet rules()}
  <div class="block">
    <h3>which trades to copy, and how big</h3>
    <div class="grid">
      <div class="setting">
        <span class="name">copy a buy only if it is at least</span>
        <NumberBox bind:value={cfg.min_leader_trade_usd} min={0} step={1} digits={0} label="minimum leader trade in usd" width="8ch" format={(v) => money(v)} onchange={save} autoSelectAllContent />
        <p class="hint">skips small test buys and dust. sells are always followed, so you are never stuck holding.</p>
      </div>
      <div class="setting">
        <Choice label="size each copy as" value={cfg.sizing} onchange={(v) => (cfg.sizing = v)} options={[
          { value: 'fixed_usd', label: 'a fixed dollar amount' },
          { value: 'pct_of_leader', label: "a percentage of the leader's trade" },
          { value: 'pct_of_lane', label: "a percentage of that wallet's budget" }
        ]} />
      </div>
      <div class="setting">
        <span class="name">{cfg.sizing === 'fixed_usd' ? 'amount' : 'percentage'}</span>
        <NumberBox bind:value={cfg.sizing_value} min={0.1} step={cfg.sizing === 'fixed_usd' ? 1 : 0.1} digits={cfg.sizing === 'fixed_usd' ? 0 : 1}
          label={cfg.sizing === 'fixed_usd' ? 'copy amount in usd' : 'copy percentage'} width="8ch" format={(v) => (cfg.sizing === 'fixed_usd' ? money(v) : `${v}%`)} onchange={save} autoSelectAllContent />
      </div>
      <div class="setting">
        <span class="name">never spend more than</span>
        <NumberBox bind:value={cfg.max_trade_usd} min={1} step={1} digits={0} label="maximum per trade in usd" width="8ch" format={(v) => money(v)} onchange={save} autoSelectAllContent />
        <span class="name">per trade</span>
      </div>
      <div class="setting">
        <span class="name">most of a budget in one token</span>
        <NumberBox bind:value={cfg.max_position_pct} min={1} max={100} step={1} digits={0} label="maximum position in percent" width="6ch" format={(v) => `${v}%`} onchange={save} autoSelectAllContent />
        <p class="hint">stops one token from taking over a budget when a leader buys it again and again.</p>
      </div>
      <div class="setting">
        <Choice label="when the leader sells" value={cfg.sell_policy} onchange={(v) => (cfg.sell_policy = v)} options={[
          { value: 'proportional', label: 'sell the same share they sold' },
          { value: 'flatten', label: 'sell everything on their first sell' }
        ]} />
      </div>
      <div class="setting">
        <Toggle label="reinvest profits" value={cfg.compound} onchange={(v) => (cfg.compound = v)} />
        <p class="hint">off: profits are set aside and each wallet's budget stays the same size.</p>
      </div>
    </div>
    <div class="example small">
      <b>what this means</b>
      <table class="mono-nums">
        <tbody>
          {#each [50, 500, 5000] as lead}
            {@const c = copySize(lead)}
            <tr><td>a leader buys {money(lead)}</td><td>→</td><td>{c == null ? 'skipped (too small)' : `you buy ${money(c.usd, 2)}`}</td>
              <td class="muted">{c?.capped ? `${money(c.raw, 2)}, capped by ${c.capped}` : ''}</td></tr>
          {/each}
        </tbody>
      </table>
      <span class="muted">with the first wallet's budget of {money(laneBudget)}. a buy is also skipped when that budget has no cash left.</span>
    </div>
    <div class="setting">
      <Toggle label="show costs" value={showCosts} onchange={(v) => (showCosts = v)} on="shown" off="hidden" />
    </div>
    {#if showCosts}
      <div class="grid">
        <div class="setting"><span class="name">slippage on buys</span>
          <NumberBox value={cfg.slippage_bps_buy / 100} min={0} max={50} step={0.1} digits={1} label="slippage on buys in percent" width="6ch"
            onchange={(v) => { cfg.slippage_bps_buy = Math.round(v * 100); save(); }} format={(v) => `${v}%`} autoSelectAllContent /></div>
        <div class="setting"><span class="name">slippage on sells</span>
          <NumberBox value={cfg.slippage_bps_sell / 100} min={0} max={50} step={0.1} digits={1} label="slippage on sells in percent" width="6ch"
            onchange={(v) => { cfg.slippage_bps_sell = Math.round(v * 100); save(); }} format={(v) => `${v}%`} autoSelectAllContent /></div>
        <div class="setting"><span class="name">fees per trade</span>
          <NumberBox value={cfg.fee_bps / 100} min={0} max={10} step={0.01} digits={2} label="fees per trade in percent" width="6ch"
            onchange={(v) => { cfg.fee_bps = Math.round(v * 100); save(); }} format={(v) => `${v}%`} autoSelectAllContent /></div>
      </div>
      <p class="small muted">you trade after the leader, usually at a worse price. higher numbers here make results more realistic, not worse.</p>
    {/if}
    {#if mode === 'guided'}<p class="small muted">need your own logic? switch detail to advanced to write a strategy in code.</p>{/if}
  </div>
{/snippet}

{#snippet code()}
  <div class="block">
    <h3>custom strategy</h3>
    <p class="small muted">every signal first gets a decision from the rules above. a strategy can keep it, resize it or skip it. the limits above still apply afterwards.</p>
    <div class="setting"><Go href="/docs/strategies">read the strategy guide</Go></div>
    <div class="setting">
      <Choice label="strategy" value={cfg.strategy} onchange={(v) => (cfg.strategy = v)} options={[
        ...(defaults?.strategies ?? []).map((s) => ({ value: s.name, label: s.name, hint: s.about.toLowerCase() })),
        { value: 'script', label: 'script', hint: 'my own code, below' }
      ]} />
    </div>
    {#if cfg.strategy === 'script'}
      <div class="script">
        <TextBox bind:value={scriptText} label="script" rows={12} spellcheck={false}
          placeholder={'fn on_signal(signal, book, plan) {\n  // skip buys from wallets that win less than 55% of trades\n  if signal.side == "buy" && signal.leader_win_rate < 0.55 { return false; }\n  ()  // keep the plan\n}'} />
      </div>
      <LineText><Act run={checkScript} disabled={!cfg.script}>check script on sample signals</Act></LineText>
      {#if scriptCheck}
        {#if scriptCheck.error}<p class="notice error">{scriptCheck.error}</p>
        {:else}
          <table class="small mono-nums">
            <thead><tr><th>sample signal</th><th>rules said</th><th>script decided</th></tr></thead>
            <tbody>
              {#each scriptCheck.runs ?? [] as r}
                <tr><td>{r.signal.side} {money(r.signal.leader_usd)}</td><td>{JSON.stringify(r.default)}</td><td class:loss={!!r.error}>{r.error ?? JSON.stringify(r.result)}</td></tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {/if}
    {/if}
  </div>
{/snippet}

<!-- ============================================================ 2 PROVE IT -->
{#if tab === 'prove'}
  <section class="panel" aria-labelledby="prove-h">
    <LineText><h2 id="prove-h">backtest</h2></LineText>
    <p class="small muted lead">
      the backtest goes back in time. it ranks wallets using only what was known on the start date, copies the winners from then until today with your rules, slippage and fees, and compares the result with simply holding sol.
      every copied trade links to the leader's own transaction, so you can check it on solscan.
    </p>
    <div class="row">
      <Choice label="test period" value={testDays} onchange={(v) => (testDays = v)} options={[
        { value: 14, label: 'last 14 days' }, { value: 30, label: 'last 30 days' }, { value: 60, label: 'last 60 days' }, { value: 90, label: 'last 90 days' }, { value: 180, label: 'last 180 days' }
      ]} />
      <Act run={runBacktest}>run the backtest</Act>
    </div>

    {#if backtest}
      {@const wf = backtest.walk_forward}
      {#if wf}
        <h3>walk-forward: wallets chosen on {day(backtest.ranked_at)}</h3>
        {@render simView(wf, 'wf', backtest.test_days)}
      {:else}
        <div class="notice error" role="status">
          <p><b>no walk-forward result.</b> no wallet met your rules on {day(backtest.ranked_at)} using only the data available then.</p>
          {#if backtest.data_from && new Date(backtest.data_from) > new Date(backtest.ranked_at)}
            <p>your tracked wallets' trades start on {day(backtest.data_from)}, after this test's start date, so there was nothing to rank. pick a test period of
              {Math.floor((Date.now() - new Date(backtest.data_from).getTime()) / 86_400_000)} days or less, or add wallets with longer histories.</p>
          {:else}
            <p>loosen the rules (a shorter window, fewer minimum trades, or turn off "require full history"), or add wallets with longer histories.</p>
          {/if}
        </div>
      {/if}

      {#if backtest.picked}
        <h3>{backtest.picked_by === 'today' ? "hindsight replay: today's top wallets" : 'hindsight replay: your hand-picked wallets'} over the same days</h3>
        <p class="small muted">these wallets were chosen with today's rankings{backtest.picked_by === 'today' ? ' (full-history rule relaxed)' : ''}, so this replay already knows who did well and leans optimistic.
          {#if wf}trust the walk-forward result above more.{/if}</p>
        {@render simView(backtest.picked, 'picked', backtest.test_days)}
      {/if}

      <h3>read before trusting this</h3>
      <ul class="small muted">{#each backtest.notes as n}<li>{n}</li>{/each}</ul>
      <LineText><Button on_close={() => (tab = 'portfolio')}>{onPaper ? 'next: try it with paper money →' : `next: trade on ${agent.network} →`}</Button></LineText>
    {/if}
  </section>
{/if}

{#snippet simView(r: SimResult, key: string, days: number)}
  {@const page = fillsPage[key] ?? 1}
  <div class="stats">
    <div><span class="muted small">copying</span><b class:gain={r.return_pct > 0} class:loss={r.return_pct < 0}>{pct(r.return_pct)}</b></div>
    <div><span class="muted small">holding sol</span><b>{pct(r.benchmark_return_pct)}</b></div>
    <div><span class="muted small">worst drop</span><b>{pct(-r.max_drawdown_pct)}</b></div>
    <div><span class="muted small">if open positions went to zero</span><b>{pct(r.realized_only_return_pct)}</b></div>
  </div>
  <p class="small">
    {#if r.benchmark_return_pct != null && r.return_pct > r.benchmark_return_pct}
      these rules beat holding sol by {(r.return_pct - r.benchmark_return_pct).toFixed(1)} points over {days} days.
    {:else if r.benchmark_return_pct != null}
      these rules did worse than simply holding sol over {days} days.
    {/if}
    {r.buys} buys and {r.sells} sells copied, {Object.values(r.skipped).reduce((a, b) => a + b, 0)} signals skipped, {money(r.fees_usd, 2)} in fees{r.sharpe != null ? `, sharpe ${r.sharpe.toFixed(2)}` : ''}.
  </p>
  <EquityChart points={r.curve.map((p) => ({ x: p.day, a: p.equity, b: p.benchmark }))} marks={r.recent_fills.map((f, i) => ({ x: f.ts, side: f.side, id: i }))} onmark={(ids) => showFills(key, ids)}
    label="{money(r.start_usd)} copying vs holding sol, with each copied trade" a="copying" />

  <div class="scroll">
    <table class="small mono-nums">
      <thead><tr><th>wallet</th><th>share</th><th>their pnl when chosen ({windowName(cfg.window_days)})</th><th>your pnl copying</th><th>trades copied</th></tr></thead>
      <tbody>
        {#each r.leaders as l}
          <tr><td><Go href="/wallets/{l.wallet}">{short(l.wallet)}</Go></td><td>{ratio(l.weight)}</td><td>{money(l.chosen_with?.pnl_usd)}</td>
            <td class:gain={l.pnl_usd > 0} class:loss={l.pnl_usd < 0}>{money(l.pnl_usd, 2)}</td><td>{l.copied}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>

  {#if Object.keys(r.skipped).length}
    <p class="small">signals skipped: {#each Object.entries(r.skipped) as [why, n], i}{i ? ' · ' : ''}{n} × {why}{/each}</p>
  {/if}

  {#if r.recent_fills.length}
    <h4>copied trades</h4>
    {@const chosen = (picked[key] ?? []).map((i) => r.recent_fills[i]).filter(Boolean)}
    {#if chosen.length}
      <div class="why small" id="why-{key}" role="region" aria-label="why these trades were copied">
        <b>what the agent copied on {new Date(chosen[0].ts).toLocaleDateString()}</b>
        {#each chosen.slice(0, 10) as f}
          <p>
            leader <Ext href="https://solscan.io/account/{f.leader}">{short(f.leader)}</Ext>
            {f.side === 'buy' ? 'bought' : 'sold'}{f.leader_usd == null ? '' : ` ${money(f.leader_usd, 2)} of`}
            <Ext href="https://solscan.io/token/{f.mint}">{short(f.mint)}</Ext> at {new Date(f.ts).toLocaleTimeString()}
            {#if f.leader_signature}· <Ext href="https://solscan.io/tx/{f.leader_signature}">their transaction</Ext>{/if}
            <br />→ the agent {f.side === 'buy' ? 'bought' : 'sold'} {money(f.usd, 2)} at {f.price.toPrecision(4)}{f.realized == null ? '' : `, realizing ${money(f.realized, 2)}`}.
          </p>
        {/each}
        {#if chosen.length > 10}<p class="muted">and {chosen.length - 10} more that day, highlighted in the table below.</p>{/if}
        <Button on_close={() => (picked[key] = [])}>clear</Button>
      </div>
    {:else}
      <p class="small muted">click a ▲ or ▼ on the chart to see the leader's trade behind that copy.</p>
    {/if}
    <div class="scroll">
      <table class="small mono-nums">
        <thead><tr><th>when</th><th>leader</th><th>side</th><th>token</th><th>leader traded</th><th>you</th><th>price</th><th>realized</th><th>leader's transaction</th></tr></thead>
        <tbody>
          {#each r.recent_fills.slice((page - 1) * FILLS_PER_PAGE, page * FILLS_PER_PAGE) as f, j}
            <tr class:picked={picked[key]?.includes((page - 1) * FILLS_PER_PAGE + j)}><td>{new Date(f.ts).toLocaleString()}</td><td>{short(f.leader)}</td><td>{f.side}</td>
              <td><Ext href="https://solscan.io/token/{f.mint}">{short(f.mint)}</Ext></td>
              <td>{f.leader_usd == null ? '' : money(f.leader_usd, 2)}</td><td>{money(f.usd, 2)}</td><td>{f.price.toPrecision(4)}</td>
              <td class:gain={(f.realized ?? 0) > 0} class:loss={(f.realized ?? 0) < 0}>{f.realized == null ? '' : money(f.realized, 2)}</td>
              <td>{#if f.leader_signature}<Ext href="https://solscan.io/tx/{f.leader_signature}">{short(f.leader_signature)}</Ext>{:else}<span class="muted">rerun to see</span>{/if}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    <Pager page={page} total={r.recent_fills.length} per_page={FILLS_PER_PAGE} noun="trades (latest 200)" onpage={(p) => (fillsPage[key] = p)} />
  {:else}
    <p class="small muted">no trades were copied: every signal was skipped or the leaders did not trade in this period.</p>
  {/if}
{/snippet}

<!-- ============================================================ 3 PAPER -->
{#if tab === 'portfolio'}
  <section class="panel" aria-labelledby="paper-h">
    <LineText><h2 id="paper-h">{trading}</h2></LineText>
    {#if onPaper}
      <p class="small muted lead">the agent copies your leaders' real trades as they happen, using simulated money at live jupiter prices. each decision is written to the ledger and signed by the agent's key.</p>
    {:else}
      <p class="small muted lead">the agent copies your leaders' real trades as they happen, as swaps inside its {agent.network} vault{agent.network === 'mainnet' ? ' with real money' : ' with test money at live jupiter prices'}. each decision is written to the ledger with its transaction and signed by the agent's key.</p>
    {/if}
    <div class="nav">
      {#if running}
        <Act run={stop}>stop {trading}</Act>
      {:else}
        <Act run={start}>{paper?.started_at ? `resume ${trading}` : `start ${trading}`}</Act>
        <!-- On a chain the vault holds the money, so only a paper record can be wiped. -->
        {#if paper?.started_at && onPaper}<Act run={reset}>clear results and start over</Act>{/if}
      {/if}
    </div>
    {#if paper?.started_at}
      <div class="stats">
        <div><span class="muted small">balance</span><b>{money(paper.equity_usd, 2)}</b></div>
        <div><span class="muted small">copying</span><b class:gain={(paper.return_pct ?? 0) > 0} class:loss={(paper.return_pct ?? 0) < 0}>{pct(paper.return_pct, 2)}</b></div>
        <div><span class="muted small">holding sol</span><b>{pct(paper.benchmark_return_pct, 2)}</b></div>
        <div><span class="muted small">realized</span><b>{money(paper.realized_usd, 2)}</b></div>
      </div>
      <p class="small muted">
        since {new Date(paper.started_at).toLocaleString()} · {paper.counts.buy ?? 0} buys · {paper.counts.sell ?? 0} sells · {paper.counts.skip ?? 0} skipped · {money(paper.fees_usd, 2)} fees
        · {running ? 'running' : 'stopped'}
      </p>
      <EquityChart points={paper.curve.map((p) => ({ x: p.ts, a: p.equity, b: p.benchmark }))} label="{onPaper ? 'paper balance' : `${agent.network} vault balance`} vs holding sol" a="copying" />
      <h3>budgets per wallet</h3>
      <table class="small mono-nums">
        <thead><tr><th>wallet</th><th>share</th><th>budget</th><th>cash now</th></tr></thead>
        <tbody>{#each paper.lanes as l}<tr><td><Go href="/wallets/{l.leader}">{short(l.leader)}</Go></td><td>{ratio(l.weight)}</td><td>{money(l.budget_usd)}</td><td>{money(l.cash_usd, 2)}</td></tr>{/each}</tbody>
      </table>
      <h3>holdings</h3>
      {#if paper.positions.length === 0}<p class="small muted">none right now.</p>{:else}
        <table class="small mono-nums">
          <thead><tr><th>token</th><th>amount</th><th>copied from</th><th>cost</th><th>value now</th></tr></thead>
          <tbody>{#each paper.positions as p}<tr><td><Ext href="https://solscan.io/token/{p.mint}">{short(p.mint)}</Ext></td><td>{p.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })}</td><td>{short(p.leader)}</td><td>{money(p.cost_usd, 2)}</td>
            <td class:gain={(p.value_usd ?? 0) > p.cost_usd} class:loss={(p.value_usd ?? 0) < p.cost_usd}>{p.value_usd == null ? 'no price' : money(p.value_usd, 2)}</td></tr>{/each}</tbody>
        </table>
      {/if}
    {:else}
      <p class="small muted">not started. starting uses the rules and network from config{pickMode === 'auto' ? `, and picks today's top ${cfg.max_leaders} wallets` : ''}.</p>
    {/if}
  </section>
  <!-- Open positions above stand for holdings; this adds the vault's limits and the trade history. -->
  {#if networks.length}<Trades {agent} {networks} {onchange} showHoldings={false} />{/if}
{/if}

<!-- ============================================================ 4 LEDGER -->
{#if tab === 'ledger'}
  <section class="panel" aria-labelledby="ledger-h">
    <LineText><h2 id="ledger-h">ledger</h2></LineText>
    <p class="small muted lead">
      every decision, including skipped signals, in order. each entry's hash covers the one before it, and the agent's key signs each hash.
      editing, removing or reordering any entry breaks the check below. the export lets anyone verify it without trusting this server; see the proof guide.
    </p>
    <div class="nav"><Act run={verify}>verify the ledger</Act><Act run={exportLedger}>download for independent checking</Act></div>
    {#if verifyResult}<p class="notice" class:ok={verifyResult.ok} class:error={!verifyResult.ok} role="status">{verifyResult.ok ? '✓ ' : '✗ '}{verifyResult.message}</p>{/if}
    {#if ledger}
      {#if ledger.items.length === 0}<p class="small muted">empty: start {trading} to begin the record.</p>{:else}
        <div class="scroll">
          <table class="small mono-nums">
            <thead><tr><th>#</th><th>when</th><th>what</th><th>token</th><th>usd</th><th>price</th><th>note</th><th>hash</th></tr></thead>
            <tbody>
              {#each ledger.items as e (e.seq)}
                <tr>
                  <td>{e.seq}</td><td>{new Date(e.ts).toLocaleString()}</td>
                  <td class:gain={e.kind === 'buy'} class:loss={e.kind === 'sell'}>{e.kind}</td>
                  <td>{e.mint ? short(e.mint) : ''}</td><td>{e.usd == null ? '' : money(e.usd, 2)}</td>
                  <td>{e.price_usd == null ? '' : `${e.price_usd.toPrecision(4)} ${e.price_source ?? ''}`}</td>
                  <td class="note">{e.note}</td><td title={e.hash}>{e.hash.slice(0, 10)}…</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <Pager page={ledger.page} total={ledger.total} per_page={ledger.per_page} noun="entries" onpage={(p) => { ledgerPage = p; loadLedger(); }} />
      {/if}
    {/if}
  </section>
{/if}

<style>
  .tabs { display: flex; flex-wrap: wrap; gap: 0 calc(var(--min-box) / 2); margin-top: calc(var(--min-box) / 2); border-bottom: 1px solid var(--tertiary); }
  .tab { border-bottom: 2px solid transparent; }
  .tab.on { border-bottom-color: var(--primary); }
  @media (max-width: 600px) { .tabs { font-size: .62em; } .tabs :global(button) { font-size: inherit; line-height: 44px; } }
  fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
  .stepper { list-style: none; display: flex; flex-wrap: wrap; gap: .3em; padding: 0; margin: .6em 0; }
  .block { border-top: 1px solid color-mix(in srgb, var(--tertiary) 40%, transparent); padding-top: .4em; margin-top: .6em; }
  .block h3, section h3 { font-size: .6em; font-weight: 500; margin: .8em 0 .2em; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr)); gap: 0 1.5rem; }
  .stepper li { border-bottom: 2px solid transparent; }
  .stepper li.on { border-bottom-color: var(--primary); }
  .stepper li:not(.on):not(.done) { opacity: .7; }
  .setting { margin: .3em 0 .5em; }
  .setting .name { font-size: .55em; color: var(--tertiary); }
  .setting .hint { font-size: .5em; line-height: 1.6; color: var(--tertiary); margin: 0; max-width: 40em; }
  .preset p { margin: 0 0 .3em; line-height: 1.6; }
  .script { font-size: .5em; }
  .presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr)); gap: .6em; margin: .6em 0; }
  .preset { padding: .2em .4em; border: 1px solid var(--tertiary); }
  .weights { display: grid; gap: .3em; max-width: 30em; }
  .share td { padding: .15em 1.2em .15em 0; }
  .example { margin: .8em 0; padding: .6em .8em; border-left: 2px solid var(--gain); }
  .example td { padding: .1em .8em .1em 0; }
  .nav { display: flex; flex-wrap: wrap; gap: calc(var(--min-box) / 2); margin: .8em 0; align-items: center; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0 calc(var(--min-box) / 2); }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(9em, 1fr)); gap: .6em; margin: .8em 0; }
  .stats > div { display: flex; flex-direction: column; border-top: 1px solid var(--tertiary); padding-top: .2em; }
  .stats b { font-weight: 500; font-variant-numeric: tabular-nums; }
  .lead { max-width: 62em; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding: .3em .8em .3em 0; border-bottom: 1px solid var(--tertiary); }
  td { padding: .3em .8em .3em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
  td.note { white-space: normal; min-width: 16em; }
  .why { border-left: 2px solid var(--series-1, var(--primary)); padding: .4em .8em; margin: .4em 0; max-width: 60em; }
  .why p { margin: .3em 0; line-height: 1.8; }
  tr.picked td { background: color-mix(in srgb, var(--primary) 12%, transparent); }
</style>
