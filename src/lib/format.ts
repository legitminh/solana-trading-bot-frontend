export const sol = (lamports: number | bigint) => (Number(lamports) / 1e9).toLocaleString('en-US', { maximumFractionDigits: 4 });
export const usdc = (units: number | bigint) => (Number(units) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const short = (key: string | null | undefined) => (key ? `${key.slice(0, 4)}…${key.slice(-4)}` : '');
export function every(secs: number) {
  if (secs % 3600 === 0) return `${secs / 3600} h`;
  if (secs % 60 === 0) return `${secs / 60} min`;
  return `${secs} s`;
}
export function ago(iso: string | number) {
  const t = typeof iso === 'number' ? iso * 1000 : Date.parse(iso);
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString();
}
export function explorer(kind: 'tx' | 'address', id: string, cluster: string, rpcUrl: string) {
  const c = cluster === 'mainnet-beta' ? '' : cluster === 'devnet' ? '?cluster=devnet' : `?cluster=custom&customUrl=${encodeURIComponent(rpcUrl)}`;
  return `https://explorer.solana.com/${kind}/${id}${c}`;
}
export function until(iso: string | null) {
  if (!iso) return 'soon';
  const s = Math.round((Date.parse(iso) - Date.now()) / 1000);
  return s <= 1 ? 'now' : s < 120 ? `in ${s}s` : `in ${Math.round(s / 60)}m`;
}
export const money = (v: number | null | undefined, digits = 0) =>
  v == null || !Number.isFinite(v) ? '–' : `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const pct = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`);
export const ratio = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v * 100)}%`);
export const windowName = (d: number) => (d === 90 ? '3 months' : d === 180 ? '6 months' : '1 year');
