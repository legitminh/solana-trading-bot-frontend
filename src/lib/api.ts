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
  network: Network;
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

export type Network = 'paper' | 'localnet' | 'devnet' | 'mainnet';
/** One network the server runs. Chain networks carry RPC and program details; paper has none. */
export interface NetworkInfo {
  network: Network;
  cluster: 'paper' | 'localnet' | 'devnet' | 'mainnet-beta';
  real_money: boolean;
  rpc_url?: string;
  program_id?: string;
  usdc_mint?: string | null;
  price_usdc_per_sol?: number | null;
  mock_swap?: boolean | null;
}
export interface PublicConfig {
  networks: NetworkInfo[];
  default_network: Network | null;
  /** The default network's details, as before multi-network support. */
  cluster: 'localnet' | 'devnet' | 'mainnet-beta';
  rpc_url: string;
  program_id: string;
  usdc_mint: string | null;
  price_usdc_per_sol: number | null;
  mock_swap: boolean | null;
  max_agents: number;
  oauth_providers: ('google' | 'github')[];
  default_rule: { window: 90 | 180 | 365; full: boolean; min_roi: number; min_volume: number; rank: RankBy; min_trades: number; min_win_rate: number };
  min_interval_secs: number;
  max_usdc_per_trade: number;
}

/** The config as one network sees it: that network's RPC, program and mint in the top-level fields. */
export function forNetwork(cfg: PublicConfig, network: Network): PublicConfig {
  const n = cfg.networks?.find((x) => x.network === network);
  if (!n || n.network === 'paper') return cfg;
  return { ...cfg, cluster: n.cluster as PublicConfig['cluster'], rpc_url: n.rpc_url ?? cfg.rpc_url, program_id: n.program_id ?? cfg.program_id,
    usdc_mint: n.usdc_mint ?? null, price_usdc_per_sol: n.price_usdc_per_sol ?? null, mock_swap: n.mock_swap ?? null };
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

export type RankBy = 'pnl' | 'roi' | 'win_rate' | 'profit_factor' | 'volume';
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
  recent_fills: { ts: string; leader: string; leader_signature?: string; leader_usd?: number; side: 'buy' | 'sell'; mint: string; usd: number; price: number; realized: number | null }[];
}
export interface Backtest { test_days: number; ranked_at: string; candidates: number; walk_forward: SimResult | null; picked: SimResult | null;
  picked_by?: 'hand' | 'today' | null; data_from?: string | null; notes: string[] }
export interface LedgerRow {
  seq: number; ts: string; kind: string; leader: string | null; leader_signature: string | null; mint: string | null; token_amount: number | null;
  usd: number | null; fee_usd: number | null; price_usd: number | null; price_source: string | null; note: string | null; prev_hash: string; hash: string; agent_signature: string;
}
export interface PaperSummary {
  status: string; network: Network; started_at: string | null; config: CopyConfig; starting_usd: number; equity_usd: number; cash_usd: number; reserve_usd: number; fees_usd: number;
  return_pct: number | null; benchmark_return_pct: number | null; realized_usd: number; counts: Record<string, number>;
  lanes: { leader: string; weight: number; budget_usd: number; cash_usd: number }[];
  positions: { leader: string; mint: string; amount: number; cost_usd: number; value_usd: number | null }[];
  curve: { ts: string; equity: number; benchmark: number }[];
}
/** What an agent can do right now (trades tab). */
export interface Capability {
  network: Network; real_money: boolean; kind: 'dca' | 'copy'; status: string;
  /** The admin's kill switch for the network; null on paper. */
  network_paused: boolean | null;
  vault: {
    address: string; owner: string; active: boolean; interval_secs: number; max_usdc_per_trade: number; last_trade_ts: number; usdc: number; spendable_lamports: number;
    /** The agent's own key, which pays its fees, and all gas it has taken from the vault. */
    agent_lamports: number; total_gas_lamports: number;
  } | null;
  cash_usd: number;
  /** On test networks `mirror` is the vault's mirror token for the mainnet `mint`. */
  holdings: { mint: string; amount: number; mirror: string | null }[];
  error: string | null;
}
export interface TradeRow {
  ts: string; network: Network; side: 'buy' | 'sell'; mint: string | null; tokens: number | null; usd: number | null; price: number | null;
  leader: string | null; leader_signature: string | null; tx_signature: string | null; note: string | null;
}
export interface ScriptCheck {
  ok: boolean; error?: string;
  runs?: { signal: { side: string; leader_usd: number }; default: unknown; result: unknown; error: string | null }[];
}

const qs = (o: Record<string, unknown>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => [k, String(v)])).toString();

export interface Bucket { value_usd: number; invested_usd: number | null; agents: number }
export interface Portfolio {
  real: Bucket; test: Bucket; paper: Bucket; sol_price_usd: number | null; cluster: string;
  holdings: { agent_id: string; name: string; kind: 'dca' | 'copy'; money: 'real' | 'test' | 'paper'; status: string; value_usd: number; invested_usd: number | null; detail: string }[];
}
export interface HistoryRow { ts: string; agent_id: string; agent: string; source: 'paper' | 'vault'; side: 'buy' | 'sell'; mint: string | null; usd: number | null; note: string | null; tx: string | null }

