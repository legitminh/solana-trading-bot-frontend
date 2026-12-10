<!--
  Moving a copy agent between networks: paper → test network → mainnet, and back.
  On a chain the owner signs one Phantom transaction that creates the vault (if
  needed), funds it and turns it on; then the server moves the agent, restarting
  its book from the vault's USDC. Rules, backtests and the ledger carry over.
-->
<script lang="ts">
  import { address, lamports as toLamports } from '@solana/kit';
  import { Button, LineText, NumberBox } from '@legitminh/keyflow';
  import Act from './Act.svelte';
  import Ext from './Ext.svelte';
  import Go from './Go.svelte';
  import Toggle from './Toggle.svelte';
  import { api, type Agent, type Network, type NetworkInfo } from '../api';
  import { programFor, rpcFor, sendOn, vaultExists } from '../chain';
  import { connect, walletState } from '../wallet.svelte';
  import { buyTestUsdcIx, configureIx, createVaultIx, depositIx, depositUsdcIx, solToLamports, transferIx, GAS_DEPOSIT_SOL, GAS_START_LAMPORTS } from '../vault';

  let { agent, networks, running, onchange }: { agent: Agent; networks: NetworkInfo[]; running: boolean; onchange?: () => void } = $props();

  // Copy agents trade on signals, so the vault only spaces buys by the minimum.
  const INTERVAL = 10n;
  const CAP = 1_000_000n;

  // The ladder: paper, then test networks, then mainnet. Devnet and mainnet are always
  // shown so the path is clear; ones the server has not turned on say so. Localnet is a
  // developer network, shown only when it runs.
  const order: Network[] = ['paper', 'localnet', 'devnet', 'mainnet'];
  const enabled = (n: Network) => networks.some((x) => x.network === n);
  const ladder = $derived(order.filter((n) => enabled(n)));
  const shown = $derived(order.filter((n) => n !== 'localnet' || enabled(n)));
  const why = (n: Network) => (n === 'mainnet' ? 'not open yet on this server' : 'not set up on this server yet');
  const name = (n: Network) => (n === 'paper' ? 'paper (simulated)' : n === 'mainnet' ? 'mainnet (real money)' : `${n} (test money)`);

  // svelte-ignore state_referenced_locally
  let target = $state<Network>(ladder[ladder.indexOf(agent.network) + 1] ?? 'paper');
  let fundSol = $state(0.5);
  let fundUsdc = $state(10);
  let confirmReal = $state(false);
  let gasSol = $state(GAS_DEPOSIT_SOL);
  let error = $state('');
  let notice = $state('');

  const net = $derived(networks.find((x) => x.network === target));
  const isChain = $derived(target !== 'paper');
  const up = $derived(ladder.indexOf(target) > ladder.indexOf(agent.network));

  async function act(fn: () => Promise<unknown>, ok: string) {
    error = '';
    notice = '';
    try {
      await fn();
      notice = ok;
      onchange?.();
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      error = /reject|denied|cancel/i.test(msg) ? 'you declined the request in Phantom.' : msg;
    }
  }

  const airdrop = () => act(async () => {
    if (!net || !walletState.address) throw new Error('connect Phantom first');
    try {
      await rpcFor(net).requestAirdrop(address(walletState.address), toLamports(1_000_000_000n)).send();
    } catch {
      throw new Error(target === 'devnet' ? 'the devnet faucet refused (it is rate limited). use faucet.solana.com with your wallet address.' : 'airdrop failed.');
    }
  }, 'asked for 1 test SOL. it arrives in a few seconds.');

  const move = () => act(async () => {
    if (!isChain) {
      await api.promote(agent.id, 'paper');
      return;
    }
    const p = net && programFor(net);
    if (!net || !p) throw new Error(`the vault program is not set up on ${target} yet`);
    if (target === 'mainnet' && !confirmReal) throw new Error('confirm that this agent will trade real money');
    const owner = address(walletState.address ?? (await connect()) ?? '');
    const agentKey = address(agent.pubkey);
    const ixs = [];
    if (!(await vaultExists(net, owner, agentKey))) ixs.push(await createVaultIx(p, owner, agentKey, INTERVAL, CAP));
    if (target === 'mainnet') {
      if (fundUsdc > 0) ixs.push(await depositUsdcIx(p, owner, agentKey, BigInt(Math.round(fundUsdc * 1e6))));
    } else if (fundSol > 0) {
      ixs.push(await buyTestUsdcIx(p, owner, agentKey, solToLamports(fundSol)));
    }
    // Gas: SOL in the vault for the agent's fees, and a little to its key to start with.
    if (gasSol > 0) ixs.push(await depositIx(p, owner, agentKey, solToLamports(gasSol)));
    ixs.push(transferIx(owner, agentKey, GAS_START_LAMPORTS));
    ixs.push(await configureIx(p, owner, agentKey, INTERVAL, CAP, true));
    await sendOn(net, ixs);
    await api.promote(agent.id, target, owner, confirmReal);
  }, isChain ? `moved to ${target}. press start to trade from the vault.` : 'moved back to paper. your vault stays as it is until you withdraw.');
