export const BASE = ((import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8080').replace(/\/$/, '');
const TOKEN_KEY = 'tallyhand.session';

export interface VaultState {
  address: string;
  owner: string;
  agent: string;
  interval_secs: number;
  max_usdc_per_trade: number;
  active: boolean;
  last_trade_ts: number;
  total_lamports_spent: number;
  total_usdc_bought: number;
  trades: number;
  lamports: number;
  spendable_lamports: number;
  usdc_balance: number;
}

export interface Agent {
  id: string;
  kind: 'dca' | 'copy';
  copy_config: CopyConfig | null;
  paper_started_at: string | null;
  name: string;
  pubkey: string;
  status: 'idle' | 'running';
  interval_secs: number;
  max_usdc_per_trade: number;
  owner_wallet: string | null;
  vault_address: string | null;
  next_run_at: string | null;
  created_at: string;
  vault: VaultState | null;
  vault_error: string | null;
}

export interface AgentEvent {
  id: number;
  kind: 'trade' | 'stopped' | 'error';
  message: string;
  tx_signature: string | null;
  lamports: number | null;
  usdc: number | null;
  agent_signature: string;
  created_at: string;
  verified: boolean;
}

export interface PublicConfig {
  cluster: 'localnet' | 'devnet' | 'mainnet-beta';
  rpc_url: string;
  program_id: string;
  usdc_mint: string | null;
  price_usdc_per_sol: number | null;
  mock_swap: boolean | null;
  max_agents: number;
  oauth_providers: ('google' | 'github')[];
  min_interval_secs: number;
  max_usdc_per_trade: number;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export const session = {
  get token() { try { return storage()?.getItem(TOKEN_KEY) ?? null; } catch { return null; } },
  set(token: string | null) {
    try { if (token) storage()?.setItem(TOKEN_KEY, token); else storage()?.removeItem(TOKEN_KEY); } catch { /* private mode */ }
  }
};

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = session.token;
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError(0, `cannot reach the server at ${BASE}`);
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) session.set(null);
  if (!res.ok) throw new ApiError(res.status, json.error ?? `request failed (${res.status})`);
  return json as T;
}

/** Full-page redirect into a provider's sign-in; it returns to /auth/callback. */
export function oauthStart(provider: 'google' | 'github') {
  window.location.assign(`${BASE}/api/auth/${provider}/start`);
}

export type RankBy = 'pnl' | 'roi' | 'win_rate' | 'profit_factor';
export interface CopyConfig {
  window_days: 90 | 180 | 365;
  require_full_history: boolean;
  rank_by: RankBy;
  min_trades: number;
  min_win_rate: number;
  max_leaders: number;
  weighting: 'equal' | 'by_rank' | 'custom';
  leaders: { wallet: string; weight: number }[];
  min_leader_trade_usd: number;
  sizing: 'fixed_usd' | 'pct_of_leader' | 'pct_of_lane';
  sizing_value: number;
  max_trade_usd: number;
  max_position_pct: number;
  sell_policy: 'proportional' | 'flatten';
  slippage_bps_buy: number;
  slippage_bps_sell: number;
  fee_bps: number;
  compound: boolean;
  starting_usd: number;
  strategy: string;
  script: string | null;
}
export interface Preset { id: string; title: string; about: string; config: CopyConfig }
export interface CopyDefaults { default: CopyConfig; presets: Preset[]; strategies: { name: string; about: string }[]; windows: number[] }
export interface Paged<T> { items: T[]; total: number; page: number; per_page: number; excluded_young?: number }
export interface BoardRow {
  address: string; label: string | null; sync_state: 'pending' | 'syncing' | 'ready' | 'error'; known_since: string | null;
  full_history: boolean | null; span_days: number | null; pnl_usd: number | null; realized_usd: number | null; unrealized_usd: number | null;
  volume_usd: number | null; roi: number | null; trades: number | null; win_rate: number | null; max_drawdown_usd: number | null; profit_factor: number | null;
}
export interface WindowStats {
  window_days: number; full_history: boolean; span_days: number; pnl_usd: number; realized_usd: number; unrealized_usd: number; volume_usd: number;
  roi: number | null; trades: number; closed: number; win_rate: number | null; max_drawdown_usd: number; profit_factor: number | null;
}
export interface Trade { signature: string; ts: string; side: 'buy' | 'sell'; mint: string; token_amount: number; quote: 'SOL' | 'USD'; quote_amount: number; usd: number | null }
export interface WalletDetail {
  wallet: { address: string; label: string | null; known_since: string | null; covered_from: string | null; sync_state: string; sync_error: string | null; synced_at: string | null };
  stats: (WindowStats & { computed_at: string })[];
  trades: Paged<Trade>;
  history_source: 'helius' | 'rpc';
}
export interface SimResult {
  from: string; to: string; start_usd: number; end_equity: number; return_pct: number; realized_only_return_pct: number; benchmark_return_pct: number | null;
  max_drawdown_pct: number; sharpe: number | null; buys: number; sells: number; win_rate: number | null; fees_usd: number; open_positions: number;
  skipped: Record<string, number>;
  leaders: { wallet: string; weight: number; pnl_usd: number; copied: number; chosen_with: WindowStats | null }[];
  curve: { day: string; equity: number; benchmark: number }[];
  recent_fills: { ts: string; leader: string; side: 'buy' | 'sell'; mint: string; usd: number; price: number; realized: number | null }[];
}
export interface Backtest { test_days: number; ranked_at: string; candidates: number; walk_forward: SimResult | null; picked: SimResult | null; notes: string[] }
export interface LedgerRow {
  seq: number; ts: string; kind: string; leader: string | null; leader_signature: string | null; mint: string | null; token_amount: number | null;
  usd: number | null; fee_usd: number | null; price_usd: number | null; price_source: string | null; note: string | null; prev_hash: string; hash: string; agent_signature: string;
}
export interface PaperSummary {
  status: string; started_at: string | null; config: CopyConfig; starting_usd: number; equity_usd: number; cash_usd: number; reserve_usd: number; fees_usd: number;
  return_pct: number | null; benchmark_return_pct: number | null; realized_usd: number; counts: Record<string, number>;
  lanes: { leader: string; weight: number; budget_usd: number; cash_usd: number }[];
  positions: { leader: string; mint: string; amount: number; cost_usd: number; value_usd: number | null }[];
  curve: { ts: string; equity: number; benchmark: number }[];
}
export interface ScriptCheck {
  ok: boolean; error?: string;
  runs?: { signal: { side: string; leader_usd: number }; default: unknown; result: unknown; error: string | null }[];
}

const qs = (o: Record<string, unknown>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => [k, String(v)])).toString();