export interface Me { id: string; email: string; is_admin: boolean; signed_in_with: 'password' | 'google' | 'github' }
export interface FeedRow {
  signature: string; wallet: string; label: string | null; ts: string; side: 'buy' | 'sell'; mint: string; token_amount: number;
  usd: number | null; roi: number | null; volume_usd: number | null; pnl_usd: number | null;
}
export interface AdminTrade {
  signature: string; wallet: string; label: string | null; origin: 'user' | 'discovered' | null; sync_state: string | null;
  ts: string; seen_at: string; source: 'discovery' | 'watch' | 'follow'; side: 'buy' | 'sell'; mint: string; token_amount: number;
  quote: 'SOL' | 'USD'; quote_amount: number; usd: number | null; roi: number | null; volume_usd: number | null; full_history: boolean | null;
  reason: string | null;
}
export interface AdminStats {
  trades: { total: number; last_day: number; shown_last_day: number; traders_last_day: number };
  wallets: { origin: string; state: string; count: number }[];
  qualifying_wallets: number;
  runs: { at: string; program: string; fetched: number; trades: number; new_trades: number; promoted: number; error: string | null }[];
  usage: { source: string; since_hours: number; enhanced_calls: number; rpc_calls: number; credits_used: number; credits_per_day_estimate: number | null };
  settings: { discovery_every_secs: number; programs: string[]; promote_min_usd: number; promote_per_day: number; watch_every_secs: number };
}
export interface DiscoveryRun { program: string; fetched: number; trades: number; new_trades: number; promoted: number; error: string | null }

export const api = {
  config: () => call<PublicConfig>('GET', '/api/config'),
  signup: (email: string, password: string) => call<{ token: string }>('POST', '/api/auth/signup', { email, password }),
  login: (email: string, password: string) => call<{ token: string }>('POST', '/api/auth/login', { email, password }),
  logout: () => call('POST', '/api/auth/logout'),
  me: () => call<Me>('GET', '/api/me'),
  agents: () => call<Agent[]>('GET', '/api/agents'),
  agent: (id: string) => call<Agent>('GET', `/api/agents/${id}`),
  createAgent: (name: string, kind: 'dca' | 'copy' = 'dca', network?: Network) => call<Agent>('POST', '/api/agents', { name, kind, network }),
  renameAgent: (id: string, name: string) => call<Agent>('PATCH', `/api/agents/${id}`, { name }),
  deleteAgent: (id: string) => call('DELETE', `/api/agents/${id}`),
  sync: (id: string, owner_wallet?: string) => call<Agent>('POST', `/api/agents/${id}/sync`, { owner_wallet }),
  events: (id: string) => call<AgentEvent[]>('GET', `/api/agents/${id}/events`),

  portfolio: () => call<Portfolio>('GET', '/api/portfolio'),
  history: (page = 1, per_page = 20) => call<Paged<HistoryRow>>('GET', `/api/portfolio/history?page=${page}&per_page=${per_page}`),
  feed: (limit = 30) => call<FeedRow[]>('GET', `/api/feed?limit=${limit}`),
  adminTrades: (q: { page?: number; per_page?: number; show?: 'all' | 'shown' | 'hidden'; source?: string; wallet?: string; min_usd?: number }) =>
    call<Paged<AdminTrade>>('GET', `/api/admin/trades?${qs(q)}`),
  adminStats: () => call<AdminStats>('GET', '/api/admin/stats'),
  adminRunDiscovery: () => call<DiscoveryRun[]>('POST', '/api/admin/discovery/run'),
  adminTrack: (address: string) => call<{ ok: boolean; added: boolean }>('POST', `/api/admin/wallets/${address}/track`),
  copyDefaults: () => call<CopyDefaults>('GET', '/api/copy/defaults'),
  checkScript: (script: string) => call<ScriptCheck>('POST', '/api/copy/check-script', { script }),
  leaderboard: (q: { window?: number; full?: boolean; rank?: RankBy; min_trades?: number; min_win_rate?: number; min_roi?: number; min_volume?: number; q?: string; page?: number; per_page?: number }) =>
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
  trades: (id: string, page = 1, per_page = 20) => call<{ capability: Capability; trades: Paged<TradeRow> }>('GET', `/api/agents/${id}/trades?page=${page}&per_page=${per_page}`),
  promote: (id: string, network: Network, owner_wallet?: string, confirm_real_money = false) =>
    call<{ ok: boolean; network: Network; starting_usd: number; vault: string | null }>('POST', `/api/agents/${id}/promote`, { network, owner_wallet, confirm_real_money }),
  ledger: (id: string, page = 1, per_page = 25) => call<Paged<LedgerRow>>('GET', `/api/agents/${id}/ledger?page=${page}&per_page=${per_page}`),
  verifyLedger: (id: string) => call<{ ok: boolean; message: string; bad_seq: number | null; entries: number; head: string | null }>('GET', `/api/agents/${id}/ledger/verify`),
  exportLedger: (id: string) => call<unknown>('GET', `/api/agents/${id}/ledger/export`)
};
