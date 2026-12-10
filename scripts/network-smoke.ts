// Moving a copy agent between networks in Chrome (config), and its portfolio.
// A stand-in "Phantom" (Wallet Standard, Ed25519 in WebCrypto) signs with a
// throwaway key, so the app's real transactions are built, signed and sent.
// Needs a validator with the vault program, the API on it, and the app:
//   LOCALNET_RPC_URL=http://127.0.0.1:8899 agent-server
//   node scripts/network-smoke.ts            (APP, API and RPC env vars override the defaults)
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const app = process.env.APP ?? 'http://localhost:5180';
const api = process.env.API ?? 'http://localhost:8080';
const rpc = process.env.RPC ?? 'http://127.0.0.1:8899';
mkdirSync('shots/network', { recursive: true });
const step = (s: string) => console.log(`▸ ${s}`);
function assert(ok: unknown, msg: string) { if (!ok) throw new Error(`assertion failed: ${msg}`); console.log(`  ✓ ${msg}`); }
const shot = (p: Page, n: string) => p.screenshot({ path: `shots/network/${n}.png`, fullPage: true });
const see = (p: Page, text: string | RegExp, timeout = 30_000) => p.getByText(text).first().waitFor({ timeout });
const press = (p: Page, name: RegExp) => p.getByRole('button', { name }).first().click();

/** Registers a Wallet Standard wallet named Phantom that signs with a fresh Ed25519 key. */
function fakePhantom() {
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const b58 = (bytes: Uint8Array) => {
    let n = 0n;
    for (const b of bytes) n = n * 256n + BigInt(b);
    let out = '';
    while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
    for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
    return out;
  };
  const ready = crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']).then(async (k) => {
    const pair = k as CryptoKeyPair;
    const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    return { pair, publicKey, address: b58(publicKey) };
  });
  let account: Record<string, unknown> | null = null;
  const wallet = {
    version: '1.0.0', name: 'Phantom', icon: 'data:image/svg+xml;base64,PHN2Zy8+',
    chains: ['solana:localnet', 'solana:devnet', 'solana:mainnet'],
    get accounts() { return account ? [account] : []; },
    features: {
      'standard:connect': {
        version: '1.0.0',
        connect: async () => {
          const k = await ready;
          account = { address: k.address, publicKey: k.publicKey, chains: wallet.chains, features: ['solana:signTransaction'] };
          (window as unknown as { __fakePhantom: string }).__fakePhantom = k.address;
          return { accounts: [account] };
        }
      },
      'standard:events': { version: '1.0.0', on: () => () => {} },
      'solana:signTransaction': {
        version: '1.0.0', supportedTransactionVersions: ['legacy', 0],
        signTransaction: async (...inputs: { transaction: Uint8Array }[]) => {
          const k = await ready;
          return Promise.all(inputs.map(async ({ transaction }) => {
            const tx = new Uint8Array(transaction);
            const sigs = tx[0]; // fewer than 128 signatures: one byte
            const message = tx.slice(1 + 64 * sigs);
            const at = message[0] & 0x80 ? 1 : 0; // versioned messages carry a prefix byte
            const required = message[at];
            const keys = message.slice(at + 4);
            let index = -1;
            for (let i = 0; i < required; i++) {
              if (keys.slice(32 * i, 32 * i + 32).every((b, j) => b === k.publicKey[j])) index = i;
            }
            if (index < 0) throw new Error('this wallet is not a signer');
            const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', k.pair.privateKey, message));
            tx.set(sig, 1 + 64 * index);
            return { signedTransaction: tx };
          }));
        }
      }
    }
  };
  const callback = ({ register }: { register: (w: unknown) => void }) => register(wallet);
  try { window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: callback })); } catch { /* no listener yet */ }
  window.addEventListener('wallet-standard:app-ready', (e) => callback((e as CustomEvent).detail));
}

const json = (r: Response) => r.json();
const call = (token: string, m: string, path: string, body?: unknown) =>
  fetch(api + path, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) }).then(json);
const rpcCall = (method: string, params: unknown[]) =>
  fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(json);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors: string[] = [];
