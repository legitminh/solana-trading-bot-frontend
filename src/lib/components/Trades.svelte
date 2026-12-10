<!--
  What an agent can do right now (network, money, vault limits, holdings, and
  plain can/cannot rules), then its trade history, each trade linked to its own
  transaction and, for copies, the leader's. Part of a copy agent's portfolio
  page, and of a timed-buy agent's page.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { address } from '@solana/kit';
  import { LineText } from '@legitminh/keyflow';
  import Act from './Act.svelte';
  import Ext from './Ext.svelte';
  import Pager from './Pager.svelte';
  import { api, type Agent, type Capability, type NetworkInfo, type Paged, type TradeRow } from '../api';
  import { programFor, sendOn } from '../chain';
  import { walletState } from '../wallet.svelte';
  import { configureIx, withdrawTokenIx } from '../vault';
  import { every, explorer, money, short, usdc } from '../format';

  let { agent, networks, onchange, showHoldings = true }: {
    agent: Agent; networks: NetworkInfo[]; onchange?: () => void;
    /** Off where the page already lists the positions (a copy agent's portfolio). */
    showHoldings?: boolean;
  } = $props();

  let capability = $state<Capability | null>(null);
  let trades = $state<Paged<TradeRow> | null>(null);
  let page = $state(1);
  let error = $state('');
  let notice = $state('');

  const net = (n: string) => networks.find((x) => x.network === n);
  const here = $derived(capability ? net(capability.network) : undefined);
  const money_kind = (c: Capability) => (c.network === 'paper' ? 'simulated money' : c.real_money ? 'real money' : 'test money');
  const vault = $derived(capability?.vault ?? null);
  const isOwner = $derived(!!vault && walletState.address === vault.owner);

  async function load() {
    try {
      const r = await api.trades(agent.id, page);
      capability = r.capability;
      trades = r.trades;
    } catch (e) {
      error = (e as Error).message;
    }
  }
  onMount(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  });

  async function act(fn: () => Promise<unknown>, ok: string) {
    error = '';
    notice = '';
    try {
      await fn();
      notice = ok;
      await load();
      onchange?.();
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      error = /reject|denied|cancel/i.test(msg) ? 'you declined the request in Phantom.' : msg;
    }
  }

  function owned() {
    const n = here;
    const p = n && programFor(n);
    if (!n || !p || !vault || !walletState.address) throw new Error('connect the wallet that owns this vault');
    return { n, p, owner: address(walletState.address), agentKey: address(agent.pubkey) };
  }
  const setActive = (active: boolean) => act(async () => {
    const { n, p, owner, agentKey } = owned();
    await sendOn(n, [await configureIx(p, owner, agentKey, BigInt(vault!.interval_secs), BigInt(vault!.max_usdc_per_trade), active)]);
  }, active ? 'vault on: the agent may trade again.' : 'vault off: the agent can no longer trade.');
  const withdrawUsdc = () => act(async () => {
    const { n, p, owner, agentKey } = owned();
    await sendOn(n, [await withdrawTokenIx(p, owner, agentKey, p.usdcMint, BigInt(vault!.usdc), false)]);
  }, 'usdc sent back to your wallet.');
</script>

