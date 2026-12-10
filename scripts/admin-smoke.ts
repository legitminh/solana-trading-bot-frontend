// Market watch + admin, end to end in Chrome against the market and OAuth mocks.
// Start the API with:
//   ADMIN_EMAILS=boss@test.example HELIUS_API_KEY=mock HELIUS_API_URL=http://localhost:8092 \
//   HELIUS_RPC_URL=http://localhost:8092/rpc JUPITER_API_URL=http://localhost:8092 BINANCE_DATA_URL=http://localhost:8092 \
//   DISCOVERY_SECS=0 WATCH_SECS=3 POLL_SECS=2 PROMOTE_MIN_USD=1000 PROMOTE_PER_DAY=5 \
//   GOOGLE_CLIENT_ID=mock-g GOOGLE_CLIENT_SECRET=mock-secret GOOGLE_AUTH_URL=http://localhost:8091/g/authorize \
//   GOOGLE_TOKEN_URL=http://localhost:8091/g/token GOOGLE_API_URL=http://localhost:8091/g/userinfo agent-server
//   node scripts/admin-smoke.ts   (TEST_DB=agent_test when the API uses a separate test database)
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { startMarketMock, wallets, addr } from './market-mock.ts';

const app = 'http://localhost:5180';
const api = 'http://localhost:8080';
const ADMIN = 'boss@test.example';
mkdirSync('shots/admin', { recursive: true });
const step = (s: string) => console.log(`▸ ${s}`);
function assert(ok: unknown, msg: string) { if (!ok) throw new Error(`assertion failed: ${msg}`); console.log(`  ✓ ${msg}`); }
const shot = (p: Page, n: string) => p.screenshot({ path: `shots/admin/${n}.png` });
const see = (p: Page, text: string | RegExp, timeout = 30_000) => p.getByText(text).first().waitFor({ timeout });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (r: Response) => r.json();
const post = (path: string, body: unknown, token?: string) => fetch(api + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const get = (path: string, token?: string) => fetch(api + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
const inject = (b: object) => fetch('http://localhost:8092/_inject', { method: 'POST', body: JSON.stringify(b) }).then(json);

// Minimal Google stand-in (PKCE + client secret checked like the real one).
let nextUser = { sub: 'g-boss', email: ADMIN };
const codes = new Map<string, { challenge: string; who: typeof nextUser }>();
const tokens = new Map<string, typeof nextUser>();
const google = createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost:8091');
  const send = (s: number, b: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
  if (url.pathname === '/g/authorize') {
    const back = new URL(url.searchParams.get('redirect_uri')!);
    const code = randomBytes(8).toString('hex');
    codes.set(code, { challenge: url.searchParams.get('code_challenge')!, who: nextUser });
    back.searchParams.set('code', code);
    back.searchParams.set('state', url.searchParams.get('state')!);
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (url.pathname === '/g/token') {
    let body = '';
    for await (const c of req) body += c;
    const f = new URLSearchParams(body);
    const e = codes.get(f.get('code') ?? '');
    if (!e || createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== e.challenge || f.get('client_secret') !== 'mock-secret') return send(400, { error: 'invalid_grant' });
    const t = randomBytes(8).toString('hex');
    tokens.set(t, e.who);
    return send(200, { access_token: t });
  }
  const who = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
  if (url.pathname === '/g/userinfo' && who) return send(200, { sub: who.sub, email: who.email, email_verified: true });
  send(404, {});
});
await new Promise<void>((r) => google.listen(8091, r));
const market = await startMarketMock().catch(() => null);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  step('seed tracked wallets');
  const seed = (await post('/api/auth/signup', { email: `seed-${Date.now()}@test.example`, password: 'correct horse battery' }).then(json)).token;
  for (const [label, address] of Object.entries(wallets)) await post('/api/wallets', { address, label }, seed);
  for (let i = 0; i < 60; i++) {
    const b = await get('/api/leaderboard?per_page=50').then(json);
    if (b.items.filter((r: { sync_state: string }) => r.sync_state === 'ready').length >= 4) break;
    await sleep(1000);
  }

  // Start from no admin account and no discovered wallets, so the squatting check and
  // the daily promotion cap (PROMOTE_PER_DAY) start fresh on every run.
  execFileSync('docker', ['compose', '-f', '../solana-trading-bot-backend/docker-compose.yml', 'exec', '-T', 'db', 'psql', '-U', 'agent', '-d', process.env.TEST_DB ?? 'agent', '-c',
    `DELETE FROM users WHERE email = '${ADMIN}'; DELETE FROM wallets WHERE origin = 'discovered';`], { stdio: 'ignore' });

  step('admin needs a verified sign-in');
  // Someone registers the admin address with a password before the real owner shows up.
  const squat = await post('/api/auth/signup', { email: ADMIN, password: 'squatter password 1' }).then(json);
  assert(squat.token, 'a password account can be made with the admin address');
  assert((await get('/api/admin/stats', squat.token)).status === 403, 'but a password session is refused admin access');
  assert((await get('/api/me', squat.token).then(json)).is_admin === false, '/api/me says not admin');

  step('owner signs in with google');
  await page.goto(`${app}/login`);
  await page.getByRole('button', { name: /continue with google/i }).click();
  await page.waitForURL('**/portfolio');
  assert((await get('/api/me', squat.token)).status === 401, "the squatter's session was ended");
  const relogin = await post('/api/auth/login', { email: ADMIN, password: 'squatter password 1' }).then(json);
  assert(String(relogin.error).includes('signs in with Google or GitHub'), "and the squatter's password no longer works");
  await see(page, 'admin');
  assert(/admin/.test(await page.locator('header.topbar').innerText()), 'top bar shows admin');

  step('discovery records trades and finds wallets');
  const whale = addr('whale-' + Date.now());
  const minnow = addr('minnow-' + Date.now());
  await inject({ wallet: whale, side: 'buy', mint: addr('w-mint-' + Date.now()), sol: 12, tokens: 5000 });   // ~$1,900
  await inject({ wallet: minnow, side: 'buy', mint: addr('m-mint-' + Date.now()), sol: 0.1, tokens: 50 });  // ~$16
  await inject({ wallet: wallets.steady, side: 'buy', mint: addr('s-mint-' + Date.now()), sol: 4, tokens: 1000 });
  await page.getByRole('button', { name: /admin$/ }).click();
  await page.waitForURL('**/admin');
  await see(page, 'all tracked trades');
  await page.getByRole('button', { name: /run discovery now$/ }).click();
  await see(page, /wallets? promoted/);
  const note = await page.locator('.notice.ok').innerText();
  assert(/[1-9]\d* wallets? promoted/.test(note), `discovery result: ${note}`);
  await page.waitForTimeout(1500);
  const text = await page.locator('main').innerText();
  assert(/✓ shown/.test(text), 'the qualifying wallet’s trade is marked shown');
  assert(/wallet not tracked/.test(text), 'the small unknown wallet’s trade says why it is hidden');
  assert(/history loading|younger than 365 days|no stats yet/.test(text), 'the promoted whale is being evaluated');
  await shot(page, '01-admin');

  step('filter to trades shown on home');
  await page.getByText('show:').first().click();
  await page.getByRole('button', { name: /shown on home$/ }).click();
  await page.waitForTimeout(1500);
  const shownOnly = await page.locator('tbody').last().innerText();
  assert(!/wallet not tracked/.test(shownOnly) && /✓ shown/.test(shownOnly), 'filter keeps only shown trades');

  step('the watcher hears a qualifying wallet without discovery');
  const watched = addr('watched-mint-' + Date.now());
  await inject({ wallet: wallets.steady, side: 'sell', mint: watched, sol: 3, tokens: 400 });
  let viaWatch = false;
  const admin = await page.evaluate(() => localStorage.getItem('tallyhand.session'));
  for (let i = 0; i < 20 && !viaWatch; i++) {
    await sleep(1000);
    const t = await get('/api/admin/trades?per_page=50', admin!).then(json);
    // A paper agent left running by another test may follow this wallet too, so the
    // trade can arrive as 'follow' instead; either way no discovery run was needed.
    viaWatch = t.items.some((r: { mint: string; source: string }) => r.mint === watched && r.source !== 'discovery');
  }
  assert(viaWatch, 'trade picked up by listening to the wallet, within a few seconds');

  step('home screen feed, signed out');
  const anon = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await anon.goto(app);
  await see(anon, 'live trades from top wallets');
  await see(anon, 'steady');
  const feed = await anon.locator('section[aria-labelledby="live-h"]').innerText();
  assert(/sell/.test(feed) && !feed.includes(minnow.slice(0, 4) + '…'), 'feed shows the qualifying trades and not the unknown wallet');
  await shot(anon, '02-home-feed');
  await anon.close();

  step('portfolio shows what top wallets are doing');
  await page.goto(`${app}/portfolio`);
  await see(page, 'what top wallets are doing');
  await see(page, 'steady');
  await shot(page, '03-portfolio');

  step('everyone else is turned away');
  const other = (await post('/api/auth/signup', { email: `user-${Date.now()}@test.example`, password: 'correct horse battery' }).then(json)).token;
  assert((await get('/api/admin/trades', other)).status === 403, 'non-admin API calls get 403');
  const p2 = await browser.newPage();
  await p2.goto(app);
  await p2.evaluate((t) => localStorage.setItem('tallyhand.session', t), other);
  await p2.goto(`${app}/admin`);
  await see(p2, 'admin pages need a google or github sign-in');
  assert(!/admin/.test(await p2.locator('header.topbar').innerText()), 'no admin link for non-admins');
  await p2.close();

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('ADMIN SMOKE PASS');
} catch (e) {
  await shot(page, 'failure');
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  google.close();
  market?.close();
}
