# Tallyhand frontend

SvelteKit 3 + [Keyflow](https://github.com/legitminh/keyflow) 0.21 single-page app. Users sign up (Google, GitHub or email), create up to 4 trading agents, then fund each agent's on-chain vault from Phantom and run it.

- **Pages**: `/` intro and the public leaderboard (default rule from the server: 1 year of full history, ≥20% return on capital, >$10k volume, ranked by volume). Signed out, the top bar offers **sign in**; signed in it shows **portfolio** (balance by real / test / paper money, then transaction history), **agents** (create, run, rules) and **settings** (theme, keypaths, size, scrolling, sign out).
- **Keyboard-first**: every control is a persistent Keyflow `Button` (keypaths stay put while scrolling), dropdowns open as full-page menus (Escape goes back), and settings persist under the `tallyhand:` storage prefix. Keypaths show on computers and hide on touch devices until the user chooses. Sign-in fields stay native inputs (so password managers can fill them), each with a keypath that focuses it.
- **Wallet**: Phantom through the Wallet Standard (`src/lib/wallet.svelte.ts`). The wallet signs raw transaction bytes, so no wallet SDK or legacy web3.js is needed. On phones without the extension, the page offers to open itself in Phantom's in-app browser.
- **Transactions**: built with `@solana/kit` (`src/lib/vault.ts`): create vault + deposit (one approval), run/pause and interval (`configure`), deposit, withdraw, close.
- **Copy trading**: `/wallets` (rankings with filters, paginated) and `/wallets/:address`. Copy agents have four pages: guided or advanced **Set up**, **Prove it** (walk-forward backtest against holding SOL), **Paper trade**, and **Ledger** (verify, download). The in-app guide is at `/docs/strategies`.
- **Cross-platform**: a static SPA with a PWA manifest. Install it from the browser on desktop and mobile, or wrap the `build/` folder with Tauri (desktop) or Capacitor (iOS/Android) later.

## Run

```sh
pnpm install
cp .env.example .env      # VITE_API_URL=http://localhost:8080

# http://localhost:5180
```

The backend (API, Postgres, validator) must be running; see the backend README.

## Checks

```sh
pnpm check                      # svelte-check
node scripts/app-smoke.ts       # intro, sign-in, portfolio, agents, settings + Keyflow checks (keypaths, persistence, menus, touch)
node scripts/e2e.ts             # API + chain end to end, a generated key standing in for Phantom
node scripts/ui-smoke.ts        # the whole UI flow in Chrome with a Wallet Standard stand-in for Phantom
node scripts/oauth-smoke.ts     # Google/GitHub sign-in against a mock provider (start the API with the env shown in the file)
node scripts/copy-smoke.ts      # copy trading API end to end against a mock Helius/Jupiter/Binance (env in the file)
node scripts/copy-ui-smoke.ts   # the copy-trading screens in Chrome against the same mock
pnpm build                      # static site in build/
```
