<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { Button, Document, LineText, LineTextBox } from '@legitminh/keyflow';
  import TopBar from '../../lib/components/TopBar.svelte';
  import Go from '../../lib/components/Go.svelte';
  import Act from '../../lib/components/Act.svelte';
  import { api, type Agent, type Network, type PublicConfig } from '../../lib/api';
  import { requireUser } from '../../lib/session';
  import { sol, usdc, every, short } from '../../lib/format';

  let me = $state<{ email: string } | null>(null);
  let agents = $state<Agent[]>([]);
  let config = $state<PublicConfig | null>(null);
  let loading = $state(true);
  let error = $state('');
  let naming = $state(false);
  let name = $state('');
  let kind = $state<'copy' | 'dca'>('copy');
  let network = $state<Network | null>(null);
  let confirmDelete = $state<string | null>(null);

  const limit = $derived(config?.max_agents ?? 4);
  const full = $derived(agents.length >= limit);
  // Vault agents can start on any test network the server runs; mainnet opens with the audited vault.
  const vaultNetworks = $derived((config?.networks ?? []).filter((n) => n.network !== 'paper' && !n.real_money));
  const vaultNetwork = $derived(network ?? config?.default_network ?? vaultNetworks[0]?.network ?? null);
  const networkName = (n: Network) => (n === 'paper' ? 'paper (simulated money)' : n === 'mainnet' ? 'mainnet (real money)' : `${n} (test money)`);

  async function load() {
    try {
      [agents, config] = await Promise.all([api.agents(), api.config()]);
      error = '';
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    let timer: ReturnType<typeof setInterval>;
    requireUser().then((user) => {
      if (!user) return;
      me = user;
      load();
      timer = setInterval(load, 10_000);
    });
    return () => clearInterval(timer);
  });

  async function create() {
    const trimmed = name.trim() || `Agent ${agents.length + 1}`;
    try {
      const agent = await api.createAgent(trimmed, kind, kind === 'dca' ? (vaultNetwork ?? undefined) : undefined);
      agents = [...agents, agent];
      name = '';
      naming = false;
      error = '';
    } catch (e) {
      error = (e as Error).message;
    }
  }

  async function remove(agent: Agent) {
    if (confirmDelete !== agent.id) { confirmDelete = agent.id; return; }
    try {
      await api.deleteAgent(agent.id);
      agents = agents.filter((a) => a.id !== agent.id);
      confirmDelete = null;
      error = '';
    } catch (e) {
      error = (e as Error).message;
    }
  }
</script>

<svelte:head><title>Agents · Tallyhand</title></svelte:head>

