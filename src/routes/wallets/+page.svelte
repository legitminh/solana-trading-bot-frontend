<script lang="ts">
  import { onMount } from 'svelte';
  import { Document, LineText } from '@legitminh/keyflow';
  import Go from '../../lib/components/Go.svelte';
  import Act from '../../lib/components/Act.svelte';
  import Leaderboard from '../../lib/components/Leaderboard.svelte';
  import { api, session, type RankBy } from '../../lib/api';

  let win = $state(180);
  let full = $state(true);
  let rank = $state<RankBy>('pnl');
  let minTrades = $state(10);
  let minWinRate = $state(0);
  let search = $state('');
  let address = $state('');
  let label = $state('');
  let error = $state('');
  let notice = $state('');
  let signedIn = $state(false);
  let reload = $state(0);
  onMount(() => (signedIn = !!session.token));

  async function add() {
    error = '';
    notice = '';
    try {
      await api.addWallet(address.trim(), label.trim() || undefined);
      notice = 'Added. Reading up to 15 months of its swaps; it appears in the ranking when that finishes.';
      address = '';
      label = '';
      reload++;
    } catch (e) {
      error = (e as Error).message;
    }
  }
</script>

<svelte:head><title>Wallet rankings · Tallyhand</title></svelte:head>

<Document>
  <main class="page">
    <LineText><span class="top"><Go href="/">tallyhand</Go><Go href="/agents">your agents</Go></span></LineText>
    <LineText><h1>Wallet rankings</h1></LineText>
    <p class="small muted lead">
      Every number here is computed by Tallyhand from the wallet's own swaps on Solana, not taken from another site.
      PnL counts realized profit plus open positions at today's price; tokens with no price count as worth nothing.
    </p>

    <section class="panel" aria-labelledby="rules-h">
      <LineText><h2 id="rules-h">What counts as strong</h2></LineText>
      <div class="filters small">
        <label class="f"><span>Period</span>
          <select bind:value={win}><option value={90}>3 months</option><option value={180}>6 months</option><option value={365}>1 year</option></select>
          <em class="muted">Longer periods favour steady traders over lucky streaks.</em>
        </label>
        <label class="f"><span>Rank by</span>
          <select bind:value={rank}>
            <option value="pnl">PnL in dollars</option><option value="roi">Return on capital used</option>
            <option value="win_rate">Win rate</option><option value="profit_factor">Profit factor (wins ÷ losses)</option>
          </select>
          <em class="muted">PnL favours big wallets; return and profit factor compare small and large fairly.</em>
        </label>
        <label class="f check"><input type="checkbox" bind:checked={full} /><span>Require full history</span>
          <em class="muted">On: a wallet younger than the period is left out instead of judged on fewer months.</em>
        </label>
        <label class="f"><span>At least this many trades</span><input type="number" min="0" step="1" bind:value={minTrades} />
          <em class="muted">Fewer than about 20 trades is mostly luck.</em>
        </label>
        <label class="f"><span>Minimum win rate (%)</span><input type="number" min="0" max="100" step="5" value={Math.round(minWinRate * 100)}
          oninput={(e) => (minWinRate = Math.min(1, Math.max(0, Number((e.currentTarget as HTMLInputElement).value) / 100)))} />
          <em class="muted">0 keeps everyone; 50 keeps wallets that win at least half their trades.</em>
        </label>
        <label class="f"><span>Search</span><input type="search" placeholder="label or address" bind:value={search} /></label>
      </div>
    </section>

    <section class="panel" aria-labelledby="board-h">
      <LineText><h2 id="board-h">Ranking</h2></LineText>
      {#key reload}
        <Leaderboard window={win} {full} {rank} {minTrades} {minWinRate} {search} perPage={20} />
      {/key}
    </section>

    <section class="panel" aria-labelledby="add-h">
      <LineText><h2 id="add-h">Track a wallet</h2></LineText>
      <p class="small muted">Paste any Solana wallet you want ranked. Everyone using this server sees tracked wallets.</p>
      {#if signedIn}
        <div class="add">
          <label class="field"><span>Wallet address</span><input bind:value={address} autocomplete="off" spellcheck="false" /></label>
          <label class="field"><span>Label (optional)</span><input bind:value={label} maxlength="40" /></label>
        </div>
        <LineText><Act run={add} disabled={!address.trim()}>track wallet</Act></LineText>
        {#if error}<p class="notice error" role="alert">{error}</p>{/if}
        {#if notice}<p class="notice ok" role="status">{notice}</p>{/if}
      {:else}
        <LineText><Go href="/login">Sign in to add wallets</Go></LineText>
      {/if}
    </section>
  </main>
</Document>

<style>
  .top { display: flex; justify-content: space-between; gap: 1em; flex-wrap: wrap; }
  .lead { max-width: 60em; margin: .3em 0 0; }
  .filters { display: grid; grid-template-columns: repeat(auto-fill, minmax(17em, 1fr)); gap: .8em 1.6em; }
  .f { display: flex; flex-direction: column; gap: .3em; }
  .f em { font-style: normal; line-height: 1.5; }
  .check { display: grid; grid-template-columns: auto 1fr; align-items: center; column-gap: .6em; }
  .check em { grid-column: 1 / -1; }
  .check input { width: 1.2em; min-height: 1.2em; height: 1.2em; }
  .add { display: grid; grid-template-columns: 2fr 1fr; gap: 0 1em; max-width: 60em; }
  @media (max-width: 700px) { .add { grid-template-columns: 1fr; } }
</style>
