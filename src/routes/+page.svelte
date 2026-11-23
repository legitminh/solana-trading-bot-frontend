<!--
  kind: software (fintech) · deal: client's own look (Keyflow: mono, black on white,
  hue-coded key labels), radius sharp, hero = product UI frame, one moment = live trade log loop.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Document, LineText, ThemeToggle } from '@legitminh/keyflow';
  import Go from '../lib/components/Go.svelte';
  import { session } from '../lib/api';

  const signedIn = typeof window !== 'undefined' && !!session.token;

  // The hero's log replays the agent's real output format every 3 s.
  const lines = [
    { kind: 'trade', text: 'bought 1 USDC for 0.0142 SOL' },
    { kind: 'trade', text: 'bought 1 USDC for 0.0142 SOL' },
    { kind: 'trade', text: 'bought 1 USDC for 0.0141 SOL' },
    { kind: 'trade', text: 'bought 1 USDC for 0.0142 SOL' }
  ];
  let shown = $state(1);
  let paused = $state(false);
  let reduced = $state(false);
  onMount(() => {
    reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { shown = lines.length; return; }
    const t = setInterval(() => { if (!paused) shown = shown >= lines.length ? 1 : shown + 1; }, 3000);
    return () => clearInterval(t);
  });
</script>

<svelte:head>
  <title>Tallyhand · Solana trading agents funded from Phantom</title>
</svelte:head>

