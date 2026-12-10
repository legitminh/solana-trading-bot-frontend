// Sending owner transactions to any network the server runs, through Phantom.
// Each agent lives on one network, and moving an agent up means signing on the
// next one, so the RPC, program and Phantom chain all come from that network.
import { address, type Address, type Instruction } from '@solana/kit';
import type { NetworkInfo } from './api';
import { signTransaction, walletState } from './wallet.svelte';
import { buildTransaction, connectRpc, sendSigned, vaultPda, type Program, type Rpc } from './vault';

export function programFor(net: NetworkInfo): Program | null {
  if (!net.program_id || !net.usdc_mint) return null;
  return { programId: address(net.program_id), usdcMint: address(net.usdc_mint) };
}

export function rpcFor(net: NetworkInfo): Rpc {
  if (!net.rpc_url) throw new Error(`${net.network} has no rpc`);
  return connectRpc(net.rpc_url);
}

/** Builds, signs in Phantom and sends `instructions` on `net`; returns the signature. */
export async function sendOn(net: NetworkInfo, instructions: Instruction[]): Promise<string> {
  if (!walletState.address) throw new Error('connect Phantom first');
  const rpc = rpcFor(net);
  const bytes = await buildTransaction(rpc, address(walletState.address), instructions);
  const signed = await signTransaction(bytes, net.cluster);
  return sendSigned(rpc, signed);
}

/** Whether `owner` already has a vault for `agent` on `net`. */
export async function vaultExists(net: NetworkInfo, owner: Address, agent: Address): Promise<boolean> {
  const p = programFor(net);
  if (!p) return false;
  const { value } = await rpcFor(net).getAccountInfo(await vaultPda(p, owner, agent), { encoding: 'base64' }).send();
  return value !== null;
}
