<!--
  Deploying each kind of agent, step by step: a copy agent from paper to a test
  network to mainnet, and timed USDC buys on any network. Kept short: each step
  names the button to press.
-->
<script lang="ts">
  import { Document, LineText } from '@legitminh/keyflow';
  import Go from '../../../lib/components/Go.svelte';
  import Ext from '../../../lib/components/Ext.svelte';
  import TopBar from '../../../lib/components/TopBar.svelte';
</script>

<svelte:head><title>Running agents · Tallyhand</title></svelte:head>

<Document>
  <TopBar />
  <main class="page doc">
    <LineText><h1>running agents</h1></LineText>
    <p>
      Trust an agent one step at a time. A copy agent starts with simulated money on <b>paper</b>, moves to a <b>test network</b>
      (devnet) where it trades test money from a real on-chain vault, and only then to <b>mainnet</b> with real money. It keeps its
      rules, backtests and signed ledger at every step.
    </p>

    <ol class="toc small" aria-label="contents">
      <li>copy agent on paper</li><li>copy agent on devnet</li><li>copy agent on mainnet</li><li>timed USDC buys</li><li>stopping and getting your money back</li>
    </ol>

    <section class="panel">
      <h2>1. copy agent on paper</h2>
      <LineText><Go href="/agents">open agents</Go></LineText>
      <ol>
        <li>On <b>agents</b>, press <b>new agent</b>, choose <b>copy strong wallets</b> and create it.</li>
        <li>In <b>config</b>, leave <b>where it trades</b> on paper, pick a preset and walk through the steps. Each setting says what it means in dollars.</li>
        <li>In <b>backtest</b>, run it. Click any ▲ or ▼ on the chart to see the leader's trade behind that copy.</li>
        <li>In <b>portfolio</b>, press <b>start paper trading</b>. Come back after a few days: it shows the results, holdings and trade history.</li>
      </ol>
      <p class="muted">Nothing on paper can move money. Leave it running until you trust the results.</p>
    </section>

    <section class="panel">
      <h2>2. copy agent on devnet (test money)</h2>
      <ol>
        <li>Install <Ext href="https://phantom.com/download">Phantom</Ext>. In Phantom: settings → developer settings → turn on testnet mode → pick <b>Solana Devnet</b>.</li>
        <li>Get free test SOL at the <Ext href="https://faucet.solana.com">devnet faucet</Ext> for your Phantom address.</li>
        <li>In <b>portfolio</b>, press <b>stop paper trading</b>.</li>
        <li>In <b>config</b>, under <b>where it trades</b>, press <b>move up to devnet</b>, choose how much test SOL to turn into test USDC, and press <b>set up the vault and move to devnet</b>.</li>
        <li>Approve once in Phantom. That creates the agent's vault, funds it and turns it on.</li>
        <li>In <b>portfolio</b>, press <b>start trading on devnet</b>. Its trade history links every copy to its devnet transaction.</li>
      </ol>
      <p class="muted">Devnet copies are swaps inside your vault at live mainnet prices, so results read like real trading without risking anything.</p>
    </section>

    <section class="panel">
      <h2>3. copy agent on mainnet (real money)</h2>
      <ol>
        <li>In Phantom, turn testnet mode off. Have some USDC in the wallet.</li>
        <li>Stop the agent in <b>portfolio</b>, then in <b>config</b> under <b>where it trades</b> press <b>move up to mainnet</b>.</li>
        <li>Choose how much USDC to put in the vault. Start small.</li>
        <li>Turn on <b>i understand this agent will trade real money</b>, press <b>set up the vault and move to mainnet</b>, and approve in Phantom.</li>
        <li>In <b>portfolio</b>, press <b>start trading on mainnet</b>.</li>
      </ol>
      <p class="muted">
        The vault, not Tallyhand, holds your money. The agent can only swap between USDC and tokens inside it, at most 1 USDC per buy,
        and can never send funds anywhere. Only your wallet can withdraw. Mainnet appears only once the operator has turned it on.
      </p>
    </section>

    <section class="panel">
      <h2>4. timed USDC buys</h2>
      <ol>
        <li>On <b>agents</b>, press <b>new agent</b>, choose <b>buy usdc on a timer</b> and pick a network.</li>
        <li>Open it, press <b>connect phantom</b> (on the same network), choose the SOL to deposit and how often to buy, then press <b>create vault and deposit</b>.</li>
        <li>Press <b>run agent</b>. It buys up to 1 USDC with the vault's SOL each interval; its <b>trade history</b> lists every buy with its transaction.</li>
      </ol>
    </section>

    <section class="panel">
      <h2>5. stopping and getting your money back</h2>
      <ul>
        <li><b>Stop</b> the agent in <b>portfolio</b>: it stops copying. The vault keeps its funds.</li>
        <li>In <b>portfolio</b>, <b>turn the vault off</b> blocks every agent trade on-chain, even if the agent were running.</li>
        <li>In <b>portfolio</b>, <b>withdraw</b> sends the vault's USDC back to your wallet.</li>
        <li>In <b>config</b>, <b>move back to paper</b> returns a copy agent to simulated money. Its vault stays yours until you withdraw.</li>
        <li>A timed-buy agent's page has <b>close vault</b>, which returns all its SOL and USDC at once.</li>
      </ul>
      <LineText><Go href="/docs/strategies">copy trading guide</Go></LineText>
    </section>
  </main>
</Document>

<style>
  .doc { max-width: calc(var(--min-box) * 24); }
  .doc :is(p, li) { font-size: .5em; line-height: 1.7; }
  .doc :is(.small li) { font-size: 1em; }
  h2 { font-size: .8em; margin: .4em 0; }
  .toc { margin: .6em 0; padding-left: 1.4em; line-height: 1.7; }
  ol, ul { padding-left: 1.4em; }
</style>
