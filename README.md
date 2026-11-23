# Tallyhand frontend

SvelteKit 3 + [Keyflow](https://github.com/legitminh/keyflow) single-page app. Users sign up (Google, GitHub or email), create up to 4 trading agents, then fund each agent's on-chain vault from Phantom and run it.

- **Wallet**: Phantom through the Wallet Standard (`src/lib/wallet.svelte.ts`). The wallet signs raw transaction bytes, so no wallet SDK or legacy web3.js is needed. On phones without the extension, the page offers to open itself in Phantom's in-app browser.
- **Transactions**: built with `@solana/kit` (`src/lib/vault.ts`): create vault + deposit (one approval), run/pause and interval (`configure`), deposit, withdraw, close.
- **Copy trading**: `/wallets` (rankings with filters, paginated) and `/wallets/:address`. Copy agents have four pages: guided or advanced **Set up**, **Prove it** (walk-forward backtest against holding SOL), **Paper trade**, and **Ledger** (verify, download). The in-app guide is at `/docs/strategies`.
- **Cross-platform**: a static SPA with a PWA manifest. Install it from the browser on desktop and mobile, or wrap the `build/` folder with Tauri (desktop) or Capacitor (iOS/Android) later.

## Run

```sh
pnpm install
cp .env.example .env      # VITE_API_URL=http://localhost:8080
pnpm dev                  # http://localhost:5180
```

The backend (API, Postgres, validator) must be running; see the backend README.

## Checks

```sh
pnpm check                      # svelte-check
node scripts/e2e.ts             # API + chain end to end, a generated key standing in for Phantom
node scripts/ui-smoke.ts        # the whole UI flow in Chrome with a Wallet Standard stand-in for Phantom
node scripts/oauth-smoke.ts     # Google/GitHub sign-in against a mock provider (start the API with the env shown in the file)
node scripts/copy-smoke.ts      # copy trading API end to end against a mock Helius/Jupiter/Binance (env in the file)
node scripts/copy-ui-smoke.ts   # the copy-trading screens in Chrome against the same mock
pnpm build                      # static site in build/
```
