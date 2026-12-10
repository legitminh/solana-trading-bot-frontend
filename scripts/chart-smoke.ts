// The backtest chart in Chrome: toolbar, keys, pinch, clicks and drag move and
// zoom the view, and a buy/sell marker jumps to the trades it stands for.
// Needs the API with tracked wallets that traded in the last 30 days, and the app:
//   node scripts/chart-smoke.ts            (APP and API env vars override the defaults)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const app = process.env.APP ?? 'http://localhost:5180';
const api = process.env.API ?? 'http://localhost:8080';
mkdirSync('shots/chart', { recursive: true });
const step = (s: string) => console.log(`▸ ${s}`);
function assert(ok: unknown, msg: string) { if (!ok) throw new Error(`assertion failed: ${msg}`); console.log(`  ✓ ${msg}`); }
const json = (r: Response) => r.json();
const call = (token: string, m: string, path: string, body?: unknown) =>
  fetch(api + path, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) }).then(json);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors: string[] = [];
try {
  step('a copy agent with a backtest that copied trades');
  const { token } = await fetch(`${api}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `chart-${Date.now()}@test.example`, password: 'correct horse battery' }) }).then(json);
  const agent = await call(token, 'POST', '/api/agents', { name: 'chart', kind: 'copy' });
  const rules = (await call(token, 'GET', '/api/copy/defaults')).default;
  const cfg = { ...rules, require_full_history: false, window_days: 90, min_trades: 1, min_win_rate: 0, min_leader_trade_usd: 0 };
  await call(token, 'PUT', `/api/agents/${agent.id}/copy`, cfg);
  const bt = await call(token, 'POST', `/api/agents/${agent.id}/backtest`, { test_days: 30, config: cfg });
  const sim = bt.walk_forward ?? bt.picked;
  assert(sim?.recent_fills?.length > 0, `the backtest copied ${sim?.recent_fills?.length ?? 0} trades`);

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((t) => localStorage.setItem('tallyhand.session', t), token);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${app}/agents/${agent.id}`);
  await page.getByRole('button', { name: /2 backtest/ }).click();
  const chart = page.locator('figure.viz-root').first();
  const svg = chart.locator('svg[role="application"]');
  await svg.waitFor();
  const range = () => chart.locator('.range').innerText();
  const full = await range();
  assert(!/of \d+ days/.test(full), `starts showing everything (${full})`);

  step('toolbar: zoom in, scroll, fit');
  await chart.getByRole('button', { name: /\+$/ }).click();
  const zoomed = await range();
  assert(/of \d+ days/.test(zoomed) && zoomed !== full, `+ zooms in (${zoomed})`);
  await chart.getByRole('button', { name: /←$/ }).click();
  assert((await range()) !== zoomed, `← scrolls back (${await range()})`);
  await chart.getByRole('button', { name: /fit$/ }).click();
  assert((await range()) === full, 'fit shows everything again');

  step('keys on the focused chart');
  await svg.focus();
  await page.keyboard.press('+');
  const keyed = await range();
  assert(keyed !== full, `+ key zooms in (${keyed})`);
  await page.keyboard.press('ArrowLeft');
  assert((await range()) !== keyed, 'left arrow scrolls');
  await page.keyboard.press('0');
  assert((await range()) === full, '0 fits');

  step('pinch and swipe on a touchpad');
  const box = (await svg.boundingBox())!;
  const cx = box.x + box.width * 0.4, cy = box.y + box.height * 0.5;
  await page.mouse.move(cx, cy);
  await page.evaluate(([x, y]) => {
    const el = document.querySelector('figure.viz-root svg[role="application"]')!;
    el.dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true }));
  }, [cx, cy]);
  const pinched = await range();
  assert(pinched !== full, `pinch zooms in (${pinched})`);
  const pageTop = await page.evaluate(() => window.scrollY);
  await page.evaluate(([x, y]) => {
    const el = document.querySelector('figure.viz-root svg[role="application"]')!;
    el.dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaX: 200, deltaY: 0, bubbles: true, cancelable: true }));
  }, [cx, cy]);
  assert((await range()) !== pinched && (await page.evaluate(() => window.scrollY)) === pageTop, 'a sideways swipe scrolls the chart, not the page');

  step('click zooms in, right-click zooms out, drag scrolls');
  await chart.getByRole('button', { name: /fit$/ }).click();
  // An empty spot near the top of the plot, away from the lines and markers.
  await page.mouse.click(box.x + box.width * 0.3, box.y + 6);
  const clicked = await range();
  assert(clicked !== full, `click zooms in (${clicked})`);
  await page.mouse.click(box.x + box.width * 0.3, box.y + 6, { button: 'right' });
  assert((await range()) !== clicked, `right-click zooms out (${await range()})`);
  await page.mouse.click(box.x + box.width * 0.3, box.y + 6);
  const before = await range();
  await page.mouse.move(box.x + box.width * 0.5, box.y + 6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + 6, { steps: 8 });
  await page.mouse.up();
  const dragged = await range();
  assert(dragged !== before && /of \d+ days/.test(dragged), `drag scrolls without zooming (${before} → ${dragged})`);
  await chart.getByRole('button', { name: /fit$/ }).click();
  await page.screenshot({ path: 'shots/chart/01-chart.png' });

  step('a marker opens the trades behind it');
  const marker = chart.locator('path.mk.pick').last();
  const label = await marker.getAttribute('aria-label');
  await marker.click();
  const why = page.locator('.why').first();
  await why.waitFor();
  assert(/what the agent copied on/.test(await why.innerText()), `the marker (${label}) shows what was copied`);
  assert(await why.getByRole('button', { name: /their transaction/ }).count() > 0, "it links the leader's transaction");
  const rows = page.locator('tr.picked');
  assert(await rows.count() > 0, `${await rows.count()} row(s) highlighted on the right page`);
  const inView = await page.waitForFunction(() => { const r = document.querySelector('.why')!.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }, undefined, { timeout: 3000 }).then(() => true, () => false);
  assert(inView, 'scrolled into view');
  await page.screenshot({ path: 'shots/chart/02-picked.png' });

  step('phone width');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scrolling');

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('CHART SMOKE PASS');
} catch (e) {
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
