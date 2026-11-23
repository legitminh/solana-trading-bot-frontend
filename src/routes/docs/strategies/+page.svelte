<script lang="ts">
  import { Document, LineText } from '@legitminh/keyflow';
  import Go from '../../../lib/components/Go.svelte';

  const examples: [string, string, string][] = [
    ['Only copy wallets that win most trades', 'Skips buys from leaders who win under 55% of their trades.',
      'fn on_signal(signal, book, plan) {\n    if signal.side == "buy" && signal.leader_win_rate < 0.55 { return false; }\n}'],
    ['Copy bigger when the leader is confident', 'Scales each buy by the leader\'s trade size against their usual size, between 0.5x and 2x.',
      'fn on_signal(signal, book, plan) {\n    if plan.action != "buy" || signal.leader_median_usd <= 0.0 { return (); }\n    let x = signal.leader_usd / signal.leader_median_usd;\n    if x < 0.5 { x = 0.5; }\n    if x > 2.0 { x = 2.0; }\n    plan.usd * x\n}'],
    ['Exit fully on any sell', 'Sells the whole position as soon as the leader starts selling.',
      'fn on_signal(signal, book, plan) {\n    if signal.side == "sell" { 1.0 }\n}'],
    ['Keep a cash buffer', 'Stops buying when less than 20% of a leader\'s budget is left, and says why in the ledger.',
      'fn on_signal(signal, book, plan) {\n    if signal.side == "buy" && book.lane_cash_usd < book.lane_budget_usd * 0.2 {\n        return #{ action: "skip", reason: "keeping 20% in cash" };\n    }\n}']
  ];
</script>

<svelte:head><title>Strategy guide · Tallyhand</title></svelte:head>

