import { goto } from '$app/navigation';
import { api, session } from './api';
import { loadMe } from './me.svelte';

/** Sends signed-out visitors to the sign-in page. */
export async function requireUser() {
  if (!session.token) { await goto('/login'); return null; }
  const me = await loadMe();
  if (!me) await goto('/login');
  return me;
}

export async function signOut() {
  try { await api.logout(); } catch { /* already gone */ }
  session.set(null);
  await goto('/');
}
