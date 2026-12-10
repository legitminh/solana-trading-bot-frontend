// Client for the agent_vault program: PDAs, instruction builders and
// transaction helpers. Framework-free, so scripts can reuse it.
import {
  AccountRole, address, appendTransactionMessageInstructions, compileTransaction, createSolanaRpc,
  createTransactionMessage, getAddressEncoder, getProgramDerivedAddress, getTransactionEncoder, pipe,
  setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  type Address, type Base64EncodedWireTransaction, type Instruction, type Rpc as KitRpc, type Signature, type SolanaRpcApi
} from '@solana/kit';

// Full API including requestAirdrop (only answered by test clusters).
export type Rpc = KitRpc<SolanaRpcApi>;
export const connectRpc = (url: string) => createSolanaRpc(url) as unknown as Rpc;

export const TOKEN_PROGRAM = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const ATA_PROGRAM = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
export const SYSTEM_PROGRAM = address('11111111111111111111111111111111');
export const LAMPORTS_PER_SOL = 1_000_000_000n;

// Anchor discriminators, from idl/agent_vault.json in the backend repo.
const IX = {
  create_vault: [29, 237, 247, 208, 193, 82, 54, 135],
  deposit: [242, 35, 198, 137, 82, 225, 242, 182],
  configure: [245, 7, 108, 117, 95, 196, 54, 217],
  withdraw: [183, 18, 70, 156, 148, 109, 161, 34],
  close_vault: [141, 103, 17, 126, 72, 75, 29, 29],
  withdraw_token: [136, 235, 181, 5, 101, 109, 57, 81],
  buy_test_usdc: [114, 242, 188, 221, 83, 108, 134, 98]
} as const;

const addr = getAddressEncoder();
const text = new TextEncoder();

function data(name: keyof typeof IX, ...args: (bigint | boolean)[]): Uint8Array {
  const out = new Uint8Array(8 + args.reduce((n, a) => n + (typeof a === 'boolean' ? 1 : 8), 0));
  out.set(IX[name]);
  const view = new DataView(out.buffer);
  let at = 8;
  for (const a of args) {
    if (typeof a === 'boolean') { out[at] = a ? 1 : 0; at += 1; }
    else { view.setBigUint64(at, a, true); at += 8; }
  }
  return out;
}

const w = (a: Address) => ({ address: a, role: AccountRole.WRITABLE });
const r = (a: Address) => ({ address: a, role: AccountRole.READONLY });
const ws = (a: Address) => ({ address: a, role: AccountRole.WRITABLE_SIGNER });

export interface Program {
  programId: Address;
  usdcMint: Address;
}

export async function configPda(p: Program) {
  return (await getProgramDerivedAddress({ programAddress: p.programId, seeds: [text.encode('config')] }))[0];
}
export async function vaultPda(p: Program, owner: Address, agent: Address) {
  return (await getProgramDerivedAddress({ programAddress: p.programId, seeds: [text.encode('vault'), addr.encode(owner), addr.encode(agent)] }))[0];
}
export async function ata(owner: Address, mint: Address) {
  return (await getProgramDerivedAddress({ programAddress: ATA_PROGRAM, seeds: [addr.encode(owner), addr.encode(TOKEN_PROGRAM), addr.encode(mint)] }))[0];
}

export async function createVaultIx(p: Program, owner: Address, agent: Address, intervalSecs: bigint, maxUsdc: bigint): Promise<Instruction> {
  const vault = await vaultPda(p, owner, agent);
  return {
    programAddress: p.programId,
    accounts: [ws(owner), r(agent), r(await configPda(p)), r(p.usdcMint), w(vault), w(await ata(vault, p.usdcMint)), r(TOKEN_PROGRAM), r(ATA_PROGRAM), r(SYSTEM_PROGRAM)],
    data: data('create_vault', intervalSecs, maxUsdc)
  };
}

export async function depositIx(p: Program, owner: Address, agent: Address, lamports: bigint): Promise<Instruction> {
  return { programAddress: p.programId, accounts: [ws(owner), w(await vaultPda(p, owner, agent)), r(SYSTEM_PROGRAM)], data: data('deposit', lamports) };
}

export async function configureIx(p: Program, owner: Address, agent: Address, intervalSecs: bigint, maxUsdc: bigint, active: boolean): Promise<Instruction> {
  return { programAddress: p.programId, accounts: [ws(owner), w(await vaultPda(p, owner, agent))], data: data('configure', intervalSecs, maxUsdc, active) };
}

export async function withdrawIx(p: Program, owner: Address, agent: Address, lamports: bigint): Promise<Instruction> {
  return { programAddress: p.programId, accounts: [ws(owner), w(await vaultPda(p, owner, agent))], data: data('withdraw', lamports) };
}

