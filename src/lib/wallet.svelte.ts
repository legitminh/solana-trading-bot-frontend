// Phantom through the Wallet Standard: the wallet signs raw transaction bytes,
// so no wallet-specific SDK or legacy web3.js is needed. Works in desktop
// browsers with the extension and inside Phantom's in-app browser on phones.
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';

type ConnectFeature = { 'standard:connect': { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }> } };
type DisconnectFeature = { 'standard:disconnect'?: { disconnect(): Promise<void> } };
type SignFeature = {
  'solana:signTransaction': {
    signTransaction(...inputs: { account: WalletAccount; transaction: Uint8Array; chain?: string }[]): Promise<{ signedTransaction: Uint8Array }[]>;
  };
};

const WALLET_NAME = 'Phantom';
let wallet: Wallet | undefined;

export const walletState = $state({
  available: false,
  connecting: false,
  address: null as string | null
});
let account: WalletAccount | null = null;

function find() {
  wallet = getWallets().get().find((w) => w.name === WALLET_NAME && 'solana:signTransaction' in w.features);
  walletState.available = !!wallet;
}

if (typeof window !== 'undefined') {
  find();
  getWallets().on('register', find);
}

export function isMobile() {
  return typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/** Opens this page inside Phantom's in-app browser (phones without the extension). */
export function phantomBrowseLink(url = typeof location !== 'undefined' ? location.href : '') {
  return `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`;
}

export async function connect(silent = false) {
  find();
  if (!wallet) throw new Error('Phantom is not installed in this browser');
  walletState.connecting = true;
  try {
    const { accounts } = await (wallet.features as unknown as ConnectFeature)['standard:connect'].connect(silent ? { silent } : undefined);
    account = accounts.find((a) => a.chains.some((c) => c.startsWith('solana:'))) ?? accounts[0] ?? null;
    walletState.address = account?.address ?? null;
  } finally {
    walletState.connecting = false;
  }
  return walletState.address;
}

export async function disconnect() {
  await (wallet?.features as unknown as DisconnectFeature)?.['standard:disconnect']?.disconnect();
  account = null;
  walletState.address = null;
}

export async function signTransaction(bytes: Uint8Array, cluster: string): Promise<Uint8Array> {
  if (!wallet || !account) throw new Error('connect Phantom first');
  // Phantom only knows mainnet/devnet/testnet chain ids; for localnet it signs without one.
  const chain = cluster === 'devnet' ? 'solana:devnet' : cluster === 'mainnet-beta' ? 'solana:mainnet' : undefined;
  const [out] = await (wallet.features as unknown as SignFeature)['solana:signTransaction'].signTransaction({ account, transaction: bytes, ...(chain ? { chain } : {}) });
  return out.signedTransaction;
}
