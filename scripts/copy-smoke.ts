// Copy trading end to end against the market mock. Start the API with:
//   HELIUS_API_KEY=mock HELIUS_API_URL=http://localhost:8092 JUPITER_API_URL=http://localhost:8092 \
//   BINANCE_DATA_URL=http://localhost:8092 POLL_SECS=2 agent-server
// then: node scripts/copy-smoke.ts   (it starts the mock itself)
import { execFileSync } from 'node:child_process';
import { startMarketMock, wallets, addr } from './market-mock.ts';

const api = process.env.API ?? 'http://localhost:8080';
let token = '';
async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(api + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
  return json as T;
}
const step = (s: string) => console.log(`\n▸ ${s}`);
function assert(ok: unknown, msg: string) { if (!ok) throw new Error(`assertion failed: ${msg}`); console.log(`  ✓ ${msg}`); }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(f: () => Promise<T>, ok: (v: T) => boolean, what: string, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (ok(v)) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(1000); }
}
const inject = (b: object) => fetch('http://localhost:8092/_inject', { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());

// Reuse a mock that is already running (e.g. `node scripts/market-mock.ts`).
const mock = await startMarketMock().catch(() => null);
try {
  step('track four wallets and sync their history');
  token = (await call('POST', '/api/auth/signup', { email: `copy-${Date.now()}@test.example`, password: 'correct horse battery' })).token;
  for (const [label, address] of Object.entries(wallets)) await call('POST', '/api/wallets', { address, label });
  const bad = await call('POST', '/api/wallets', { address: 'not-a-wallet' }).then(() => 'ok', (e: Error) => e.message);
  assert(bad.includes('400'), 'rejects a malformed address');
  await until(() => call('GET', '/api/leaderboard?window=90&per_page=50'), (b) => b.items.filter((i: any) => Object.values(wallets).includes(i.address) && i.sync_state === 'ready').length === 4, 'wallets to sync');
  assert(true, 'all four synced');

  step('leaderboard: what counts as strong');
  const row = (b: any, w: string) => b.items.find((i: any) => i.address === w);
  const loose = await call('GET', '/api/leaderboard?window=180&full=false&rank=pnl&per_page=50');
  const strict = await call('GET', '/api/leaderboard?window=180&full=true&rank=pnl&per_page=50');
  assert(row(loose, wallets.rocket) && row(loose, wallets.rocket).full_history === false, 'young wallet listed without full history when the toggle is off');
  assert(!row(strict, wallets.rocket), 'full-history toggle removes the 70-day-old wallet from the 6-month ranking');
  assert(strict.excluded_young >= 1, `the response says how many were left out (${strict.excluded_young})`);
  const ranked = strict.items.filter((i: any) => Object.values(wallets).includes(i.address)).map((i: any) => i.label);
  assert(ranked[0] === 'steady' && ranked.indexOf('loser') > ranked.indexOf('steady'), `6-month ranking: ${ranked.join(' > ')}`);
  assert(row(strict, wallets.loser).pnl_usd < 0, 'the loser shows negative PnL');
  const year = await call('GET', '/api/leaderboard?window=365&full=true&per_page=50');
  assert(!row(year, wallets.midway), '9-month-old wallet is excluded from the 1-year ranking');
  const filtered = await call('GET', '/api/leaderboard?window=180&min_win_rate=0.6&per_page=50');
  assert(!row(filtered, wallets.loser) && row(filtered, wallets.steady), 'minimum win rate filters');
  const p1 = await call('GET', '/api/leaderboard?window=90&per_page=5&page=1');
  assert(p1.items.length <= 5 && p1.total >= 4, `paginates (${p1.total} total)`);

  step('wallet detail with paginated trades');
  const d = await call('GET', `/api/wallets/${wallets.steady}?per_page=25&page=2`);
  assert(d.stats.length === 3 && d.trades.items.length === 25 && d.trades.total > 200, `3 windows, page 2 of ${d.trades.total} trades`);
  assert(d.stats.find((s: any) => s.window_days === 365).full_history, 'steady has a full year of history');

  step('copy agent: rules, script check, walk-forward backtest');
  const agent = await call('POST', '/api/agents', { name: 'copycat', kind: 'copy' });
  assert(agent.kind === 'copy', 'copy agent created');
  const defaults = await call('GET', '/api/copy/defaults');
  assert(defaults.presets.length === 3, 'beginner presets offered');
  const script = 'fn on_signal(signal, book, plan) {\n  if signal.side == "buy" && signal.leader_win_rate < 0.6 { return false; }\n  ()\n}';
  const check = await call('POST', '/api/copy/check-script', { script });
  assert(check.ok && check.runs.length === 3, 'script compiles and runs on sample signals');
  const badScript = await call('POST', '/api/copy/check-script', { script: 'fn on_signal(a) { 1 }' });
  assert(!badScript.ok, 'a script without the right entry point is rejected');
  const cfg = { ...defaults.default, window_days: 180, require_full_history: true, max_leaders: 2, min_trades: 10, min_leader_trade_usd: 100, sizing: 'fixed_usd', sizing_value: 20, max_trade_usd: 50, starting_usd: 1000, strategy: 'script', script };
  await call('PUT', `/api/agents/${agent.id}/copy`, cfg);
  const invalid = await call('PUT', `/api/agents/${agent.id}/copy`, { ...cfg, window_days: 30 }).then(() => 'ok', (e: Error) => e.message);
  assert(invalid.includes('window must be'), 'invalid rules are refused with a reason');
  const bt = await call('POST', `/api/agents/${agent.id}/backtest`, { test_days: 90 });
  const wf = bt.walk_forward;
  assert(wf, 'walk-forward result');
  const chosen = wf.leaders.map((l: any) => l.wallet);
  assert(!chosen.includes(wallets.rocket) && chosen.includes(wallets.steady), 'leaders were chosen with data from 90 days ago: the young wallet was not eligible');
  assert(wf.curve.length >= 90 && typeof wf.benchmark_return_pct === 'number', `daily curve and SOL benchmark (strategy ${wf.return_pct.toFixed(1)}% vs SOL ${wf.benchmark_return_pct.toFixed(1)}%)`);
  assert(wf.buys > 0 && wf.sells > 0, `${wf.buys} buys, ${wf.sells} sells copied; ${Object.values(wf.skipped).reduce((a: number, b: any) => a + b, 0)} signals skipped`);
  assert((await call('GET', `/api/agents/${agent.id}/backtest`)).result.walk_forward, 'latest backtest is stored');

  step('paper trading on live signals');
  const started = await call('POST', `/api/agents/${agent.id}/paper/start`);
  const leaders = started.leaders.map((l: any) => l.wallet);
  assert(leaders.includes(wallets.steady) && !leaders.includes(wallets.rocket), 'auto-picked today\'s top wallets under the rules');
  await sleep(3000);
  const mint = addr('live-mint-' + Date.now());
  await inject({ wallet: wallets.steady, side: 'buy', mint, sol: 4, tokens: 1000 });     // ~$600: copied
  await inject({ wallet: wallets.steady, side: 'buy', mint: addr('tiny' + Date.now()), sol: 0.2, tokens: 10 }); // ~$30: skipped
  const ledger1 = await until(() => call('GET', `/api/agents/${agent.id}/ledger?per_page=50`), (l) => l.items.some((e: any) => e.kind === 'buy') && l.items.some((e: any) => e.kind === 'skip'), 'buy and skip in the ledger');
  const buy = ledger1.items.find((e: any) => e.kind === 'buy');
  assert(Math.abs(buy.usd - 20) < 1e-6 && buy.price_source === 'jupiter', `copied $20 at the live price (${buy.price_usd.toFixed(4)})`);
  assert(ledger1.items.find((e: any) => e.kind === 'skip').note.includes('under $100'), 'small leader trade skipped with its reason');
  await inject({ wallet: wallets.steady, side: 'sell', mint, sol: 6, tokens: 1000 });   // +50%: sell all
  const ledger2 = await until(() => call('GET', `/api/agents/${agent.id}/ledger?per_page=50`), (l) => l.items.some((e: any) => e.kind === 'sell'), 'sell in the ledger');
  const sell = ledger2.items.find((e: any) => e.kind === 'sell');
  assert(/realized \$\d/.test(sell.note), `sold with a profit (${sell.note})`);
  const summary = await until(() => call('GET', `/api/agents/${agent.id}/paper`), (s) => s.curve.length >= 2, 'equity snapshots');
  assert(summary.equity_usd > 1000 && summary.realized_usd > 0, `equity $${summary.equity_usd.toFixed(2)} on $1000, benchmark ${summary.benchmark_return_pct?.toFixed(2)}%`);

  step('tamper-evident ledger');
  let v = await call('GET', `/api/agents/${agent.id}/ledger/verify`);
  assert(v.ok, v.message);
  const exported = await call('GET', `/api/agents/${agent.id}/ledger/export`);
  assert(exported.entries.length === v.entries && exported.agent_pubkey, 'export includes every entry and the agent key');
  const exportFile = `${process.env.TMPDIR ?? '/tmp'}/tallyhand-ledger-test.json`;
  (await import('node:fs')).writeFileSync(exportFile, JSON.stringify(exported));
  const independent = execFileSync('node', ['../solana-trading-bot-backend/scripts/verify-ledger.mjs', exportFile]).toString();
  assert(independent.includes('entries verified'), `independent verifier agrees: ${independent.split('\n')[0]}`);
  const conflict = await call('PUT', `/api/agents/${agent.id}/copy`, cfg).then(() => 'ok', (e: Error) => e.message);
  assert(conflict.includes('409'), 'rules are locked while paper trading');
  await call('POST', `/api/agents/${agent.id}/paper/stop`);
  execFileSync('docker', ['compose', '-f', '../solana-trading-bot-backend/docker-compose.yml', 'exec', '-T', 'db', 'psql', '-U', 'agent', '-c',
    `UPDATE paper_ledger SET usd = usd * 2 WHERE agent_id = '${agent.id}' AND kind = 'sell'`], { stdio: 'ignore' });
  v = await call('GET', `/api/agents/${agent.id}/ledger/verify`);
  assert(!v.ok && v.message.includes('changed'), `an edited entry is caught (entry ${v.bad_seq})`);
  await call('POST', `/api/agents/${agent.id}/paper/reset`);
  assert((await call('GET', `/api/agents/${agent.id}/ledger`)).total === 0, 'reset starts a clean record');
  console.log('\nCOPY SMOKE PASS');
} finally {
  mock?.close();
}