</script>

<section class="panel" aria-labelledby="move-h">
  <LineText><h2 id="move-h">where it trades</h2></LineText>
  <p class="small muted lead">prove the rules with simulated money, then with test money on a test network, before trusting them with real money. the rules, backtests and ledger move with the agent.</p>
  <LineText><Go href="/docs/agents">step-by-step guide</Go></LineText>
  <ol class="ladder small" aria-label="networks">
    {#each shown as n}
      <li class:here={n === agent.network} class:off={!enabled(n)}>{name(n)}{n === agent.network ? ' · here' : enabled(n) ? '' : ` · ${why(n)}`}</li>
    {/each}
  </ol>

  {#if error}<p class="notice error" role="alert">{error}</p>{/if}
  {#if notice}<p class="notice ok" role="status">{notice}</p>{/if}

  {#if running}
    <p class="small muted">stop the agent to move it to another network.</p>
  {:else if ladder.length > 1}
    <div class="row" role="group" aria-label="move to">
      {#each ladder.filter((n) => n !== agent.network) as n}
        <Button on_close={() => (target = n)}>{target === n ? '✓ ' : ''}{up && target === n ? 'move up to' : 'move to'} {n}</Button>
      {/each}
    </div>

    {#if isChain && net}
      <ol class="steps small">
        <li>
          {#if target === 'mainnet'}in phantom, turn testnet mode off (settings → developer settings).
          {:else}in phantom, turn on settings → developer settings → testnet mode and pick solana {target}.{/if}
          {#if walletState.address}<span class="muted"> connected: {walletState.address.slice(0, 4)}…{walletState.address.slice(-4)}</span>
          {:else}<Act run={() => connect()}>connect phantom</Act>{/if}
        </li>
        {#if target === 'mainnet'}
          <li>
            put USDC in the vault: <NumberBox bind:value={fundUsdc} min={0} step={1} digits={2} label="usdc to deposit" width="8ch" autoSelectAllContent /> USDC
            from your wallet. start small: the agent spends at most 1 USDC per trade.
          </li>
          <li><Toggle label="i understand this agent will trade real money" value={confirmReal} onchange={(v) => (confirmReal = v)} on="yes" off="no" /></li>
        {:else}
          <li>
            buy test USDC for the vault with <NumberBox bind:value={fundSol} min={0} step={0.1} digits={2} label="sol for test usdc" width="8ch" autoSelectAllContent /> test SOL
            at the network's SOL price (0 to skip).
            {#if walletState.address}<Act run={airdrop}>get 1 test sol</Act>{/if}
            {#if target === 'devnet'}<Ext href="https://faucet.solana.com">devnet faucet</Ext>{/if}
          </li>
        {/if}
        <li>
          gas: <NumberBox bind:value={gasSol} min={0} step={0.01} digits={2} label="sol for gas" width="8ch" autoSelectAllContent /> SOL into the vault, plus 0.003 SOL to start.
          the agent pays its own fees from this: about 0.00001 SOL a trade, plus about 0.002 SOL the first time it buys a new token (that token account's rent).
        </li>
        <li>one approval creates the vault (if needed), funds it and turns it on. the agent can only trade inside it, and you can withdraw or close it any time.</li>
      </ol>
    {/if}
    <LineText><Act run={move} disabled={target === 'mainnet' && !confirmReal}>{isChain ? `set up the vault and move to ${target}` : 'move back to paper'}</Act></LineText>
  {/if}
</section>

<style>
  .ladder { display: flex; flex-wrap: wrap; gap: .3em 1.2em; list-style: none; padding: 0; margin: .4em 0; }
  .ladder li { color: var(--tertiary); }
  .ladder li + li::before { content: '→ '; }
  .ladder li.here { color: var(--primary); font-weight: 600; }
  .ladder li.off { opacity: .6; }
  .row { display: flex; flex-wrap: wrap; gap: .2em calc(var(--min-box) / 2); margin: .4em 0; }
  .steps { padding-left: 1.4em; margin: .4em 0; }
  .steps li { margin: .3em 0; line-height: 1.9; }
</style>
