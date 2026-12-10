// A deterministic stand-in for Helius, Jupiter and Binance, for testing copy
// trading end to end. Wallet personalities:
//   steady : 14 months old, wins most trades (+25% / −10%)
//   rocket : 70 days old, enormous recent wins (young: fails the full-history rule)
//   loser  : 13 months old, loses most trades
//   midway : 9 months old, modest
// POST /_inject {wallet, side, mint, sol, tokens} adds a live trade now (any wallet,
// including one the server has never seen). Jupiter's program address lists every
// wallet's swaps, and POST /rpc answers getSignaturesForAddress, as Helius does.
import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58(bytes: Uint8Array) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
  return out;
}
export const addr = (seed: string) => b58(createHash('sha256').update(seed).digest());

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
export const solPrice = (ts: number) => 150 + 20 * Math.sin(ts / DAY / 30);

type Tx = { signature: string; timestamp: number; type: 'SWAP' | 'TRANSFER'; wallet: string; mint?: string; sol?: number; tokens?: number };
const txs = new Map<string, Tx[]>(); // wallet -> newest first
const lastPrice = new Map<string, number>(); // mint -> USD

export const JUPITER = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
export const wallets = { steady: addr('steady'), rocket: addr('rocket'), loser: addr('loser'), midway: addr('midway') };

function add(t: Tx) {
  const list = txs.get(t.wallet) ?? [];
  list.push(t);
  list.sort((a, b) => b.timestamp - a.timestamp || (a.signature < b.signature ? 1 : -1));
  txs.set(t.wallet, list);
  if (t.mint && t.sol && t.tokens) lastPrice.set(t.mint, Math.abs((t.sol * solPrice(t.timestamp)) / t.tokens));
}
let seq = 0;
const sig = (s: string) => b58(createHash('sha512').update(s + seq++).digest()).slice(0, 88);

function roundTrips(wallet: string, ageDays: number, everyDays: number, sol: number, win: () => number) {
  const t0 = now();
  add({ signature: sig(wallet + 'birth'), timestamp: t0 - ageDays * DAY, type: 'TRANSFER', wallet });
  let i = 0;
  for (let d = ageDays - 2; d > 3; d -= everyDays, i++) {
    const mint = addr(`${wallet}-mint-${i}`);
    const buyTs = t0 - d * DAY;
    const tokens = 1_000_000;
    add({ signature: sig(wallet + 'b' + i), timestamp: buyTs, type: 'SWAP', wallet, mint, sol: -sol, tokens });
    const ret = win();
    // Sell at the same USD price times (1 + ret); convert back to SOL at the sell day's price.
    const sellTs = buyTs + DAY / 2;
    const usdOut = sol * solPrice(buyTs) * (1 + ret);
    add({ signature: sig(wallet + 's' + i), timestamp: sellTs, type: 'SWAP', wallet, mint, sol: usdOut / solPrice(sellTs), tokens: -tokens });
  }
}

let rnd = 42;
const rand = () => ((rnd = (rnd * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
roundTrips(wallets.steady, 430, 3, 5, () => (rand() < 0.7 ? 0.25 : -0.1));
roundTrips(wallets.rocket, 70, 2, 8, () => (rand() < 0.8 ? 1.5 : -0.2));
roundTrips(wallets.loser, 400, 3, 4, () => (rand() < 0.3 ? 0.1 : -0.2));
roundTrips(wallets.midway, 270, 4, 3, () => (rand() < 0.55 ? 0.12 : -0.08));

function heliusTx(t: Tx) {
  const tokenSide = t.mint ? [{ account: 'ata', nativeBalanceChange: 0, tokenBalanceChanges: [
    { userAccount: t.wallet, tokenAccount: 'ata', mint: t.mint, rawTokenAmount: { tokenAmount: String(Math.round((t.tokens ?? 0) * 1e6)), decimals: 6 } }] }] : [];
  return {
    signature: t.signature, timestamp: t.timestamp, type: t.type, source: 'JUPITER', fee: 5000, feePayer: t.wallet,
    accountData: [{ account: t.wallet, nativeBalanceChange: Math.round((t.sol ?? 0) * 1e9) - 5000, tokenBalanceChanges: [] }, ...tokenSide]
  };
}

export function startMarketMock(port = 8092): Promise<Server> {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, `http://localhost:${port}`);
    const json = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    const m = url.pathname.match(/^\/v0\/addresses\/([^/]+)\/transactions$/);
    if (m) {
      let list = m[1] === JUPITER ? [...txs.values()].flat().sort((a, b) => b.timestamp - a.timestamp) : txs.get(m[1]) ?? [];
      const q = url.searchParams;
      if (q.get('type')) list = list.filter((t) => t.type === q.get('type'));
      if (q.get('gte-time')) list = list.filter((t) => t.timestamp >= Number(q.get('gte-time')));
      if (q.get('lte-time')) list = list.filter((t) => t.timestamp <= Number(q.get('lte-time')));
      const before = q.get('before-signature');
      if (before) { const i = list.findIndex((t) => t.signature === before); list = i >= 0 ? list.slice(i + 1) : []; }
      return json(list.slice(0, Number(q.get('limit') ?? 100)).map(heliusTx));
    }
    if (url.pathname === '/v0/transactions' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const wanted = new Set<string>(JSON.parse(body).transactions ?? []);
      return json([...txs.values()].flat().filter((t) => wanted.has(t.signature)).map(heliusTx));
    }
    if (url.pathname === '/rpc' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const call = JSON.parse(body);
      if (call.method !== 'getSignaturesForAddress') return json({ jsonrpc: '2.0', id: call.id, error: { code: -32601, message: 'not in mock' } });
      const [address, opts] = call.params;
      const list = address === JUPITER ? [...txs.values()].flat().sort((a, b) => b.timestamp - a.timestamp) : txs.get(address) ?? [];
      return json({ jsonrpc: '2.0', id: call.id, result: list.slice(0, opts?.limit ?? 1000).map((t) => ({ signature: t.signature, blockTime: t.timestamp, err: null })) });
    }
    if (url.pathname === '/price/v3') {
      const out: Record<string, { usdPrice: number }> = {};
      for (const id of (url.searchParams.get('ids') ?? '').split(',')) {
        if (id === 'So11111111111111111111111111111111111111112') out[id] = { usdPrice: solPrice(now()) };
        else if (lastPrice.has(id)) out[id] = { usdPrice: lastPrice.get(id)! };
      }
      return json(out);
    }
    if (url.pathname === '/api/v3/klines') {
      const today = Math.floor(now() / DAY);
      return json(Array.from({ length: 1000 }, (_, i) => { const d = today - 999 + i; return [d * DAY * 1000, '0', '0', '0', String(solPrice(d * DAY + DAY / 2))]; }));
    }
    if (url.pathname === '/_inject' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const b = JSON.parse(body);
      const t: Tx = { signature: sig('live' + Date.now()), timestamp: now(), type: 'SWAP', wallet: b.wallet, mint: b.mint, sol: b.side === 'buy' ? -b.sol : b.sol, tokens: b.side === 'buy' ? b.tokens : -b.tokens };
      add(t);
      return json({ signature: t.signature, usd_price: lastPrice.get(b.mint) });
    }
    json({ error: 'not found' }, 404);
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, () => resolve(server)); });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await startMarketMock();
  console.log('market mock on :8092', wallets);
}
