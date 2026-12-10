// The signed-in account, shared by the top bar and pages. Loaded once per
// session token, so signing out or in as someone else reloads it.
import { api, session, type Me } from './api';

export const account = $state<{ me: Me | null; loaded: boolean }>({ me: null, loaded: false });
let loadedFor: string | null = null;
let loading: Promise<Me | null> | null = null;

export function loadMe(): Promise<Me | null> {
  const token = session.token;
  if (!token) {
    account.me = null;
    account.loaded = true;
    loadedFor = null;
    loading = null;
    return Promise.resolve(null);
  }
  if (loading && loadedFor === token) return loading;
  loadedFor = token;
  loading = api.me().then(
    (me) => (account.me = me),
    () => (account.me = null)
  ).finally(() => (account.loaded = true));
  return loading;
}
