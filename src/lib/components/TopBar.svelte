<!--
  The bar at the top of every page. Signed out: sign in. Signed in: portfolio,
  agents and settings, with the current page marked.
-->
<script lang="ts">
  import { page } from '$app/state';
  import Go from './Go.svelte';
  import { onMount } from 'svelte';
  import { session } from '../api';
  import { account, loadMe } from '../me.svelte';

  const signedIn = $derived(typeof window !== 'undefined' && !!session.token && page.url.pathname !== '/login');
  const here = (path: string) => page.url.pathname === path || page.url.pathname.startsWith(path + '/');
  onMount(() => { loadMe(); });
  const links = $derived<[string, string][]>([
    ['/portfolio', 'portfolio'], ['/agents', 'agents'], ['/settings', 'settings'],
    ...(account.me?.is_admin ? ([['/admin', 'admin']] as [string, string][]) : [])
  ]);
</script>

<header class="topbar">
  <span class="brand"><Go href="/" priority={0}>tallyhand</Go></span>
  <nav aria-label="Main">
    {#if signedIn}
      {#each links as [href, name], i}
        <span class="item" class:on={here(href)} aria-current={here(href) ? 'page' : undefined}><Go {href} priority={i + 1}>{name}</Go></span>
      {/each}
    {:else}
      <span class="item" class:on={here('/login')}><Go href="/login" priority={1}>sign in</Go></span>
    {/if}
  </nav>
</header>

<style>
  .topbar { display: flex; justify-content: space-between; align-items: center; gap: 0 1em; flex-wrap: wrap;
    padding: 0 calc(var(--min-box) / 4); border-bottom: 1px solid var(--tertiary); margin-bottom: calc(var(--min-box) / 2); }
  nav { display: flex; flex-wrap: wrap; gap: 0 calc(var(--min-box) / 2); }
  .item { border-bottom: 2px solid transparent; }
  .item.on { border-bottom-color: var(--primary); }
  @media (max-width: 600px) { .topbar { font-size: .7em; } .topbar :global(button) { font-size: inherit; line-height: 44px; } }
</style>