<Document>
  <main class="page doc">
    <LineText><Go href="/agents">← your agents</Go></LineText>
    <LineText><h1>Copy trading guide</h1></LineText>

    <nav class="toc small" aria-label="Contents">
      <a class="text-link" href="#start">1. First agent in five steps</a>
      <a class="text-link" href="#settings">2. Every setting explained</a>
      <a class="text-link" href="#code">3. Custom strategies in code</a>
      <a class="text-link" href="#rust">4. Rust strategies (operators)</a>
      <a class="text-link" href="#proof">5. How the proof works</a>
    </nav>

    <section id="start" class="panel">
      <h2>1. First agent in five steps</h2>
      <ol>
        <li>On <a class="text-link" href="/wallets">Wallet rankings</a>, track a few wallets whose trading you want to evaluate. Tallyhand reads up to 15 months of their swaps.</li>
        <li>Create an agent and choose <b>Copy strong wallets</b>.</li>
        <li>In <b>Set up</b>, pick the <b>Balanced</b> preset and walk through the four steps. Each setting shows what it means in dollars.</li>
        <li>In <b>Prove it</b>, run the test. If it does not beat holding SOL, change the rules and test again.</li>
        <li>In <b>Paper trade</b>, start with simulated money. Come back after a few weeks and compare against SOL.</li>
      </ol>
    </section>

    <section id="settings" class="panel">
      <h2>2. Every setting explained</h2>
      <dl>
        <dt>Judge wallets over 3 months, 6 months or 1 year</dt><dd>The period used to measure each wallet. Short periods reward recent streaks; longer ones reward consistency.</dd>
        <dt>Require full history</dt><dd>With this on, a wallet younger than the period is left out. With it off, a 4-month-old wallet would be ranked on "6 months" of data that is really 4.</dd>
        <dt>Rank by</dt><dd><b>PnL</b>: dollars made, which favours large wallets. <b>Return on capital</b>: PnL divided by the most money the wallet had in play. <b>Win rate</b>: share of sells at a profit. <b>Profit factor</b>: total won divided by total lost; above 1.5 is strong.</dd>
        <dt>At least this many trades</dt><dd>Very few trades say little. 20 or more is a reasonable floor; 50 or more for a 1-year period.</dd>
        <dt>Number of wallets and split</dt><dd>Each copied wallet gets its own budget (a "lane"). Equal split, by rank (the best gets the most), or your own weights. A wallet can never spend another wallet's budget.</dd>
        <dt>Copy a buy only if it is at least</dt><dd>The leader's trade must be at least this many dollars to be copied. This filters out test buys and dust. Sells are always followed.</dd>
        <dt>Size each copy</dt><dd>A fixed amount; a percentage of the leader's trade (2% of $5,000 = $100); or a percentage of that wallet's budget. "Never spend more than" and "most of a budget in one token" cap every trade.</dd>
        <dt>When the leader sells</dt><dd><b>Same share</b>: if they sell half, you sell half. <b>Everything</b>: you exit on their first sell, which is safer when you copy late.</dd>
        <dt>Reinvest profits</dt><dd>Off: each budget stays the same size and profits are set aside. On: profits grow the budget, which magnifies both gains and losses.</dd>
        <dt>Slippage and fees</dt><dd>You buy after the leader, usually at a slightly worse price. These costs are applied in tests and paper trading. Raising them makes results more realistic.</dd>
      </dl>
    </section>

    <section id="code" class="panel">
      <h2>3. Custom strategies in code</h2>
      <p>In <b>Set up</b>, switch to <b>Advanced</b> and choose <b>script</b>. Scripts are written in <a class="text-link" href="https://rhai.rs/book/" target="_blank" rel="noopener">Rhai</a>, a small language that looks like Rust. Define one function, which runs on every signal:</p>
      <pre><code>fn on_signal(signal, book, plan) {'{'}
    // return () to keep the plan
{'}'}</code></pre>
      <p>The rules decide first; that decision arrives as <code>plan</code>. The script can keep it, change the size, or skip. Your caps still apply afterwards, so a script can never trade bigger than your limits. A script that errors or runs too long skips that signal instead of trading.</p>
      <h3>What the script can read</h3>
      <div class="cols">
        <dl class="small">
          <dt><code>signal.side</code></dt><dd>"buy" or "sell"</dd>
          <dt><code>signal.leader_usd</code></dt><dd>leader's trade size in USD</dd>
          <dt><code>signal.leader_median_usd</code></dt><dd>leader's typical trade size</dd>
          <dt><code>signal.leader_sell_fraction</code></dt><dd>share of their position this sell closes</dd>
          <dt><code>signal.leader_win_rate</code>, <code>leader_pnl_usd</code></dt><dd>the leader's record over your period</dd>
          <dt><code>signal.leader_weight</code></dt><dd>leader's share of your balance</dd>
          <dt><code>signal.mint</code>, <code>leader</code>, <code>leader_price</code>, <code>hour_utc</code></dt><dd>token, wallet, fill price, hour</dd>
        </dl>
        <dl class="small">
          <dt><code>book.equity_usd</code>, <code>cash_usd</code></dt><dd>your total value and cash</dd>
          <dt><code>book.lane_cash_usd</code>, <code>lane_budget_usd</code></dt><dd>this leader's cash and budget</dd>
          <dt><code>book.position_usd</code></dt><dd>what you paid for this token from this leader</dd>
          <dt><code>book.open_positions</code></dt><dd>number of open positions</dd>
          <dt><code>plan.action</code>, <code>plan.usd</code>, <code>plan.fraction</code></dt><dd>what the rules decided</dd>
        </dl>
      </div>
      <h3>What the script can return</h3>
      <ul class="small">
        <li><code>()</code> or nothing: keep the plan</li>
        <li><code>false</code>: skip this signal</li>
        <li>a number: buy that many dollars, or sell that fraction (0 to 1)</li>
        <li><code>#{'{'} action: "skip", reason: "..." {'}'}</code>: skip, with the reason written to the ledger</li>
      </ul>
      <h3>Examples</h3>
      {#each examples as [title, about, src]}
        <h4>{title}</h4>
        <p class="small muted">{about}</p>
        <pre><code>{src}</code></pre>
      {/each}
      <p>Use <b>check script on sample signals</b> to see what your script decides before saving, then run <b>Prove it</b> to test it on past data.</p>
    </section>

    <section id="rust" class="panel">
      <h2>4. Rust strategies (operators)</h2>
      <p>Whoever runs the server can add strategies in Rust for logic a script can't hold, such as state across signals or outside data. Implement <code>Strategy</code> in <code>server/src/strategy.rs</code>, register it in <code>builtin()</code>, and it appears in the strategy list. The backend repository's <code>docs/STRATEGIES.md</code> has the full guide, and <code>ConvictionSizing</code> is a working example.</p>
    </section>

    <section id="proof" class="panel">
      <h2>5. How the proof works</h2>
      <p><b>Numbers are computed, not quoted.</b> Every PnL comes from the wallet's own on-chain swaps, valued conservatively: tokens that were never bought earn nothing when sold, and tokens with no price are worth zero.</p>
      <p><b>The test can't see the future.</b> It ranks wallets as of the start date with only the data available then, copies them forward, and compares with holding SOL, even when copying loses.</p>
      <p><b>Paper results can't be edited.</b> Every decision, including skipped signals, is chained to the previous one by a hash and signed by the agent's key. Download the ledger and run <code>node scripts/verify-ledger.mjs ledger.json</code> from the backend repository. It needs no server and shows whether any entry was changed, removed or reordered.</p>
      <p class="muted">None of this guarantees future profit. Paper fills are simulated, and live trades fill later and at different prices. Start small.</p>
    </section>
  </main>
</Document>

<style>
  .doc { max-width: calc(var(--min-box) * 24); }
  .doc :is(p, li, dd, dt) { font-size: .5em; line-height: 1.7; }
  .doc :is(.small dt, .small dd, .small li) { font-size: 1em; }
  h2 { font-size: .8em; margin: .4em 0; }
  h3 { font-size: .55em; font-weight: 500; margin: 1em 0 .3em; }
  h4 { font-size: .5em; font-weight: 500; margin: .8em 0 0; }
  .toc { display: flex; flex-direction: column; gap: .2em; margin: .6em 0; }
  .toc a { min-height: 32px; display: inline-flex; align-items: center; }
  dt { color: var(--primary); font-weight: 500; margin-top: .6em; }
  dd { margin: 0 0 .2em; color: var(--tertiary); }
  pre { font: 13px/1.55 var(--font-mono); padding: .8em 1em; border: 1px solid var(--tertiary); overflow-x: auto; margin: .4em 0 .8em; }
  code { font-family: var(--font-mono); }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(18em, 1fr)); gap: 0 2em; }
</style>