<Document>
  <main class="land">
    <section class="screen hero" data-enter aria-labelledby="hero-h">
      <div class="wrap">
        <LineText>
          <nav class="nav" aria-label="Main">
            <Go href="/">tallyhand</Go>
            <span class="nav-right">
              <ThemeToggle />
              {#if signedIn}<Go href="/agents">your agents</Go>{:else}<Go href="/login">sign in</Go>{/if}
            </span>
          </nav>
        </LineText>

        <div class="hero-grid">
          <div class="hero-copy">
            <LineText><h1 id="hero-h">Solana trading agents, funded from Phantom</h1></LineText>
            <LineText>
              <p class="sub">Create up to 4 agents, fund each one's on-chain vault from your wallet and set how often it wakes. The vault caps every trade at 1 USDC.</p>
            </LineText>
            <LineText>
              <span class="cta">
                {#if signedIn}<Go href="/agents">Open your agents</Go>{:else}<Go href="/signup">Create an account</Go>{/if}
              </span>
            </LineText>
          </div>

          <div class="app-frame" aria-label="An agent's page in Tallyhand">
            <div class="frame-bar">
              <span></span><span></span><span></span><b>tallyhand / agents / dca-sol</b>
              {#if !reduced}
                <button class="loop-toggle" type="button" onclick={() => (paused = !paused)} aria-pressed={paused}>
                  {paused ? 'Play the log' : 'Pause the log'}
                </button>
              {/if}
            </div>
            <div class="frame-body">
              <p class="f-title"><span class="dot running" aria-hidden="true"></span>dca-sol</p>
              <dl class="rows">
                <dt>status</dt><dd>running, wakes every 1 min</dd>
                <dt>vault</dt><dd>0.4180 SOL · {String(shown + 11).padStart(2, ' ')}.00 USDC</dd>
                <dt>cap</dt><dd>1.00 USDC per trade</dd>
                <dt>owner</dt><dd>7xKq…p9Wd (Phantom)</dd>
              </dl>
              <ul class="log" aria-live="off">
                {#each lines.slice(0, shown).reverse() as line, i (shown - i)}
                  <li class:fresh={i === 0 && !reduced}>
                    <span class="muted">{i === 0 ? 'just now' : `${i} min ago`}</span>
                    <span class="kind-trade">trade</span>
                    <span>{line.text} · signed</span>
                  </li>
                {/each}
              </ul>
              <div class="f-actions"><span class="key">p</span> pause agent <span class="key">w</span> withdraw SOL</div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="screen" aria-labelledby="vault-h">
      <div class="wrap">
        <LineText><h2 id="vault-h">How the vault limits an agent</h2></LineText>
        <LineText><p class="sub">The limits live in a Solana program, not in our server. Even with its key, an agent cannot move funds out of its vault.</p></LineText>
        <div class="cards">
          <article class="card">
            <svg class="diagram" viewBox="0 0 240 90" aria-hidden="true">
              <rect x="6" y="30" width="62" height="30" /><text x="37" y="49">wallet</text>
              <rect x="90" y="30" width="62" height="30" /><text x="121" y="49">vault</text>
              <rect x="174" y="30" width="62" height="30" /><text x="205" y="49">agent</text>
              <path d="M68 45h22M152 45h22" /><circle class="pulse" r="3" cx="79" cy="45" />
            </svg>
            <h3>Signs trades with its own key</h3>
            <p>Each agent gets an ed25519 keypair. The vault accepts trades from that key and nothing else.</p>
          </article>
          <article class="card">
            <svg class="diagram" viewBox="0 0 240 90" aria-hidden="true">
              <path d="M10 70h220" />
              {#each [30, 80, 130, 180] as x}<rect x={x} y="40" width="26" height="30" />{/each}
              <text x="120" y="24">every interval</text>
            </svg>
            <h3>Waits out the interval on-chain</h3>
            <p>The program rejects a trade that comes early or asks for more than 1 USDC.</p>
          </article>
          <article class="card">
            <svg class="diagram" viewBox="0 0 240 90" aria-hidden="true">
              <rect x="90" y="30" width="62" height="30" /><text x="121" y="49">vault</text>
              <path d="M90 45H36m0 0 8-6m-8 6 8 6" /><text x="40" y="24">close</text>
            </svg>
            <h3>Returns funds when you close</h3>
            <p>Pause, withdraw or close from Phantom at any time. Closing sends its SOL and USDC back to you.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="screen" aria-labelledby="devnet-h">
      <div class="wrap">
        <LineText><h2 id="devnet-h">Test on devnet before real SOL</h2></LineText>
        <LineText><p class="sub">Devnet agents buy test USDC at the live SOL price, so you can watch a full run without spending anything.</p></LineText>
        <ol class="steps">
          <li><span class="n">1</span>Create an account with an email.</li>
          <li><span class="n">2</span>Add an agent and open its page.</li>
          <li><span class="n">3</span>Switch Phantom to Testnet mode and take 1 test SOL.</li>
          <li><span class="n">4</span>Fund the vault, set the interval, press run.</li>
        </ol>
        <LineText>
          <span class="cta">{#if signedIn}<Go href="/agents">Open your agents</Go>{:else}<Go href="/signup">Create an account</Go>{/if}</span>
        </LineText>
        <footer class="foot">
          <span>Tallyhand · {new Date().getFullYear()}</span>
          <span>Trading carries risk. Agents run only inside the limits you set.</span>
        </footer>
      </div>
    </section>
  </main>
</Document>

<style>
  .land { width: 100%; }
  .screen { min-height: 100dvh; display: flex; align-items: flex-start; border-top: 1px solid var(--tertiary); }
  .hero { border-top: 0; }
  .wrap { width: 100%; max-width: calc(var(--min-box) * 32); margin: 0 auto; padding: calc(var(--min-box) / 2) calc(var(--min-box) / 4) var(--min-box); }
  .wrap :global(.line) { margin-left: 0; margin-right: 0; }
  .nav { display: flex; justify-content: space-between; align-items: center; gap: 1em; }
  .nav-right { display: inline-flex; gap: calc(var(--min-box) / 2); }

  h1 { font-size: 1.25em; line-height: 1.15; font-weight: 500; letter-spacing: -.02em; max-width: 16ch; margin-top: var(--min-box); }
  h2 { font-size: 1em; font-weight: 500; margin-top: calc(var(--min-box) / 2); }
  .sub { font-size: .5em; line-height: 1.7; max-width: 46em; color: var(--tertiary); margin: .4em 0 .8em; }
  .cta { display: inline-flex; padding: 0 .3em; outline: 1px solid var(--primary); }
  .cta:hover { background: var(--primary); }
  .cta:hover :global(button) { color: var(--background); }

  .hero-grid { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: var(--min-box); align-items: start; }

  /* Product UI: the agent page as it looks in the app. */
  .app-frame { position: relative; border: 1px solid var(--primary); margin-top: var(--min-box); font-size: .5em; line-height: 1.7; background: var(--background); }
  .frame-bar { display: flex; gap: .45em; align-items: center; padding: 0 .8em; border-bottom: 1px solid var(--tertiary); }
  .frame-bar span { flex: none; width: .7em; height: .7em; border: 1px solid var(--tertiary); }
  .frame-bar b { min-width: 0; font-weight: 400; color: var(--tertiary); margin-left: .6em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .frame-body { padding: 1em 1.2em 1.3em; }
  .f-title { font-size: 1.6em; display: flex; align-items: center; }
  .app-frame .rows, .app-frame .log { font-size: 1em; }
  .log li.fresh { animation: slide .5s var(--ease); }
  @keyframes slide { from { opacity: 0; transform: translateY(-6px); } }
  .f-actions { margin-top: 1em; color: var(--tertiary); }
  .key { display: inline-block; min-width: 1.6em; text-align: center; color: var(--background); background: hsl(152, 70%, 36%); margin: 0 .3em 0 .9em; }
  .key:first-child { margin-left: 0; }
  .loop-toggle { margin-left: auto; flex: none; font-size: 1em; line-height: 1.6; min-height: 44px; padding: 0 .5em; color: var(--tertiary); }
  .loop-toggle:hover { color: var(--primary); }

  .cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: calc(var(--min-box) / 2); margin-top: calc(var(--min-box) / 2); }
  .card { border: 1px solid var(--tertiary); padding: 1em; font-size: .5em; line-height: 1.6; transition: transform .2s var(--ease), border-color .2s; }
  .card:hover { transform: translateY(-2px); border-color: var(--primary); }
  .card h3 { font-size: 1.25em; font-weight: 500; margin: .8em 0 .3em; }
  .card p { color: var(--tertiary); margin: 0; }
  .diagram { width: 100%; height: auto; display: block; }
  .diagram rect { fill: none; stroke: currentColor; }
  .diagram path { fill: none; stroke: var(--tertiary); }
  .diagram text { font: 11px var(--font-mono); fill: currentColor; text-anchor: middle; }
  .diagram .pulse { fill: hsl(152, 70%, 40%); animation: run 2.8s linear infinite; }
  @keyframes run { 0% { transform: translateX(0); } 50% { transform: translateX(84px); } 100% { transform: translateX(84px); opacity: 0; } }

  .steps { list-style: none; padding: 0; margin: .4em 0 1em; font-size: .5em; line-height: 1.7; max-width: 46em; }
  .steps li { display: flex; gap: 1em; padding: .6em 0; border-bottom: 1px solid color-mix(in srgb, var(--tertiary) 40%, transparent); }
  .n { color: var(--tertiary); }
  .foot { display: flex; justify-content: space-between; flex-wrap: wrap; gap: .5em 2em; margin-top: calc(var(--min-box) * 2); padding-top: .8em; border-top: 1px solid var(--tertiary); font-size: .4em; line-height: 1.7; color: var(--tertiary); }

  [data-enter] .hero-copy, [data-enter] .app-frame { animation: enter .7s var(--ease) both; }
  [data-enter] .app-frame { animation-delay: .12s; }
  @keyframes enter { from { opacity: 0; transform: translateY(12px); } }

  @media (max-width: 900px) {
    .hero-grid, .cards { grid-template-columns: 1fr; }
    h1 { max-width: none; }
  }
  @media (max-width: 600px) {
    .nav { font-size: .6em; }
    .nav :global(button) { font-size: inherit; line-height: 44px; }
    .frame-bar b { display: none; }
    .app-frame .log li { grid-template-columns: 5.5em 1fr; }
  }
</style>
