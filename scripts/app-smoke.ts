// The signed-out intro, sign-in, portfolio, agents and settings flow in Chrome,
// plus the Keyflow checks (keypath navigation, persistent settings, touch default,
// menus as pages, no sideways scrolling). Run the API against the market mock:
//   HELIUS_API_KEY=mock HELIUS_API_URL=http://localhost:8092 JUPITER_API_URL=http://localhost:8092 \
//   BINANCE_DATA_URL=http://localhost:8092 POLL_SECS=2 agent-server
//   node scripts/app-smoke.ts
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { startMarketMock, wallets, addr } from './market-mock.ts';

const app = 'http://localhost:5180';
const api = 'http://localhost:8080';
mkdirSync('shots/app', { recursive: true });
const step = (s: string) => console.log(`▸ ${s}`);
function assert(ok: unknown, msg: string) { if (!ok) throw new Error(`assertion failed: ${msg}`); console.log(`  ✓ ${msg}`); }
const shot = (p: Page, n: string) => p.screenshot({ path: `shots/app/${n}.png` });
const see = (p: Page, text: string | RegExp, timeout = 30_000) => p.getByText(text).first().waitFor({ timeout });
const button = (p: Page, name: RegExp) => p.getByRole('button', { name }).first();
/** Types a control's keypath, the way a keyboard user presses it. */
async function typeKeypath(p: Page, name: RegExp) {
  const route = (await button(p, name).locator('.pending_route, .route').first().innerText()).trim();
  await p.keyboard.type(route);
}
const noSideways = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

let mock: Awaited<ReturnType<typeof startMarketMock>> | null = null;
try { mock = await startMarketMock(); } catch { /* already running */ }
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));

