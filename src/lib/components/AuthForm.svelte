<script lang="ts">
  import { goto } from '$app/navigation';
  import { Document, LineText, ButtonPositional } from '@legitminh/keyflow';
  import Go from './Go.svelte';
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
  let providers = $state<('google' | 'github')[]>([]);
  const labels = { google: 'Google', github: 'GitHub' } as const;

  onMount(async () => {
    try { providers = (await api.config()).oauth_providers ?? []; } catch { /* server down: the form shows the error on submit */ }
    // Errors handed back from /auth/callback.
    const back = new URLSearchParams(location.search).get('error');
    if (back) error = back;
  });

  async function submit() {
    if (busy) return;
    emailError = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? '' : 'Write the email you use for this account';
    passwordError = mode === 'signup' && password.length < 10 ? 'Use at least 10 characters' : password ? '' : 'Write your password';
    if (emailError || passwordError) return;
    busy = true;
    error = '';
    try {
      const res = mode === 'signup' ? await api.signup(email, password) : await api.login(email, password);
      session.set(res.token);
      await goto('/agents');
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<Document>
  <main class="page">
    <LineText><Go href="/">tallyhand</Go></LineText>
    <LineText><h1>{mode === 'signup' ? 'Create an account' : 'Sign in'}</h1></LineText>
    <LineText>
      <p class="muted">
        {mode === 'signup'
          ? 'Use Google, GitHub or an email. Connect Phantom later, when you fund an agent.'
          : 'Sign in to see your agents and their vaults.'}
      </p>
    </LineText>
    {#if providers.length}
      <div class="oauth">
        {#each providers as p (p)}
          <LineText>
            <ButtonPositional on_close={() => oauthStart(p)}>
              <img class="ic ic-{p}" src="/icons/{p}-icon.svg" alt="" width="20" height="20" />Continue with {labels[p]}
            </ButtonPositional>
          </LineText>
        {/each}
      </div>
      <LineText><p class="muted">Or use an email and password</p></LineText>
    {/if}
    <form bind:this={form} onsubmit={(e) => { e.preventDefault(); submit(); }} novalidate>
      <label class="field">
        <span>Email</span>
        <input type="email" autocomplete="email" bind:value={email} aria-invalid={!!emailError} aria-describedby="email-error" />
        {#if emailError}<span id="email-error" class="field-error">{emailError}</span>{/if}
      </label>
      <label class="field">
        <span>Password</span>
        <input type="password" autocomplete={mode === 'signup' ? 'new-password' : 'current-password'} bind:value={password} aria-invalid={!!passwordError} aria-describedby="password-error" />
        {#if passwordError}<span id="password-error" class="field-error">{passwordError}</span>{/if}
      </label>
      <button type="submit" class="visually-hidden" tabindex="-1">Submit</button>
    </form>
    {#if error}<p class="notice error" role="alert">{error}</p>{/if}
    <LineText>
      <ButtonPositional on_close={submit} disabled={busy}>{mode === 'signup' ? 'Create account' : 'Sign in'}{busy ? '…' : ''}</ButtonPositional>
    </LineText>
    <LineText>
      {#if mode === 'signup'}<Go href="/login">Sign in instead</Go>{:else}<Go href="/signup">Create an account</Go>{/if}
    </LineText>
  </main>
</Document>

<style>
  .oauth { margin: calc(var(--min-box) / 2) 0 calc(var(--min-box) / 4); }
  .ic { width: .6em; height: .6em; vertical-align: -.05em; margin-right: .45em; }
  :global(:root[data-theme='dark']) .ic-github { filter: invert(1); }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme='light'])) .ic-github { filter: invert(1); } }
</style>