<Document>
  <TopBar />
  <main class="page">
    <LineText><h1>agents</h1></LineText>
    <LineText>
      <p class="muted">
        {agents.length} of {limit} agents
        {#if config}· networks: {config.networks.map((n) => n.network).join(', ')}{/if}
      </p>
    </LineText>

    {#if error}<p class="notice error" role="alert">{error}</p>{/if}

    {#if loading}
      <LineText><p class="muted">loading agents…</p></LineText>
    {:else if agents.length === 0}
      <div class="panel">
        <LineText><h2>no agents yet</h2></LineText>
        <LineText><p class="muted">create one below. you only connect phantom when you fund it.</p></LineText>
      </div>
    {/if}

    {#each agents as agent (agent.id)}
      <section class="panel agent" aria-label={agent.name}>
        <LineText>
          <h2><span class="dot" class:running={agent.status === 'running'} aria-hidden="true"></span>{agent.name}</h2>
        </LineText>
        <dl class="rows small mono-nums">
          <dt>type</dt><dd>{agent.kind === 'copy' ? 'copy trading' : 'timed USDC buys (vault)'}</dd>
          {#if agent.kind === 'copy'}
            <dt>status</dt><dd>{agent.status === 'running' ? (agent.network === 'paper' ? 'paper trading' : `trading on ${agent.network}`) : agent.paper_started_at ? 'stopped' : 'not started'}</dd>
            <dt>copying</dt><dd>{agent.copy_config?.leaders.length ? `${agent.copy_config.leaders.length} wallets` : `top ${agent.copy_config?.max_leaders ?? 3} when started`}</dd>
          {:else}
          <dt>status</dt><dd>{agent.status === 'running' ? `running every ${every(agent.interval_secs)}` : agent.vault ? 'paused' : 'not funded'}</dd>
          {/if}
          <dt>network</dt><dd>{networkName(agent.network)}</dd>
          <dt>agent key</dt><dd title={agent.pubkey}>{short(agent.pubkey)}</dd>
          {#if agent.vault}
            <dt>vault</dt><dd>{sol(agent.vault.spendable_lamports)} SOL · {usdc(agent.vault.usdc_balance)} USDC</dd>
            <dt>trades</dt><dd>{agent.vault.trades}</dd>
          {/if}
        </dl>
        <LineText>
          <span class="actions">
            <Go href={`/agents/${agent.id}`}>{agent.kind === 'copy' ? 'open agent' : agent.vault ? 'open vault' : 'fund agent'}</Go>
            <Act run={() => remove(agent)}>{confirmDelete === agent.id ? 'press again to delete' : 'delete'}</Act>
          </span>
        </LineText>
        {#if confirmDelete === agent.id && agent.vault}
          <p class="notice">this agent still has a vault. close it from its page first so the funds return to your wallet.</p>
        {/if}
      </section>
    {/each}

    <div class="panel">
      {#if full}
        <LineText><p class="muted">you have {limit} agents, the current limit. delete one to add another.</p></LineText>
      {:else if naming}
        <LineText><h2>new agent</h2></LineText>
        <div class="kinds" role="group" aria-label="agent type">
          <div class="kind" class:on={kind === 'copy'}>
            <Button on_close={() => (kind = 'copy')}>{kind === 'copy' ? '✓ ' : ''}copy strong wallets</Button>
            <p class="small muted">follows wallets with proven results. tested first, then run with paper money.</p>
          </div>
          <div class="kind" class:on={kind === 'dca'}>
            <Button on_close={() => (kind = 'dca')}>{kind === 'dca' ? '✓ ' : ''}buy usdc on a timer</Button>
            <p class="small muted">funds an on-chain vault from phantom and buys up to 1 usdc each interval.</p>
          </div>
        </div>
        {#if kind === 'dca'}
          <div class="row" role="group" aria-label="network">
            {#each vaultNetworks as n}
              <Button on_close={() => (network = n.network)}>{vaultNetwork === n.network ? '✓ ' : ''}{networkName(n.network)}</Button>
            {:else}
              <p class="notice error">this server has no test network enabled. see the readme to turn on localnet or devnet.</p>
            {/each}
          </div>
        {:else}
          <p class="small muted">starts on paper. once it has proven itself, you can move it to devnet, then mainnet.</p>
        {/if}
        <LineText>
          <LineTextBox bind:value={name} label="agent name" placeholder={`agent ${agents.length + 1}`} />
        </LineText>
        <LineText>
          <span class="actions">
            <Act run={create}>create agent</Act>
            <Button on_close={() => { naming = false; name = ''; }}>cancel</Button>
          </span>
        </LineText>
      {:else}
        <LineText><Button on_close={() => (naming = true)}>new agent</Button></LineText>
      {/if}
    </div>
  </main>
</Document>

<style>
  .row { display: flex; flex-wrap: wrap; gap: .2em calc(var(--min-box) / 2); margin: 0 0 .4em; }
  .actions { display: inline-flex; gap: calc(var(--min-box) / 2); flex-wrap: wrap; }
  .agent h2 { display: flex; align-items: center; }
  .kinds { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: .4em 1em; margin: .2em 0 .6em; }
  .kind { padding: .2em .4em; border: 1px solid var(--tertiary); }
  .kind.on { border-color: var(--primary); }
  .kind p { margin: 0 0 .3em; line-height: 1.6; }
</style>
