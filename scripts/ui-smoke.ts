// Browser smoke test of the whole user flow, in system Chrome, with a stand-in
// "Phantom" registered over the Wallet Standard (signs with a WebCrypto Ed25519
// key). Needs the backend, validator and `pnpm dev` running. Usage:
//   node scripts/ui-smoke.ts [appUrl]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const app = process.argv[2] ?? 'http://localhost:5180';
mkdirSync('shots/flow', { recursive: true });

// Runs in the page before any app code.
function mockPhantom() {
  if (!globalThis.crypto?.subtle) return; // about:blank before navigation
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const b58 = (bytes: Uint8Array) => {
    let n = 0n;
    for (const b of bytes) n = n * 256n + BigInt(b);
    let out = '';
    while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
    for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
    return out;
  };
  const ready = (async () => {
    const keys = (await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])) as CryptoKeyPair;
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
    return { keys, pub, address: b58(pub) };
  })();
  ready.then(({ pub, address, keys }) => {
    const account = { address, publicKey: pub, chains: ['solana:devnet', 'solana:localnet'], features: ['solana:signTransaction'] };
    const wallet = {
      version: '1.0.0', name: 'Phantom', icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
      chains: account.chains, accounts: [account],
      features: {
        // Like Phantom: a silent connect only succeeds after the user approved once.
        'standard:connect': { version: '1.0.0', connect: async (input?: { silent?: boolean }) => {
          if (input?.silent && !sessionStorage.getItem('mock-approved')) throw new Error('User rejected the request.');
          sessionStorage.setItem('mock-approved', '1');
          return { accounts: [account] };
        } },
        'standard:disconnect': { version: '1.0.0', disconnect: async () => {} },
        'standard:events': { version: '1.0.0', on: () => () => {} },
        'solana:signTransaction': {
          version: '1.0.0', supportedTransactionVersions: ['legacy', 0],
          signTransaction: async (...inputs: { transaction: Uint8Array }[]) => Promise.all(inputs.map(async ({ transaction }) => {
            // [count (compact-u16, < 128 here)][64-byte signatures][message]; the fee payer signs slot 0.
            const count = transaction[0];
            const message = transaction.slice(1 + 64 * count);
            const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', keys.privateKey, message));
            const signed = transaction.slice();
            signed.set(sig, 1);
            return { signedTransaction: signed };
          }))
        }
      }
    };
    const register = (api: { register: (w: unknown) => void }) => api.register(wallet);
    window.addEventListener('wallet-standard:app-ready', (e) => register((e as CustomEvent).detail));
    window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register }));
  });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(mockPhantom);
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));

const step = (s: string) => console.log(`▸ ${s}`);
const shot = (p: Page, name: string) => p.screenshot({ path: `shots/flow/${name}.png` });
const press = (p: Page, text: string | RegExp) => p.getByRole('button', { name: typeof text === 'string' ? text : new RegExp(text.source, 'i') }).first().click();
async function waitText(p: Page, text: string | RegExp, timeout = 30_000) {
  await p.getByText(text).first().waitFor({ timeout });
}

try {
  step('sign up');
  await page.goto(`${app}/signup`);
  await page.getByLabel('email').fill(`ui-${Date.now()}@test.example`);
  await page.getByLabel('password').fill('correct horse battery');
  await shot(page, '01-signup');
  await press(page, /create account$/);
  await page.waitForURL('**/portfolio');
  await page.goto(`${app}/agents`);
  await waitText(page, 'no agents yet');
  await shot(page, '02-empty');

  step('create two agents');
  for (const name of ['dca-sol', 'scout']) {
    await press(page, /new agent/);
    await press(page, /buy usdc on a timer$/);
    await page.getByRole('button', { name: 'agent name' }).click();
    const box = page.getByRole('textbox', { name: 'agent name' });
    await box.waitFor();
    await box.fill(name);
    await box.press('Escape');
    await press(page, /create agent/);
    await waitText(page, name);
  }
  await waitText(page, '2 of 4 agents');
  await shot(page, '03-agents');

  step('open the first agent and connect the wallet');
  await page.getByRole('button', { name: /fund agent/ }).first().click();
  await page.waitForURL('**/agents/*');
  await press(page, /connect phantom/);
  await waitText(page, 'phantom connected.');
  await press(page, /get 1 test SOL/);
  await waitText(page, 'added 1 test SOL');
  await shot(page, '04-wallet');

  step('create the vault, deposit, run');
  await press(page, /create vault and deposit/);
  await waitText(page, 'vault created and funded', 60_000);
  await shot(page, '05-vault');
  // Interval defaults to 60 s; shorten to 10 s through the NumberBox.
  await press(page, /run agent/);
  await waitText(page, /running\. the agent wakes/, 60_000);
  await waitText(page, /bought 1 USDC/, 30_000);
  await shot(page, '06-running');

  step('pause and close the vault');
  await press(page, /pause agent/);
  await waitText(page, 'paused.', 60_000);
  await press(page, /close vault/);
  await press(page, /press again to close/);
  await waitText(page, 'vault closed.', 60_000);
  await shot(page, '07-closed');

  step('delete the agent');
  await page.getByRole('button', { name: /← agents/ }).first().click();
  await page.waitForURL('**/agents');
  await press(page, /delete$/);
  await press(page, /press again to delete/);
  await waitText(page, '1 of 4 agents');
  await shot(page, '08-deleted');

  for (const w of [390]) {
    await page.setViewportSize({ width: w, height: 844 });
    await shot(page, `09-agents-${w}`);
  }
  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('UI SMOKE PASS');
} catch (e) {
  await shot(page, 'failure');
  console.error(e);
  console.error('page errors:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
