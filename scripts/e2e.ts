// End-to-end check against a running backend + validator, standing in for the
// Phantom wallet with a generated key. Usage:
//   node scripts/e2e.ts [apiUrl] [rpcUrl]
import { airdropFactory, createSolanaRpc, createSolanaRpcSubscriptions, address, generateKeyPair, getAddressFromPublicKey,
  getTransactionDecoder, getTransactionEncoder, lamports, signTransaction, type Address } from '@solana/kit';
import { buildTransaction, closeVaultIx, configureIx, createVaultIx, depositIx, sendSigned, type Program } from '../src/lib/vault.ts';

const api = process.argv[2] ?? 'http://localhost:8080';
const rpcUrl = process.argv[3] ?? 'http://127.0.0.1:8899';
const rpc = createSolanaRpc(rpcUrl);

let token = '';
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(api + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
  return json as T;
}
const step = (s: string) => console.log(`\n▸ ${s}`);
function assert(ok: unknown, msg: string) { if (!ok) throw new Error(`assertion failed: ${msg}`); console.log(`  ✓ ${msg}`); }

const cfg = await call<{ program_id: string; usdc_mint: string }>('GET', '/api/config');
const program: Program = { programId: address(cfg.program_id), usdcMint: address(cfg.usdc_mint) };

step('sign up and create agents (limit 4)');
const session = await call<{ token: string }>('POST', '/api/auth/signup', { email: `e2e-${Date.now()}@test.example`, password: 'correct horse battery' });
token = session.token;
const agents = [];
for (let i = 0; i < 4; i++) agents.push(await call<{ id: string; pubkey: string }>('POST', '/api/agents', { name: `agent ${i + 1}` }));
assert(agents.length === 4, 'created 4 agents');
const fifth = await call('POST', '/api/agents', { name: 'agent 5' }).then(() => 'ok', (e: Error) => e.message);
assert(fifth.includes('409'), 'fifth agent is refused');
await call('DELETE', `/api/agents/${agents[3].id}`);
assert((await call<unknown[]>('GET', '/api/agents')).length === 3, 'deleted one agent');
const agent = agents[0];

step('fund a test wallet');
const keys = await generateKeyPair();
const owner: Address = await getAddressFromPublicKey(keys.publicKey);
const wsUrl = rpcUrl.replace('http', 'ws').replace('8899', '8900');
await airdropFactory({ rpc, rpcSubscriptions: createSolanaRpcSubscriptions(wsUrl) })({ recipientAddress: owner, lamports: lamports(5_000_000_000n), commitment: 'confirmed' });
console.log(`  wallet ${owner}`);

async function signAndSend(ixs: Awaited<ReturnType<typeof depositIx>>[]) {
  const unsigned = await buildTransaction(rpc, owner, ixs);
  const signed = await signTransaction([keys], getTransactionDecoder().decode(unsigned));
  return sendSigned(rpc, new Uint8Array(getTransactionEncoder().encode(signed)));
}

step('create the vault and deposit 0.05 SOL in one transaction');
const agentKey = address(agent.pubkey);
await signAndSend([await createVaultIx(program, owner, agentKey, 10n, 1_000_000n), await depositIx(program, owner, agentKey, 50_000_000n)]);
let view = await call<{ vault: { spendable_lamports: number; active: boolean } | null; status: string }>('POST', `/api/agents/${agent.id}/sync`, { owner_wallet: owner });
assert(view.vault && view.vault.spendable_lamports === 50_000_000, 'vault holds 0.05 SOL');
assert(view.status === 'idle', 'agent idle until run');

const delAttempt = await call('DELETE', `/api/agents/${agent.id}`).then(() => 'ok', (e: Error) => e.message);
assert(delAttempt.includes('409'), 'cannot delete an agent with an open vault');

step('run: every 10 s, buy up to 1 USDC');
await signAndSend([await configureIx(program, owner, agentKey, 10n, 1_000_000n, true)]);
view = await call('POST', `/api/agents/${agent.id}/sync`, {});
assert(view.status === 'running', 'agent running');
await new Promise((r) => setTimeout(r, 24_000));
const events = await call<{ kind: string; message: string; verified: boolean }[]>('GET', `/api/agents/${agent.id}/events`);
for (const e of events.slice().reverse()) console.log(`  · ${e.kind}: ${e.message}${e.verified ? ' (signed)' : ''}`);
const trades = events.filter((e) => e.kind === 'trade');
assert(trades.length >= 2, `agent traded on its interval (${trades.length} trades in 24 s)`);
assert(trades.every((e) => e.verified), 'every event carries a valid agent signature');
view = await call('GET', `/api/agents/${agent.id}`);
const v = (view.vault as unknown as { usdc_balance: number; trades: number });
assert(v.usdc_balance === trades.length * 1_000_000, `vault holds ${v.usdc_balance / 1e6} USDC`);

step('pause, close the vault, delete the agent');
await signAndSend([await configureIx(program, owner, agentKey, 10n, 1_000_000n, false)]);
view = await call('POST', `/api/agents/${agent.id}/sync`, {});
assert(view.status === 'idle', 'paused');
const before = (await rpc.getBalance(owner).send()).value;
await signAndSend([await closeVaultIx(program, owner, agentKey)]);
const after = (await rpc.getBalance(owner).send()).value;
assert(after > before, `SOL returned to wallet (+${Number(after - before) / 1e9})`);
view = await call('POST', `/api/agents/${agent.id}/sync`, {});
assert(view.vault === null, 'vault gone');
await call('DELETE', `/api/agents/${agent.id}`);
assert((await call<unknown[]>('GET', '/api/agents')).length === 2, 'agent deleted');
console.log('\nE2E PASS');