/**
 * Gas: the agent pays its own fees, refilling its key from the vault's SOL when
 * low. Setup puts GAS_DEPOSIT in the vault and starts the agent with GAS_START,
 * enough for its first refill (the vault refills only keys under 0.005 SOL).
 */
export const GAS_DEPOSIT_SOL = 0.02;
export const GAS_START_LAMPORTS = 3_000_000n;

/** A plain SOL transfer from the owner's wallet (the agent's starting gas). */
export function transferIx(from: Address, to: Address, lamports: bigint): Instruction {
  const out = new Uint8Array(12);
  const view = new DataView(out.buffer);
  view.setUint32(0, 2, true); // SystemInstruction::Transfer
  view.setBigUint64(4, lamports, true);
  return { programAddress: SYSTEM_PROGRAM, accounts: [ws(from), w(to)], data: out };
}

/** Test networks: the owner pays `lamports` of SOL and the vault gets mock USDC at the network's SOL price. */
export async function buyTestUsdcIx(p: Program, owner: Address, agent: Address, lamports: bigint): Promise<Instruction> {
  const vault = await vaultPda(p, owner, agent);
  return {
    programAddress: p.programId,
    accounts: [ws(owner), r(vault), w(await configPda(p)), w(p.usdcMint), w(await ata(vault, p.usdcMint)), r(TOKEN_PROGRAM), r(SYSTEM_PROGRAM)],
    data: data('buy_test_usdc', lamports)
  };
}

/** Owner sends `amount` USDC base units from their wallet into the vault (a plain SPL transfer). */
export async function depositUsdcIx(p: Program, owner: Address, agent: Address, amount: bigint): Promise<Instruction> {
  const out = new Uint8Array(10);
  out[0] = 12; // TransferChecked
  new DataView(out.buffer).setBigUint64(1, amount, true);
  out[9] = 6; // USDC decimals
  const vault = await vaultPda(p, owner, agent);
  return { programAddress: TOKEN_PROGRAM, accounts: [w(await ata(owner, p.usdcMint)), r(p.usdcMint), w(await ata(vault, p.usdcMint)), { address: owner, role: AccountRole.READONLY_SIGNER }], data: out };
}

/** Owner withdraws `amount` of any token the vault holds; `close` also closes the vault's account for it. */
export async function withdrawTokenIx(p: Program, owner: Address, agent: Address, mint: Address, amount: bigint, close: boolean): Promise<Instruction> {
  const vault = await vaultPda(p, owner, agent);
  return {
    programAddress: p.programId,
    accounts: [ws(owner), r(vault), r(mint), w(await ata(vault, mint)), w(await ata(owner, mint)), r(TOKEN_PROGRAM), r(ATA_PROGRAM), r(SYSTEM_PROGRAM)],
    data: data('withdraw_token', amount, close)
  };
}

export async function closeVaultIx(p: Program, owner: Address, agent: Address): Promise<Instruction> {
  const vault = await vaultPda(p, owner, agent);
  return {
    programAddress: p.programId,
    accounts: [ws(owner), w(vault), r(await configPda(p)), r(p.usdcMint), w(await ata(vault, p.usdcMint)), w(await ata(owner, p.usdcMint)), r(TOKEN_PROGRAM), r(ATA_PROGRAM), r(SYSTEM_PROGRAM)],
    data: data('close_vault')
  };
}

/** Compiles an unsigned wire transaction for a wallet to sign. */
export async function buildTransaction(rpc: Rpc, feePayer: Address, instructions: Instruction[]): Promise<Uint8Array> {
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(instructions, m)
  );
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** Sends signed wire bytes and waits for confirmation. */
export async function sendSigned(rpc: Rpc, signed: Uint8Array, timeoutMs = 60_000): Promise<Signature> {
  const signature = await rpc
    .sendTransaction(toBase64(signed) as Base64EncodedWireTransaction, { encoding: 'base64', preflightCommitment: 'confirmed' })
    .send();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { value } = await rpc.getSignatureStatuses([signature]).send();
    const status = value[0];
    if (status?.err) throw new Error(`transaction failed: ${JSON.stringify(status.err, (_, v) => (typeof v === 'bigint' ? v.toString() : v))}`);
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return signature;
    await new Promise((res) => setTimeout(res, 800));
  }
  throw new Error('transaction was not confirmed in time; check the explorer before retrying');
}

export function solToLamports(sol: number): bigint {
  return BigInt(Math.round(sol * 1e9));
}

export function formatUnits(amount: number | bigint, decimals: number, maxFraction = 4): string {
  const n = Number(amount) / 10 ** decimals;
  return n.toLocaleString('en-US', { maximumFractionDigits: maxFraction });
}
