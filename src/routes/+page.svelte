<!--
  Intro: what tallyhand does, then the public leaderboard under the default
  rule (1 year of history, ≥20% return, >$10k volume, ranked by volume).
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Document, LineText } from '@legitminh/keyflow';
  import TopBar from '../lib/components/TopBar.svelte';
  import Go from '../lib/components/Go.svelte';
  import Leaderboard from '../lib/components/Leaderboard.svelte';
  import LiveFeed from '../lib/components/LiveFeed.svelte';
  import { api, session, type PublicConfig } from '../lib/api';
  import { money } from '../lib/format';

  let rule = $state<PublicConfig['default_rule'] | null>(null);
  let error = $state('');
  let signedIn = $state(false);
  onMount(() => {
    signedIn = !!session.token;
    api.config().then((c) => (rule = c.default_rule), (e) => (error = (e as Error).message));
  });
</script>

<svelte:head>
  <title>Tallyhand · copy-trading agents for Solana</title>
</svelte:head>

<Document>
  <TopBar />
  <main class="page land">
    <section class="hero" data-enter aria-labelledby="hero-h">
      <LineText><h1 id="hero-h">copy-trading agents for solana</h1></LineText>
      <p class="lead">
        tallyhand finds wallets with a proven year of profit and copies their trades into an agent you control.
        test the rules on past trades, run them with paper money, and fund an on-chain vault only when the record convinces you.
      </p>
      {#if rule}
        <p class="fact">every wallet below has <b>at least 1 year of history</b>, returned <b>{Math.round(rule.min_roi * 100)}% or more</b> on the money it put to work, and traded over <b>{money(rule.min_volume)}</b> in that year.</p>
      {/if}
      <LineText>
        <span class="cta">{#if signedIn}<Go href="/portfolio">open your portfolio</Go>{:else}<Go href="/signup">create an account</Go>{/if}</span>
      </LineText>
    </section>

    <section class="panel" aria-labelledby="live-h">
      <LineText><h2 id="live-h">live trades from top wallets</h2></LineText>
      <p class="small muted">the server listens to every wallet that meets the rule below and shows its trades here as they happen, so you can watch how strong traders behave before copying anyone.</p>
      <LiveFeed limit={15} />
    </section>

    <section class="panel" aria-labelledby="board-h">
      <LineText><h2 id="board-h">top wallets by volume</h2></LineText>
      {#if error}<p class="notice error">{error}</p>{/if}
      {#if rule}
        <Leaderboard window={rule.window} full={rule.full} rank={rule.rank} minTrades={rule.min_trades} minWinRate={rule.min_win_rate}
          minRoi={rule.min_roi} minVolume={rule.min_volume} perPage={10} />
      {:else if !error}
        <p class="small muted">loading the ranking…</p>
      {/if}
      <p class="small muted">
        tallyhand computes every number from each wallet's own swaps on solana. tokens that were never bought earn nothing when sold, and tokens with no price count as worth nothing.
        <span class="inline"><Go href="/wallets">see all wallets and change the rules</Go></span>
      </p>
    </section>

    <section class="panel" aria-labelledby="how-h">
      <LineText><h2 id="how-h">how an agent works</h2></LineText>
      <ol class="steps">
        <li><b>pick the rules.</b> which wallets count as strong, how many to copy, how much of your balance each gets, and which trades are big enough to follow.</li>
        <li><b>test them on the past.</b> the test ranks wallets with only what was known on a past date, copies them up to today, and compares the result with simply holding sol.</li>
        <li><b>paper trade.</b> the agent copies live trades with simulated money at real prices. every decision is signed and chained, so nobody can edit the record afterwards.</li>
        <li><b>fund a vault.</b> when you are ready, fund an on-chain vault from phantom. the agent can only trade inside it, and you can withdraw at any time.</li>
      </ol>
      <LineText><span class="inline"><Go href="/docs/strategies">read the full guide</Go></span></LineText>
    </section>

    <footer class="foot small muted">
      <span>tallyhand · {new Date().getFullYear()}</span>
      <span>trading carries risk. past results do not promise future ones.</span>
    </footer>
  </main>
</Document>

<style>
  .land { margin: 0 auto; }
  .hero { padding: calc(var(--min-box) / 2) 0 var(--min-box); }
  h1 { font-size: 1.2em; line-height: 1.2; font-weight: 500; max-width: 22ch; }
  h2 { font-weight: 500; }
  .lead { font-size: .55em; line-height: 1.7; max-width: 48em; color: var(--tertiary); margin: .6em 0; }
  .fact { font-size: .55em; line-height: 1.7; max-width: 48em; margin: 0 0 .8em; padding-left: .8em; border-left: 2px solid var(--gain); }
  .fact b { font-weight: 500; }
  .cta { display: inline-flex; outline: 1px solid var(--primary); }
  .steps { font-size: .5em; line-height: 1.7; max-width: 52em; padding-left: 1.4em; margin: .4em 0 .8em; }
  .steps li { margin: .5em 0; }
  .steps b { font-weight: 500; }
  .inline { font-size: 1.6em; display: inline-block; }
  .foot { display: flex; justify-content: space-between; flex-wrap: wrap; gap: .4em 2em; border-top: 1px solid var(--tertiary); margin-top: var(--min-box); padding-top: .6em; }
  [data-enter] { animation: enter .6s var(--ease) both; }
  @keyframes enter { from { opacity: 0; transform: translateY(10px); } }
</style>