export const api = {
  config: () => call<PublicConfig>('GET', '/api/config'),
  signup: (email: string, password: string) => call<{ token: string }>('POST', '/api/auth/signup', { email, password }),
  login: (email: string, password: string) => call<{ token: string }>('POST', '/api/auth/login', { email, password }),
  logout: () => call('POST', '/api/auth/logout'),
  me: () => call<{ id: string; email: string }>('GET', '/api/me'),
  agents: () => call<Agent[]>('GET', '/api/agents'),
  agent: (id: string) => call<Agent>('GET', `/api/agents/${id}`),
  createAgent: (name: string, kind: 'dca' | 'copy' = 'dca') => call<Agent>('POST', '/api/agents', { name, kind }),
  renameAgent: (id: string, name: string) => call<Agent>('PATCH', `/api/agents/${id}`, { name }),
  deleteAgent: (id: string) => call('DELETE', `/api/agents/${id}`),
  sync: (id: string, owner_wallet?: string) => call<Agent>('POST', `/api/agents/${id}/sync`, { owner_wallet }),
  events: (id: string) => call<AgentEvent[]>('GET', `/api/agents/${id}/events`),

  copyDefaults: () => call<CopyDefaults>('GET', '/api/copy/defaults'),
  checkScript: (script: string) => call<ScriptCheck>('POST', '/api/copy/check-script', { script }),
  leaderboard: (q: { window?: number; full?: boolean; rank?: RankBy; min_trades?: number; min_win_rate?: number; q?: string; page?: number; per_page?: number }) =>
    call<Paged<BoardRow>>('GET', `/api/leaderboard?${qs(q)}`),
  addWallet: (address: string, label?: string) => call<WalletDetail['wallet']>('POST', '/api/wallets', { address, label }),
  wallet: (address: string, page = 1) => call<WalletDetail>('GET', `/api/wallets/${address}?page=${page}`),
  resyncWallet: (address: string) => call('POST', `/api/wallets/${address}/sync`),
  saveCopy: (id: string, config: CopyConfig) => call<CopyConfig>('PUT', `/api/agents/${id}/copy`, config),
  backtest: (id: string, test_days: number, config?: CopyConfig) => call<Backtest>('POST', `/api/agents/${id}/backtest`, { test_days, config }),
  latestBacktest: (id: string) => call<{ created_at: string; config: CopyConfig; result: Backtest } | null>('GET', `/api/agents/${id}/backtest`),
  paper: (id: string) => call<PaperSummary>('GET', `/api/agents/${id}/paper`),
  paperStart: (id: string) => call<{ leaders: { wallet: string }[] }>('POST', `/api/agents/${id}/paper/start`),
  paperStop: (id: string) => call('POST', `/api/agents/${id}/paper/stop`),
  paperReset: (id: string) => call('POST', `/api/agents/${id}/paper/reset`),
  ledger: (id: string, page = 1, per_page = 25) => call<Paged<LedgerRow>>('GET', `/api/agents/${id}/ledger?page=${page}&per_page=${per_page}`),
  verifyLedger: (id: string) => call<{ ok: boolean; message: string; bad_seq: number | null; entries: number; head: string | null }>('GET', `/api/agents/${id}/ledger/verify`),
  exportLedger: (id: string) => call<unknown>('GET', `/api/agents/${id}/ledger/export`)
};
