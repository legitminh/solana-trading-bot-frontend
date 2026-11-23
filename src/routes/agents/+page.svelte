<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { Document, LineText, ButtonPositional, ThemeToggle, TextBox } from '@legitminh/keyflow';
  import Go from '../../lib/components/Go.svelte';
  import Act from '../../lib/components/Act.svelte';
  import { api, type Agent, type PublicConfig } from '../../lib/api';
  import { requireUser, signOut } from '../../lib/session';
  import { sol, usdc, every, short } from '../../lib/format';

  let me = $state<{ email: string } | null>(null);
  let agents = $state<Agent[]>([]);
  let config = $state<PublicConfig | null>(null);
  let loading = $state(true);
  let error = $state('');
  let naming = $state(false);
  let name = $state('');
  let kind = $state<'copy' | 'dca'>('copy');
  let confirmDelete = $state<string | null>(null);

  const limit = $derived(config?.max_agents ?? 4);
  const full = $derived(agents.length >= limit);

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
      const agent = await api.createAgent(trimmed, kind);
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

<svelte:head><title>Your agents · Tallyhand</title></svelte:head>

<Document>
  <main class="page">
    <LineText>
      <span class="top">
        <Go href="/">tallyhand</Go>
        <span class="top-right">
          <Go href="/wallets">wallet rankings</Go>
          <ThemeToggle />
          <ButtonPositional on_close={signOut}>sign out</ButtonPositional>
        </span>
      </span>
    </LineText>
    <LineText><h1>Your agents</h1></LineText>
    <LineText>
      <p class="muted">
        {me?.email ?? ''} · {agents.length} of {limit} agents
        {#if config}· {config.cluster}{config.mock_swap ? ' (test USDC)' : ''}{/if}
      </p>
    </LineText>

    {#if error}<p class="notice error" role="alert">{error}</p>{/if}

    {#if loading}
      <LineText><p class="muted">Loading agents…</p></LineText>
    {:else if agents.length === 0}
      <div class="panel">
        <LineText><h2>No agents yet</h2></LineText>
        <LineText><p class="muted">Create one now. You only connect Phantom when you fund it.</p></LineText>
      </div>
    {/if}

    {#each agents as agent (agent.id)}
      <section class="panel agent" aria-label={agent.name}>
        <LineText>
          <h2><span class="dot" class:running={agent.status === 'running'} aria-hidden="true"></span>{agent.name}</h2>
        </LineText>
        <dl class="rows small mono-nums">
          <dt>type</dt><dd>{agent.kind === 'copy' ? 'copy trading (paper)' : 'timed USDC buys (vault)'}</dd>
          {#if agent.kind === 'copy'}
            <dt>status</dt><dd>{agent.status === 'running' ? 'paper trading' : agent.paper_started_at ? 'stopped' : 'not started'}</dd>
            <dt>copying</dt><dd>{agent.copy_config?.leaders.length ? `${agent.copy_config.leaders.length} wallets` : `top ${agent.copy_config?.max_leaders ?? 3} when started`}</dd>
          {:else}
          <dt>status</dt><dd>{agent.status === 'running' ? `running every ${every(agent.interval_secs)}` : agent.vault ? 'paused' : 'not funded'}</dd>
          {/if}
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
          <p class="notice">This agent still has a vault. Close it from its page first so the funds return to your wallet.</p>
        {/if}
      </section>
    {/each}

    <div class="panel">
      {#if full}
        <LineText><p class="muted">You have {limit} agents, the current limit. Delete one to add another.</p></LineText>
      {:else if naming}
        <div class="kinds small" role="radiogroup" aria-label="Agent type">
          <label><input type="radio" bind:group={kind} value="copy" /><span><b>Copy strong wallets</b><br /><span class="muted">Follows wallets with proven results. Starts with paper money, tested first.</span></span></label>
          <label><input type="radio" bind:group={kind} value="dca" /><span><b>Buy USDC on a timer</b><br /><span class="muted">Funds an on-chain vault from Phantom and buys up to 1 USDC each interval.</span></span></label>
        </div>
        <LineText><span class="small muted">Name the agent, then create it</span></LineText>
        <LineText>
          <TextBox bind:value={name} singleLine label="Agent name" placeholder={`Agent ${agents.length + 1}`} />
        </LineText>
        <LineText>
          <span class="actions">
            <Act run={create}>create agent</Act>
            <ButtonPositional on_close={() => { naming = false; name = ''; }}>cancel</ButtonPositional>
          </span>
        </LineText>
      {:else}
        <LineText><ButtonPositional on_close={() => (naming = true)}>new agent</ButtonPositional></LineText>
      {/if}
    </div>
  </main>
</Document>

<style>
  @media (max-width: 600px) { .top { font-size: .6em; } .top :global(button) { font-size: inherit; line-height: 44px; } }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1em; flex-wrap: wrap; }
  .top-right, .actions { display: inline-flex; gap: calc(var(--min-box) / 2); flex-wrap: wrap; }
  .agent h2 { display: flex; align-items: center; }
  .kinds { display: grid; grid-template-columns: repeat(auto-fit, minmax(16em, 1fr)); gap: .6em; margin: .4em 0 .8em; }
  .kinds label { display: flex; gap: .7em; align-items: flex-start; padding: .7em; border: 1px solid var(--tertiary); line-height: 1.5; cursor: pointer; }
  .kinds label:has(input:checked) { border-color: var(--primary); }
  .kinds input { width: 1.2em; min-height: 1.2em; height: 1.2em; margin-top: .2em; }
</style>