<section class="panel" aria-labelledby="cap-h">
  <LineText><h2 id="cap-h">what this agent can do</h2></LineText>
  {#if error}<p class="notice error" role="alert">{error}</p>{/if}
  {#if notice}<p class="notice ok" role="status">{notice}</p>{/if}
  {#if !capability}
    <LineText><p class="small muted">loading…</p></LineText>
  {:else}
    {@const c = capability}
    <dl class="rows small mono-nums">
      <dt>network</dt><dd>{c.network} · {money_kind(c)}</dd>
      <dt>agent</dt><dd>{c.status === 'running' ? 'running' : 'stopped'}</dd>
      {#if c.network_paused}<dt>network</dt><dd class="loss">paused by the operator: no agent can trade</dd>{/if}
      {#if vault}
        <dt>vault</dt><dd>{vault.active ? 'on' : 'off'} · {short(vault.address)}{#if here?.rpc_url} <Ext href={explorer('address', vault.address, here.cluster, here.rpc_url)}>explorer</Ext>{/if}</dd>
        <dt>cash</dt><dd>{usdc(vault.usdc)} USDC{c.kind === 'dca' ? ` · ${(vault.spendable_lamports / 1e9).toFixed(4)} SOL to convert` : ''}</dd>
        <dt>per trade</dt><dd>at most {usdc(vault.max_usdc_per_trade)} USDC</dd>
        <dt>between buys</dt><dd>at least {every(vault.interval_secs)}</dd>
        <dt>gas</dt><dd>{(vault.agent_lamports / 1e9).toFixed(4)} SOL with the agent{c.kind === 'copy' ? ` · ${(vault.spendable_lamports / 1e9).toFixed(4)} SOL in the vault for refills` : ''} · {(vault.total_gas_lamports / 1e9).toFixed(4)} SOL used for fees so far</dd>
      {:else if c.network === 'paper'}
        <dt>cash</dt><dd>{money(c.cash_usd, 2)} simulated</dd>
      {:else}
        <dt>vault</dt><dd>none linked on {c.network}</dd>
      {/if}
      {#if c.error}<dt>vault</dt><dd class="loss">could not be read: {c.error}</dd>{/if}
    </dl>

    <div class="rules small">
      <div>
        <b>it can</b>
        <ul>
          {#if c.kind === 'dca'}
            <li>buy USDC with the vault's SOL, up to the per-trade limit, once each interval</li>
          {:else if c.network === 'paper'}
            <li>copy its leaders' buys and sells with simulated money at live prices</li>
          {:else}
            <li>buy a leader's token with the vault's USDC, up to the per-trade limit, once each interval</li>
            <li>sell tokens the vault holds back to USDC whenever a leader sells</li>
          {/if}
        </ul>
      </div>
      <div>
        <b>it cannot</b>
        <ul>
          {#if c.network === 'paper'}
            <li>move any real or test funds</li>
          {:else}
            <li>send funds anywhere but the vault: only you can withdraw, and only to your wallet</li>
            <li>trade while the vault is off{c.network_paused !== null ? ' or the network is paused' : ''}</li>
            <li>go over the per-trade limit, which only you can change</li>
          {/if}
        </ul>
      </div>
    </div>

    {#if showHoldings && c.holdings.length}
      <LineText><h3>holding</h3></LineText>
      <ul class="small mono-nums holdings">
        {#each c.holdings as h}
          <li>{h.amount.toLocaleString('en-US', { maximumFractionDigits: 6 })} · <Ext href="https://solscan.io/token/{h.mint}">{short(h.mint)}</Ext>{#if h.mirror}<span class="muted"> (test mirror {short(h.mirror)})</span>{/if}</li>
        {/each}
      </ul>
    {/if}

    {#if vault}
      {#if isOwner}
        <div class="nav">
          {#if vault.active}<Act run={() => setActive(false)}>turn the vault off</Act>{:else}<Act run={() => setActive(true)}>turn the vault on</Act>{/if}
          {#if vault.usdc > 0}<Act run={withdrawUsdc}>withdraw {usdc(vault.usdc)} USDC</Act>{/if}
        </div>
      {:else}
        <p class="small muted">connect the wallet that owns this vault ({short(vault.owner)}) to turn it off or withdraw.</p>
      {/if}
    {/if}
  {/if}
</section>

<section class="panel" aria-labelledby="trades-h">
  <LineText><h2 id="trades-h">trade history</h2></LineText>
  {#if trades && trades.items.length}
    <div class="scroll">
      <table class="small mono-nums">
        <thead><tr><th>when</th><th>network</th><th>side</th><th>token</th><th>amount</th><th>usd</th><th>price</th><th>transaction</th>{#if agent.kind === 'copy'}<th>leader's</th>{/if}</tr></thead>
        <tbody>
          {#each trades.items as t}
            {@const n = net(t.network)}
            <tr>
              <td>{new Date(t.ts).toLocaleString()}</td>
              <td>{t.network}</td>
              <td>{t.side}</td>
              <td>{#if t.mint}<Ext href="https://solscan.io/token/{t.mint}">{short(t.mint)}</Ext>{:else}USDC{/if}</td>
              <td>{t.tokens == null ? '' : t.tokens.toLocaleString('en-US', { maximumFractionDigits: 6 })}</td>
              <td>{money(t.usd, 2)}</td>
              <td>{t.price == null ? '' : t.price.toPrecision(4)}</td>
              <td>{#if t.tx_signature && n?.rpc_url}<Ext href={explorer('tx', t.tx_signature, n.cluster, n.rpc_url)}>{short(t.tx_signature)}</Ext>{:else if t.network === 'paper'}<span class="muted">paper</span>{/if}</td>
              {#if agent.kind === 'copy'}<td>{#if t.leader_signature}<Ext href="https://solscan.io/tx/{t.leader_signature}">{short(t.leader_signature)}</Ext>{/if}</td>{/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <Pager page={page} total={trades.total} per_page={trades.per_page} noun="trades" onpage={(p) => { page = p; load(); }} />
  {:else if trades}
    <LineText><p class="small muted">no trades yet. every buy and sell shows here, linked to its transaction.</p></LineText>
  {/if}
</section>

<style>
  .rules { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: .4em 1.4em; margin: .4em 0; }
  .rules ul, .holdings { margin: .2em 0 .4em; padding-left: 1.2em; }
  .nav { display: flex; flex-wrap: wrap; gap: .4em calc(var(--min-box) / 2); margin: .4em 0; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; }
  th { text-align: left; font-weight: 400; color: var(--tertiary); padding-right: .8em; }
  td { padding: .3em .8em .3em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 35%, transparent); white-space: nowrap; }
</style>
