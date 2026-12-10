// Google/GitHub sign-in against a local mock provider (checks PKCE and the
// client secret like the real ones). Start the API with the mock's URLs, e.g.:
//   GOOGLE_CLIENT_ID=mock-g GOOGLE_CLIENT_SECRET=mock-secret \
//   GOOGLE_AUTH_URL=http://localhost:8091/g/authorize GOOGLE_TOKEN_URL=http://localhost:8091/g/token \
//   GOOGLE_API_URL=http://localhost:8091/g/userinfo \
//   GITHUB_CLIENT_ID=mock-gh GITHUB_CLIENT_SECRET=mock-secret \
//   GITHUB_AUTH_URL=http://localhost:8091/gh/authorize GITHUB_TOKEN_URL=http://localhost:8091/gh/token \
//   GITHUB_API_URL=http://localhost:8091/gh  agent-server
// then: node scripts/oauth-smoke.ts
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { chromium, type Page } from 'playwright-core';

const app = 'http://localhost:5180';
const api = 'http://localhost:8080';
const SECRET = 'mock-secret';

type Who = { sub: string; email?: string; verified?: boolean; deny?: boolean };
let next: Who = { sub: '0' };
const codes = new Map<string, { challenge: string; who: Who }>();
const tokens = new Map<string, Who>();

const mock = createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost:8091');
  const [, kind, route, sub] = url.pathname.split('/'); // /g/authorize, /gh/user/emails
  const send = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (route === 'authorize') {
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('state', url.searchParams.get('state')!);
    if (next.deny) back.searchParams.set('error', 'access_denied');
    else {
      if (url.searchParams.get('code_challenge_method') !== 'S256') return send(400, { error: 'pkce required' });
      const code = randomBytes(8).toString('hex');
      codes.set(code, { challenge: url.searchParams.get('code_challenge')!, who: next });
      back.searchParams.set('code', code);
    }
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (route === 'token') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    const entry = codes.get(form.get('code') ?? '');
    codes.delete(form.get('code') ?? '');
    const verifier = form.get('code_verifier') ?? '';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (!entry || entry.challenge !== challenge || form.get('client_secret') !== SECRET) return send(400, { error: 'invalid_grant' });
    const token = randomBytes(8).toString('hex');
    tokens.set(token, entry.who);
    return send(200, { access_token: token, token_type: 'bearer' });
  }
  const who = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
  if (!who) return send(401, { error: 'bad token' });
  if (kind === 'g' && route === 'userinfo') return send(200, { sub: who.sub, email: who.email, email_verified: who.verified ?? true });
  if (kind === 'gh' && route === 'user' && !sub) return send(200, { id: Number(who.sub), login: `user${who.sub}`, email: null });
  if (kind === 'gh' && route === 'user' && sub === 'emails')
    return send(200, who.email ? [{ email: 'old@test.example', primary: false, verified: false }, { email: who.email, primary: true, verified: who.verified ?? true }] : []);
  send(404, {});
});
await new Promise<void>((r) => mock.listen(8091, r));

const step = (s: string) => console.log(`▸ ${s}`);
function assert(ok: unknown, msg: string) { if (!ok) throw new Error(`assertion failed: ${msg}`); console.log(`  ✓ ${msg}`); }
const run = Date.now();
const alice = `alice-${run}@test.example`;
const bob = `bob-${run}@test.example`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
const signOut = (p: Page) => p.evaluate(() => localStorage.clear());
async function signInWith(p: Page, provider: 'Google' | 'GitHub', who: Who, from = '/login') {
  next = who;
  await p.goto(app + from);
  await p.getByRole('button', { name: new RegExp(`continue with ${provider.toLowerCase()}`) }).click();
  await p.waitForURL(/\/(portfolio|login)/, { timeout: 20_000 });
  await p.waitForTimeout(600);
}

try {
  const cfg = await (await fetch(`${api}/api/config`)).json();
  assert(cfg.oauth_providers.includes('google') && cfg.oauth_providers.includes('github'), 'both providers enabled');

  step('a password account links to Google by verified email');
  const s = await (await fetch(`${api}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: alice, password: 'correct horse battery' }) })).json();
  await fetch(`${api}/api/agents`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.token}` }, body: JSON.stringify({ name: 'alpha' }) });
  await signInWith(page, 'Google', { sub: `g-${run}`, email: alice.toUpperCase() });
  assert(page.url().endsWith('/portfolio'), 'landed on the portfolio');
  assert(await page.getByText(alice).count(), 'signed in as the same account');
  await page.goto(`${app}/agents`);
  await page.getByText('alpha').first().waitFor();
  assert(true, 'its agent is there');
  assert(!page.url().includes('token='), 'token is not left in the address bar');

  step('GitHub creates a new account, then signs back into it');
  await signOut(page);
  await signInWith(page, 'GitHub', { sub: String(run % 1e9), email: bob }, '/signup');
  await page.getByText('nothing is invested yet').waitFor();
  assert(await page.getByText(bob).count(), 'new account uses the primary verified email');
  await signOut(page);
  await signInWith(page, 'GitHub', { sub: String(run % 1e9), email: `changed-${bob}` });
  assert(await page.getByText(bob).count(), 'same GitHub id returns to the same account');

  step('refusals');
  await signOut(page);
  await signInWith(page, 'GitHub', { sub: String((run + 1) % 1e9) });
  await page.getByText('has no verified email').waitFor();
  assert(page.url().includes('/login'), 'no verified email is refused');
  await signInWith(page, 'Google', { sub: `g-x-${run}`, email: `x-${run}@test.example`, verified: false });
  await page.getByText('has no verified email').waitFor();
  assert(true, 'unverified Google email is refused');
  await signInWith(page, 'GitHub', { sub: '1', deny: true });
  await page.getByText('GitHub sign-in was cancelled').waitFor();
  assert(true, 'cancelling at the provider shows a message');
  await page.goto(`${api}/api/auth/google/callback?code=abc&state=forged`);
  await page.waitForURL(/\/login/);
  await page.getByText('expired').waitFor();
  assert(true, 'a forged state is refused');
  const pw = await fetch(`${api}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: bob, password: 'anything at all' }) });
  assert((await pw.json()).error?.includes('signs in with Google or GitHub'), 'password login on a GitHub-only account explains why');

  await page.goto(`${app}/login`);
  await page.getByRole('button', { name: /continue with github/ }).waitFor();
  await page.screenshot({ path: 'shots/flow/10-login-oauth.png' });
  console.log('OAUTH SMOKE PASS');
} catch (e) {
  await page.screenshot({ path: 'shots/flow/oauth-failure.png' });
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  mock.close();
}
