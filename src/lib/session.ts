import { goto } from '$app/navigation';
import { api, session } from './api';

/** Sends signed-out visitors to the sign-in page. */
export async function requireUser() {
  if (!session.token) { await goto('/login'); return null; }
  try { return await api.me(); } catch { await goto('/login'); return null; }
}

export async function signOut() {
  try { await api.logout(); } catch { /* already gone */ }
  session.set(null);
  await goto('/');
}
