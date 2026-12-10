<!-- Landing spot after Google/GitHub sign-in: the server puts the session token
     (or an error) in the URL fragment, which never leaves the browser. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { Document, LineText } from '@legitminh/keyflow';
  import { session } from '../../../lib/api';

  let message = $state('signing you in…');

  onMount(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname); // drop the token from the address bar
    const token = params.get('token');
    if (token) {
      session.set(token);
      goto('/portfolio', { replaceState: true });
    } else {
      message = params.get('error') ?? 'sign-in did not finish.';
      goto(`/login?error=${encodeURIComponent(message)}`, { replaceState: true });
    }
  });
</script>

<svelte:head><title>Signing in · Tallyhand</title></svelte:head>
<Document>
  <main class="page"><LineText><p class="muted">{message}</p></LineText></main>
</Document>
