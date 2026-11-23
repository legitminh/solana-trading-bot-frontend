<!--
  A copy-trading agent, in four pages:
  1. Set up     – guided steps for beginners, or every setting at once (advanced)
  2. Prove it   – walk-forward backtest against holding SOL
  3. Paper trade – live copy trading with simulated money
  4. Ledger     – every decision, hash-chained and signed by the agent's key
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { ButtonPositional, LineText } from '@legitminh/keyflow';
  import Act from './Act.svelte';
  import EquityChart from './EquityChart.svelte';
  import Leaderboard from './Leaderboard.svelte';
  import Pager from './Pager.svelte';
  import { api, type Agent, type Backtest, type CopyConfig, type CopyDefaults, type LedgerRow, type Paged, type PaperSummary, type ScriptCheck } from '../api';
  import { money, pct, ratio, short, windowName } from '../format';

  let { agent, onchange }: { agent: Agent; onchange?: () => void } = $props();

  type Tab = 'setup' | 'prove' | 'paper' | 'ledger';
  const tabs: [Tab, string][] = [['setup', 'Set up'], ['prove', 'Prove it'], ['paper', 'Paper trade'], ['ledger', 'Ledger']];
  // Initial page only; the user moves between pages afterwards.
  // svelte-ignore state_referenced_locally
  let tab = $state<Tab>(agent.paper_started_at ? 'paper' : 'setup');
  let mode = $state<'guided' | 'advanced'>('guided');
  let step = $state(1);
  const steps = ['Starting point', 'Strong performance', 'Leaders and weights', 'Trade rules'];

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
  let fillsPage = $state(1);

  const running = $derived(paper?.status === 'running' || agent.status === 'running');

  onMount(() => {
    try { mode = (localStorage.getItem('tallyhand.mode') as 'guided' | 'advanced') ?? 'guided'; } catch { /* storage blocked */ }
    api.copyDefaults().then((d) => {
      defaults = d;
      if (!cfg.window_days) cfg = structuredClone(d.default); // d is plain JSON here
    });
    api.latestBacktest(agent.id).then((b) => { if (b) backtest = b.result; }).catch(() => {});
    refreshPaper();
    const t = setInterval(() => { if (tab === 'paper' || tab === 'ledger') { refreshPaper(); if (tab === 'ledger') loadLedger(); } }, 5000);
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
  const save = () => act(async () => { cfg = await api.saveCopy(agent.id, prepared()); onchange?.(); }, 'Rules saved.');
  const runBacktest = () => act(async () => { backtest = await api.backtest(agent.id, testDays, prepared()); fillsPage = 1; });
  const start = () => act(async () => {
    await api.saveCopy(agent.id, prepared());
    const r = await api.paperStart(agent.id);
    cfg.leaders = r.leaders.map((l) => ({ wallet: l.wallet, weight: cfg.leaders.find((x) => x.wallet === l.wallet)?.weight ?? 1 }));
    await refreshPaper();
    onchange?.();
  }, 'Paper trading started. The agent copies your leaders\' next trades as they happen.');
  const stop = () => act(async () => { await api.paperStop(agent.id); await refreshPaper(); onchange?.(); }, 'Stopped. Results and ledger are kept.');
  const reset = () => act(async () => { await api.paperReset(agent.id); await refreshPaper(); ledger = null; onchange?.(); }, 'Cleared. Starting again begins a new record.');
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
    notice = `${p.title} rules loaded. Review them in the next steps.`;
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
  function copySize(leaderUsd: number) {
    if (leaderUsd < cfg.min_leader_trade_usd) return null;
    const raw = cfg.sizing === 'fixed_usd' ? cfg.sizing_value : cfg.sizing === 'pct_of_leader' ? (leaderUsd * cfg.sizing_value) / 100 : (laneBudget * cfg.sizing_value) / 100;
    return Math.min(raw, cfg.max_trade_usd, (laneBudget * cfg.max_position_pct) / 100);
  }
  const fills = $derived(backtest?.walk_forward?.recent_fills ?? []);
</script>

<nav class="tabs" aria-label="Agent pages">
  {#each tabs as [id, name], i}
    <span class="tab" class:on={tab === id} aria-current={tab === id ? 'page' : undefined}>
      <ButtonPositional on_close={() => (tab = id)}>{i + 1} {name}</ButtonPositional>
    </span>
  {/each}
</nav>

{#if error}<p class="notice error" role="alert">{error}</p>{/if}
{#if notice}<p class="notice ok" role="status">{notice}</p>{/if}

<!-- ============================================================ 1 SET UP -->
{#if tab === 'setup'}
  <section class="panel" aria-labelledby="setup-h">
    <LineText><h2 id="setup-h">Set up the copy rules</h2></LineText>
    <div class="mode small" role="radiogroup" aria-label="Detail level">
      <label><input type="radio" bind:group={mode} value="guided" /> Guided, one step at a time</label>
      <label><input type="radio" bind:group={mode} value="advanced" /> Advanced, every setting and custom code</label>
    </div>
    {#if running}<p class="notice">Paper trading is running. Stop it on the Paper trade page to change the rules.</p>{/if}

    <fieldset disabled={running}>
      {#if mode === 'guided'}
        <ol class="stepper small" aria-label="Steps">
          {#each steps as s, i}
            <li class:on={step === i + 1} class:done={step > i + 1}><button type="button" onclick={() => (step = i + 1)} aria-current={step === i + 1 ? 'step' : undefined}>{i + 1}. {s}</button></li>
          {/each}
        </ol>
        {#if step === 1}{@render startPoint()}{/if}
        {#if step === 2}{@render performance()}{/if}
        {#if step === 3}{@render leaders()}{/if}
        {#if step === 4}{@render rules()}{/if}
        <div class="nav">
          {#if step > 1}<ButtonPositional on_close={() => step--}>← back</ButtonPositional>{/if}
          {#if step < 4}<ButtonPositional on_close={() => step++}>next: {steps[step]} →</ButtonPositional>
          {:else}<Act run={async () => { await save(); if (!error) tab = 'prove'; }}>save and test the rules</Act>{/if}
        </div>
      {:else}
        {@render startPoint()}
        {@render performance()}
        {@render leaders()}
        {@render rules()}
        {@render code()}
        <div class="nav"><Act run={save}>save rules</Act><ButtonPositional on_close={() => (tab = 'prove')}>go to backtest →</ButtonPositional></div>
      {/if}
    </fieldset>
  </section>
{/if}

{#snippet startPoint()}
  <div class="block">
    <h3>Starting point</h3>
    <p class="small muted">Pick a preset to fill in sensible rules, then adjust anything. You can test any rules before using them.</p>
    <div class="presets">
      {#each defaults?.presets ?? [] as p (p.id)}
        <button type="button" class="preset" onclick={() => applyPreset(p.id)}>
          <b>{p.title}</b><span class="small muted">{p.about}</span>
        </button>
      {/each}
    </div>
    <label class="field"><span>Practice balance (USD)</span>
      <input type="number" min="10" step="100" bind:value={cfg.starting_usd} />
      <em class="hint">Paper trading starts with this much simulated money. No real funds move.</em>
    </label>
  </div>
{/snippet}

{#snippet performance()}
  <div class="block">
    <h3>What counts as strong performance</h3>
    <div class="grid">
      <label class="field"><span>Judge wallets over</span>
        <select bind:value={cfg.window_days}><option value={90}>3 months</option><option value={180}>6 months</option><option value={365}>1 year</option></select>
        <em class="hint">Longer periods favour steady traders over a lucky streak.</em>
      </label>
      <label class="field"><span>Rank by</span>
        <select bind:value={cfg.rank_by}>
          <option value="pnl">PnL in dollars</option><option value="roi">Return on capital used</option>
          <option value="win_rate">Win rate</option><option value="profit_factor">Profit factor (wins ÷ losses)</option>
        </select>
        <em class="hint">Return and profit factor compare small and large wallets fairly; PnL favours big ones.</em>
      </label>
      <label class="field check"><span><input type="checkbox" bind:checked={cfg.require_full_history} /> Require full history</span>
        <em class="hint">On: a wallet younger than {windowName(cfg.window_days)} is left out, not judged on fewer months. Recommended.</em>
      </label>
      <label class="field"><span>At least this many trades</span>
        <input type="number" min="0" step="1" bind:value={cfg.min_trades} />
        <em class="hint">Under about 20 trades, results are mostly luck.</em>
      </label>
      <label class="field"><span>Minimum win rate (%)</span>
        <input type="number" min="0" max="100" step="5" value={Math.round(cfg.min_win_rate * 100)}
          oninput={(e) => (cfg.min_win_rate = Math.min(1, Math.max(0, Number((e.currentTarget as HTMLInputElement).value) / 100)))} />
        <em class="hint">0 keeps everyone. Many profitable traders win under half their trades.</em>
      </label>
    </div>
    <p class="small muted">Wallets that pass these rules today:</p>
    <Leaderboard window={cfg.window_days} full={cfg.require_full_history} rank={cfg.rank_by} minTrades={cfg.min_trades} minWinRate={cfg.min_win_rate} perPage={5} />
  </div>
{/snippet}

{#snippet leaders()}
  <div class="block">
    <h3>Whom to copy, and how much each</h3>
    <label class="field"><span>Number of wallets to copy: {cfg.max_leaders}</span>
      <input type="range" min="1" max="10" step="1" bind:value={cfg.max_leaders} />
      <em class="hint">More wallets spread the risk; each gets a smaller slice of your balance.</em>
    </label>
    <div class="mode small" role="radiogroup" aria-label="How to choose wallets">
      <label><input type="radio" bind:group={pickMode} value="auto" /> Pick the top {cfg.max_leaders} automatically when I start</label>
      <label><input type="radio" bind:group={pickMode} value="manual" /> Let me choose ({cfg.leaders.length} chosen)</label>
    </div>
    {#if pickMode === 'manual'}
      <Leaderboard window={cfg.window_days} full={cfg.require_full_history} rank={cfg.rank_by} minTrades={cfg.min_trades} minWinRate={cfg.min_win_rate}
        perPage={10} picked={cfg.leaders.map((l) => l.wallet)} maxPick={10} onpick={pick} />
    {/if}
    <label class="field"><span>Split the balance</span>
      <select bind:value={cfg.weighting}>
        <option value="equal">Equally</option>
        <option value="by_rank">By rank (the best wallet gets the most)</option>
        <option value="custom" disabled={pickMode === 'auto'}>My own weights{pickMode === 'auto' ? ' (choose wallets first)' : ''}</option>
      </select>
      <em class="hint">Each wallet gets its own budget. A losing wallet can only spend its own share.</em>
    </label>
    {#if cfg.weighting === 'custom' && pickMode === 'manual'}
      <div class="weights">
        {#each cfg.leaders as l, i (l.wallet)}
          <label class="small"><span>{short(l.wallet)}</span>
            <input type="range" min="1" max="10" step="1" bind:value={cfg.leaders[i].weight} aria-label="Weight for {short(l.wallet)}" />
          </label>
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
    <h3>Which trades to copy, and how big</h3>
    <div class="grid">
      <label class="field"><span>Copy a leader's buy only if it is at least (USD)</span>
        <input type="number" min="0" step="10" bind:value={cfg.min_leader_trade_usd} />
        <em class="hint">Skips small test buys and dust. Sells are always followed so you are never stuck holding.</em>
      </label>
      <label class="field"><span>Size each copy as</span>
        <select bind:value={cfg.sizing}>
          <option value="fixed_usd">A fixed dollar amount</option>
          <option value="pct_of_leader">A percentage of the leader's trade</option>
          <option value="pct_of_lane">A percentage of that wallet's budget</option>
        </select>
      </label>
      <label class="field"><span>{cfg.sizing === 'fixed_usd' ? 'Amount (USD)' : 'Percentage'}</span>
        <input type="number" min="0.1" step={cfg.sizing === 'fixed_usd' ? 5 : 0.5} bind:value={cfg.sizing_value} />
      </label>
      <label class="field"><span>Never spend more than this per trade (USD)</span>
        <input type="number" min="1" step="5" bind:value={cfg.max_trade_usd} />
      </label>
      <label class="field"><span>Most of a wallet's budget in one token (%)</span>
        <input type="number" min="1" max="100" step="5" bind:value={cfg.max_position_pct} />
        <em class="hint">Stops one token from taking over the budget when a leader buys it repeatedly.</em>
      </label>
      <label class="field"><span>When the leader sells</span>
        <select bind:value={cfg.sell_policy}>
          <option value="proportional">Sell the same share they sold</option>
          <option value="flatten">Sell everything on their first sell</option>
        </select>
      </label>
      <label class="field check"><span><input type="checkbox" bind:checked={cfg.compound} /> Reinvest profits</span>
        <em class="hint">Off: profits are set aside and each wallet's budget stays the same size.</em>
      </label>
    </div>
    <div class="example small">
      <b>What this means</b>
      <table class="mono-nums">
        <tbody>
          {#each [50, 500, 5000] as lead}
            {@const c = copySize(lead)}
            <tr><td>A leader buys {money(lead)}</td><td>→</td><td>{c == null ? 'skipped (too small)' : `you buy ${money(c, 2)}`}</td></tr>
          {/each}
        </tbody>
      </table>
      <span class="muted">With the first wallet's budget of {money(laneBudget)}. A buy is also skipped when that budget has no cash left.</span>
    </div>
    <details class="small">
      <summary>Costs used in tests and paper trading</summary>
      <div class="grid">
        <label class="field"><span>Slippage on buys (%)</span><input type="number" min="0" max="50" step="0.1" value={cfg.slippage_bps_buy / 100}
          oninput={(e) => (cfg.slippage_bps_buy = Math.round(Number((e.currentTarget as HTMLInputElement).value) * 100))} /></label>
        <label class="field"><span>Slippage on sells (%)</span><input type="number" min="0" max="50" step="0.1" value={cfg.slippage_bps_sell / 100}
          oninput={(e) => (cfg.slippage_bps_sell = Math.round(Number((e.currentTarget as HTMLInputElement).value) * 100))} /></label>
        <label class="field"><span>Fees per trade (%)</span><input type="number" min="0" max="10" step="0.05" value={cfg.fee_bps / 100}
          oninput={(e) => (cfg.fee_bps = Math.round(Number((e.currentTarget as HTMLInputElement).value) * 100))} /></label>
      </div>
      <p class="muted">You trade after the leader, usually at a worse price. Higher numbers here make results more realistic, not worse.</p>
    </details>
    {#if mode === 'guided'}<p class="small muted">Need your own logic? Switch to Advanced to write a strategy in code.</p>{/if}
  </div>
{/snippet}

{#snippet code()}
  <div class="block">
    <h3>Custom strategy</h3>
    <p class="small muted">Every signal first gets a decision from the rules above. A strategy can keep it, resize it or skip it. The limits above still apply afterwards. <a class="text-link" href="/docs/strategies">Read the strategy guide</a></p>
    <label class="field"><span>Strategy</span>
      <select bind:value={cfg.strategy}>
        {#each defaults?.strategies ?? [] as s}<option value={s.name}>{s.name}: {s.about}</option>{/each}
        <option value="script">script: my own code (below)</option>
      </select>
    </label>
    {#if cfg.strategy === 'script'}
      <label class="field wide"><span>Script (Rhai)</span>
        <textarea rows="12" spellcheck="false" bind:value={cfg.script}
          placeholder={'fn on_signal(signal, book, plan) {\n  // skip buys from wallets that win less than 55% of trades\n  if signal.side == "buy" && signal.leader_win_rate < 0.55 { return false; }\n  ()  // keep the plan\n}'}></textarea>
      </label>
      <LineText><Act run={checkScript} disabled={!cfg.script}>check script on sample signals</Act></LineText>
      {#if scriptCheck}
        {#if scriptCheck.error}<p class="notice error">{scriptCheck.error}</p>
        {:else}
          <table class="small mono-nums">
            <thead><tr><th>Sample signal</th><th>Rules said</th><th>Script decided</th></tr></thead>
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
    <LineText><h2 id="prove-h">Test the rules on past trades</h2></LineText>
    <p class="small muted lead">
      The test goes back in time. It ranks wallets using only what was known on the start date, copies the winners from then until today with your rules, slippage and fees, and compares the result with simply holding SOL.
      Choosing today's best wallets and replaying their past would look better, but it is not a fair test.
    </p>
    <div class="row">
      <label class="field"><span>Test period</span>
        <select bind:value={testDays}><option value={30}>last 30 days</option><option value={60}>last 60 days</option><option value={90}>last 90 days</option><option value={180}>last 180 days</option></select>
      </label>
      <Act run={runBacktest}>run the test</Act>
    </div>

    {#if backtest}
      {@const wf = backtest.walk_forward}
      {#if wf}
        <div class="stats">
          <div><span class="muted small">Copying</span><b class:gain={wf.return_pct > 0} class:loss={wf.return_pct < 0}>{pct(wf.return_pct)}</b></div>
          <div><span class="muted small">Holding SOL</span><b>{pct(wf.benchmark_return_pct)}</b></div>
          <div><span class="muted small">Worst drop</span><b>{pct(-wf.max_drawdown_pct)}</b></div>
          <div><span class="muted small">If open positions went to zero</span><b>{pct(wf.realized_only_return_pct)}</b></div>
        </div>
        <p class="small">
          {#if wf.benchmark_return_pct != null && wf.return_pct > wf.benchmark_return_pct}
            These rules beat holding SOL by {(wf.return_pct - wf.benchmark_return_pct).toFixed(1)} points over {backtest.test_days} days.
          {:else if wf.benchmark_return_pct != null}
            These rules did worse than simply holding SOL over {backtest.test_days} days.
          {/if}
          {wf.buys} buys and {wf.sells} sells copied, {Object.values(wf.skipped).reduce((a, b) => a + b, 0)} signals skipped, {money(wf.fees_usd, 2)} in fees{wf.sharpe != null ? `, Sharpe ${wf.sharpe.toFixed(2)}` : ''}.
        </p>
        <EquityChart points={wf.curve.map((p) => ({ x: p.day, a: p.equity, b: p.benchmark }))} label="Walk-forward test: {money(wf.start_usd)} copying vs holding SOL" a="Copying" />

        <h3>Wallets chosen on {new Date(backtest.ranked_at).toLocaleDateString()}</h3>
        <div class="scroll">
          <table class="small mono-nums">
            <thead><tr><th>Wallet</th><th>Share</th><th>Their PnL then ({windowName(cfg.window_days)})</th><th>Your PnL copying</th><th>Trades copied</th></tr></thead>
            <tbody>
              {#each wf.leaders as l}
                <tr><td><a class="text-link" href="/wallets/{l.wallet}">{short(l.wallet)}</a></td><td>{ratio(l.weight)}</td><td>{money(l.chosen_with?.pnl_usd)}</td>
                  <td class:gain={l.pnl_usd > 0} class:loss={l.pnl_usd < 0}>{money(l.pnl_usd, 2)}</td><td>{l.copied}</td></tr>
              {/each}
            </tbody>
          </table>
        </div>

        {#if Object.keys(wf.skipped).length}
          <h3>Why signals were skipped</h3>
          <ul class="small">{#each Object.entries(wf.skipped) as [why, n]}<li>{n} × {why}</li>{/each}</ul>
        {/if}

        {#if fills.length}
          <h3>Copied trades</h3>
          <div class="scroll">
            <table class="small mono-nums">
              <thead><tr><th>When</th><th>Side</th><th>Token</th><th>USD</th><th>Realized</th></tr></thead>
              <tbody>
                {#each fills.slice((fillsPage - 1) * 10, fillsPage * 10) as f}
                  <tr><td>{new Date(f.ts).toLocaleString()}</td><td>{f.side}</td><td>{short(f.mint)}</td><td>{money(f.usd, 2)}</td>
                    <td class:gain={(f.realized ?? 0) > 0} class:loss={(f.realized ?? 0) < 0}>{f.realized == null ? '' : money(f.realized, 2)}</td></tr>
                {/each}
              </tbody>
            </table>
          </div>
          <Pager page={fillsPage} total={fills.length} per_page={10} noun="trades (latest 200)" onpage={(p) => (fillsPage = p)} />
        {/if}
      {/if}

      {#if backtest.picked}
        <details class="small">
          <summary>Your hand-picked wallets over the same days (hindsight: optimistic)</summary>
          <p>Copying: {pct(backtest.picked.return_pct)} · holding SOL: {pct(backtest.picked.benchmark_return_pct)} · worst drop {pct(-backtest.picked.max_drawdown_pct)}</p>
          <p class="muted">These wallets were chosen with today's rankings, so this view already knows who did well. Trust the walk-forward result above more.</p>
        </details>
      {/if}
      <h3>Read before trusting this</h3>
      <ul class="small muted">{#each backtest.notes as n}<li>{n}</li>{/each}</ul>
      <LineText><ButtonPositional on_close={() => (tab = 'paper')}>next: try it with paper money →</ButtonPositional></LineText>
    {/if}
  </section>
{/if}

<!-- ============================================================ 3 PAPER -->
{#if tab === 'paper'}
  <section class="panel" aria-labelledby="paper-h">
    <LineText><h2 id="paper-h">Paper trading</h2></LineText>
    <p class="small muted lead">The agent copies your leaders' real trades as they happen, using simulated money at live Jupiter prices. Each decision is written to the ledger and signed by the agent's key.</p>
    <div class="nav">
      {#if running}
        <Act run={stop}>stop paper trading</Act>
      {:else}
        <Act run={start}>{paper?.started_at ? 'resume paper trading' : 'start paper trading'}</Act>
        {#if paper?.started_at}<Act run={reset}>clear results and start over</Act>{/if}
      {/if}
    </div>
    {#if paper?.started_at}
      <div class="stats">
        <div><span class="muted small">Balance</span><b>{money(paper.equity_usd, 2)}</b></div>
        <div><span class="muted small">Copying</span><b class:gain={(paper.return_pct ?? 0) > 0} class:loss={(paper.return_pct ?? 0) < 0}>{pct(paper.return_pct, 2)}</b></div>
        <div><span class="muted small">Holding SOL</span><b>{pct(paper.benchmark_return_pct, 2)}</b></div>
        <div><span class="muted small">Realized</span><b>{money(paper.realized_usd, 2)}</b></div>
      </div>
      <p class="small muted">
        Since {new Date(paper.started_at).toLocaleString()} · {paper.counts.buy ?? 0} buys · {paper.counts.sell ?? 0} sells · {paper.counts.skip ?? 0} skipped · {money(paper.fees_usd, 2)} fees
        · {running ? 'running' : 'stopped'}
      </p>
      <EquityChart points={paper.curve.map((p) => ({ x: p.ts, a: p.equity, b: p.benchmark }))} label="Paper balance vs holding SOL" a="Copying" />
      <h3>Budgets per wallet</h3>
      <table class="small mono-nums">
        <thead><tr><th>Wallet</th><th>Share</th><th>Budget</th><th>Cash now</th></tr></thead>
        <tbody>{#each paper.lanes as l}<tr><td><a class="text-link" href="/wallets/{l.leader}">{short(l.leader)}</a></td><td>{ratio(l.weight)}</td><td>{money(l.budget_usd)}</td><td>{money(l.cash_usd, 2)}</td></tr>{/each}</tbody>
      </table>
      <h3>Open positions</h3>
      {#if paper.positions.length === 0}<p class="small muted">None right now.</p>{:else}
        <table class="small mono-nums">
          <thead><tr><th>Token</th><th>Copied from</th><th>Cost</th><th>Value now</th></tr></thead>
          <tbody>{#each paper.positions as p}<tr><td>{short(p.mint)}</td><td>{short(p.leader)}</td><td>{money(p.cost_usd, 2)}</td>
            <td class:gain={(p.value_usd ?? 0) > p.cost_usd} class:loss={(p.value_usd ?? 0) < p.cost_usd}>{p.value_usd == null ? 'no price' : money(p.value_usd, 2)}</td></tr>{/each}</tbody>
        </table>
      {/if}
    {:else}
      <p class="small muted">Not started. Starting uses the rules from Set up{pickMode === 'auto' ? `, and picks today's top ${cfg.max_leaders} wallets` : ''}.</p>
    {/if}
  </section>
{/if}

<!-- ============================================================ 4 LEDGER -->
{#if tab === 'ledger'}
  <section class="panel" aria-labelledby="ledger-h">
    <LineText><h2 id="ledger-h">Ledger</h2></LineText>
    <p class="small muted lead">
      Every decision, including skipped signals, in order. Each entry's hash covers the one before it, and the agent's key signs each hash.
      Editing, removing or reordering any entry breaks the check below. The export lets anyone verify it without trusting this server; see the <a class="text-link" href="/docs/strategies#proof">proof guide</a>.
    </p>
    <div class="nav"><Act run={verify}>verify the ledger</Act><Act run={exportLedger}>download for independent checking</Act></div>
    {#if verifyResult}<p class="notice" class:ok={verifyResult.ok} class:error={!verifyResult.ok} role="status">{verifyResult.ok ? '✓ ' : '✗ '}{verifyResult.message}</p>{/if}
    {#if ledger}
      {#if ledger.items.length === 0}<p class="small muted">Empty: start paper trading to begin the record.</p>{:else}
        <div class="scroll">
          <table class="small mono-nums">
            <thead><tr><th>#</th><th>When</th><th>What</th><th>Token</th><th>USD</th><th>Price</th><th>Note</th><th>Hash</th></tr></thead>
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
  .mode { display: flex; flex-wrap: wrap; gap: .4em 1.6em; margin: .4em 0; }
  .mode label { display: flex; align-items: center; gap: .5em; min-height: 44px; }
  .mode input, .check input { width: 1.2em; min-height: 1.2em; height: 1.2em; }
  fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
  .stepper { list-style: none; display: flex; flex-wrap: wrap; gap: .3em; padding: 0; margin: .6em 0; }
  .stepper button { font: inherit; line-height: 1.5; min-height: 44px; padding: 0 .8em; border: 1px solid var(--tertiary); color: var(--tertiary); }
  .stepper .on button { border-color: var(--primary); color: var(--primary); }
  .stepper .done button { color: var(--primary); }
  .block { border-top: 1px solid color-mix(in srgb, var(--tertiary) 40%, transparent); padding-top: .4em; margin-top: .6em; }
  .block h3, section h3 { font-size: .6em; font-weight: 500; margin: .8em 0 .2em; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr)); gap: 0 1.5rem; }
  .grid .field { max-width: none; }
  .field .hint { font-style: normal; color: var(--tertiary); line-height: 1.5; }
  .check > span { display: flex; align-items: center; gap: .5em; min-height: 44px; }
  .wide { max-width: none; }
  textarea { font: 13px/1.5 var(--font-mono); width: 100%; padding: .6em; color: var(--primary); background: var(--background); border: 1px solid var(--tertiary); }
  .presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr)); gap: .6em; margin: .6em 0; }
  .preset { display: flex; flex-direction: column; gap: .3em; text-align: left; font: inherit; font-size: .6em; line-height: 1.5; padding: .8em; border: 1px solid var(--tertiary); transition: transform .15s var(--ease), border-color .15s; }
  .preset:hover { border-color: var(--primary); transform: translateY(-2px); }
  .preset .small { font-size: .85em; }
  .weights { display: grid; gap: .3em; max-width: 30em; }
  .weights label { display: grid; grid-template-columns: 9em 1fr; align-items: center; gap: 1em; }
  .share td { padding: .15em 1.2em .15em 0; }
  .example { margin: .8em 0; padding: .6em .8em; border-left: 2px solid var(--gain); }
  .example td { padding: .1em .8em .1em 0; }
  .nav { display: flex; flex-wrap: wrap; gap: calc(var(--min-box) / 2); margin: .8em 0; align-items: center; }
  .row { display: flex; flex-wrap: wrap; align-items: end; gap: 0 1em; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(9em, 1fr)); gap: .6em; margin: .8em 0; }
  .stats > div { display: flex; flex-direction: column; border-top: 1px solid var(--tertiary); padding-top: .2em; }
  .stats b { font-weight: 500; font-variant-numeric: tabular-nums; }
  .lead { max-width: 62em; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding: .3em .8em .3em 0; border-bottom: 1px solid var(--tertiary); }
  td { padding: .3em .8em .3em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
  td.note { white-space: normal; min-width: 16em; }
  details { margin: .6em 0; }
  summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
</style>
