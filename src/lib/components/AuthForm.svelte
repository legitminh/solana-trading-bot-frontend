<script lang="ts">
  import { goto } from '$app/navigation';
  import { Button, Document, LineText } from '@legitminh/keyflow';
  import Go from './Go.svelte';
  import TopBar from './TopBar.svelte';
  import { onMount } from 'svelte';
  import { api, session, oauthStart } from '../api';

  let { mode }: { mode: 'login' | 'signup' } = $props();
  let email = $state('');
  let password = $state('');
  let error = $state('');
  let emailError = $state('');
  let passwordError = $state('');
  let busy = $state(false);
  let form: HTMLFormElement;
  let emailInput = $state<HTMLInputElement>();
  let passwordInput = $state<HTMLInputElement>();
  let providers = $state<('google' | 'github')[]>([]);
  const labels = { google: 'google', github: 'github' } as const;

  onMount(async () => {
    try { providers = (await api.config()).oauth_providers ?? []; } catch { /* server down: the form shows the error on submit */ }
    // Errors handed back from /auth/callback.
    const back = new URLSearchParams(location.search).get('error');
    if (back) error = back;
  });

  async function submit() {
    if (busy) return;
    emailError = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? '' : 'write the email you use for this account';
    passwordError = mode === 'signup' && password.length < 10 ? 'use at least 10 characters' : password ? '' : 'write your password';
    if (emailError || passwordError) return;
    busy = true;
    error = '';
    try {
      const res = mode === 'signup' ? await api.signup(email, password) : await api.login(email, password);
      session.set(res.token);
      await goto('/portfolio');
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<Document>
  <TopBar />
  <main class="page">
    <LineText><h1>{mode === 'signup' ? 'create an account' : 'sign in'}</h1></LineText>
    <LineText>
      <p class="muted">
        {mode === 'signup'
          ? 'use google, github or an email. connect phantom later, when you fund an agent.'
          : 'sign in to see your portfolio and agents.'}
      </p>
    </LineText>
    {#if providers.length}
      <div class="oauth">
        {#each providers as p (p)}
          <LineText>
            <Button on_close={() => oauthStart(p)}>
              <img class="ic ic-{p}" src="/icons/{p}-icon.svg" alt="" width="20" height="20" />continue with {labels[p]}
            </Button>
          </LineText>
        {/each}
      </div>
      <LineText><p class="muted">or use an email and password</p></LineText>
    {/if}
    <form bind:this={form} onsubmit={(e) => { e.preventDefault(); submit(); }} novalidate>
      <div class="field">
        <span class="fkey"><Button on_close={() => emailInput?.focus()}>email</Button></span>
        <input type="email" bind:this={emailInput} aria-label="email" autocomplete="email" bind:value={email} aria-invalid={!!emailError} aria-describedby="email-error" />
        {#if emailError}<span id="email-error" class="field-error">{emailError}</span>{/if}
      </div>
      <div class="field">
        <span class="fkey"><Button on_close={() => passwordInput?.focus()}>password</Button></span>
        <input type="password" bind:this={passwordInput} aria-label="password" autocomplete={mode === 'signup' ? 'new-password' : 'current-password'} bind:value={password} aria-invalid={!!passwordError} aria-describedby="password-error" />
        {#if passwordError}<span id="password-error" class="field-error">{passwordError}</span>{/if}
      </div>
      <button type="submit" class="visually-hidden" tabindex="-1">Submit</button>
    </form>
    {#if error}<p class="notice error" role="alert">{error}</p>{/if}
    <LineText>
      <Button on_close={submit} disabled={busy}>{mode === 'signup' ? 'create account' : 'sign in'}{busy ? '…' : ''}</Button>
    </LineText>
    <LineText>
      {#if mode === 'signup'}<Go href="/login">sign in instead</Go>{:else}<Go href="/signup">create an account</Go>{/if}
    </LineText>
  </main>
</Document>

<style>
  .fkey { font-size: 1.6em; }
  .oauth { margin: calc(var(--min-box) / 2) 0 calc(var(--min-box) / 4); }
  .ic { width: .6em; height: .6em; vertical-align: -.05em; margin-right: .45em; }
  :global(:root[data-theme='dark']) .ic-github { filter: invert(1); }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme='light'])) .ic-github { filter: invert(1); } }
</style>
