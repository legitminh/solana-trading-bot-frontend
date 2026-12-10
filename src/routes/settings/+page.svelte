<!--
  Settings: color theme, keypaths, box size and scrolling (Keyflow saves each
  choice under the "tallyhand:" prefix, so they survive reloads), plus the account.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Button, Document, LineText, keypath_visibility, lockstep_scrolling, min_box, set_theme_id, state_theme, themes } from '@legitminh/keyflow';
  import TopBar from '../../lib/components/TopBar.svelte';
  import Go from '../../lib/components/Go.svelte';
  import { requireUser, signOut } from '../../lib/session';

  const DEFAULT_BOX = 40;
  const scale = (factor: number) => min_box.set(Math.min(96, Math.max(20, Math.round(min_box.value * factor))));
  const themeIds: (number | 'system')[] = [...themes.map((_, i) => i), 'system'];
  const mark = (on: boolean) => (on ? ' ✓' : '');
  // Keyflow's theme names are its old toggle labels ('dark' is the light palette), so name by palette.
  const themeName = (id: number) => themes[id].colorScheme ?? themes[id].name;

  let me = $state<{ email: string } | null>(null);
  let confirmOut = $state(false);
  onMount(() => { requireUser().then((u) => (me = u)); });
</script>

<svelte:head><title>Settings · Tallyhand</title></svelte:head>

<Document>
  <TopBar />
  <main class="page">
    <LineText><h1>settings</h1></LineText>

    <section class="panel" aria-labelledby="theme-h">
      <LineText><h2 id="theme-h">color theme</h2></LineText>
      <div class="row" role="group" aria-labelledby="theme-h">
        {#each themeIds as id}
          <Button on_close={() => set_theme_id(id)}>{id === 'system' ? 'match my device' : themeName(id)}{mark(state_theme.theme_id === id)}</Button>
        {/each}
      </div>
    </section>

    <section class="panel" aria-labelledby="keys-h">
      <LineText><h2 id="keys-h">keypaths</h2></LineText>
      <p class="small muted">the letters in front of each button. type them to press the button without a mouse. shown on computers and hidden on phones and tablets until you choose; typing them works either way.</p>
      <div class="row" role="group" aria-labelledby="keys-h">
        <Button on_close={() => keypath_visibility.set(true)}>show{mark(keypath_visibility.visible)}</Button>
        <Button on_close={() => keypath_visibility.set(false)}>hide{mark(!keypath_visibility.visible)}</Button>
      </div>
    </section>

    <section class="panel" aria-labelledby="size-h">
      <LineText><h2 id="size-h">size</h2></LineText>
      <p class="small muted">scales every line, button and gap together.</p>
      <div class="row" role="group" aria-labelledby="size-h">
        <Button on_close={() => scale(0.75)} disabled={min_box.value <= 20}>smaller × 0.75</Button>
        <span class="small mono-nums value" aria-live="polite">{min_box.value} px</span>
        <Button on_close={() => scale(1.25)} disabled={min_box.value >= 96}>larger × 1.25</Button>
        <Button on_close={() => min_box.set(DEFAULT_BOX)} disabled={min_box.value === DEFAULT_BOX}>reset size</Button>
      </div>
    </section>

    <section class="panel" aria-labelledby="scroll-h">
      <LineText><h2 id="scroll-h">scrolling</h2></LineText>
      <p class="small muted">page by page keeps whole lines on screen; free scrolling follows the wheel and trackpad exactly.</p>
      <div class="row" role="group" aria-labelledby="scroll-h">
        <Button on_close={() => lockstep_scrolling.set(true)}>page by page{mark(lockstep_scrolling.enabled)}</Button>
        <Button on_close={() => lockstep_scrolling.set(false)}>free{mark(!lockstep_scrolling.enabled)}</Button>
      </div>
    </section>

    <section class="panel" aria-labelledby="account-h">
      <LineText><h2 id="account-h">account</h2></LineText>
      <p class="small muted">signed in as {me?.email ?? '…'}</p>
      <div class="row">
        <Go href="/wallets">wallet rankings</Go>
        <Go href="/docs/strategies">guide</Go>
        {#if confirmOut}
          <Button on_close={signOut}>yes, sign out</Button>
          <Button on_close={() => (confirmOut = false)}>stay signed in</Button>
        {:else}
          <Button on_close={() => (confirmOut = true)}>sign out</Button>
        {/if}
      </div>
    </section>
  </main>
</Document>

<style>
  h2 { font-weight: 500; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0 calc(var(--min-box) / 2); }
  .value { min-width: 5em; text-align: center; }
  p.small { max-width: 52em; margin: 0 0 .3em; }
</style>
