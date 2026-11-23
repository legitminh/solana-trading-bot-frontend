<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { address, lamports as toLamports, type Instruction } from '@solana/kit';
  import { Document, LineText, ButtonPositional, NumberBox, TextBox } from '@legitminh/keyflow';
  import Go from '../../../lib/components/Go.svelte';
  import Act from '../../../lib/components/Act.svelte';
  import CopyAgent from '../../../lib/components/CopyAgent.svelte';
  import { api, type Agent, type AgentEvent, type PublicConfig } from '../../../lib/api';
  import { requireUser } from '../../../lib/session';
  import { walletState, connect, disconnect, signTransaction, isMobile, phantomBrowseLink } from '../../../lib/wallet.svelte';
  import { buildTransaction, connectRpc, closeVaultIx, configureIx, createVaultIx, depositIx, sendSigned, solToLamports, withdrawIx, type Program, type Rpc } from '../../../lib/vault';
  import { sol, usdc, every, short, ago, until, explorer } from '../../../lib/format';

  const id = page.params.id as string;

  let agent = $state<Agent | null>(null);
  let events = $state<AgentEvent[]>([]);
  let config = $state<PublicConfig | null>(null);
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
      config = await api.config();
      rpc = connectRpc(config.rpc_url);
      if (config.usdc_mint) program = { programId: address(config.program_id), usdcMint: address(config.usdc_mint) };
      await refresh();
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
      error = /reject|denied|cancel/i.test(msg) ? 'You declined the request in Phantom.' : msg;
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

  const connectWallet = () => act('Phantom connected.', async () => { await connect(); await refreshWallet(); });

  const airdrop = () => act('Added 1 test SOL to your wallet.', async () => {
    if (!rpc || !walletState.address) throw new Error('connect Phantom first');
    try {
      const sig = await rpc.requestAirdrop(address(walletState.address), toLamports(1_000_000_000n)).send();
      for (let i = 0; i < 30; i++) {
        const { value } = await rpc.getSignatureStatuses([sig]).send();
        if (value[0]?.confirmationStatus) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
    } catch {
      throw new Error(config?.cluster === 'devnet' ? 'The devnet faucet refused (it is rate limited). Use faucet.solana.com with your wallet address.' : 'Airdrop failed.');
    }
    await refreshWallet();
  });

  const createAndFund = () => act('Vault created and funded. Press run to start the agent.', async () => {
    const { p, owner, agentKey } = need();
    if (fundSol <= 0) throw new Error('Write how much SOL to deposit');
    await send([
      await createVaultIx(p, owner, agentKey, BigInt(intervalSecs), BigInt(cap)),
      await depositIx(p, owner, agentKey, solToLamports(fundSol))
    ]);
    agent = await api.sync(id, owner);
  });

  const setRunning = (active: boolean) => act(active ? `Running. The agent wakes every ${every(intervalSecs)}.` : 'Paused. The agent can no longer trade.', async () => {
    const { p, owner, agentKey } = need();
    await send([await configureIx(p, owner, agentKey, BigInt(intervalSecs), BigInt(vault?.max_usdc_per_trade ?? cap), active)]);
    agent = await api.sync(id);
  });

  const saveInterval = () => act(`Interval set to ${every(intervalSecs)}.`, async () => {
    const { p, owner, agentKey } = need();
    await send([await configureIx(p, owner, agentKey, BigInt(intervalSecs), BigInt(vault?.max_usdc_per_trade ?? cap), vault?.active ?? false)]);
    agent = await api.sync(id);
  });

  const deposit = () => act(`Deposited ${depositSol} SOL.`, async () => {
    const { p, owner, agentKey } = need();
    await send([await depositIx(p, owner, agentKey, solToLamports(depositSol))]);
    agent = await api.sync(id);
  });

  const withdraw = () => act(`Withdrew ${withdrawSol} SOL to your wallet.`, async () => {
    const { p, owner, agentKey } = need();
    await send([await withdrawIx(p, owner, agentKey, solToLamports(withdrawSol))]);
    agent = await api.sync(id);
  });

  const closeVault = () => act('Vault closed. Its SOL and USDC are back in your wallet.', async () => {
    if (!confirmClose) { confirmClose = true; throw new Error('Press close vault again to confirm.'); }
    const { p, owner, agentKey } = need();
    await send([await closeVaultIx(p, owner, agentKey)]);
    confirmClose = false;
    agent = await api.sync(id);
  });

  const rename = () => act('Renamed.', async () => {
    if (!newName.trim()) throw new Error('Write a name for the agent');
    agent = await api.renameAgent(id, newName.trim());
    renaming = false;
  });
</script>

<svelte:head><title>{agent?.name ?? 'Agent'} · Tallyhand</title></svelte:head>

<Document>
  <main class="page">
    <LineText><Go href="/agents">← your agents</Go></LineText>

    {#if !agent}
      <LineText><p class="muted">{error || 'Loading agent…'}</p></LineText>
    {:else}
      <LineText>
        <h1><span class="dot" class:running={agent.status === 'running'} aria-hidden="true"></span>{agent.name}</h1>
      </LineText>
      {#if agent.kind === 'copy'}
        <dl class="rows small mono-nums">
          <dt>type</dt><dd>copies strong wallets · paper trading with simulated money</dd>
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
            <TextBox bind:value={newName} singleLine label="New name" />
            <Act run={rename}>save name</Act>
            <ButtonPositional on_close={() => (renaming = false)}>cancel</ButtonPositional>
          </span>
        {:else}
          <ButtonPositional on_close={() => { newName = agent?.name ?? ''; renaming = true; }}>rename</ButtonPositional>
        {/if}
      </LineText>

      {#if error}<p class="notice error" role="alert">{error}</p>{/if}
      {#if notice}
        <p class="notice ok" role="status">
          {notice}
          {#if lastTx && config}<a class="text-link" href={explorer('tx', lastTx, config.cluster, config.rpc_url)} target="_blank" rel="noopener">See the transaction</a>{/if}
        </p>
      {/if}

      {#if agent.kind === 'copy'}
        <CopyAgent {agent} onchange={refresh} />
      {:else}
      <!-- Wallet -->
      <section class="panel" aria-labelledby="wallet-h">
        <LineText><h2 id="wallet-h">Phantom wallet</h2></LineText>
        {#if walletState.address}
          <dl class="rows small mono-nums">
            <dt>address</dt><dd>{walletState.address}</dd>
            <dt>balance</dt><dd>{walletLamports === null ? '…' : `${sol(walletLamports)} SOL`}</dd>
            <dt>network</dt><dd>{config?.cluster}</dd>
          </dl>
          <LineText>
            <span class="actions">
              {#if testCluster}<Act run={airdrop}>get 1 test SOL</Act>{/if}
              <Act run={() => disconnect()}>disconnect</Act>
            </span>
          </LineText>
          {#if config?.cluster === 'devnet'}
            <p class="notice">In Phantom, turn on Settings → Developer settings → Testnet mode and pick Solana Devnet.</p>
          {:else if config?.cluster === 'localnet'}
            <p class="notice">This server runs a local validator. In Phantom, turn on Testnet mode and pick Solana Localnet so balances match.</p>
          {/if}
        {:else if walletState.available}
          <LineText><Act run={connectWallet}>connect phantom</Act></LineText>
        {:else if isMobile()}
          <LineText><p class="small muted">Phones sign inside Phantom's own browser.</p></LineText>
          <LineText><a class="text-link" href={phantomBrowseLink()}>Open this page in Phantom</a></LineText>
        {:else}
          <LineText><p class="small muted">Phantom is not installed in this browser.</p></LineText>
          <LineText><a class="text-link" href="https://phantom.com/download" target="_blank" rel="noopener">Get Phantom for your browser</a></LineText>
        {/if}
      </section>

      <!-- Vault -->
      <section class="panel" aria-labelledby="vault-h">
        <LineText><h2 id="vault-h">Vault</h2></LineText>
        {#if !program}
          <p class="notice error">The server has no vault program configured for {config?.cluster}. Check the backend logs.</p>
        {:else if !vault}
          <LineText><p class="small muted">Create a vault for this agent and fund it in one Phantom approval. The agent can only buy into the vault; you can withdraw or close it at any time.</p></LineText>
          <label class="field">
            <span>Deposit (SOL)</span>
            <NumberBox bind:value={fundSol} min={0.001} step={0.001} digits={3} label="Deposit in SOL" width="12ch" />
          </label>
          <label class="field">
            <span>Wake every (seconds, at least {minInterval})</span>
            <NumberBox bind:value={intervalSecs} min={minInterval} max={86400} step={1} label="Interval in seconds" width="12ch" />
          </label>
          <LineText><Act run={createAndFund} disabled={!walletState.address}>create vault and deposit</Act></LineText>
          {#if !walletState.address}<p class="small muted">Connect Phantom above first.</p>{/if}
        {:else}
          <dl class="rows small mono-nums">
            <dt>SOL available</dt><dd>{sol(vault.spendable_lamports)} SOL</dd>
            <dt>USDC bought</dt><dd>{usdc(vault.usdc_balance)} USDC in {vault.trades} {vault.trades === 1 ? 'trade' : 'trades'}</dd>
            <dt>SOL spent</dt><dd>{sol(vault.total_lamports_spent)} SOL</dd>
            <dt>wakes every</dt><dd>{every(vault.interval_secs)}</dd>
            <dt>cap per trade</dt><dd>{usdc(vault.max_usdc_per_trade)} USDC</dd>
            <dt>last trade</dt><dd>{lastTrade ? ago(lastTrade.created_at) : vault.last_trade_ts ? 'before this log' : 'none yet'}</dd>
            <dt>owner</dt><dd>{short(vault.owner)}</dd>
            <dt>address</dt><dd>{#if config}<a class="text-link" href={explorer('address', vault.address, config.cluster, config.rpc_url)} target="_blank" rel="noopener">{short(vault.address)}</a>{/if}</dd>
          </dl>
          {#if !isOwner}
            <p class="notice">Connect the wallet that owns this vault ({short(vault.owner)}) to change it.</p>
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
              <span>Wake every (seconds)</span>
              <NumberBox bind:value={intervalSecs} min={minInterval} max={86400} step={1} label="Interval in seconds" width="12ch" />
            </label>
            <LineText><Act run={saveInterval} disabled={!isOwner || intervalSecs === vault.interval_secs}>save interval</Act></LineText>
            </div>
            <div>

            <label class="field">
              <span>Deposit (SOL)</span>
              <NumberBox bind:value={depositSol} min={0.001} step={0.001} digits={3} label="Deposit in SOL" width="12ch" />
            </label>
            <LineText><Act run={deposit} disabled={!isOwner}>deposit SOL</Act></LineText>
            </div>
            <div>

            <label class="field">
              <span>Withdraw (SOL)</span>
              <NumberBox bind:value={withdrawSol} min={0.001} step={0.001} digits={3} label="Withdraw in SOL" width="12ch" />
            </label>
            <LineText><Act run={withdraw} disabled={!isOwner}>withdraw SOL</Act></LineText>
            </div>
          </div>

          <LineText><Act run={closeVault} disabled={!isOwner}>{confirmClose ? 'press again to close' : 'close vault'}</Act></LineText>
          <p class="small muted">Closing sends every SOL and USDC in the vault back to your wallet.</p>
        {/if}
      </section>

      <!-- Activity -->
      <section class="panel" aria-labelledby="log-h">
        <LineText><h2 id="log-h">Activity</h2></LineText>
        {#if events.length === 0}
          <LineText><p class="small muted">No activity yet. Every trade the agent makes is listed here, signed by its key.</p></LineText>
        {:else}
          <ul class="log mono-nums">
            {#each events as e (e.id)}
              <li>
                <span class="when muted">{ago(e.created_at)}</span>
                <span class="kind-{e.kind}">{e.kind}</span>
                <span>
                  {e.message}
                  {#if e.tx_signature && config}· <a class="text-link" href={explorer('tx', e.tx_signature, config.cluster, config.rpc_url)} target="_blank" rel="noopener">tx</a>{/if}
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