try {
  // Track the mock wallets so the leaderboard has data.
  const seed = await (await fetch(`${api}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `seed-${Date.now()}@test.example`, password: 'correct horse battery' }) })).json();
  for (const [label, address] of Object.entries(wallets))
    await fetch(`${api}/api/wallets`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${seed.token}` }, body: JSON.stringify({ address, label }) });
  for (let i = 0; i < 60; i++) {
    const b = await (await fetch(`${api}/api/leaderboard?per_page=50`)).json();
    if (b.items.filter((r: { sync_state: string }) => r.sync_state === 'ready').length >= 4) break;
    await page.waitForTimeout(1000);
  }

  step('intro, signed out');
  await page.goto(app);
  await see(page, 'top wallets by volume');
  await see(page, 'steady');
  const text = await page.locator('main').innerText();
  assert(!/\brocket\b/.test(text) && !/\bloser\b/.test(text), 'default rule leaves out the 70-day-old wallet and the losing one');
  assert(/at least 1 year of history/.test(text) && /20% or more/.test(text) && /\$10,000/.test(text), 'the rule is stated in plain words');
  const topText = await page.locator('header.topbar').innerText();
  assert(/sign in/.test(topText) && !/portfolio/.test(topText), 'top bar before sign-in: sign in only');
  assert((await page.locator('.route, .pending_route').count()) > 0, 'keypaths shown on a computer by default');
  assert(await noSideways(page), 'no sideways scrolling');
  await shot(page, '01-intro');

  step('keyboard: sign in by keypath, then sign up');
  await typeKeypath(page, /sign in$/);
  await page.waitForURL('**/login');
  await button(page, /create an account$/).click();
  await page.waitForURL('**/signup');
  await page.getByLabel('email').fill(`app-${Date.now()}@test.example`);
  await page.getByLabel('password').fill('correct horse battery');
  await button(page, /create account$/).click();
  await page.waitForURL('**/portfolio');
  const bar = await page.locator('header.topbar').innerText();
  assert(/portfolio/.test(bar) && /agents/.test(bar) && /settings/.test(bar) && !/sign in/.test(bar), 'top bar after sign-in: portfolio, agents, settings');
  await see(page, 'nothing is invested yet');
  await shot(page, '02-portfolio-empty');

  step('a paper agent fills the portfolio and history');
  const token = await page.evaluate(() => localStorage.getItem('tallyhand.session'));
  const call = (m: string, path: string, body?: unknown) => fetch(api + path, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) }).then((r) => r.json());
  const agent = await call('POST', '/api/agents', { name: 'copier', kind: 'copy' });
  const defaults = await call('GET', '/api/copy/defaults');
  await call('PUT', `/api/agents/${agent.id}/copy`, { ...defaults.default, min_trades: 5, leaders: [{ wallet: wallets.steady, weight: 1 }], max_leaders: 1, sizing_value: 40, max_trade_usd: 50 });
  await call('POST', `/api/agents/${agent.id}/paper/start`);
  await page.waitForTimeout(3000);
  const mint = addr('app-live-' + Date.now());
  await fetch('http://localhost:8092/_inject', { method: 'POST', body: JSON.stringify({ wallet: wallets.steady, side: 'buy', mint, sol: 4, tokens: 1000 }) });
  await page.waitForTimeout(5000);
  await fetch('http://localhost:8092/_inject', { method: 'POST', body: JSON.stringify({ wallet: wallets.steady, side: 'sell', mint, sol: 6, tokens: 1000 }) });
  await page.waitForTimeout(5000);
  await page.reload();
  await see(page, 'paper money');
  await see(page, 'transaction history');
  const hist = await page.locator('main').innerText();
  assert(/\bbuy\b/.test(hist) && /\bsell\b/.test(hist), 'history lists the copied buy and sell');
  assert(!/real funds/.test(hist), 'paper money is not shown as real funds');
  await shot(page, '03-portfolio');

  step('agents page and a menu as a page');
  await typeKeypath(page, /^.{0,3}agents$/);
  await page.waitForURL('**/agents');
  await see(page, 'copier');
  await shot(page, '04-agents');
  await button(page, /open agent$/).click();
  await page.waitForURL('**/agents/*');
  await button(page, /1 config$/).click();
  await page.getByText('detail:').first().click();
  const overlay = page.locator('.subkeyframe-overlay');
  await overlay.first().waitFor();
  const box = await overlay.first().boundingBox();
  assert(box && box.x <= 1 && box.width >= 1270, 'the menu covers the full width');
  await shot(page, '05-menu');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  assert((await overlay.count()) === 0, 'Escape closes the menu');
  await shot(page, '06-agent');

  step('settings persist');
  await page.goto(`${app}/settings`);
  await see(page, 'color theme');
  await button(page, /^.{0,3}dark$/).click();
  await button(page, /larger × 1\.25$/).click();
  await button(page, /^.{0,3}hide$/).click();
  await shot(page, '07-settings');
  const saved = await page.evaluate(() => ({ theme: localStorage.getItem('tallyhand:theme_id'), size: localStorage.getItem('tallyhand:min_box'), keys: localStorage.getItem('tallyhand:keypath_visible') }));
  assert(saved.theme !== null && saved.size === '50' && saved.keys === 'false', `saved under tallyhand: (${JSON.stringify(saved)})`);
  await page.reload();
  await see(page, 'color theme');
  assert((await page.locator('.route').count()) === 0, 'keypaths stay hidden after reload');
  assert(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--min-box').trim()) === '50px', 'size stays 50px after reload');
  await page.evaluate(() => { localStorage.removeItem('tallyhand:min_box'); localStorage.removeItem('tallyhand:keypath_visible'); localStorage.removeItem('tallyhand:theme_id'); });

  step('sign out');
  await page.reload();
  await button(page, /^.{0,3}sign out$/).click();
  await button(page, /yes, sign out$/).click();
  await page.waitForURL(app + '/');
  assert(/sign in/.test(await page.locator('header.topbar').innerText()), 'back to the intro, signed out');

  step('phone');
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p2 = await phone.newPage();
  await p2.goto(app);
  await see(p2, 'top wallets by volume');
  assert((await p2.locator('.route').count()) === 0, 'keypaths hidden on touch by default');
  assert(await noSideways(p2), 'no sideways scrolling at 390');
  await shot(p2, '08-intro-390');
  await p2.close();

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('APP SMOKE PASS');
} catch (e) {
  await shot(page, 'failure');
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  mock?.close();
}
