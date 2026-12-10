<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { address, lamports as toLamports, type Instruction } from '@solana/kit';
  import { Button, Document, LineText, NumberBox, LineTextBox } from '@legitminh/keyflow';
  import TopBar from '../../../lib/components/TopBar.svelte';
  import Ext from '../../../lib/components/Ext.svelte';
  import Go from '../../../lib/components/Go.svelte';
  import Act from '../../../lib/components/Act.svelte';
  import CopyAgent from '../../../lib/components/CopyAgent.svelte';
  import Trades from '../../../lib/components/Trades.svelte';
  import { api, forNetwork, type Agent, type AgentEvent, type NetworkInfo, type PublicConfig } from '../../../lib/api';
  import { requireUser } from '../../../lib/session';
  import { walletState, connect, disconnect, signTransaction, isMobile, phantomBrowseLink } from '../../../lib/wallet.svelte';
  import { buildTransaction, connectRpc, closeVaultIx, configureIx, createVaultIx, depositIx, sendSigned, solToLamports, transferIx, withdrawIx, GAS_START_LAMPORTS, type Program, type Rpc } from '../../../lib/vault';
  import { sol, usdc, every, short, ago, until, explorer } from '../../../lib/format';

  const id = page.params.id as string;

  let agent = $state<Agent | null>(null);
  let events = $state<AgentEvent[]>([]);
  let config = $state<PublicConfig | null>(null);
  let networks = $state<NetworkInfo[]>([]);
  let rpc: Rpc | null = null;
  let program = $state<Program | null>(null);
  let walletLamports = $state<bigint | null>(null);
  let error = $state('');
  let notice = $state('');
  let lastTx = $state<string | null>(null);
  let renaming = $state(false);
  let newName = $state('');
  let confirmClose = $state(false);

  // Form values (SOL and seconds)
  let fundSol = $state(0.1);
  let intervalSecs = $state(60);
  let depositSol = $state(0.05);
  let withdrawSol = $state(0.01);

  const vault = $derived(agent?.vault ?? null);
  const isOwner = $derived(!!vault && walletState.address === vault.owner);
  const testCluster = $derived(config?.cluster !== 'mainnet-beta');
  const minInterval = $derived(config?.min_interval_secs ?? 10);
  const cap = $derived(config?.max_usdc_per_trade ?? 1_000_000);
  // Server time, not the cluster clock (a local validator's clock can lag wall time).
  const lastTrade = $derived(events.find((e) => e.kind === 'trade'));

  async function refresh() {
    try {
      const [a, e] = await Promise.all([api.agent(id), api.events(id)]);
      agent = a;
      events = e;
      if (a.vault && !renaming) intervalSecs = a.vault.interval_secs;
    } catch (e) {
      error = (e as Error).message;
    }
  }

  async function refreshWallet() {
    if (!rpc || !walletState.address) { walletLamports = null; return; }
    try { walletLamports = (await rpc.getBalance(address(walletState.address)).send()).value; } catch { walletLamports = null; }
  }

  onMount(() => {
    let timer: ReturnType<typeof setInterval>;
    requireUser().then(async (user) => {
      if (!user) return;
      const all = await api.config();
      networks = all.networks;
      await refresh();
      // Phantom, the RPC and the program all follow the network this agent lives on.
      config = agent ? forNetwork(all, agent.network) : all;
      rpc = connectRpc(config.rpc_url);
      if (config.usdc_mint) program = { programId: address(config.program_id), usdcMint: address(config.usdc_mint) };
      intervalSecs = agent?.vault?.interval_secs ?? agent?.interval_secs ?? 60;
      // Reconnect silently if this site was approved before.
      if (walletState.available) connect(true).then(refreshWallet).catch(() => {});
      timer = setInterval(() => { refresh(); refreshWallet(); }, 4000);
    });
    return () => clearInterval(timer);
  });

  async function act(label: string, fn: () => Promise<void>) {
    error = '';
    notice = '';
    try {
      await fn();
      notice = label;
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      error = /reject|denied|cancel/i.test(msg) ? 'you declined the request in Phantom.' : msg;
    }
  }

  async function send(instructions: Instruction[]) {
    if (!rpc || !config || !walletState.address) throw new Error('connect Phantom first');
    const bytes = await buildTransaction(rpc, address(walletState.address), instructions);
    const signed = await signTransaction(bytes, config.cluster);
    lastTx = await sendSigned(rpc, signed);
    await refreshWallet();
  }

  function need() {
    if (!program || !agent) throw new Error('the vault program is not configured on the server yet');
    if (!walletState.address) throw new Error('connect Phantom first');
    return { p: program, owner: address(walletState.address), agentKey: address(agent.pubkey) };
  }

  const connectWallet = () => act('phantom connected.', async () => { await connect(); await refreshWallet(); });

  const airdrop = () => act('added 1 test SOL to your wallet.', async () => {
    if (!rpc || !walletState.address) throw new Error('connect Phantom first');
    try {
      const sig = await rpc.requestAirdrop(address(walletState.address), toLamports(1_000_000_000n)).send();
      for (let i = 0; i < 30; i++) {
        const { value } = await rpc.getSignatureStatuses([sig]).send();
        if (value[0]?.confirmationStatus) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
    } catch {
      throw new Error(config?.cluster === 'devnet' ? 'the devnet faucet refused (it is rate limited). use faucet.solana.com with your wallet address.' : 'airdrop failed.');
    }
    await refreshWallet();
  });

  const createAndFund = () => act('vault created and funded. press run to start the agent.', async () => {
    const { p, owner, agentKey } = need();
    if (fundSol <= 0) throw new Error('write how much SOL to deposit');
    await send([
      await createVaultIx(p, owner, agentKey, BigInt(intervalSecs), BigInt(cap)),
      await depositIx(p, owner, agentKey, solToLamports(fundSol)),
      // The agent pays its own fees, refilling from the vault's SOL; this starts it off.
      transferIx(owner, agentKey, GAS_START_LAMPORTS)
    ]);
    agent = await api.sync(id, owner);
  });

  const setRunning = (active: boolean) => act(active ? `running. the agent wakes every ${every(intervalSecs)}.` : 'paused. the agent can no longer trade.', async () => {
    const { p, owner, agentKey } = need();
    await send([await configureIx(p, owner, agentKey, BigInt(intervalSecs), BigInt(vault?.max_usdc_per_trade ?? cap), active)]);
    agent = await api.sync(id);
  });

  const saveInterval = () => act(`interval set to ${every(intervalSecs)}.`, async () => {
    const { p, owner, agentKey } = need();
    await send([await configureIx(p, owner, agentKey, BigInt(intervalSecs), BigInt(vault?.max_usdc_per_trade ?? cap), vault?.active ?? false)]);
    agent = await api.sync(id);
  });

  const deposit = () => act(`deposited ${depositSol} SOL.`, async () => {
    const { p, owner, agentKey } = need();
    await send([await depositIx(p, owner, agentKey, solToLamports(depositSol))]);
    agent = await api.sync(id);
  });

  const withdraw = () => act(`withdrew ${withdrawSol} SOL to your wallet.`, async () => {
    const { p, owner, agentKey } = need();
    await send([await withdrawIx(p, owner, agentKey, solToLamports(withdrawSol))]);
    agent = await api.sync(id);
  });

  const closeVault = () => act('vault closed. its SOL and USDC are back in your wallet.', async () => {
    if (!confirmClose) { confirmClose = true; throw new Error('press close vault again to confirm.'); }
    const { p, owner, agentKey } = need();
    await send([await closeVaultIx(p, owner, agentKey)]);
    confirmClose = false;
    agent = await api.sync(id);
  });

  const rename = () => act('renamed.', async () => {
    if (!newName.trim()) throw new Error('write a name for the agent');
    agent = await api.renameAgent(id, newName.trim());
    renaming = false;
  });
</script>

<svelte:head><title>{agent?.name ?? 'Agent'} · Tallyhand</title></svelte:head>

<Document>
  <TopBar />
  <main class="page">
    <LineText><Go href="/agents">← agents</Go></LineText>

    {#if !agent}
      <LineText><p class="muted">{error || 'Loading agent…'}</p></LineText>
    {:else}
      <LineText>
        <h1><span class="dot" class:running={agent.status === 'running'} aria-hidden="true"></span>{agent.name}</h1>
      </LineText>
      {#if agent.kind === 'copy'}
        <dl class="rows small mono-nums">
          <dt>type</dt><dd>copies strong wallets · {agent.network === 'paper' ? 'paper trading with simulated money' : agent.network === 'mainnet' ? 'trading from a mainnet vault with real money' : `trading from a ${agent.network} vault with test money`}</dd>
          <dt>agent key</dt><dd>{agent.pubkey}</dd>
        </dl>
      {:else}
      <dl class="rows small mono-nums">
        <dt>status</dt>
        <dd>
          {#if agent.status === 'running'}running, next wake {until(agent.next_run_at)}
          {:else if vault}paused{:else}not funded{/if}
        </dd>
        <dt>agent key</dt><dd>{agent.pubkey}</dd>
        <dt>strategy</dt><dd>buys up to {usdc(cap)} USDC each interval{config?.mock_swap ? ' (test swap at the live SOL price)' : ''}</dd>
      </dl>
      {/if}
      <LineText>
        {#if renaming}
          <span class="actions">
            <LineTextBox bind:value={newName} label="new name" />
            <Act run={rename}>save name</Act>
            <Button on_close={() => (renaming = false)}>cancel</Button>
          </span>
        {:else}
          <Button on_close={() => { newName = agent?.name ?? ''; renaming = true; }}>rename</Button>
        {/if}
      </LineText>

      {#if error}<p class="notice error" role="alert">{error}</p>{/if}
      {#if notice}
        <p class="notice ok" role="status">
          {notice}
          {#if lastTx && config}<Ext href={explorer('tx', lastTx, config.cluster, config.rpc_url)}>see the transaction</Ext>{/if}
        </p>
      {/if}

      {#if agent.kind === 'copy'}
        <CopyAgent {agent} onchange={refresh} />
      {:else}
      <!-- Wallet -->
      <section class="panel" aria-labelledby="wallet-h">
        <LineText><h2 id="wallet-h">phantom wallet</h2></LineText>
        {#if walletState.address}
          <dl class="rows small mono-nums">
            <dt>address</dt><dd>{walletState.address}</dd>
            <dt>balance</dt><dd>{walletLamports === null ? '…' : `${sol(walletLamports)} SOL`}</dd>
            <dt>network</dt><dd>{config?.cluster}</dd>
          </dl>
          <LineText>
            <span class="actions">
              {#if testCluster}<Act run={airdrop}>get 1 test sol</Act>{/if}
              <Act run={() => disconnect()}>disconnect</Act>
            </span>
          </LineText>
          {#if config?.cluster === 'devnet'}
            <p class="notice">in phantom, turn on settings → developer settings → testnet mode and pick solana devnet.</p>
          {:else if config?.cluster === 'localnet'}
            <p class="notice">this server runs a local validator. in phantom, turn on testnet mode and pick solana localnet so balances match.</p>
          {/if}
        {:else if walletState.available}
          <LineText><Act run={connectWallet}>connect phantom</Act></LineText>
        {:else if isMobile()}
          <LineText><p class="small muted">phones sign inside phantom's own browser.</p></LineText>
          <LineText><Button on_close={() => window.location.assign(phantomBrowseLink())}>open this page in phantom</Button></LineText>
        {:else}
          <LineText><p class="small muted">phantom is not installed in this browser.</p></LineText>
          <LineText><Ext href="https://phantom.com/download">get phantom for your browser</Ext></LineText>
        {/if}
      </section>

      <!-- Vault -->
      <section class="panel" aria-labelledby="vault-h">
        <LineText><h2 id="vault-h">vault</h2></LineText>
        {#if !program}
          <p class="notice error">the server has no vault program configured for {config?.cluster}. Check the backend logs.</p>
        {:else if !vault}
          <LineText><p class="small muted">create a vault for this agent and fund it in one phantom approval. the agent can only buy into the vault, and pays its own transaction fees from the vault's SOL (plus 0.003 SOL to start). you can withdraw or close it at any time.</p></LineText>
          <label class="field">
            <span>deposit (sol)</span>
            <NumberBox bind:value={fundSol} min={0.001} step={0.001} digits={3} label="deposit in sol" width="12ch" autoSelectAllContent />
          </label>
          <label class="field">
            <span>wake every (seconds, at least {minInterval})</span>
            <NumberBox bind:value={intervalSecs} min={minInterval} max={86400} step={1} label="interval in seconds" width="12ch" autoSelectAllContent />
          </label>
          <LineText><Act run={createAndFund} disabled={!walletState.address}>create vault and deposit</Act></LineText>
          {#if !walletState.address}<p class="small muted">connect phantom above first.</p>{/if}
        {:else}
          <dl class="rows small mono-nums">
            <dt>sol available</dt><dd>{sol(vault.spendable_lamports)} SOL</dd>
            <dt>usdc bought</dt><dd>{usdc(vault.usdc_balance)} USDC in {vault.trades} {vault.trades === 1 ? 'trade' : 'trades'}</dd>
            <dt>sol spent</dt><dd>{sol(vault.total_lamports_spent)} SOL</dd>
            <dt>wakes every</dt><dd>{every(vault.interval_secs)}</dd>
            <dt>cap per trade</dt><dd>{usdc(vault.max_usdc_per_trade)} USDC</dd>
            <dt>last trade</dt><dd>{lastTrade ? ago(lastTrade.created_at) : vault.last_trade_ts ? 'before this log' : 'none yet'}</dd>
            <dt>owner</dt><dd>{short(vault.owner)}</dd>
            <dt>address</dt><dd>{short(vault.address)}{#if config} <Ext href={explorer('address', vault.address, config.cluster, config.rpc_url)}>explorer</Ext>{/if}</dd>
          </dl>
          {#if !isOwner}
            <p class="notice">connect the wallet that owns this vault ({short(vault.owner)}) to change it.</p>
          {/if}

          <LineText>
            {#if vault.active}
              <Act run={() => setRunning(false)} disabled={!isOwner}>pause agent</Act>
            {:else}
              <Act run={() => setRunning(true)} disabled={!isOwner || vault.spendable_lamports === 0}>run agent</Act>
            {/if}
          </LineText>

          <div class="controls">
            <div>
            <label class="field">
              <span>wake every (seconds)</span>
              <NumberBox bind:value={intervalSecs} min={minInterval} max={86400} step={1} label="interval in seconds" width="12ch" autoSelectAllContent />
            </label>
            <LineText><Act run={saveInterval} disabled={!isOwner || intervalSecs === vault.interval_secs}>save interval</Act></LineText>
            </div>
            <div>

            <label class="field">
              <span>deposit (sol)</span>
              <NumberBox bind:value={depositSol} min={0.001} step={0.001} digits={3} label="deposit in sol" width="12ch" autoSelectAllContent />
            </label>
            <LineText><Act run={deposit} disabled={!isOwner}>deposit sol</Act></LineText>
            </div>
            <div>

            <label class="field">
              <span>withdraw (sol)</span>
              <NumberBox bind:value={withdrawSol} min={0.001} step={0.001} digits={3} label="withdraw in sol" width="12ch" autoSelectAllContent />
            </label>
            <LineText><Act run={withdraw} disabled={!isOwner}>withdraw sol</Act></LineText>
            </div>
          </div>

          <LineText><Act run={closeVault} disabled={!isOwner}>{confirmClose ? 'press again to close' : 'close vault'}</Act></LineText>
          <p class="small muted">closing sends every sol and usdc in the vault back to your wallet.</p>
        {/if}
      </section>

      {#if networks.length}<Trades {agent} {networks} onchange={refresh} />{/if}

      <!-- Activity -->
      <section class="panel" aria-labelledby="log-h">
        <LineText><h2 id="log-h">activity</h2></LineText>
        {#if events.length === 0}
          <LineText><p class="small muted">no activity yet. every trade the agent makes is listed here, signed by its key.</p></LineText>
        {:else}
          <ul class="log mono-nums">
            {#each events as e (e.id)}
              <li>
                <span class="when muted">{ago(e.created_at)}</span>
                <span class="kind-{e.kind}">{e.kind}</span>
                <span>
                  {e.message}
                  {#if e.tx_signature && config}· <Ext href={explorer('tx', e.tx_signature, config.cluster, config.rpc_url)}>tx</Ext>{/if}
                  {#if e.verified}<span class="muted" title="Signed by agent key {agent.pubkey}"> · signed</span>{/if}
                </span>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
      {/if}
    {/if}
  </main>
</Document>

<style>
  @media (max-width: 600px) { .page > :global(.line:first-child) { font-size: .7em; } }
  .actions { display: inline-flex; gap: calc(var(--min-box) / 2); flex-wrap: wrap; align-items: center; }
  h1 { display: flex; align-items: center; }
  .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(14em, 1fr)); gap: 0 calc(var(--min-box) / 2); align-items: start; }
</style>