try {
  step('a signed-in user with a paper copy agent');
  const { token } = await fetch(`${api}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `net-${Date.now()}@test.example`, password: 'correct horse battery' }) }).then(json);
  const agent = await call(token, 'POST', '/api/agents', { name: 'graduate', kind: 'copy' });
  assert(agent.network === 'paper', 'copy agents start on paper');
  const rules = await call(token, 'GET', '/api/copy/defaults');
  await call(token, 'PUT', `/api/agents/${agent.id}/copy`, { ...rules.default, leaders: [{ wallet: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', weight: 1 }], max_leaders: 1 });

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((t) => localStorage.setItem('tallyhand.session', t), token);
  await ctx.addInitScript(fakePhantom);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${app}/agents/${agent.id}`);

  step('the portfolio on paper');
  await press(page, /3 portfolio/);
  await see(page, 'what this agent can do');
  await see(page, 'paper · simulated money');
  await see(page, 'move any real or test funds');
  await shot(page, '01-portfolio-paper');

  step('config: move up to localnet; one approval creates, funds and turns on the vault');
  await press(page, /1 config/);
  await see(page, /devnet \(test money\)/);
  await see(page, /mainnet \(real money\)/);
  await see(page, /paper \(simulated\) · here/);
  await press(page, /move up to localnet/);
  // The page reconnects an approved wallet silently; otherwise connect it.
  const connectButton = page.getByRole('button', { name: /connect phantom/ }).first();
  if (await connectButton.isVisible().catch(() => false)) await connectButton.click();
  await page.waitForFunction(() => (window as unknown as { __fakePhantom?: string }).__fakePhantom);
  const wallet = await page.evaluate(() => (window as unknown as { __fakePhantom: string }).__fakePhantom);
  const drop = await rpcCall('requestAirdrop', [wallet, 2_000_000_000]);
  for (let i = 0; i < 30; i++) {
    const s = await rpcCall('getSignatureStatuses', [[drop.result]]);
    if (s.result?.value?.[0]?.confirmationStatus) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  await shot(page, '02-move-up');
  await press(page, /set up the vault and move to localnet/);
  await see(page, /moved to localnet/, 60_000);
  const moved = await call(token, 'GET', `/api/agents/${agent.id}`);
  assert(moved.network === 'localnet' && moved.vault?.active, 'the agent is on localnet with its vault on');
  assert(moved.vault.usdc_balance > 0 && moved.vault.owner === wallet, `the vault holds ${moved.vault.usdc_balance / 1e6} test USDC and belongs to the wallet`);
  const gas = await rpcCall('getBalance', [moved.pubkey, { commitment: 'confirmed' }]);
  assert(gas.result?.value === 3_000_000 && moved.vault.spendable_lamports >= 20_000_000, `the agent starts with 0.003 SOL of gas and the vault holds ${moved.vault.spendable_lamports / 1e9} SOL for refills`);
  await see(page, /localnet \(test money\) · here/);

  step('the portfolio on localnet');
  await press(page, /3 portfolio/);
  await see(page, 'trading on localnet');
  await see(page, 'localnet · test money');
  await see(page, 'at most 1.00 USDC');
  await see(page, /0\.0030 SOL with the agent/);
  await see(page, /send funds anywhere but the vault/);
  await see(page, 'turn the vault off');
  const ledger = await call(token, 'GET', `/api/agents/${agent.id}/ledger`);
  assert(ledger.items[0].kind === 'promote' && ledger.items[0].network === 'localnet', 'the ledger records the promotion');
  await shot(page, '03-portfolio-localnet');

  step('the owner turns the vault off from the portfolio');
  await press(page, /turn the vault off/);
  await see(page, 'vault off: the agent can no longer trade.', 60_000);
  assert(!(await call(token, 'GET', `/api/agents/${agent.id}`)).vault.active, 'the vault is off on-chain');

  step('phone width: no sideways scroll');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'the portfolio fits a phone');
  await shot(page, '04-portfolio-390');
  await page.setViewportSize({ width: 1280, height: 900 });

  step('back to paper, from config');
  await press(page, /1 config/);
  await press(page, /move to paper/);
  await press(page, /move back to paper/);
  await see(page, /moved back to paper/);
  assert((await call(token, 'GET', `/api/agents/${agent.id}`)).network === 'paper', 'the agent is on paper again');
  const verify = await call(token, 'GET', `/api/agents/${agent.id}/ledger/verify`);
  assert(verify.ok, `the ledger verifies across networks (${verify.message})`);

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('NETWORK SMOKE PASS');
} catch (e) {
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
