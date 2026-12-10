<script lang="ts">
  import { onMount } from 'svelte';
  import { Document, LineText, LineTextBox, NumberBox } from '@legitminh/keyflow';
  import TopBar from '../../lib/components/TopBar.svelte';
  import Go from '../../lib/components/Go.svelte';
  import Act from '../../lib/components/Act.svelte';
  import Choice from '../../lib/components/Choice.svelte';
  import Toggle from '../../lib/components/Toggle.svelte';
  import Leaderboard from '../../lib/components/Leaderboard.svelte';
  import { api, session, type RankBy } from '../../lib/api';

  // Starts on the public leaderboard's rule; every filter can be changed.
  let win = $state<90 | 180 | 365>(365);
  let full = $state(true);
  let rank = $state<RankBy>('volume');
  let minTrades = $state(0);
  let minWinPct = $state(0);
  let minRoiPct = $state(20);
  let minVolume = $state(10_000);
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
      notice = 'added. reading up to 15 months of its swaps; it appears in the ranking when that finishes.';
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
  <TopBar />
  <main class="page">
    <LineText><h1>wallet rankings</h1></LineText>
    <p class="small muted lead">
      every number here is computed by tallyhand from the wallet's own swaps on solana, not taken from another site.
      pnl counts realized profit plus open positions at today's price; tokens with no price count as worth nothing.
      the filters start on the public leaderboard's rule.
    </p>

    <section class="panel" aria-labelledby="rules-h">
      <LineText><h2 id="rules-h">what counts as strong</h2></LineText>
      <div class="filters">
        <div class="f">
          <Choice label="period" value={win} onchange={(v) => (win = v)} options={[{ value: 90, label: '3 months' }, { value: 180, label: '6 months' }, { value: 365, label: '1 year' }]} />
          <p class="hint">longer periods favour steady traders over lucky streaks.</p>
        </div>
        <div class="f">
          <Choice label="rank by" value={rank} onchange={(v) => (rank = v)} options={[
            { value: 'volume', label: 'volume traded' }, { value: 'pnl', label: 'pnl in dollars' }, { value: 'roi', label: 'return on capital used' },
            { value: 'win_rate', label: 'win rate' }, { value: 'profit_factor', label: 'profit factor', hint: 'wins ÷ losses' }
          ]} />
          <p class="hint">return and profit factor compare small and large wallets fairly.</p>
        </div>
        <div class="f">
          <Toggle label="require full history" value={full} onchange={(v) => (full = v)} />
          <p class="hint">on: a wallet younger than the period is left out instead of judged on fewer months.</p>
        </div>
        <div class="f">
          <span class="name">return at least</span>
          <NumberBox bind:value={minRoiPct} min={0} max={1000} step={1} digits={0} label="minimum return in percent" width="6ch" format={(v) => `${v}%`} autoSelectAllContent />
          <p class="hint">profit over the most money the wallet had in play.</p>
        </div>
        <div class="f">
          <span class="name">volume at least</span>
          <NumberBox bind:value={minVolume} min={0} step={1} digits={0} label="minimum volume in usd" width="10ch" format={(v) => `$${v.toLocaleString('en-US')}`} autoSelectAllContent />
        </div>
        <div class="f">
          <span class="name">at least</span>
          <NumberBox bind:value={minTrades} min={0} step={1} label="minimum trades" width="6ch" autoSelectAllContent />
          <span class="name">trades</span>
          <p class="hint">fewer than about 20 trades is mostly luck.</p>
        </div>
        <div class="f">
          <span class="name">win rate at least</span>
          <NumberBox bind:value={minWinPct} min={0} max={100} step={1} digits={0} label="minimum win rate in percent" width="6ch" format={(v) => `${v}%`} autoSelectAllContent />
        </div>
        <div class="f">
          <LineTextBox bind:value={search} label="search label or address" placeholder="search label or address" />
        </div>
      </div>
    </section>

    <section class="panel" aria-labelledby="board-h">
      <LineText><h2 id="board-h">ranking</h2></LineText>
      {#key reload}
        <Leaderboard window={win} {full} {rank} {minTrades} minWinRate={minWinPct / 100} minRoi={minRoiPct > 0 ? minRoiPct / 100 : undefined}
          minVolume={minVolume > 0 ? minVolume : undefined} {search} perPage={20} />
      {/key}
    </section>

    <section class="panel" aria-labelledby="add-h">
      <LineText><h2 id="add-h">track a wallet</h2></LineText>
      <p class="small muted">paste any solana wallet you want ranked. everyone using this server sees tracked wallets.</p>
      {#if signedIn}
        <div class="add">
          <LineTextBox bind:value={address} label="wallet address" placeholder="wallet address" spellcheck={false} />
          <LineTextBox bind:value={label} label="label (optional)" placeholder="label (optional)" />
        </div>
        <LineText><Act run={add} disabled={!address.trim()}>track wallet</Act></LineText>
        {#if error}<p class="notice error" role="alert">{error}</p>{/if}
        {#if notice}<p class="notice ok" role="status">{notice}</p>{/if}
      {:else}
        <LineText><Go href="/login">sign in to add wallets</Go></LineText>
      {/if}
    </section>
  </main>
</Document>

<style>
  .lead { max-width: 60em; margin: .3em 0 0; }
  .filters { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr)); gap: .2em 1.5rem; }
  .f { margin: .2em 0; }
  .name { font-size: .55em; color: var(--tertiary); }
  .hint { font-size: .5em; line-height: 1.6; color: var(--tertiary); margin: 0; }
  .add { display: grid; gap: .2em; max-width: 60em; }
</style>
