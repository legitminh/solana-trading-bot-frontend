// The copy-trading UI in Chrome against the market mock (run the API as for copy-smoke.ts).
//   node scripts/copy-ui-smoke.ts
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { startMarketMock, wallets, addr } from './market-mock.ts';

const app = 'http://localhost:5180';
const api = 'http://localhost:8080';
mkdirSync('shots/copy', { recursive: true });
const step = (s: string) => console.log(`▸ ${s}`);
const shot = (p: Page, n: string, full = false) => p.screenshot({ path: `shots/copy/${n}.png`, fullPage: full });
const press = (p: Page, name: RegExp) => p.getByRole('button', { name }).first().click();
const see = (p: Page, text: string | RegExp, timeout = 30_000) => p.getByText(text).first().waitFor({ timeout });

const mock = await startMarketMock();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  // Make sure the mock wallets are tracked and synced.
  const s = await (await fetch(`${api}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `seed-${Date.now()}@test.example`, password: 'correct horse battery' }) })).json();
  for (const [label, address] of Object.entries(wallets))
    await fetch(`${api}/api/wallets`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.token}` }, body: JSON.stringify({ address, label }) });

  step('wallet rankings and detail');
  await page.goto(`${app}/wallets`);
  await see(page, 'steady');
  await shot(page, '01-rankings', true);
  await page.getByRole('link', { name: 'steady' }).first().click();
  await see(page, 'Performance');
  await page.getByRole('button', { name: /next →/ }).first().click();
  await see(page, /page 2 of/);
  await shot(page, '02-wallet', true);

  step('sign up and create a copy agent');
  await page.goto(`${app}/signup`);
  await page.getByLabel('Email').fill(`ui-copy-${Date.now()}@test.example`);
  await page.getByLabel('Password').fill('correct horse battery');
  await press(page, /Create account/);
  await page.waitForURL('**/agents');
  await press(page, /new agent/);
  await see(page, 'Copy strong wallets');
  await shot(page, '03-new-agent');
  const box = page.locator('textarea').first();
  await page.getByRole('button', { name: /Agent name/ }).first().click().catch(() => {});
  await box.fill('copier');
  await box.press('Escape');
  await press(page, /create agent/);
  await see(page, 'copy trading (paper)');
  await press(page, /open agent/);
  await page.waitForURL('**/agents/*');

  step('guided setup');
  await see(page, 'Starting point');
  await page.getByRole('button', { name: /Balanced/ }).click();
  await shot(page, '04-step1', true);
  await press(page, /next: Strong performance/);
  await see(page, 'Wallets that pass these rules today');
  await shot(page, '05-step2', true);
  await press(page, /next: Leaders and weights/);
  await page.getByLabel(/Let me choose/).check();
  await page.getByLabel('Copy steady').check();
  await page.getByLabel('Copy midway').check();
  await page.getByLabel('Split the balance').selectOption('custom');
  await shot(page, '06-step3', true);
  await press(page, /next: Trade rules/);
  await see(page, 'What this means');
  await shot(page, '07-step4', true);
  await press(page, /save and test the rules/);

  step('prove it');
  await see(page, 'Test the rules on past trades');
  await press(page, /run the test/);
  await see(page, /Wallets chosen on/, 60_000);
  await shot(page, '08-prove', true);

  step('paper trading');
  await press(page, /next: try it with paper money/);
  await press(page, /start paper trading/);
  await see(page, 'Paper trading started');
  await page.waitForTimeout(3000);
  const mint = addr('ui-live-' + Date.now());
  await fetch('http://localhost:8092/_inject', { method: 'POST', body: JSON.stringify({ wallet: wallets.steady, side: 'buy', mint, sol: 4, tokens: 1000 }) });
  await see(page, /1 buys/, 40_000);
  await fetch('http://localhost:8092/_inject', { method: 'POST', body: JSON.stringify({ wallet: wallets.steady, side: 'sell', mint, sol: 5, tokens: 1000 }) });
  await see(page, /1 sells/, 40_000);
  await shot(page, '09-paper', true);

  step('ledger');
  await page.getByRole('button', { name: /4 Ledger/ }).click();
  await press(page, /verify the ledger/);
  await see(page, /entries verified/);
  await shot(page, '10-ledger', true);

  step('advanced mode with a script');
  await page.getByRole('button', { name: /1 Set up/ }).click();
  await press(page, /stop paper trading/).catch(() => {});
  await page.getByRole('button', { name: /3 Paper trade/ }).click();
  await press(page, /stop paper trading/);
  await see(page, 'Stopped.');
  await page.getByRole('button', { name: /1 Set up/ }).click();
  await page.getByLabel(/Advanced, every setting/).check();
  await page.getByLabel('Strategy').selectOption('script');
  await page.getByLabel('Script (Rhai)').fill('fn on_signal(signal, book, plan) {\n  if signal.side == "buy" && signal.leader_win_rate < 0.55 { return false; }\n}');
  await press(page, /check script on sample signals/);
  await see(page, 'Script decided');
  await shot(page, '11-advanced', true);

  step('phone');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /2 Prove it/ }).click();
  await page.waitForTimeout(500);
  await shot(page, '12-prove-390', true);
  await page.goto(`${app}/docs/strategies`);
  await see(page, 'Copy trading guide');
  await shot(page, '13-docs-390');

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('COPY UI SMOKE PASS');
} catch (e) {
  await shot(page, 'failure', true);
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  mock.close();
}
