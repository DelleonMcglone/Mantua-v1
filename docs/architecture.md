# Mantua AI v2 — Architecture

Living document. Updated as the build progresses.

## Repository layout

```
mantua-intelligence/
├── client/                  # Vite + React 19 + TS strict + Tailwind 4 frontend
├── server/                  # Express 5 + TS + Drizzle + Zod backend
├── contracts/               # Foundry project: markets, the Dynamic Market Hook, AgenticCommerce
├── deploy/                  # deploy runbooks and Arc deployment records
├── docs/
│   ├── architecture.md      # this file
│   ├── tasks/               # roadmaps, task lists
│   ├── decisions/           # decision memos
│   ├── design/              # design tokens, mobile audits
│   ├── promptHistory/       # notable LLM prompts and outputs
│   └── security/            # AI-assisted security analysis findings + sign-off
└── README.md
```

The v1 prototype that once lived at the repo root (`Mantua Prototype.html`, `src/`, `assets/`, `landing/`) was removed on 2026-10-03 with the rest of the stablecoin-era artifacts; the design tokens it informed live in `docs/design/components.md`.

## Stack at a glance

| Layer       | Tool                                      | Why                                               |
| ----------- | ----------------------------------------- | ------------------------------------------------- |
| Frontend    | Vite + React 19 + TypeScript (strict)     | Fast dev loop, strong types, broad ecosystem      |
| Styling     | Tailwind 4 + Shadcn/ui                    | Token-driven CSS, accessible primitives           |
| Auth/wallet | Privy (`@privy-io/react-auth`) + viem     | Embedded + external wallets; viem for chain calls |
| Backend     | Express 5 + TypeScript (strict)           | Mature, predictable; no over-frameworking         |
| ORM         | Drizzle                                   | TS-first, lightweight, schema-as-code             |
| Validation  | Zod 4                                     | Runtime + compile-time guarantees at boundaries   |
| DB          | PostgreSQL (Neon planned per D-004)       | Serverless Postgres with branching for staging    |
| Contracts   | Foundry (forge / anvil / cast)            | Standard for v4 hook and market work              |
| LLM         | Anthropic Claude primary, OpenAI fallback | Per D-013; provider-abstracted                    |

## Open architectural notes

- **Branching (B-011):** one branch per task document, named to match —
  task docs live in `docs/tasks/NNN-short-slug.md` and the branch carries
  the same `NNN-short-slug` name. See `docs/tasks/011-branch-management.md`.
- **Chain lock:** Arc Mainnet only (chain ID 5042; decided 2026-09-29, previously Base). Privy `supportedChains` and viem clients are configured with Arc only; any other chain ID is rejected at the boundary. The `useChainWalletClient` hook (`client/src/lib/privy/wallet-client.ts`) attempts an automatic chain switch and throws if the wallet remains off-Arc.
- **Two-process dev:** `npm run dev` at the root spawns client (Vite, HTTPS via self-signed cert) and server (Express) in parallel. Each has its own port. Frontend talks to backend via a base URL from env.
- **HTTPS in dev:** Privy's Web Crypto API key sharding silently fails over plain HTTP outside `localhost`. The Vite dev server runs HTTPS by default via `@vitejs/plugin-basic-ssl`. The browser will warn about the self-signed cert on first load — that's expected; click through. Staging/prod use real TLS (Vercel handles this for the frontend).
- **Single shared logic:** the market trade builder and quote path are written once on the server and exposed via API endpoints; the agent calls the same endpoints. No client-side duplication of calldata construction.

## Auth flow (Phase 2)

1. Client renders `<MantuaPrivyProvider>` at the root with `loginMethods` per D-005, `embeddedWallets.createOnLogin: 'users-without-wallets'` per D-006, and `walletConnectCloudProjectId` per D-007.
2. User logs in via `usePrivy().login()`. Privy provisions an embedded wallet for email/Google/Apple/passkey logins, or uses the connected external wallet.
3. Client obtains an identity token via `getAccessToken()` and sends it as `Authorization: Bearer <token>` on API calls.
4. Server `attachAuth` middleware (`server/src/middleware/auth.ts`) verifies the token via `@privy-io/server-auth`, then populates `req.privyUserId` and `req.walletAddress` for downstream handlers.
5. Routes that must reject anonymous traffic chain `requireAuth` after `attachAuth`.

`req.walletAddress` is what `walletRateLimiter` (P1-007) keys on once auth is wired into write paths.

## Fiat rails — removed (D-123, 2026-10-02)

Mantua is USDC in, USDC out. The Zero Hash + Plaid on/off-ramp designed
under D-101 and built as Phase F was never enabled in production and was
removed from the codebase on 2026-10-03 (server routes, store, webhook,
client tab, env vars; the fiat tables are dropped by migration 0029).
The history of that design lives in `docs/decisions/` and the task
ledgers; nothing in the running app accepts dollars or bank accounts.

## Circle agent wallet (Phase 6)

### Wallet boundary (D-008 — confirmed P6-000, 2026-04-30; provider updated by D-110, 2026-09-02)

Mantua runs **two wallets per user**, owned by different actors:

| Wallet                | Owner     | Holds                    | Signing rights                                | Funded by                                     |
| --------------------- | --------- | ------------------------ | --------------------------------------------- | --------------------------------------------- |
| Privy embedded wallet | The user  | The user's primary funds | User only (Privy auth)                        | User's existing on-ramp                       |
| Circle agent wallet   | The agent | A user-set budget        | Server via Circle DCW (entity-secret custody) | User explicitly transfers from Privy → Circle |

**Hard rule:** the agent never holds, sees, or can sign with the Privy wallet's keys. There is no path in code that lets the agent move funds out of the Privy wallet. The user funds the agent by sending tokens from Privy to the Circle wallet — this is the only direction funds cross the boundary, and it always requires the user's signature on the Privy side.

**Why** (full rationale in `docs/decisions/v2-open-decisions.md` D-008): an autonomous LLM-driven actor must not have signing rights over the user's primary funds. Bounding the agent's blast radius to a separately-funded agent wallet means the worst case from any agent bug, prompt injection, or misparsed instruction is loss of the agent's budget — not the user's main holdings. Mental model: Zapier doesn't get your Gmail password.

**Spending caps stack at the wallet, not the user.** The user's Privy wallet has its own daily cap (D-009 / P1-001). The agent's Circle wallet has its own, independent cap (P6-011) that the user sets when funding the agent. Caps are enforced server-side in `server/src/lib/spending-cap.ts` against `daily_wallet_spend` keyed on the wallet address — the cap doesn't know which wallet is "primary" and which is "agent," and that's intentional.

**Recovery.** If the user wants to "unfund" the agent, they sweep the Circle wallet back to their Privy wallet. The Circle wallet is not destroyed — it just sits empty, ready to be re-funded. There is no protocol-level concept of "deleting an agent."

### Implementation path

The implemented provider is **Circle Developer-Controlled Wallets**
(`@circle-fin/developer-controlled-wallets`, `server/src/lib/circle/`) —
SCA accounts on Arc, blockchain id `"ARC"`, provisioned per user into a
wallet set (`agent_wallets` Drizzle table). This supersedes the earlier
CDP-SDK plan for P6-003; the wallet-boundary and cap design above are
provider-independent and carried over unchanged (see D-110 for the
reconciliation and migration path). Credentials live in env
(`CIRCLE_API_KEY`, `CIRCLE_ENTITY_SECRET`, `CIRCLE_WALLET_SET_ID`); they are
`.optional()` so the server boots without them and agent features 503.
Every agent write funnels through `circle/execute.ts` and the
`allowed-targets.ts` allowlist. Phase 1 hardening exit criteria (D-110 /
reusability audit): confirm to mined receipt rather than Circle's `SENT`
state, hard-fail on an unset `CIRCLE_WALLET_SET_ID` in production, verify
the mainnet Gas Station sponsorship policy, and bound agent-side approvals.

### Custody posture (C-009)

Who holds which key, stated from the code:

1. **User custody — Privy, non-custodial.** Users sign with Privy embedded
   wallets (auto-created for `users-without-wallets`) or their own external
   wallets, incl. WalletConnect (`client/src/lib/privy/config.ts`,
   `provider.tsx`). Keys live with Privy's client-side key management and the
   user's wallet — never on Mantua's server. The server only ever receives
   signed transactions/messages; signing happens in the browser through the
   wallet's EIP-1193 provider, bridged to viem in
   `client/src/lib/privy/wallet-client.ts`. Privy is chain-locked to Arc
   Mainnet 5042 (`defaultChain`/`supportedChains` = `[arc]` from
   `client/src/lib/chains.ts`).
2. **Agent custody — Circle Developer-Controlled Wallets.** SCA accounts on
   blockchain `"BASE"` (`server/src/lib/agent-wallet.ts`). The custody root is
   the Circle **entity secret** (`CIRCLE_ENTITY_SECRET`,
   `server/src/lib/circle/client.ts`), held only in the operator's
   env/secrets manager — never in code or the repo. Agent wallets are pinned
   to one wallet set (`CIRCLE_WALLET_SET_ID`; production refuses to create a
   set implicitly, `client.ts`) and gas is sponsored by a pinned Gas Station
   policy (`CIRCLE_GAS_STATION_POLICY_ID`,
   `server/src/lib/circle/sponsorship.ts`; production refuses unsponsored
   transactions).
3. **Segregation — the D-008 two-wallet boundary** (table above). No code
   path signs with or moves funds from the Privy wallet on the agent's
   behalf; funds cross the boundary only user → agent, and only with the
   user's signature on the Privy side. Each wallet carries its own
   server-enforced daily cap (`server/src/lib/spending-cap.ts`,
   `agent_wallets.daily_cap_usd`), and every agent write passes
   `server/src/lib/circle/execute.ts` + the `allowed-targets.ts` allowlist.
4. **(Removed 2026-12-07.)** The separate x402 buyer key (D-106) is gone
   with the x402 marketplace; no third key exists.
5. **What Mantua never holds:** user private keys (Privy custody, item 1);
   a plaintext entity secret in code or the repo (env-only, item 2); any key
   that can cross the user→agent boundary in reverse.

## Mainnet safety rails (Phase 1)

Server-side enforcement primitives. Every Phase 3+ write path goes through these BEFORE any Trading API or PoolManager call.

| Rail                  | Module                                               | Hard ceiling           | Notes                                                                                                                                                                                |
| --------------------- | ---------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Spending cap (P1-001) | `server/src/lib/spending-cap.ts`                     | $50,000/day per wallet | Reads from `user_preferences.daily_cap_usd` (primary wallet) or `agent_wallets.daily_cap_usd`. Per-day tracking in `daily_wallet_spend`. Reset at 00:00 UTC.                         |
| Wallet age (P1-002)   | `server/src/lib/wallet-age.ts`                       | n/a                    | `recordFirstSeen` on first connection; `getWalletAge` returns `{ ageDays, tier, tierMaxCapUsd }`. Used by P1-003 cap-raise UI.                                                       |
| Slippage (P1-004)     | `server/src/lib/slippage.ts`                         | 500 bps (5%)           | `classifySlippage(bps)` returns `ok` / `warn` / `double_confirm`. Above 500 bps throws `SafetyError`.                                                                                |
| Kill-switch (P1-006)  | `server/src/middleware/kill-switch.ts`               | n/a                    | Env `MANTUA_KILL_SWITCH=1` or the Upstash runtime flag — all POST/PUT/PATCH/DELETE (+ the money crons) return 503. Reads unaffected; announced to clients via `/api/status` (D-113). |
| Rate limit (P1-007)   | `server/src/middleware/rate-limit.ts`                | 1000 req / 15 min IP   | Tighter `writeRateLimiter` and `walletRateLimiter` for chain-touching paths. Wallet keying activates after Phase 2 auth lands.                                                       |
| Audit log (P1-008)    | `server/src/lib/audit.ts` + `mantua_audit_log` table | n/a                    | Every write attempt logged with `(action, outcome, wallet, params, tx_hash, reason, ip, user_agent)`. Distinct from `portfolio_transactions` (which is success-only).                |

The hard ceilings live in `server/src/lib/constants.ts`. Lifting any of them requires a code change + redeploy — there is no admin path for them at runtime.

`SafetyError` (`server/src/lib/errors.ts`) is the canonical thrown type for rail violations. The error code (`spending_cap_exceeded`, `slippage_too_high`, etc.) is what gets logged into `mantua_audit_log.outcome` so reviewers can grep on it.

### Deferred UI tasks

Two Phase 1 tasks are explicitly deferred to Phase D, where the UI primitives exist:

- **P1-003 (tiered cap raise UI)** — needs a Shadcn confirmation modal (PD-005) and the cap-management screen layout (PD-004). The server-side primitives (`getWalletAge`, `getDailyCap`) are ready to back it; only the UI is missing.
- **P1-005 (mandatory transaction confirmation modal)** — superseded by Phase D's `useConfirmedAction` hook (see below).

Both deferrals are tracked in `docs/tasks/v2-roadmap.md` and revisited at the end of Phase D.

## Phase D — design system

The v1 prototype (`Mantua Prototype.html`) is the design spec. Phase D extracts it into a reusable system before feature phases build UIs on top.

| Artifact           | Path                                                           |
| ------------------ | -------------------------------------------------------------- |
| Constraint capture | `docs/design/notes.md` (removed 2026-10-03 with the prototype) |
| Token source       | `client/src/styles/tokens.css` (CSS vars)                      |
| Tailwind 4 binding | `client/src/index.css` (`@theme inline`)                       |
| Component mapping  | `docs/design/components.md`                                    |
| Shell scaffold     | `client/src/components/shell/{AppShell,Header,Logo,Card}.tsx`  |
| Confirmation seam  | `client/src/hooks/use-confirmed-action.tsx`                    |
| Theme toggle       | `client/src/hooks/use-theme.tsx` (`html[data-theme]`)          |

### Deviations from the prototype

PD-007 — things the prototype shows differently from how v2 will ship, with rationale.

- **Responsive design.** The prototype hard-locks `<meta viewport width=1400>`. v2 must support mobile. Our own breakpoints are in `client/src/index.css`. Right-column slide-in sheet (mobile) lands as a Phase D follow-up when the first feature actually needs it.
- **Onboarding modal removed.** The four-screen welcome carousel from the prototype was dropped per design feedback (PR [#1](https://github.com/DelleonMcglone/Mantua-Intelligence/pull/1)). v2 lands users on the login screen directly. The login screen reuses the welcome modal's visual style.
- **Self-signed HTTPS in dev.** Privy needs a secure context. Added `@vitejs/plugin-basic-ssl`. Browser shows a one-time cert warning. (Documented earlier, not a Phase D-specific deviation.)
- **Focus-visible rings.** Prototype doesn't show keyboard focus. v2 adds a 2px accent-purple ring on every `:focus-visible` (in `client/src/index.css`) per WCAG 2.1 AA.
- **Density settings location.** Prototype exposes density in the Settings panel. v2 also persists it in the Settings panel; the underlying mechanism is `html[data-density]` driven by a `useTheme`-style hook (lands when the Settings panel is built, Phase 6).
- **Self-hosted fonts (planned).** Prototype + v2 currently load Inter + JetBrains Mono via Google Fonts. Phase 9 moves them to Vercel-edge fonts to drop the third-party fetch and tighten CSP.
- **Network dropdown shows only Arc.** The prototype renders a multi-network picker; we render the same control for visual consistency, but only Base is selectable (chain-lock).

### Confirmation modal seam (P1-005)

The `useConfirmedAction` hook is the single architectural seam between any UI button click and an on-chain transaction. Every Phase 3+ write path MUST call `confirm()` and wait for user assent before executing. Lint rule incoming in Phase 9 to reject any direct call to swap/LP modules outside a confirmed-action context.

```tsx
const confirm = useConfirmedAction();
const ok = await confirm({
  title: "Swap 0.5 ETH for USDC",
  description: "Expected output: 1,815.42 USDC. Slippage 0.5%.",
  doubleConfirm: slippageBps >= 100, // P1-004 calls for double-confirm at ≥1%
});
if (!ok) return;
await submitSwap(...);
```

## AgentKit agent (`agent/` workspace)

Coinbase **AgentKit `0.10.4`** (TypeScript) agent on **Arc Mainnet (5042)**
via `ViemWalletProvider`. Isolated as its own workspace so it can pin **zod
3.25.76** + **viem 2.38.3** (AgentKit-compatible) without disturbing the
server's zod v4 / viem 2.48.4. CDP-native action providers
(`cdpApiActionProvider`, `deploy_token`) are intentionally not registered — the
agent's surface is the small allowlisted action set below.

**Chain:** id `5042`, RPC `https://rpc.mainnet.arc.io` (override via
`ARC_RPC_URL`), explorer `https://explorer.arc.io` (Arcscan, Blockscout).

**Gas.** Arc uses USDC itself as the gas token — the native balance is the 18-decimal view of the same USDC the 6-decimal ERC-20 reports (`server/src/lib/native-usdc.ts`); token balances, transfers,
and ERC-8183 escrow use each token's ERC-20 interface (USDC/EURC 6 dp, cbBTC
8 dp). Unit helpers are centralized in `agent/src/lib/decimals.ts`, with
conversion tests both ways.

**Contract addresses** (loaded from env, never hardcoded in source):

| Standard | Contract                       | Address                                      | Source                                                          |
| -------- | ------------------------------ | -------------------------------------------- | --------------------------------------------------------------- |
| ERC-8183 | AgenticCommerce (job + escrow) | env-driven, optional — no default            | Arc Mainnet deployment pending — see `docs/tasks/v2-roadmap.md` |
| token    | USDC ERC-20 (6-dp)             | `0x3600000000000000000000000000000000000000` | Arc contract addresses (docs.arc.io) — also the gas token       |
| token    | EURC ERC-20 (6-dp)             | `0xbEf5f6d51CB62b58e6A8f77868681825C6fe21c1` | Arc contract addresses (docs.arc.io)                            |
| token    | cirBTC ERC-20 (8-dp)           | `0x171A4217b86A807A64eB94757Db6849fb4bDbAA0` | Arc contract addresses (docs.arc.io)                            |

**Funding.** The agent wallet needs a little ETH for gas plus whatever token
budget the user allocates. The `check_balances` action warns on low gas.

**Assets allowlist.** USDC / EURC / cbBTC only (`agent/src/config/assets.ts`);
any other asset is rejected with a clear error.

## v2 reusability audit — keep/replace decisions (2026-09-02)

Five-area audit of the inherited v2 code after the Base Mainnet migration (2026-09-02; the chain has since moved to Arc, 2026-09-29):
swap, liquidity, wallet layer, safety rails, design system. Each area was
read end-to-end with file:line evidence; verdicts are **KEEP** (production-
usable as-is), **REFACTOR** (usable after named changes), **REPLACE** (wrong
for mainnet), or **MISSING** (needs building). Effort is S/M/L.

### Swap and liquidity modules

Both were audited here on 2026-09-02 and carried for a time behind the
scope cut; the code was removed on 2026-10-03 (the product trades
prediction-market outcome tokens through the Dynamic Market Hook only).
The audit rows are preserved in git history.

### Wallet layer

Circle's `"BASE"` blockchain enum is verified correct against the installed
SDK. The custody split is: user wallets non-custodial via Privy (correctly
locked to one chain at the SDK boundary — KEEP), agent wallets Circle DCW with the
entity secret as full custody.

| Component                               | Verdict          | Why                                                                                                                                                                                                                               | Effort |
| --------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Privy config/provider                   | KEEP             | Single-chain lock enforced at the SDK boundary                                                                                                                                                                                    | —      |
| `hardenProvider` (client tx path)       | REFACTOR         | Good design; uses legacy `gasPrice` on an EIP-1559 chain (no fee ceiling) and a silent catch that falls back to the rate-limited path                                                                                             | M      |
| `chain-context.tsx`                     | REPLACE          | ~120 of 159 lines provably unreachable single-chain; `useChainSwitch` has zero consumers; collapse `useCurrentChainId` to a constant                                                                                              | S      |
| Circle `execute.ts`                     | REFACTOR         | **Ship-blocker:** returns success at Circle state `SENT` — a reverted tx is reported as success, spending is recorded, audit says "success". Also causes the approve/execute race every agent flow has. Poll to confirmed receipt | L      |
| Circle `client.ts` wallet-set bootstrap | REFACTOR         | **Ship-blocker:** unset `CIRCLE_WALLET_SET_ID` mints a new wallet set per serverless cold start, outside any Gas Station policy. Must throw in production                                                                         | S      |
| Gas Station sponsorship                 | MISSING          | Code assumes sponsored gas everywhere; no policy configuration exists anywhere, no ETH-balance preflight, no distinct "agent wallet has no gas" error                                                                             | M      |
| `allowed-targets.ts`                    | KEEP             | Best security code in the layer; fix the process-global `registerDynamicTargets` set leaking across warm-instance requests                                                                                                        | S      |
| `agent/` workspace                      | REPLACE / delete | Orphaned (zero importers) second custody model holding a raw `AGENT_PRIVATE_KEY` hot key that bypasses every rail; do not ship to mainnet — delete, or port the ERC-8004/8183 providers onto the Circle rails                     | S–L    |
| Approval hygiene                        | REFACTOR         | Agent wallet grants infinite Permit2/PositionManager approvals with ~permanent expiry; bound agent-side approvals                                                                                                                 | M      |
| `auth.ts` middleware                    | REFACTOR         | Uncached Privy round-trip per request; nondeterministic wallet pick when a user has embedded + external wallets (keys the cap ledger)                                                                                             | M      |

### Safety rails

The load-bearing distinction: agent wallets are server-signed, so server
checks are real rails; user wallets are self-custodied, so server checks on
that path are advisory UX, not controls.

| Rail                                                 | Verdict                       | Why                                                                                                                                                                                                                                                                                                                                          | Effort |
| ---------------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Agent-wallet spending caps                           | KEEP (1 fix landed, 1 open)   | Enforced at every server-signed execution point. The chat `set_cap` bypass is CLOSED (C-010, task 024): raises need the user's attested message and every value clamps through `assertValidDailyCap` — verified again in task 055 (A-047). Still open: `tokenAmountUsd` fails open to $0 on price-feed outage, disabling the cap system-wide | S      |
| User-wallet spending caps                            | REPLACE (or relabel advisory) | Checked only on `/api/quote`; calldata routes skip it; ledger increments only via a client-reported endpoint; user holds the keys                                                                                                                                                                                                            | L      |
| Uncapped money paths                                 | MISSING                       | Sports market trades, user add-liquidity/pool-create, `/api/v4/swap/calldata`, and Gateway spends (which check a counter they never increment) have no cap and mostly no audit                                                                                                                                                               | M      |
| Tier system (age-based caps)                         | REPLACE                       | `getWalletAge` has zero callers — the documented D-009 policy is entirely unimplemented; a day-one account can be set to $50k                                                                                                                                                                                                                | S      |
| x402 caps                                            | KEEP                          | Server-keyed, per-call + daily, conservative defaults                                                                                                                                                                                                                                                                                        | —      |
| `MANTUA_KILL_SWITCH`                                 | REFACTOR                      | Gates only POST/PUT/PATCH/DELETE — **all seven GET cron money-loops (rebalance, intents, strategies, resolution, sweeps) keep running with the switch on.** Flipping requires a full redeploy. Move to a per-request DB/Edge-Config read, cover GET, and check it inside `executeAgentCalldata`                                              | M      |
| `STRATEGIES_KILL_SWITCH`                             | KEEP                          | Correctly scoped, actively disarms, audited                                                                                                                                                                                                                                                                                                  | —      |
| Rate limiting                                        | REFACTOR                      | Right layering, wrong store: in-memory counters are per-lambda on Vercel and reset on cold start; needs Redis/Upstash                                                                                                                                                                                                                        | M      |
| Cron/admin auth                                      | REFACTOR                      | One shared secret unlocks settlement, sweeps, and admin ops; non-constant-time compare; `MANTUA_FEE_ADMIN_KEY` is declared/documented but read by zero code (MISSING)                                                                                                                                                                        | S      |
| `/api/rpc` proxy                                     | REFACTOR                      | Method allowlist is good, but open CORS + allowlisted `eth_sendRawTransaction` = free public tx relay                                                                                                                                                                                                                                        | S      |
| Audit log                                            | REFACTOR                      | Right schema and ~30 call sites, but inserts fail silently, `rejected_kill_switch`/`rejected_chain` outcomes are never emitted, market trades write no rows, no user-id/request-id correlation, no integrity/retention controls                                                                                                              | M      |
| Slippage enforcement                                 | REPLACE                       | `MAX_SLIPPAGE_BPS` unapplied on the v4 path (accepts 100%); min-out is display-only, absent from calldata on both user and agent paths — land it with the UniversalRouter migration                                                                                                                                                          | M      |
| Allowed-targets, hook-pair gating, peg/impact guards | KEEP                          | Server-side, default-deny, enforced in code not prompt; the attested-`force`-override pattern is the model to reuse for cap raises                                                                                                                                                                                                           | —      |

### Design system

Foundation worth keeping; component layer is scaffolding. The token/theme
layer (Tailwind 4 `@theme`, dark/light inversion, theme provider, global
focus-visible) is solid. Above it: 3 primitives built of 10 planned, 32 files
of raw `<button>`, 5 hand-rolled dropdowns, 2 ARIA-free tab systems, 6
divergent USD formatters, and a parallel inline-style component library in
`features/agent/` (ported verbatim from a design file that is not in the
repo) whose hardcoded dark-theme rgba values render the wrong hue in light
mode.

| Area                                                              | Verdict                                                                                                                                                                                                               | Effort |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Token/theme system (`tokens.css`, `index.css`, `use-theme`)       | KEEP — delete the dead Shadcn alias block + 4 dead tokens, self-host fonts                                                                                                                                            | S      |
| Type scale                                                        | REFACTOR — 349 arbitrary `text-[Npx]` across 20 sizes; name ~7 tokens, codemod, lint rule                                                                                                                             | M      |
| `ui/button`                                                       | REFACTOR — radius set per-size collides with the pill variant; `size="sm"` renders square                                                                                                                             | S      |
| `ui/dialog`                                                       | KEEP — but `LoginModal` (the primary auth surface) bypasses it with no focus trap / role / aria-modal → REPLACE its shell                                                                                             | S      |
| Missing primitives (dropdown, tabs, skeleton, toast, empty-state) | REPLACE hand-rolled copies — this is where the a11y debt lives                                                                                                                                                        | L      |
| Accessibility                                                     | **Zero `aria-live`/`role="alert"` in the entire client** — no error, loading, or tx result is ever announced; no tab semantics; mouse-only token picker. The one user-facing defect class in this area                | M      |
| Agent-surface styling idiom                                       | REPLACE — consolidate onto Tailwind+tokens; promote `Banner`/`Skel`/`TxRow` into `components/ui/`                                                                                                                     | M      |
| Number/currency formatting                                        | REPLACE — one `lib/format.ts`; six divergent USD formatters is a trust bug in a financial product                                                                                                                     | S      |
| Prototype tracking                                                | REPLACE the reference — the app has outgrown `Mantua Prototype.html`; cited design sources (`Mantua Agent Flows.html`) are not in the repo; declare the built app the spec or commit the sources as frozen provenance | S      |

**Correction to P1-005 above:** the "single seam" claim no longer holds — the
agent chat is a second, deliberate path from user input to on-chain
transaction that never calls the client's `confirm()`. Since task 055 that
path has its own server-side seam: the execution gate (D-114) — preview,
the user's explicit "confirm" in their own message, a server-minted
single-use confirmation id, a fresh simulation — with the cap + allowlist

- guard stack underneath. The client modal stays mandatory for
  _user-signed_ writes.

### Ship-blockers before real volume (ranked)

1. Circle `execute.ts` — confirm to mined receipt, not `SENT` (fixes silent-revert-as-success, the approve/execute race, and cap-ledger drift in one change).
2. Chat `set_cap` tool — clamp through the route's zod schema; gate raises behind the attested-override pattern.
3. UniversalRouter/Permit2 execution builder with real `amountOutMinimum` + deadline; enforce `MAX_SLIPPAGE_BPS`; fail closed on null hooks.
4. Kill switch — cover GET crons, make it flippable without a redeploy, check inside `executeAgentCalldata`.
5. Pricing fail-open — a $0 valuation must reject, not pass the cap.
6. `CIRCLE_WALLET_SET_ID` — hard-fail when unset in production; verify a mainnet Gas Station policy exists for the wallet set.
7. `poolKeyHash` unification + position-discovery replacement (positions/earnings surfaces are otherwise empty or wrong on mainnet).
8. Delete or port the orphaned `agent/` workspace — no raw hot key ships to mainnet.

## Polymarket conventions survey (2026-09-03)

End-to-end read of docs.polymarket.com (via its llms.txt page index; source
URLs inline). Venue divergence from Mantua is total — Polygon / ERC-1155 CTF
tokens / CLOB / pUSD collateral vs Arc / ERC-20 outcome tokens / Uniswap v4
AMM / native USDC — but the _economic_ conventions transfer intact. Verdicts:
**adopt** (use as-is), **adapt** (translate to the AMM design), **N/A**.

### Market economics — the invariants worth adopting

| Convention                                                                                                                                                                                   | Source                                         | Verdict                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every YES/NO pair is backed by exactly $1 of locked collateral; split ($1 → 1 YES + 1 NO), merge (pair → $1, "exit without trading"), redeem ($1 per winning share, pull-based, no deadline) | concepts/positions-tokens.md                   | **Adapt — highest-leverage item.** Two independent v4 pools can price YES+NO ≠ $1 with no correcting force; the split/merge arb path is the enforcement mechanism. Implement split/merge/redeem on Mantua's ERC-20 pairs even though the venue differs. Keep split/merge out of mainstream UI (Polymarket barely surfaces it).                                                                                                                                                                                                                             |
| Price IS probability, $0.00–$1.00; YES + NO sum to $1 (enforced at match time by mint/merge, not decree)                                                                                     | concepts/prices-orderbook.md                   | **Adopt** for display; report spot probability normalized pYES/(pYES+pNO), raw pool prices separately.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Invalid/void outcome: "market resolves 50/50 — each token redeems for $0.50"                                                                                                                 | concepts/resolution.md                         | **Adopt** — this is exactly what Mantua's INVALID state should pay (postponed/abandoned games); preserves the $1-per-pair invariant.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| One canonical display price with a documented fallback (midpoint; last trade when spread > $0.10; "0.5" placeholder for never-traded)                                                        | concepts/prices-orderbook.md                   | **Adapt** — AMM spot is the midpoint analogue; document the stale/empty-pool fallback; use the 0.5 placeholder for capture-less markets.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Taker fee = C × rate × p × (1 − p), sports rate 0.05; symmetric, maximal at 50¢, vanishing at extremes                                                                                       | trading/fees.md                                | **Adapt** — a flat AMM fee is proportionally brutal on longshots (1¢ on a 3¢ share ≈ 33%). The p(1−p) curve is implementable as a v4 dynamic-fee hook; 0.05 is a documented sports calibration point.                                                                                                                                                                                                                                                                                                                                                      |
| Sports in-play defense: outstanding orders cleared at game start (`clearBookOnStart`); live orders wait a configured `secondsDelay` before matching                                          | concepts/markets-events.md, order-lifecycle.md | **Superseded by D-103** — this row originally read the `clearBookOnStart` convention as validating Mantua's freeze-at-kickoff. In-play trading shipped instead (2026-09-06): markets trade before **and** during the event and close on final, with a 12 h permissionless backstop. Mantua's live-play defence is priced, not gated — the hook's dynamic fee / per-trade cap / stale-keeper clamp, plus the server's in-play quoting halt on a stale feed. A disclosed commit delay remains the unbuilt alternative if the fee ladder proves insufficient. |
| Resolution pipeline (UMA optimistic oracle: $750 bond, 2-hour challenge, escalating disputes)                                                                                                | concepts/resolution.md                         | **N/A on mechanism** (Mantua resolves server-signed), **adapt three conventions**: a sanity window between RESOLVED and SETTLED before redemptions open; a signer-enforced can't-resolve-before-gameStartTime check; user-visible pipeline states (Trading → Result in → Resolved → Claimable).                                                                                                                                                                                                                                                            |
| Negative-risk groups for mutually exclusive outcomes ("exactly one resolves Yes"); NO-in-one ↔ YES-in-all-others conversion                                                                  | concepts/negative-risk.md                      | **N/A for binary v1.** If 3-way soccer ships: three linked binary markets with the exactly-one-YES invariant enforced server-side; the conversion mechanic needs shared collateral and doesn't map to per-outcome AMM pools.                                                                                                                                                                                                                                                                                                                               |
| Market lifecycle is flags (`active/closed/archived/acceptingOrders/restricted/live/ended`), and markets exist before trading opens and stay queryable after close                            | market-data/market-details.md                  | **Adapt** — Mantua's OPEN/FROZEN/RESOLVED/SETTLED/INVALID enum is cleaner; borrow: `gameStartTime` distinct from endDate, a per-market `restricted` geo flag, and decoupling API existence from pool deployment.                                                                                                                                                                                                                                                                                                                                           |

### API conventions

- **Price history grammar (adopt verbatim for `/api/markets/:id/prices`):**
  `interval` presets (`1h|6h|1d|1w|max`) XOR absolute `startTs`/`endTs`
  (never combined), plus `fidelity` (sampling interval in minutes) for
  server-side downsampling; compact response `{history: [{t, p}]}`. Maps
  1:1 onto `market_prices` (t = captured_at, p = implied_probability).
  (market-data/prices-order-books.md)
- **Singular GET + plural POST batch** for hot reads (`/price` + `/prices`
  with an id array → keyed map, batch cap ~500). Batch endpoints are also
  Polymarket's de facto rate-limit relief valve. (same source)
- **Ids and slugs:** every market object carries all of its identifiers
  (numeric id, slug, on-chain id, per-outcome token refs) so clients never
  need a mapping call; dedicated `/slug/{slug}` routes for every
  discoverable entity; accept each id type as a list filter. Anti-pattern
  to avoid: Polymarket reuses the param name `market` for different id
  types across endpoints — one name per id kind, stable across REST and WS.
- **Pagination:** offset + `order`/`ascending` for UI pages; keyset
  (`limit`/`after_cursor` → `{next_cursor, hasMore}`) for feeds and
  crawlers; `after`/`before` time filters on trade-like listings. Use
  `next_cursor: null` as the terminal marker (skip Polymarket's magic
  `LTE=` string) and standardize one envelope (they ship three).
- **Filters vocabulary** (list-markets/list-events): `closed=false` by
  default, min/max liquidity & volume thresholds, date ranges, id arrays,
  `game_id`, `sports_market_types[]`. (api-reference/markets/list-markets)
- **Errors:** `{error, code?, retry_after_seconds?}` envelope; 429 with
  documented exponential-backoff guidance; 503 with a human operational
  message for paused/degraded states. (resources/error-codes.md)
- **WebSocket market channel (the pattern for real-time prices):** one
  public socket; subscribe with an id array; dynamic
  `{operation: subscribe|unsubscribe}` without reconnect; `event_type`-
  discriminated messages; snapshot-on-subscribe then deltas; lifecycle
  events (`new_market`, `market_resolved`); documented PING/PONG (10s).
  User channel: separate socket, credentials in the first frame, same
  subscription grammar. (market-data/realtime-data.md)
- **Auth layering** (when authed endpoints ship): wallet EIP-712 signature
  proves ownership once and mints revocable API credentials; hot paths
  never touch the key; public market data stays unauthenticated. A signed
  session token achieves the layering without their five-header HMAC.
  (trading/wallets-auth.md)
- **Tx-status ladder** for swap endpoints/WS: pending → mined → confirmed
  (terminal) / failed, with terminal-ness documented per status.
- **Publish an OpenAPI spec** (and llms.txt): Polymarket ships machine-
  readable specs for every service and it materially eases integration.
- Serialize money/prices as **decimal strings**; one timestamp format
  (their ISO/unix-s/unix-ms mix is the thing not to copy).

### Data-model conventions (Gamma)

- **Event = game, markets nested under it** — event responses embed
  `markets[]`; the single most load-bearing discovery ergonomic. Volume/
  liquidity roll-ups (24h/1wk/1mo windows) and `commentCount` are
  **denormalized onto the event** so list pages are one query. Live sports
  state (`score, elapsed, period, gameStatus`) lives on the event, not the
  market. (api-reference/events/list-events)
- **Sports metadata endpoints:** `/sports` (league code, image, official
  resolution-source URL, home/away display ordering), `/teams?league=`,
  `/sports/market-types`; `game_id` joins events↔games — identical in
  spirit to Mantua's provider-keyed events. Per-sport resolution-source URL
  feeds the market page's Rules section. No player/injury endpoints exist —
  Mantua's players/injuries tables go beyond Polymarket. (api-reference/sports/\*)
- **Comments:** polymorphic parent (`parent_entity_type` ∈ Event/Series/
  market + id) — better than Mantua's current provider-event-id keying;
  `parentCommentID` single-level threading; `holders_only` filter and
  commenter-position badges ("skin in the game") are cheap, proven
  engagement features. (api-reference/comments/list-comments)
- **Positions API field set:** size, avgPrice, curPrice, initialValue,
  currentValue, cashPnl, percentPnl, `redeemable`/`mergeable` flags;
  closed positions carry realizedPnl. Adopt for Mantua's portfolio
  endpoint. Activity: typed enum (TRADE/SPLIT/MERGE/REDEEM/DEPOSIT/…) —
  matches the new `activity.kind`. Holders per outcome token; leaderboard
  keyed (category, timePeriod, orderBy PNL|VOL) with a single-user rank
  lookup. (market-data/public-analytics.md, trading/wallet-activity.md)
- **Combos:** Polymarket prices parlays via an RFQ auction (maker quotes
  in 400 ms, 10 s acceptance) — N/A for an AMM — but their combo _data
  model_ (combo id + `legs[]` each carrying market ref, outcome, price,
  per-leg resolution; USDC amount/payout) matches Mantua's schema-only
  `combos`/`combo_legs` tables. (trading/combos/overview.md)

### UX conventions

- Price-as-probability display with the $1-payout frame ("buy at 40¢ →
  $1/share if right"); present YES/NO as complements summing to $1.
- **Buy in dollars, sell in shares** — asymmetric on purpose; maps to
  exact-input swaps. Surface price impact prominently (an AMM always
  fills, at worsening prices — a hazard Polymarket's CLOB docs don't have).
- **"Exit anytime"** framing on every position row — the differentiator
  vs sportsbooks.
- Market page: stats block (price, 24h volume + change, liquidity, end
  date, game start time), **Rules/resolution-source section front and
  center** ("the title describes the question, the rules define how it
  resolves"), comments, top holders (as handles — never raw addresses,
  per the chainless rule).
- Portfolio: positions with avg cost / current value / $ and % P&L and a
  "Claim winnings" state; typed activity feed (suppress tx hashes per
  chainless branding — receipt-style entries instead).
- Polymarket itself leans chainless (prices in dollars, "pUSD" branding,
  no chain names in product copy) — external validation of Mantua's
  chainless positioning.
- Unverified in official docs (check the live app before treating as
  convention): the "¢" glyph itself, chart timeframe set, comment/holder
  tab layouts, related-markets module, disputed-state visuals, embeds.

### Explicitly not copied

Order-book machinery (order types, tick sizes, maker/taker split, resting
orders, heartbeats), UMA oracle plumbing, pUSD wrapper (native USDC stays),
ERC-1155 CTF (ERC-20 pairs stay), neg-risk adapter contracts, stringified-
JSON array fields, mixed timestamp formats, three separate API base URLs.

## Deposit → Trade → Withdraw (C-011)

The only mental model a user needs: **USDC in, tradeable balance, USDC
out.** Everything is denominated in USDC — balances, positions, stakes,
payouts, fees, caps (C-004; audit: `docs/tasks/023-usdc-denomination-flow.md`).
Each leg of the story, mapped to the code that implements it:

**Deposit.** The user funds a wallet with USDC. Two receiving wallets
exist: the user's own wallet (address on the profile page,
`client/src/features/portfolio/ProfilePage.tsx`) and the agent's wallet
(address handed out by the agent chat and shown in the Agent panel with a
copy button — funding guidance lives in the `agent-chat.ts` system
prompt). Both are funded the same way: send USDC to the address. The
agent can further consolidate its USDC into a unified treasury balance
(`POST /api/agent/unified-balance/deposit`).

**Trade.** Buys spend USDC for outcome tokens; sells return USDC. One
builder serves every caller
(`server/src/lib/sports/market-trade-build.ts`): the market page's trade
sidebar (`use-market-trade.ts` → `POST /api/markets/trade/quote` on every
amount change — nothing signable, cap checked but never recorded — then
`POST /api/markets/trade/calldata` once at commit, where the buy's spend
intent is recorded (C-019, task 050); signed by the user's wallet, with
the receipt-verified `POST /api/markets/fills` confirming the trade without
re-recording it) and the agent's `trade_market` tool plus the
strategy executor (`server/src/lib/sports/market-agent-trade.ts`, signed
by the agent's wallet, cap-checked, fees sponsored). A winning position
redeems 1 USDC per token; a void settles at 0.50. Open positions are
marked in USDC (`/api/markets/positions`, portfolio "Market positions").

**Withdraw.** USDC leaves the same way it came in. From the agent
wallet: the chat's `send` tool or `POST /api/agent/send` transfers USDC
to any address the user names — their own wallet included — cap-checked
and confirmed on a receipt; the treasury balance can also settle out via
`POST /api/agent/unified-balance/spend` or the bridge tool. From the
user's own wallet there is currently no in-app send (GAP-4 in the task
doc), and post-resolution redemption has no user-facing path (GAP-3) —
the two named holes in the arc; the remaining legs exist end-to-end.

Gas is the one non-USDC residue (user-signed trades pay it natively;
agent-side operations are already sponsored) and is being removed by the
gasless task, after which the model above is exact.

## Consumer trading layer (Phase 6, task 050)

The consumer layer sits on the market stack without touching the
mechanism, the fee model, or the execution path. Its rule: every product
principle is a pure module with a test, and the components only render
what those modules return.

- **Discovery** (`client/src/features/markets/discovery.ts`,
  `discover/DiscoverPage.tsx`, `server/src/routes/market-discover.ts`).
  One `DiscoverFilters` object — sport, league, team, game, status, start
  window, liquidity floor, sort — produced by the filter chips, by the
  natural-language path (`discovery-query.ts`, behind `chat-intent.ts`'s
  `discover` intent), and by the dock's Trade chip. The server read joins
  the public slate (with live pool odds) to the latest pool tick's
  liquidity (`2·L·√p`, the value of a full-range position) and 24 h fill
  volume/count; it is keyed by league + provider event id and never
  carries a market id or address (T-020). Adding a sport is a `SPORTS`
  row plus the server allowlist entry — no navigation layer.
- **The ticket** (`features/markets/ticket/`). `trade-ticket-core.ts` is
  the tap machine: price → preset → Confirm is three taps for a buy,
  Close → Confirm two for an exit, asserted in tests (T-002/T-011).
  `use-trade-ticket.ts` composes it with `useMarketTrade`, the shared live
  balance, and `trade-errors.ts`; the review block renders `feeLines` from
  the hook's quote in every season, and `feeExceedsCeiling` refuses a
  quote above 0.70% instead of rendering it (T-008). Execution ends in
  `TicketExecuted` (T-006). A short balance opens `TicketFunding` inline:
  bank via the shipped Plaid rail (`PlaidLinkLauncher`, shared with the
  Cash tab) or a USDC transfer, with Skip for USDC-native users (T-013).
- **Chainless surface.** `chainless-copy.test.ts` sweeps every user-facing
  string in the market surfaces and the shell chips for gas / ETH /
  network / chain / explorer words and raw addresses (T-004/T-005). The
  wallet's own prompts are the only place "your wallet" appears.
- **Provenance and freshness.** `probability-source.ts` labels every
  probability as market price, projection, or agent estimate (T-021);
  `PredictionNote` sits under agent and analysis output (T-022);
  `freshness.ts` + `Freshness` stamp every live-data surface from the
  slate's `fetchedAt` / `dataAsOf` / `delayed` (T-023).
- **Conversation first.** The dock `InputBar` stays the primary surface
  on every page (T-015). `lib/quick-actions.ts` maps the current route and
  the game in view to Analyze / Trade / Swap / Add Liquidity / Portfolio /
  Agent chips whose commands go through the same `handleCommand` and are
  proven to re-detect to their intent (T-016/T-017). Position commands
  carry a team hint that `team-select.ts` resolves against the slate.
- **Live updates.** `use-live-balance.ts` is a module-level store — one
  poll, refreshed on `mantua:refresh-portfolio` — read by the ticket and
  the portfolio; positions lists refresh on the same event plus a slow
  poll (T-007).
- **E2E.** `consumer-loop.e2e.test.ts` composes Discover → Analyze →
  Trade → Monitor → Exit/Settle through these modules against the
  server's wire shapes. The live on-chain run waits on the D-112 deploy.

## Launch gate (Phase 10, task 067, D-117)

The gate is a ledger (`docs/tasks/launch-gate.md`), not a checklist in
prose: every row is either closed by an artifact a reader can run or
marked as the owner's with the artifact that would close it.

- **Browser E2E** (`client/e2e/`, `npm run e2e`, `.github/workflows/e2e.yml`).
  The real client runs in Chromium under Vite with one substitution: when
  `VITE_E2E_AUTH=shim`, `vite.config.ts` aliases `@privy-io/react-auth`
  (and its `smart-wallets` entry) to `e2e/privy-shim.tsx`, a store-backed
  fake of the six exports the client uses plus an EIP-1193 provider that
  signs with a fixed address. The API is answered by Playwright routes in
  `e2e/harness.ts` from `e2e/fixtures.ts`, in the shipped wire shapes, and the chain by
  `e2e/rpc-mock.ts` behind `VITE_ARC_RPC_URL=/__e2e/rpc`. Nothing else
  is mocked, so a spec that passes has exercised the same components,
  hooks, and transports a user does. Decision D-117: a live backend in CI
  was rejected (secrets, a database, and a chain for every PR) in favour
  of scripted boundaries plus one funded run on staging (G-017).
- **Guards as tests.** Security headers (`server/src/middleware/security-headers.ts`),
  the route-guard audit (`routes/route-guards.test.ts`, a static parse of
  every mutating registration with an allowlist that names its reason),
  and the secret scan (`lib/security/secret-scan.ts`) run with the unit
  suite so the properties cannot regress silently. CSP is deferred to a
  report-only rollout because the auth iframe, Plaid Link, and the RPC
  hosts need a per-host allowlist first.
- **Legal acceptance** (`legal_acceptances`, `routes/legal.ts`,
  `client/src/features/legal/`). Versions are string constants
  (`server/src/lib/legal.ts`, `client/src/lib/legal-version.ts`); the
  ticket swaps its Confirm for a one-tap gate when the current Terms
  version has no acceptance row for the user, and a version bump re-asks
  once. The pages and the counsel drafts are kept in step by hand and
  asserted by `client/e2e/legal.spec.ts`.
- **CSP, report-only first.** `server/src/lib/security/csp.ts` is the
  per-host allowlist (each origin with its reason) and the builder for the
  `Content-Security-Policy-Report-Only` header `vercel.json` ships; a test
  pins the two together. `POST /api/csp-report` receives browser reports
  and reduces each to one log line. A clean report window on staging is
  the evidence for flipping to enforcement — the vendor host lists are
  documented, not fetched, so the browser is the oracle.
- **The drill is code.** `server/src/lib/ops/drill-core.ts` holds the
  kill-switch drill's rules (only `KILL_SWITCH_ACTIVE` counts as engaged,
  20 s limits, the log format) with tests; `scripts/kill-switch-drill.ts`
  drives a deployment through them and prints the runbook §13 log.
- **Lockfile portability.** The lockfile now carries the Linux native
  bindings beside the macOS ones so `npm ci` installs a working Vite on
  Linux runners; the Vercel build should move from `npm install
--no-package-lock` to `npm ci` (review §6).

## Market depth & research layer (Phase 11, task 068)

The market page grows downward, never sideways: every deeper data point
is a section on the same page, and the rules for what shows are pure
modules with tests.

- **One read for depth** (`server/src/lib/sports/market-depth-read.ts`,
  `GET /api/markets/depth?providerEventId=`). Keyed by event, never a
  market id (T-020). It joins the metrics module (price, 24 h move,
  volume, trades, open interest, pool liquidity), the depth curve, the
  live game state, and the chart annotations, over a `DepthDb` seam so the
  assembly is tested without Postgres (`market-depth-db.ts` binds it).
- **Depth is the cost to move the price** (`market-depth.ts`). A
  constant-product pool has no order book; the ladder quotes, for ±1, 2,
  5, 10, 20¢, the USDC and contracts that reach that price through the
  active-range liquidity L: buy `L·(√p′ − √p)` in, sell `L·(1/√p′ − 1/√p)`
  contracts in. Clamped to 1–99¢, deduplicated at the edges, labelled on
  the page as a curve, not a book.
- **Live game** (`LiveGamePanel.tsx`, `live-game-core.ts`). Score from the
  event; period, clock, possession, and the last play from the latest
  ingested play (`game_plays`), stamped with that play's time. Nothing is
  invented: a game with no plays shows the score and says why.
- **Research** (`GET /api/markets/analysis`, `ResearchSection.tsx`,
  `research-core.ts`). The same `mantua_analyze_market` the agent runs —
  a deterministic read over the canonical database, no model call —
  cached a minute per side, rendered with the agent-estimate tag (T-021)
  and the prediction note (T-022); the market price is quoted beside it,
  never replaced by it.
- **Layered disclosure** (`disclosure-core.ts`, `MarketDepthSections.tsx`).
  Four sections — Depth & liquidity, Fees & execution, Research, Past
  markets — start closed; each toggles independently; "Open all" opens
  the available ones; an unavailable section says what it waits for.
- **Annotations** (`market-depth-annotations.ts`, `chart-annotations.ts`).
  Kickoff, the first ingested play of each period, the freeze, the
  resolution, and up to six injury reports for the two teams; placed on
  the chart's time axis in two lanes so labels never overlap. Halftime is
  the start of period 3 where a play was ingested; no timestamp is
  estimated.
- **History** (`GET /api/markets/history`, `history/`). Resolved moneyline
  markets with the final score, the latest resolution's outcome, the
  home-side settlement price ($1, $0, or 50¢ voided), and a sampled price
  path; a page filterable by league, reached from the market page's Past
  markets section and from Discover.
- **Proof** (`client/e2e/market.spec.ts`, `market-depth.e2e.test.ts`). The
  browser spec asserts each data point with the page heading still
  visible; the node test composes the shared wire fixtures through every
  pure module.

## Voice input (Phase 12, task 069)

The microphone is an input method, not a command path. It produces text;
the text goes into the command bar's `onSubmit` — the same function the
Send button calls — and everything after that is the pipeline typed
commands already used. There is no voice parser, no voice intent type and
no voice execution route, which is what makes V-004, V-005 and V-008 hold
by construction rather than by a check someone has to remember.

- **The key never reaches the browser** (`server/src/lib/voice/`,
  `routes/voice-token.ts`). `ELEVENLABS_API_KEY` is spent server-side on a
  **single-use token** (`POST /v1/single-use-token/realtime_scribe`), which
  expires in fifteen minutes and is consumed on first use. `POST
/api/voice/token` is authenticated, rate-limited per user, and answers
  the token, its expiry and the model id — a test asserts the body has no
  fourth field. No key means 503, and the microphone is simply not offered.
- **The browser holds the socket, not our server.** The page opens
  `wss://api.elevenlabs.io/v1/speech-to-text/realtime` itself with that
  token. Relaying audio through our server would double the latency the
  model's 150 ms design exists to avoid, and would buy nothing: the token
  already keeps the key server-side. The origin is listed in the CSP
  `connect-src`, and `Permissions-Policy` grants `microphone=(self)` on the
  SPA document only — the API's own responses keep it closed.
- **Push-to-talk, and only that.** No wake word, no open microphone. That
  is most of the answer to accidental activation (V-007): a press shorter
  than 350 ms is treated as a slip and passes in silence, and a real press
  that yielded no words gets "I didn't catch that" rather than submitting
  nothing-shaped text.
- **Two kinds of correction** (V-006). The model revising its own partial
  transcript is handled by replacing the provisional text in place
  (`transcript-core.ts`). The speaker correcting themselves is handled by
  `correction-core.ts`, deliberately narrowly: a restart marker drops what
  came before, an amount marker swaps the last figure, and **anything else
  is left exactly as spoken**. Guessing more broadly is how a voice
  interface puts words in a user's mouth.
- **Speech is never consent** (V-009). This is the one place voice is
  deliberately weaker than typing. `buildTurnContext` refuses to mint a
  confirmation from a turn marked `source: "voice"`, and a spoken turn is
  never eligible for autonomous execution either, so the same words that
  confirm when typed confirm nothing when spoken. The client half
  (`confirm-guard.ts`) catches a bare "yes" or "confirm" before it is sent
  and says why — not because the server needs the help, but because a user
  who watches the word land in the chat would otherwise believe it counted.
  Confirmation stays a press.
- **Failure always lands on the keyboard** (V-010). Permission refused, no
  device, token rejected, quota gone, socket dropped, silence — each maps
  to one sentence in `voice-status-core.ts`, and the text input never stops
  working. The three failures a second press cannot fix retire the button
  for the visit; the rest leave it usable.
- **No new dependency, and no stored audio.** The server mints with one
  `fetch`; the browser uses its own `WebSocket` and an `AudioWorklet`
  served from `client/public/voice/`. Audio is streamed to the
  transcription service and discarded — nothing is written to disk or to
  the database, and only the resulting text enters the command interface.
- **Proof.** `voice-audit.test.ts` walks the feature and fails if any
  module imports a parse, confirm, sign or execute path, or names an
  endpoint other than the token mint. `client/e2e/voice.spec.ts` drives a
  scripted microphone through both journeys of V-011 and asserts that
  saying "confirm" does not fill an order while pressing Confirm does.

## Agent extended — ledger, support (Phase 13, task 070; posting removed by D-151)

Three capabilities on one rule: **the ledger is derived, not declared.** A
performance number that could be typed is a number that could be edited,
so everything the public sees is computed on read from records nobody
edits through the app.

- **The canonical ledger** (`server/src/lib/agent/ledger.ts`,
  `ledger-metrics.ts`, `ledger-read.ts`). Entries are the wallet's
  chain-verified fills (`market_fills`, unique on tx hash) joined to market
  resolutions and the audit trail; simulations come from the activity
  timeline in their own block and never enter P&L. Realised P&L reuses the
  Phase 8 per-market ledger; unrealised P&L reuses the marked positions;
  ROI is realised over capital deployed; drawdown is peak-to-trough on the
  cumulative realised series ordered by resolution, expressed against
  capital deployed; exposure is open cost and its mark; the risk block is
  largest stake share, largest loss, profit factor, average stake. A
  SHA-256 digest over every fill hash and simulation id lets two readers
  prove they saw the same history.
- **Mode on every entry (AE-013).** `auditChatToolCall` now records the
  agent mode in the audit params, and `execution-mode.ts` maps an audit
  row to `user_confirmed` (a confirmation id was presented), `autonomous`
  (autonomous mode without one, or a hedge-engine fill) or `unattributed`
  (no row, or nothing to go on — never assumed confirmed). A market whose
  fills span two modes is counted under neither.
- **Immutability at the database (AE-014).** Migration 0022 adds a
  trigger that refuses UPDATE and DELETE on `market_fills`; no server code
  deleted anything before, and now a direct write cannot either. The
  public route accepts no parameter that filters by outcome, and the
  client's row mapping is tested to keep every loss.
- **The public page** (`routes/agents-public.ts`, `/agents/<handle>`). A
  user claims a lower-case handle (`agent_social_profiles`, one per user);
  the page needs no login, is cached for a minute across instances, and
  answers the same 404 for an unknown and a private handle so the
  namespace does not leak. The app restores the route from the URL on
  load and keeps the address bar honest while it is open.
- **The forecast record (task 107, D-143).** The same page carries the
  owner's forecast half: `lib/agent/forecast-record.ts` scores the
  owner's ledger rows as the calibration report does (unique views,
  settled pregame, agent vs sportsbook reference, paired difference and
  noise floor, calibration bins, outcomes, provenance) with evaluation
  rows excluded, and `forecast-record-limits.ts` generates the sentences
  that say what the numbers cannot show. The client renders it between
  the metric tiles and the mode breakdown under "Forecast record (not a
  trading record)". No route parameter filters it.
- **No social posting (D-151, 2026-11-13).** The agent does not post
  anywhere and cannot be connected to a social account. The posting
  machinery D-107 introduced (`lib/social`, the deployment's X account,
  the per-user OAuth connection, the `mantua_post_to_x` tool, the
  fifteen-minute posting tick) was removed, and migration 0038 dropped
  `social_posts` and `social_connections`. The profile row behind the
  public page (`agent_social_profiles`, kept under its original name)
  carries only the handle, display name, bio and visibility, edited at
  `PATCH /api/agent/profile` (`lib/agent/profile-store.ts`).
- **Support is read-only and channel-agnostic** (`server/src/lib/support/`).
  One generator answers from a code knowledge base (tested against the
  constants it describes), the signed-in caller's own activity, transfers,
  positions and agent standing (read once per turn, never by address),
  the platform status, deterministic troubleshooting flows, and an
  escalation that writes a bounded ticket and pages a webhook with the
  ticket but never the transcript. `POST /api/support/chat` streams it;
  `POST /api/support/message` returns it whole for other channels. A test
  asserts none of its tools is a money-moving tool.
- **One chat transport on the client.** `client/src/lib/chat-stream.ts`
  is the SSE POST helper the wallet agent, the analyst and support share.
  The refactor surfaced a real defect: the agent stream client never sent
  the `source` field, so the V-009 spoken-confirmation interlock could not
  fire from the app. It is sent now.

## Mobile experience (Phase 15, task 071, D-118)

Everything a phone needs is a couple of taps away, and the same code the
desktop runs. The breakpoints are constants (`client/src/lib/mobile.ts`):
below `md` (768 px) the header nav is behind the hamburger and layouts are
single-column (B-014); below `lg` (1024 px) the trade ticket is a bottom
sheet. `TOUCH_TARGET_PX` is 44 and the mobile suite measures it.

- **The trade sheet** (`features/markets/ticket/TradeSheet.tsx`,
  `ui/sheet.tsx` `side="bottom"`). A price tap on the league page opens the
  sheet with that side set; a Discover tap, a Close, or a notification
  deep-links into it. It renders the same `TradeTicket` as the sidebar —
  the tap machine (`trade-ticket-core.ts`) is untouched, so a trade is
  still three taps and an exit two. Confirm sits in the thumb zone.
- **The live glance** (`features/markets/live/`). One card per game in
  progress on the league page: score, both prices, and for a held side the
  contracts, the price now, the value, the P&L and a Sell / Lock in that
  opens the sheet on Sell with the full balance. Pure core, node-tested.
- **Push notifications** (`server/src/lib/push/`, `routes/push.ts`,
  `client/src/features/notifications/`, `client/public/sw.js`). Web Push
  on `node:crypto` alone — RFC 8291 `aes128gcm` verified byte-for-byte
  against the RFC's Appendix A vector, RFC 8292 VAPID. Five topics:
  trades, positions, games, agent, settlement. Trade confirmations, agent
  actions and settlement come off `recordActivity` (the D-115 spine, so
  every money path is covered by one hook); game events and 10¢ position
  steps come off the live-sync tick. Delivery is idempotent per
  (user, tag) through `push_deliveries`' unique index, claimed before the
  send. A push carries a title, a sentence and an in-app path — it can open
  a page and nothing else. Keys are three env vars; absent, the feature is
  dark and the client never asks for permission. Ops:
  `docs/ops/push-notifications.md`.
- **The installed app** (D-118). `manifest.webmanifest`, icons, a service
  worker that caches hashed assets and the shell and never `/api/`, an
  install offer earned by a trade or a visit to the portfolio and
  remembered when dismissed (`features/pwa/`), and launch routes
  (`lib/launch-route.ts`: `?open=market|profile|agent|discover|home`) that
  shortcuts and notification taps land on.
- **Voice on a phone** (`features/voice/press-events.ts`, `MicButton.tsx`).
  Pointer capture keeps the hold while a finger drifts; a cancelled gesture,
  a hidden page or a lost focus releases; the long-press menu is
  suppressed; iOS's suspended audio context is resumed; the target is 44 px.
- **The budget** (`lib/mobile-budgets.ts`, `e2e/mobile/perf.spec.ts`,
  `bundle.spec.ts`). A mid-tier profile (Chrome's Slow 4G, 4× CPU) and the
  numbers with their reasons, enforced against the production build under
  `vite preview`. `app-lazy.ts` defers the swap, liquidity, analyze, agent,
  history, legal and docs surfaces; `vite.config.ts` splits the Circle
  bridge kit, x402, Solana, the charting library and Plaid into leaf chunks
  only those surfaces pull. The wallet stack the auth provider needs on
  every page is what remains on the critical path (benchmark §Next cut).
- **The phone profile** (`features/portfolio/MobileProfile.tsx`). Positions,
  Portfolio, Agent, Account as four tabs, positions first; the same sections
  the desktop page shows, with the wallet card shared
  (`ProfileWalletSection.tsx`).
- **Proof.** `client/playwright.mobile.config.ts` runs `e2e/mobile/` at
  360 × 740 and 430 × 932 (Chromium, touch, mobile UA) on every PR beside
  the desktop suite; `docs/design/mobile-audit.md` cites a spec for every
  tap count and `docs/design/mobile-benchmark.md` records the numbers.

## Combos — a combo is a market (Phase 16, task 072, D-119)

A combo ticket (_Cowboys + Chiefs + Raiders_) is one buy of a conjunction
market: a full-collateral market, created through the same factory as a
game market, whose YES pays $1 if every leg's YES pays. Nothing new on
chain; the composition, the settlement rule, the ticket and the agent are
new.

**Identity and creation.** `computeComboMarketId(sortedLegIds)`
(`server/src/lib/market-id.ts`, spec `docs/specs/market-id.md`) — order
independent, distinct from every moneyline id, chain-mixed off Arc. The
market's `startsAt` is the latest leg kickoff (the 12 h backstop outlives
every leg), its label the legs joined, its opening price Π leg prices, its
season label on if any leg is a playoff game (a label only since task 076;
the planned fee is the hook's floor rate in every season). `POST /api/combos/prepare`
creates it when absent through `createMarketsOnChain` with the combo seed
(`COMBO_SEED_USDC`), under `COMBO_MAX_OPEN_MARKETS` (409 `COMBO_CAPACITY`).

**Rules and limits (CB-001, CB-010).** `combo-rules.ts` refuses fewer than
two legs, more than the cap, a duplicate market, two legs from one game,
one team twice, a leg whose market is not OPEN or whose game is over, an
unpriced leg, a league outside the policy — each naming the leg.
`combo-policy.ts` is the user's `combo` block on the agent policy
(enabled, max legs, max stake, max open exposure, max payout, take-profit
line, auto-manage) plus the platform env limits, enforced by one
`comboPolicyGate` before any quote and again at calldata.

**Pricing (CB-003, CB-004).** `combo-pricing.ts`: fair probability = Π leg
prices (independence, disclosed); the pool's own quote when the market
exists, an opening estimate with the hook's fee formula (`planned`) before;
combined odds, shares, payout at par, the premium of pool over fair. The
quote (`combo-quote.ts`, `POST /api/combos/quote`) also carries each leg's
own hook fee for an equal split of the stake, so the ticket shows what the
same legs cost as separate tickets. The client renders
`feeLines(feeSummary(stake, hookFee))` — the single-trade standard, the
0.70 % ceiling enforced as a render refusal.

**One transaction (CB-005).** `POST /api/combos/calldata` is one swap on
the combo pool through `buildMarketSwap` (the swap half of
`buildMarketTrade`, extracted so both share it), cap-checked and recorded
once for the whole stake (`guardSpend`), refused for a dead combo (a leg
lost), a closed market, or a dark in-play feed (P-012). `POST
/api/combos/fills` verifies the receipt (success, our router as target,
sender from the chain) and records the ticket; the legs the client reports
must recompute to the market id — the id is the commitment over exactly
those legs. The pending register re-reports a combo fill after a reload.

**Settlement (CB-007).** `combo-settlement.ts`: `legResultFrom` reads a
leg from its market state and the resolutions log (never guesses a
winner); `comboOutcome`: any lost → lost, every non-void won → won, every
leg void → void, a void leg drops out. `planComboResolution` freezes then
resolves/voids through the resolver once the combo's `startsAt` has
passed (the contract's rule for the resolver). The resolution cron runs
`runComboSettlement` after the leg pass: stamps leg results, marks dead
tickets, submits through `authorizeComboResolution` (evidence = the legs'
results), settles tickets with `combo_settle` on the timeline.

**Portfolio (CB-008).** `GET /api/combos` lists the caller's tickets
(`combo-tickets.ts`) with live leg results, the combo pool mark, value,
P&L and payout; the profile's Combos section (desktop and the phone's
Positions tab) shows every ticket whatever its outcome; the holdings
aggregate has a Combos part; `combo_open` / `combo_close` /
`combo_settle` are timeline kinds with pushes.

**Agent (CB-006, CB-009).** `combo-agent.ts` proposes legs by edge (the
provider's own probability vs the recorded pool price) sized by the risk
level under every limit; `mantua_build_combo` saves the quote as a `combo`
preview; `mantua_execute_combo` passes the execution gate with a fresh
re-quote and `materialComboDrift` (the single-trade thresholds), then
ensures the market, cap-checks once, swaps from the Circle agent wallet
and records the ticket with mode `user_confirmed` or `autonomous`. The
monitor (`GET /api/cron/combos`, every 15 min from
`.github/workflows/combos.yml`) plans per ticket (`combo-monitor.ts`): mark
dead, take profit at the policy line, or hedge the last pending leg in
that leg's own market sized to recover the stake — executed for
agent-built tickets under `autoManage` in autonomous mode, recommended on
the timeline otherwise, never repeated for one ticket and action in a day.
A conjunction token cannot cash out one leg; nothing here pretends it can.

## Institutional custody — an institution is a segregated wallet set (Phase 18, task 074, D-120)

The institutional tier adds nothing to how money moves; it adds rules at
the three points every money path already passes. Ledger:
`docs/tasks/074-institutional-custody.md`.

**Who holds which key (unchanged from C-009).** Members sign in with Privy
like anyone else; their personal wallets are theirs and outside this
tier. The institution's trading balances live in Circle
Developer-Controlled Wallets — SCA accounts whose custody root is the
operator's entity secret, held only in the secrets manager. The
institution's _principal_ stays with its qualified custodian (Anchorage,
BitGo, Coinbase Prime, Fireblocks, Copper, …), recorded on the account
(`institutions.custodian`) and never integrated: Mantua holds no
custodian credential, and the custodian's deposit addresses are the only
places funds may leave to.

**Segregation in Circle terms.** Circle groups wallets in _wallet sets_;
the retail agent wallets share `CIRCLE_WALLET_SET_ID`. An institution
gets a wallet set of its own, created through the same SDK
(`provisionInstitutionWalletSet` → `createWalletSet`, pinned on
`institutions.circle_wallet_set_id`), and every member's agent wallet is
created in it (`walletSetForUser` inside `getOrCreateAgentWallet`;
`agent_wallets.wallet_set_id` records the set). A member whose wallet
predates their membership moves it with `segregateAgentWallet` — only
when the wallet holds no USDC; funds are never moved by this path. The
effect is that Circle's per-set controls (the Gas Station policy,
transaction screening configured in the Console) and the balances Circle
reports scope to the institution alone, and a wallet outside the set
cannot spend (`wallet_unsegregated`).

**The three choke points.**

1. `checkSpendingCap` (`server/src/lib/spending-cap.ts`) — every trade,
   combo, hedge, send and gateway spend. `assertCustodySpend`
   (`lib/custody/custody-gate.ts`) looks the wallet up; for an
   institutional wallet the pure `spendGate` requires an active
   institution, an active member whose role may trade, the wallet in the
   institution's set, the amount within the institution's per-trade cap,
   and the institution's aggregate spend today (summed over every member
   wallet in `daily_wallet_spend`) within its daily cap. Each refusal is a
   `SafetyError("custody_refused")` naming the rule. Retail wallets are
   untouched.
2. `sendFromAgentWallet` (`lib/agent-send.ts`) — the only agent send.
   `assertCustodySend` admits a send from an institutional wallet only as
   the execution of a custody withdrawal in its `executing` claim, for
   that wallet, to its verified destination, of exactly that token and
   amount (`custody_withdrawal_required` otherwise). The agent's chat send
   and every other caller are refused.
3. `getOrCreateAgentWallet` (`lib/agent-wallet.ts`) — the wallet set is
   the institution's; an institution without a provisioned set refuses to
   create wallets rather than fall back to the retail set.

**Dual control.** `custody-roles.ts` holds the matrix — owner (all),
admin (people, destinations, reports; not the limits), trader (trade,
request withdrawals), approver (approve withdrawals, verify
destinations), viewer (reports) — and the two rules: a destination is
verified by someone other than its adder, a withdrawal is approved by
someone other than its requester. A request below
`approval_threshold_usd` is approved by the rule and executed at once; at
or above it a second member decides; `0` means every one. Execution
claims the row (`approved → executing`, one conditional update) so a
double click or a webhook race can never send twice; a receipt timeout
leaves it `executing` with the error and is never retried by this path.
Requests expire after 24 h.

**Reporting.** `custody-reports.ts` builds the period statement over
every member wallet — fills, confirmed portfolio transactions, Circle
executions that did not confirm, custody withdrawals, the daily spend
ledger — as JSON or CSV (`GET /api/institution/reports/statement`), and
the audit trail (`/audit`). `custody-reconcile-run.ts` reads, per wallet,
the USDC balance Circle reports for the wallet id and the chain's
`balanceOf` for its address and compares them (`/reconciliation`):
`matched`, `drift`, or `unavailable` when either side could not be read —
never `matched` by default.

**Surfaces.** Operator: `/api/ops/institutions` (create with the first
owner, provision, patch status and limits) behind `requireOpsAuth`
(`MANTUA_OPS_KEY`, 503 when unset). Members: `/api/institution` (the
account, the caller's role and permissions, wallet segregation state,
destinations, members for admins), `/members`, `/destinations`,
`/withdrawals`, `/reports/*`, `/wallet/segregate`. Client: the
Institution section on the profile and the phone's Account tab, shown to
members only.

**What the tier does not do.** It does not integrate a custodian's API,
hold custodian credentials, move funds between the custodian and Circle,
or constrain a member's personal Privy wallet. Segregation and dual
control apply to the institution's Circle wallets; the principal at the
custodian is governed by the custodian.

## Home page as the one front door (Phase 19, task 075, D-121)

There is no standalone marketing page any more. `App.tsx`'s `Route`
union has no `"landing"` kind; `/` resolves directly to the `home`
route — the board of today's games, inside the full app shell — for
every visitor, whether they are logged in, logged out, or arriving
fresh with no stored route. This holds for the installed-PWA launch
path too (`?source=pwa`), which already skipped the marketing page
before this change.

**Logged out is board-first, not gated (D-121).** Browsing has been
free since B5-007 — the login gate sits at the trade ticket, never in
front of the board — and that was already true of `home` before this
change; removing the marketing page's "Launch App" click just makes it
the first thing a visitor sees, with nothing new to build. The decision
not to gate `/` behind login is pinned by `errors.spec.ts`'s "logged
out: / is the board with no interstitial…" test.

**The home-page footer.** `components/shell/Footer.tsx` carries what
had to survive from the deleted page's own footer: the Documentation
link, the five social channels, the copyright line, and the Privacy /
Terms of Use / Market Integrity links the trade ticket's one-time Terms
acceptance gate depends on (L-004/L-005) — all reachable from `/`
without authentication. It renders inside `HomeFullPage`, below the
board, in the same scrollable `main` every full-page route gets. The
marketing content that had no footer-shaped home — the hero banner, the
demo video, the feature grid, the FAQ — is dropped; the full
block-by-block disposition is the content inventory in
`docs/tasks/075-home-page-restructure.md`. `SiteHeader`, `DocsPage`, and
the `LegalPage` family are unchanged components shared by more than the
deleted page — only their "back"/"launch" targets now point at `home`.

## Venue evaluation ledger — Polymarket proof of concept (task 100, D-139, D-140)

External prediction-market quotes are an **internal benchmark input**,
never a price Mantua shows or trades on. The proof of concept covers one
venue, read-only, behind `POLYMARKET_OBSERVATIONS_ENABLED=1` (off by
default; unset is the clean stop). Inside the live tick
(`routes/cron-live-sync.ts`), after the sportsbook observations and only
on fresh data, `lib/venues/polymarket-observations.ts` plans one
(game, checkpoint) per scheduled NFL game at the shadow ledger's
checkpoints (first tick inside 24 h, first inside 1 h; `checkpointFor`
from `shadow-elo.ts`), asks Polymarket's Gamma API for the game's event
by slug (`lib/venues/polymarket-match.ts`: `nfl-{away}-{home}-{date}`,
US-Eastern date, canonical abbreviations mapped to the venue's codes),
reads the game-winner market's two outcome prices
(`lib/venues/polymarket-gamma.ts`: the venue's `moneyline` label or the
single two-way market naming both teams; list fields accepted as JSON
strings or arrays; anything else is a counted miss) and appends a row to
`venue_observations` (`db/schema/venue-observations.ts`, migration 0036).

The table is deliberately separate from `market_observations`: that
table's readers select by event id without a source filter, so a venue
row there would be served as a sportsbook closing line on
`/api/calibration` (D-140). No route reads `venue_observations`; the
cron response reports counts and unmatched slugs only. Every row carries
the venue's event and market ids, the raw venue fields in `provenance`,
the Terms' effective date (`2026-08-11`, re-read when it changes) and a
nullable `quarantined_at` for the stop-and-quarantine condition. The
request carries Mantua's own `User-Agent`, no key, and goes through the
shared `ResilientJson` retry / breaker / timeout; a stale breaker value is
never recorded. Licence basis and conditions: D-139 and
`docs/audits/2026-11-05-polymarket-terms-reading.md`.

**The benchmark (task 101, D-141).** `lib/venues/venue-benchmark.ts`
(pure) pairs each venue quote with Mantua's legacy view, the shadow Elo
row at the same checkpoint and the sportsbook observation at the same
checkpoint, on settled games, and reports comparison statistics only:
the subject's Brier and log loss, the paired Brier difference against
the venue with the shadow report's bootstrap interval, the mean absolute
gap and the same-favourite share. `venue-benchmark-read.ts` does the
three reads; `routes/ops-venue-benchmark.ts` serves the JSON at
`/api/ops/venue-benchmark` behind `MANTUA_OPS_KEY`;
`scripts/venue-benchmark.ts` (`npm run benchmark:venue`) renders it as
Markdown to stdout. A test asserts the serialised report contains no
venue price. Nothing public changes.

## Legacy checkpoint rows — equal-information pairing for the shadow gate (task 103, D-142)

The forecast ledger carries two scheduled writers at the live tick's 24 h
and 1 h checkpoints: the shadow Elo row (task 087, source `shadow_elo`)
and, for exactly the same (game, checkpoint) set, the legacy estimator's
home-side view (source `checkpoint`, `lib/forecast/legacy-checkpoint.ts`).
The shadow pairing in `shadow-report.ts` prefers the same-checkpoint
`checkpoint` row and falls back to the latest legacy view of any source.
Both sources form `EVALUATION_SOURCES`: they are scored only in the
shadow section of `/api/calibration` and never reach a legacy section,
the autonomy-readiness rules or the edge qualifier's calibration count,
so the research write path cannot move a trading gate. One estimator
run per (game, checkpoint), enabled by the shadow flag, no migration.

## Historical odds and sportsbook consensus feed (task 001, D-152)

The market baseline the quant engine is measured against: what the books
collectively believed about each NFL game, at every snapshot the provider
took, with nothing readable before it existed. Provider: The Odds API
(US books plus Pinnacle through the `eu` region); schedule spine:
nflverse `games.csv`. Code in `server/src/lib/odds/`; commands
`odds:backfill`, `odds:incremental`, `odds:report`, `odds:baseline-nflverse`.

**Copying a season between databases (`restore.ts`).** A season already
fetched into one database is copied to another without spending provider
credits:

- `server/scripts/odds-dump.sh <source-url> <season> <dir>` writes one
  gzipped NDJSON file per table (the season's games, fetch ledger, raw
  rows, no-vig rows and consensus rows).
- `npm run odds:restore -- dir=<dir> [dry=0]` loads them into the database
  `DATABASE_URL` names.
  - Rows map by column name through `jsonb_populate_recordset`.
  - Existing rows are skipped (`ON CONFLICT DO NOTHING`), so a re-run
    resumes.
  - One transaction per table. `dry=1`, the default, rolls each back and
    reports what it would insert.
- Production is loaded only through the dispatch-only `odds-restore`
  workflow, which reads the dump from a draft release asset. The 2025
  season was copied this way on 2026-11-21.

### Tables (migration 0039)

| Table                     | One row per                                       | Key                                                                                    | Notes                                                                                                                                                          |
| ------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canonical_games`         | NFL game (REG + POST) from nflverse               | `game_id` (`2023_01_DET_KC`)                                                           | season, week, `home_team_key` / `away_team_key` (`nfl:KC`), `kickoff_at` UTC, `neutral_site`, `espn_event_id`, scores once final. Upserted on every run.       |
| `game_mapping`            | provider event ever seen                          | (`provider`, `provider_event_id`)                                                      | `canonical_game_id` (null when not matched), `status` matched / unmatched / ambiguous, `match_method`, `home_away_swapped`, `kickoff_delta_minutes`, `detail`. |
| `raw_odds_snapshots`      | (provider, snapshot, event, book, market)         | unique (`provider`, `as_of`, `provider_event_id`, `bookmaker_key`, `market_key`)       | the provider's `outcomes` array verbatim, in the provider's orientation; `in_play` when the snapshot is at or after the canonical kickoff.                     |
| `no_vig_probabilities`    | moneyline quote with the vig removed, per method  | unique (… `bookmaker_key`, `no_vig_method`)                                            | canonical orientation (`home_prob` is the schedule's home team); raw prices, implied sides, overround kept beside the result.                                  |
| `consensus_probabilities` | (game, snapshot, aggregate method, no-vig method) | unique (`canonical_game_id`, `as_of`, `provider`, `aggregate_method`, `no_vig_method`) | `home_prob`, `book_count`, `books`, `flags`; only pre-kickoff snapshots of matched games; recomputation upserts the same key.                                  |
| `odds_snapshot_fetches`   | provider call                                     | unique (`provider`, `mode`, `requested_at`)                                            | the provider's actual `snapshot_at`, events, rows, `rejected` parse failures, `credits_remaining`. The resume set for the backfill.                            |

### Rules

- **as_of.** Every value carries `as_of` = the provider's snapshot time.
  `getConsensus(gameId, asOf)` (`lib/odds/read.ts`) returns the latest row
  with `as_of <= asOf` **and** `as_of < kickoff_at`; the pure selectors in
  `as-of.ts` apply the same rule in memory. Closing = last pre-kickoff row;
  opening = first. Tests prove no later or in-play row leaks.
- **Conversion.** Implied probability from the raw American price; de-vig
  `proportional` (default, D-129) or `additive`; consensus `median`
  (default), `mean`, `weighted` (Pinnacle 3×), all three stored per
  snapshot with the contributing books.
- **Identity.** Provider team names and nflverse abbreviations map to one
  franchise key (`team-map.ts`, relocations included); an event matches a
  schedule game by team pair and kickoff within 72 h (`game-match.ts`);
  unmatched and ambiguous events are rows and report lines, never dropped.
- **Idempotency.** Natural unique keys with `ON CONFLICT DO NOTHING`
  (raw, no-vig) or upsert (consensus, schedule, mapping); the fetch ledger
  lets a backfill resume. Proven against Postgres in `store.test.ts`
  (gated on `ODDS_TEST_DATABASE_URL`).
- **Quality flags** (`quality.ts`): single book, probability outside
  (0, 1), overround outside [0, 0.15], book quote older than 48 h, book gap
  above 0.10, missing closing line, closing older than 24 h.
- **Never requested:** the `us_ex` region (Kalshi, Polymarket and other
  exchanges), refused by the env schema, consistent with D-139.

## Market consensus benchmark harness (task 002, D-153)

Every Mantua model is scored against the market in one harness
(`server/src/lib/benchmark/`), through one interface:

```ts
interface Forecaster {
  source: string;
  version: string;
  closingLine?: boolean; // only the market's closing variant
  predict(gameId: string, asOf: number): Promise<{ pHomeWin; asOf; source; metadata } | null>;
}
```

| Module                                                | Rule it owns                                                                                                                                 |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `market-forecaster.ts`                                | Consensus as a forecaster: `offset(h)` = the row available at min(asOf, kickoff − h); `closing` = last pre-kickoff row (flagged); `opening`. |
| `model-adapters.ts`                                   | The deployed estimator and the Elo candidate, fed only finals known at the decision time (kickoff + 3.5 h ≤ T); Elo walks forward.           |
| `harness.ts`                                          | One decision time, intersection of games, `LookAheadError` on any forecast stamped after it, closing line only on request, ties counted.     |
| `metrics.ts`                                          | Brier, log loss (ε = 1e-6), accuracy, Brier skill score, per-game paired losses.                                                             |
| `calibration.ts`                                      | Ten-bin reliability, ECE, logistic slope/intercept, sharpness.                                                                               |
| `significance.ts`                                     | Seeded bootstrap interval, Diebold–Mariano lag 0, verdict from the interval only.                                                            |
| `segments.ts`                                         | Favourite bands, season stage, favourite side, disagreement decile; `small` under 30 games.                                                  |
| `oos.ts`                                              | Declared train/test split, enforced; walk-forward schedule.                                                                                  |
| `run.ts`, `report.ts`, `charts.ts`, `run-artifact.ts` | The evaluation as data, Markdown, two SVGs, `run.json` under `docs/benchmarks/<runId>/`.                                                     |

Command: `npm run benchmark:market -w @mantua/server -- test=2025 train=2020-2024 [decision=1h|closing] [models=legacy,elo]`.
Results and the first run are in `docs/tasks/002-market-consensus-benchmark.md`.

## Favourite under-valuation — diagnosis and fix (task 003, D-154 / D-155)

The estimator's forecasts were compressed toward 50% (calibration slope
1.60 on held-out 2025; 80+ market favourites given 0.68 against 0.92
won). Three causes confirmed by ablation (`estimator:diagnose`): the
8-game record prior and the 5000-bps record gap shrink bounded win
shares too hard (slope moves almost one-for-one with each), and the
point-differential term — the one unbounded strength signal — was
switched off since Task 079. Home advantage, Elo parameters and
training-data issues were ruled out as causes. The structural fix (point
differential 200 bps/pt, cap 1500; form gap 1000) was chosen walk-forward
on 2020–2022 and brings the slope to 1.09 [0.77, 1.40] with Brier not
worse; post-hoc calibrators (Platt, beta, isotonic in
`lib/benchmark/calibrators.ts`) fitted on 2023–2024 were rejected: the
residual miscalibration swings by season, so a calibrator fitted on one
window mis-corrects the next. The version registry (`versions.ts`) pins
`v_current` as literals; `benchmark:favourites` is the before-and-after
run with the three-way split. Promotion rule and recommendation:
`docs/tasks/003-fix-favorite-undervaluation.md`.

## Core model adjustments (task 004, D-156)

`server/src/lib/adjust/` builds, per game and decision time, the inputs
public at that moment and fits each version as a ridge logistic
regression on training seasons only (`adj-models.ts`; strength and
home-field columns unpenalised, every adjustment penalised; penalty and
home-field mode chosen on an inner split).

| Adjustment      | Method                                                                                                                                                                                                                                                                                                               | Parameters (fitted on 2016–2024)                                                   | Kept             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------- |
| Team strength   | Walk-forward Elo stream (`elo-stream.ts`): finals count 3.5 h after kickoff, margin multiplier with autocorrelation correction, regression to 1500 between seasons; grid chosen on training seasons (`elo-tune.ts`)                                                                                                  | K 20, home 30, carry 0.5, margin on; logit coefficient ≈ 1.1 on the Elo difference | yes              |
| Home field      | 1 off neutral sites; neutral sites on a penalised column; era mode (fixed / post-2020 / trend) chosen on training                                                                                                                                                                                                    | ≈ 0.29 logit (fixed mode chosen)                                                   | yes (structural) |
| Rest, travel    | Rest difference ±7 d, bye, short week; visitor km, time zones, early-West body clock (`rest-travel.ts`, `geo.ts`)                                                                                                                                                                                                    | small, expected signs                                                              | no               |
| QB availability | Value = shrunk EPA per dropback (prior −0.10, 200 dropbacks; `qb-value.ts`); adjustment = expected starter value − mean value of the last four starters, × 35 (`qb-adjust.ts`, double-count guard); report time blends the incumbent by status (Questionable plays 0.688); inactives time uses the announced starter | 0.045 (report) / 0.074 (inactives) logit per point                                 | yes              |
| Other injuries  | Starter-level (snap share ≥ 0.5) listed non-QBs by group, miss probability by status at report time, "no snap" at inactives time; OL cluster (`injury-load.ts`, `snaps.ts`)                                                                                                                                          | small                                                                              | no               |

Decision times: kickoff − 24 h (after the final injury report) and
kickoff − 1 h (after inactives); every input is filtered to its as_of
(`injuries.ts` uses `date_modified`, or the official final-report time for
2025). Command: `npm run adjust:run -w @mantua/server`. Results and the
recommendation: `docs/tasks/004-core-model-adjustments.md`.

## Independent and specialist models (task 005, D-157)

`server/src/lib/models/`: every model is a walk-forward forecaster built
with one shared fitter (`fit-select.ts`: configuration and ridge penalty
chosen on an inner split of the training seasons; seasons never shuffled).

| Model                       | Kind        | File                                                         | Inputs                      |
| --------------------------- | ----------- | ------------------------------------------------------------ | --------------------------- |
| margin-rating               | independent | `margin-rating.ts`                                           | final scores                |
| efficiency                  | independent | `efficiency-indep.ts` (reuses Task 085 `adjustedEfficiency`) | play-by-play EPA            |
| team-stats-logistic         | independent | `team-stats.ts`, `indep-rows.ts`                             | weekly team box-score rates |
| elo, qb, injury, rest, home | specialist  | `specialists.ts` on Task 004's `features.ts`                 | as in Task 004              |

Specialists output a log-odds adjustment to the Elo baseline (fitted with
the baseline as an offset, no intercept) and are `silent` when every input
is 0. `info-test.ts` measures information beyond the market (market
log-odds vs market + signal, fitted on earlier seasons, scored later, per-
game log-loss difference with a bootstrap interval, coefficient with a
Fisher interval); `diversity.ts` the residual and disagreement correlation
matrices; `registry.ts` lists every model with `usesMarket: false`.
Command: `npm run models:run -w @mantua/server`. Results:
`docs/tasks/005-independent-and-specialist-models.md`.

## Calibration measurement (task 006, D-158)

Every probability is scored by one module, `server/src/lib/calibration/`.
Each metric's definition, formula and interpretation is in
[docs/metrics.md](metrics.md). No other file computes a Brier score, log
loss, reliability bin, ECE, calibration slope or bootstrap interval. The
Task 002 harness, the production `/api/calibration` scoring
(`forecast/scoring.ts`), the confidence and team-strength reports and the
Task 003–005 evaluations all import it.

| Layer    | Files                                                                                                                             | Purpose                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Scores   | `scores.ts`, `decomposition.ts`, `reliability.ts`, `logistic.ts`, `spiegelhalter.ts`, `bootstrap.ts`, `random.ts`                 | the metrics, each tested against hand-computed values                                                      |
| Analysis | `segments.ts`, `rolling.ts`, `verdict.ts`, `skill.ts`, `game-rows.ts`                                                             | segments, 100-game windows with the drift rule, verdicts, skill against market and base rate               |
| Reports  | `scorecard.ts` (+ `scorecard-types.ts`), `comparison.ts`, `same-games.ts`, `scorecard-md.ts`, `scorecard-svg.ts`, `run-writer.ts` | one scorecard per (forecaster, version, decision time); comparisons; `run.json` schema `calibration-run/1` |
| Live     | `live.ts`, `live-store.ts`, `live-md.ts`; tables `live_model_forecasts`, `live_model_outcomes` (migration 0040)                   | forecasts recorded before kickoff, immutable at the database, scored at read time                          |

Commands, all `-w @mantua/server`:

- `npm run calibration:scorecards`: backtest scorecards into
  `docs/benchmarks/calibration-*`.
- `npm run calibration:record-live`: hourly, records the forecasts that
  are due.
- `npm run calibration:score-live`: records outcomes and writes the live
  scorecards.

The workflow `.github/workflows/calibration-live.yml` runs the two live
commands hourly. Live and backtest results are never pooled.
`model-series.ts` (split out of Task 005's model run) builds every model's
per-game forecasts for any test seasons. The recorder passes the current
season, so live forecasts come from exactly the backtested code. Results:
`docs/tasks/006-calibration-measurement.md`.

## Unseen-game testing and information beyond the market (task 007, D-159)

**The vault.** 2006–2009 is the only span with a market that no earlier
task loaded. `lib/vault/seasons.ts` makes its rows invisible to every
`games.csv` reader and data loader without a `VaultAccess`.
`lib/vault/access.ts` mints one only for the pre-registered plan
(`docs/evaluation-plan-007.md`), committed and unchanged, and logs every
opening and completion to `docs/vault/access-log.jsonl`. Training, tuning
and calibration code refuses vault seasons outright (`assertTrainable`).
Training windows are a `TrainPlan`: a rolling start (walk-forward) or one
fixed window. The vault's window is 2001–2005, fitted once.

**Pre-registration.** The plan fixes everything before the opening:

- candidates and their frozen code hashes (`lib/vault/freeze.ts`,
  `docs/vault/frozen.json`);
- decision times, tests, α, the false-discovery family, minimum samples,
  verdict rules, segment map, economic check and prospective targets.

`vault:evaluate` refuses if the plan, the source tree or the model hashes
differ from what was committed.

**Test methods** (`lib/evidence/`, defined in
[docs/metrics.md](metrics.md) and the plan):

- the encompassing regression (outcome on market and model log-odds,
  model coefficient > 0);
- the out-of-sample combination gain (market-alone and market + model
  blends fitted on development seasons, applied unchanged);
- paired Diebold–Mariano losses;
- closing line value (slope of the market's move on the model's
  disagreement, same source at both ends);
- Benjamini–Hochberg control, with verdict tests and segment tests as
  separate families;
- power from per-game σ;
- an illustrative flat-stake strategy at quoted prices.

**Prospective.** The live recorder writes each forecast under its frozen
version. The hourly workflow captures the Odds API consensus first.
`prospective:report` (weekly) marks every test interim until its
pre-registered game count. Results: `docs/stage-1-evidence-report.md`.

## Synthesis engine — weighting models by out-of-sample record (task 008, D-160)

**What it does.** `lib/synthesis/` turns the market consensus and the
model signals into one probability per game and decision time.
`synthesize(game_id, as_of)` returns:

- the market and the synthesized probability, with a 95% interval;
- the edge (synthesized − market);
- each eligible model's weight, term and contribution in log-odds;
- every exclusion and why;
- the eligible models' disagreement;
- the evidence flag and the version.

`SynthesisForecaster` wraps it in the Task 002 `Forecaster` interface, so
the harness benchmarks it like any other model.

**Inclusion gate** (`gate.ts`). A candidate can carry weight at a
decision time only if Task 007's verdict for it at that same decision
time is "adds information beyond market". The gate reads the vault run
(`docs/benchmarks/vault-007-2026-11-19/run.json`) and stores its id with
every version. Today nothing passes, so the production synthesis is the
market consensus, and its output says so.

**Combination form** (`combine.ts`, `terms.ts`):
`logit p = logit p_market + Σ w_i · t_i`. This is the brief's
`a + b · logit p_market + …` with `a = 0` and `b = 1` fixed, so zero
weights return the market exactly.

- **The term `t_i`.** For independent models, the Elo baseline and the
  estimator versions, it is the log-odds gap to the market. For the four
  adjusting specialists it is their own adjustment to the Elo baseline,
  and exactly 0 when they are silent. Using the gap to the market would
  count Elo twice.
- **Clipping.** Probabilities are clipped to [0.001, 0.999].
- **Missing forecast.** The model's term is dropped and the other weights
  are not renormalized.
- **Missing market.** No probability: the engine never synthesizes from
  models alone.

**Shrinkage** (`fit.ts`, `cv.ts`). A ridge logistic regression of the
outcome on the terms, with the market's log-odds as a fixed offset. The
penalty `λ·Σw²` pulls every weight toward 0, which is the market alone.

- **Choosing λ.** From 0–10,000 or ∞, by walk-forward cross-validation
  inside the training seasons. Ties go to the larger λ, and a single
  training season gives ∞.
- **The guard** (`guard.ts`). Every fitted row must be out-of-sample,
  checked per row and per model forecast. It refuses vault seasons and
  the evaluation window. The five Task 003 versions have no walk-forward
  record (their weights were chosen on 2020–2022 or 2026), so they are
  never fitted on those seasons.

**Uncertainty** (`evidence.ts`; the interval comes from Task 015's module,
`lib/uncertainty/weight-bootstrap.ts`).

- **Interval.** 200 seeded resamples of the training games, refitted with
  λ held, give the probability interval. Since Task 015 this is the
  module's estimation source; the synthesis also carries the uncertainty
  object.
- **Evidence flag.** True only when a model is eligible and that interval
  excludes the market.
- **Disagreement.** The standard deviation and range of the eligible
  models' probabilities.

**Method choice** (`methods.ts`, `select.ts`, pre-registered in
`docs/tasks/008-synthesis-engine-weighting.md`).

- **Methods compared:** market only, equal weights, unregularized
  stacking and shrunk stacking, plus a recalibrated-market reference.
- **The data:** nested walk-forward folds 2023–2025 on Task 007's
  development forecasts. The method is chosen on the 2023–2024 folds by
  log loss, and a simpler method wins when it is within the interval.
- **The result:** "market only" at both decision times.

**Versions and refits** (`registry.ts`, `schedule.ts`,
`docs/synthesis/registry.json`).

- **Version id.** A hash of the method, λ, weights, resamples, gate,
  training window and seed.
- **Weight history.** Swings of 0.25 or more and sign flips between
  versions are flagged.
- **Refit schedule.** Once a year, before the season (from August 1), on
  every completed season's out-of-sample forecasts, with the gate re-read.
  Never mid-season.

**Live** (`scripts/synthesis-live.ts`). The hourly recorder writes model
`synthesis` under the production version. Its anchor is the Odds API
consensus as it stood at the recording time. `prospective:report`
counts it as a frozen candidate.

**Evaluation** (`npm run synthesis:evaluate`) writes
`docs/benchmarks/synthesis-008-<date>/`. It uses the shared Task 006
scorecards and checks 2025 against the decision-time market.

## Disagreement explanations (task 009, D-161)

**What it does.** `lib/explain/` answers "why does each model differ from
the market?" for any game and decision time.

- **`compare()`** puts the market, every model and the 008 synthesis side
  by side, with the gap in points and log-odds, the weight, the 007
  verdict and the forecast time.
- **The attribution** splits each model's gap into factors.
- **The classification** labels each material gap with its evidence and
  its out-of-sample track record.
- **The summary** is written only from that structure.
- **`slate()`** orders a week's games by the synthesis gap.
- **`npm run explain:evaluate`** validates and builds the track record.
- **`npm run explain:slate`** writes the current week.

**Factor vocabulary** (`vocabulary.ts`, `terms/inputs.ts`). There are
eight factors: team strength, QB availability, injuries (non-QB), rest
and travel, home field, recent form, efficiency and other.

| Inputs                                                                                                                                                                                       | Factor            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `eloLogit`, `fixLogit`, margin-rating's rating difference, the estimator's season record and point differential                                                                              | team strength     |
| `qbAdj`                                                                                                                                                                                      | QB availability   |
| `injOL`, `injSKILL`, `injDL`, `injLB`, `injDB`, `olCluster`                                                                                                                                  | injuries (non-QB) |
| `restDiff`, `byeDiff`, `shortDiff`, `awayKm1000`, `tzShift`, `earlyWest`                                                                                                                     | rest and travel   |
| `home`, `neutralHome`, `international`, `homePost2020`, `homeTrend`, every model's intercept except margin-rating's link intercept, the market model's intercept, the estimator's venue term | home field        |
| the estimator's recent form                                                                                                                                                                  | recent form       |
| `dOff`, `dDef`, `dPrior`, `d_yppOff`, `d_yppDef`, `d_sackOff`, `d_sackDef`                                                                                                                   | efficiency        |
| `d_giveaways`, `d_takeaways`, `d_penalties`, margin-rating's link intercept, the estimator's head-to-head term, calibration maps                                                             | other             |

**Model side** (`terms/`). Each model's log-odds is rebuilt exactly from
what its run fitted. Model code is not changed, so the frozen code hashes
and the prospective record stand.

- **Linear models.** Coefficient × input.
- **Elo and the specialists.** Each fold's Elo is re-chosen by
  `chooseElo`.
- **`v_adjustments`.** Re-run `runFold`.
- **Margin-rating.** The margin is split exactly by re-solving
  `marginAt` with the game marked neutral.
- **The Task 003 estimator.** It adds in bps, rounds and clamps, so exact
  Shapley values split its log-odds. A calibrator adds one
  `logit p − logit p_raw` term.

On 43,862 gaps the rebuild matches every prediction to within 2.2e−15.

**Market side** (`market-model.ts`). The market's log-odds is regressed
(ridge, linear) on the shared inputs, using seasons before the game's
only. The intercept is its home edge. Its fitted terms are the market's
implied prices. The remainder is the "market price no shared input
explains".

**Gap** (`attribution.ts`): `d_f = c_f − m_f`, plus a residual made of
two named parts. They sum to the gap exactly, and this is tested.

**Classification** (`classify.ts`, `sources.ts`, thresholds in the task
doc).

- **Material:** |gap| ≥ 0.20 log-odds.
- **Sources.** "Team rating" groups strength, efficiency, recent form and
  the market's unexplained price. Every other factor is its own source.
- **Dominant:** a source with a 40% share or more.
- **Labels:**
  - information timing: the market moved ≥ 0.10 after the forecast,
    widening the gap;
  - input difference: a missing input (dominant, or priced ≥ 0.15), or
    an unconfirmed starting QB at −24 h;
  - valuation difference;
  - structural;
  - unexplained.
- **Accuracy.** Revised twice after hand checks. 90% (18 of 20) on a
  fresh sample (`docs/benchmarks/explain-009-2026-11-20/hand-check.md`).

**Track record** (`track-record.ts`).

- **Rows:** out-of-sample only. Vault and in-sample rows are refused.
- **Per cell** (decision time × category × dominant source, plus "any"):
  the model's log loss minus the market's, and the closing line value
  toward the model, each with a seeded bootstrap interval.
- **Judgements:**
  - fewer than 30 games: too few to judge;
  - information timing: "market likely better informed" unless the model
    was clearly better.

**Summary** (`summary.ts`, `templates.ts`, `faithful.ts`).

- **Templates only.** Every sentence is a template whose slots must
  appear in the structured output. `untraceable()` checks this on every
  generated summary.
- **No trade language.**
- **The ending.** It always states the 008 evidence flag, then the
  pre-registered advice: investigate further, wait for more information,
  or defer to the market.

**Version:** `exp-<hash of lib/explain>`, recorded with the synthesis
version.

## Model lifecycle and shadow mode (task 010, D-162)

**Lifecycle** (`lib/lifecycle/`, migration 0041). Each forecast slot (today
only `nfl-win-probability`) holds models that move development → shadow →
production → retired.

- **One log, no stored state.** State is never stored. It is replayed
  from the append-only `model_lifecycle_events` log (`events.ts`), so the
  log is the audit trail and the state at once. Every event records who,
  when, why and the evidence; UPDATE and DELETE are refused by trigger.
- **Invariants.** A slot has exactly one production model, or none, in
  which case it serves the market consensus. Entering shadow needs a
  frozen hash; a new version is a new entry with its own record.
- **Promotion needs:** a shadow model, an evidence report, and the
  owner's recorded approval. The CLI asks for the approval as an exact
  statement typed at an interactive terminal (`approval.ts`), so an agent
  cannot approve. The model also needs a serving implementation.
- **Rollback, kill switch, demotion.**
  - Promotion moves the previous production model to shadow, and rollback
    restores it.
  - The kill switch and automatic demotion fall back to market consensus.
  - Nothing replaces a model without approval.
- **Concurrency.** Commands are appended under a per-slot advisory lock
  after re-reading the log (`store.ts`).
- **Initial registry** (owner decisions 2026-11-20):
  - production: `v_fix_structural`, grandfathered;
  - shadow: `v_adjustments`, the two synthesis versions and shadow Elo;
  - development: the other 12 recorded models.

**Serving** (`serving.ts`, `slot-read.ts`, `served-analysis.ts`). The
analysis tool asks the slot what to serve, cached for 60 seconds, falling
back to the last known answer, then the committed initial state.

- **Estimator in production.** Its output is unchanged.
- **Otherwise** (kill switch, demotion, no approved model, or a model
  without a serving implementation): the market's probability is served,
  with a statement saying so. The estimator's evidence, attribution and
  suggestion are dropped, and the edge gate cannot qualify.
- **The alert.** `/api/ops/alerts` stays critical while the slot serves
  the market consensus (`slot-alert.ts`).

**Isolation** (`isolation.ts`, `isolation.test.ts`), default-deny.

- **Where shadow forecasts live:**
  - the live store `live_model_forecasts`, plus the run log
    `shadow_runs`;
  - the forecast ledger's evaluation sources (`shadow_elo`, `checkpoint`).
- **Code that may read them.** A static test allows the store's
  identifiers only in `scripts/`, the schema, the live store and the
  lifecycle store. The client is checked too.
- **User-facing readers.** Every user-facing reader of the ledger drops
  evaluation sources: the calibration gate, the agent's forecast record,
  coverage and proposal follow-ups.
- **Shadow failures stay contained.**
  - The hourly recorder runs each model family isolated
    (`isolate.ts`: an exception, a timeout of 10 minutes or invalid output
    becomes a status).
  - Shadow Elo in the live tick is bounded at 15 seconds.
  - The run-log write never blocks recording.

**Same inputs.** Every forecast of a recorder run carries
`inputs.snapshotId`, a hash of every input file the run read, and
`inputs.runId`, so production and candidates are compared on identical
data. Shadow Elo is paired with the estimator's view written at the same
tick and checkpoint.

**Monitoring** (`shadow-run.ts`, `shadow-eval.ts`, `shadow-md.ts`;
workflow `shadow-report.yml`, Tuesdays). For every candidate at kickoff −
24 h and − 1 h, against production and the decision-time consensus:

- the Task 006 scorecard;
- paired log-loss differences with seeded intervals;
- closing line value;
- the 80+ favourite bias;
- disagreements with production (the largest labelled by Task 009);
- operational health from the run log.

The pre-registered criteria (`docs/shadow-promotion-criteria.md`) give
at most a recommendation. The thresholds:

| What                      | Threshold                                                                                                                              |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Minimum record            | 849 games per decision time and a full season                                                                                          |
| Coverage                  | ≥ 99%                                                                                                                                  |
| Run failures              | ≤ 1%                                                                                                                                   |
| Calibrated                | slope interval includes 1                                                                                                              |
| Not worse than production | paired upper bound ≤ +0.002                                                                                                            |
| To replace production     | upper bound < 0, or equal accuracy plus a fixed bias                                                                                   |
| Consistency               | with the Task 007 vault                                                                                                                |
| Alerts                    | failures, slow runs, input errors, drift (last 100 games: slope outside [0.6, 1.5] or ECE > 0.08), early warning (+0.02 vs production) |
| Automatic demotion        | last 200 games: log loss more than +0.10 above the market (lower bound above +0.05), or a slope interval outside [0.5, 2.0]            |

The workflow applies a demotion and fails on any critical alert.
Operations: `docs/runbook-shadow-mode.md`.

### Stage 1 gate (Task 011)

The gate audits Tasks 001–010 and writes the evidence report and the
Stage 2 eligibility list. It builds no models. Method, gate rules and
eligibility rules were pre-registered in `docs/tasks/011-stage-1-gate.md`.

| Piece              | Where                                                                                                     | What it does                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Static audit       | `scripts/gate-audit.ts`; `lib/gate/{registry-scan,vault-log,prereg,fdr-audit,bh-check}.ts`                | Vault seasons in every run config, the vault access log, plan commit vs run creation times, an independent BH recomputation with every verdict re-derived, frozen hashes                         |
| Look-ahead audit   | `scripts/gate-lookahead.ts`, `gate-forecasts.ts`, `gate-synthesis.ts`; `lib/gate/truncate.ts`             | Future-data invariance: remove everything not final by the as_of, rebuild the forecast, compare at 1e−12; restore the game's own snaps or starters to name the cause                             |
| Vault reproduction | `lib/vault/access.ts` (`purpose: "reproduction"`), `scripts/vault-evaluate.ts reproduce=`                 | A logged opening that never counts as an evaluation; compared with the original by `lib/gate/compare-runs.ts`                                                                                    |
| Production audit   | `scripts/gate-prod-audit.ts`, workflow `gate-audit.yml`                                                   | Refuses unless the session is read-only; triggers, rows at or after kickoff, versions vs the frozen manifest and lifecycle, outcomes, run log, lifecycle replay, the shadow evaluation run twice |
| Report             | `scripts/gate-report.ts`, `lib/gate/report*.ts`, `sourced.ts`, `exclusions.ts`, `reproduction-summary.ts` | Reads only committed run files; every number carries its run file and a pointer; refuses to write an unsourced number; excluded results keep direction, never magnitude                          |
| Eligibility        | `lib/gate/eligibility.ts`, `eligibility-evidence.ts`                                                      | Schema `stage2-signal-eligibility/1`: approved / interim / not approved per signal and decision time; market consensus always approved                                                           |

Outputs: `docs/stage-1-gate-report.md` and
`docs/benchmarks/gate-011-2026-11-21/`. The gate decision itself is the
owner's (D-163).

## Live prediction-market data (task 012, D-164)

Read-only prices, depth, liquidity and volume for NFL game contracts on
the venues D-164 approved: **Polymarket (international) only**, under
D-139 as extended by D-164. Every venue output is operator-only (D-139
condition 2). Code in `server/src/lib/venue-data/`. Venue research and
terms: `docs/venues/`.

### Adapter interface (`adapter.ts`)

One `VenueAdapter` per venue:

- `discover(window)` returns `VenueContract[]` for games kicking off in
  the window, with the raw settlement wording.
- `snapshot(ids)` returns REST `BookSnapshot[]`. It is the first state,
  the fallback and the recovery path.
- `stream(ids, onEvent, onNotice)` is optional. It emits normalized
  `VenueEvent`s (book, level, trade, tick, status, settled) and transport
  notices.
- `capabilities` declares:
  - the sequence model: `seq` (contiguous numbers), `hash` (Polymarket:
    hashes, ms timestamps and best bid/ask echoes) or `block` (an AMM);
  - the price unit, the staleness threshold and the REST batch size.

The interface has no method that places, cancels or signs anything, and an
adapter receives no wallet and no trading credential.

### Data model (`model.ts`, `units.ts`, `book.ts`)

- **Prices.** A probability in [0, 1] with the venue's native string and
  unit beside it. They are compared at six decimals (`roundP`).
- **Book levels.** Sized in contracts and in dollars (price × contracts
  for a $1 contract). Bids are kept highest first, asks lowest first.
- **Top of book.** Best bid and best ask. Mid and spread exist only when
  both sides do, so an empty side is never filled with a made-up price.
- **Level changes.** A change sets the level's new aggregate size; 0
  removes the level.
- **Timestamps.**
  - Every snapshot carries the venue timestamp, our received time and the
    venue's sequence number or hash where given.
  - A book without a timestamp is not a snapshot.
  - Polymarket's REST `last_trade_price` is dropped because it carries no
    trade time. Trades come from the stream.
- **Contracts.** A `VenueContract` is the thing whose YES pays (on
  Polymarket, one outcome token). It carries:
  - the venue's event, market and contract ids, and the title;
  - the market kind (`moneyline` / `spread` / `total`, the D-164 scope)
    and the line;
  - the outcome label and the raw wording;
  - its status (open, paused, closed, settled), the venue's statistics and
    the venue's kickoff.

### Mapping rules (`wording*.ts`, `mapping.ts`, `templates.ts`)

1. **Game.** The venue's home and away teams (Polymarket:
   `teams[].ordering`, never the title order) and kickoff are matched to
   `canonical_games` with Task 001's `matchEvents`. The result must be:
   - matched;
   - not swapped home and away;
   - within an hour of the schedule's kickoff. A moved kickoff means a
     postponement.
2. **Wording.** The settlement text is split into sentences, and each one
   must match one exact recognized pattern (`wording-clauses.ts`, written
   from recorded venue wording).
   - **Recognized:** winner, spread cover and its otherwise sentence, total
     over and under, overtime included, a tie resolving 50-50, an outcome
     standing if determined before abandonment, and no-result resolving
     50-50.
   - **Unrecognized:** any other sentence. The contract is never mapped
     automatically.
3. **Consistency.** The wording must say what each outcome label pays on,
   and agree with the line: a half-point line clears at the next whole
   point (−1.5 → win by 2; O/U 24.5 → 25).
4. **Flags.** Overtime included or unstated (a total that does not
   mention overtime), tie at half, no-result at half, outcome stands,
   spread, total. A contract with any flag is not plain.
5. **Approval.**
   - A non-plain contract maps automatically only when its wording template
     is listed in `APPROVED_WORDING_TEMPLATES` with the owner's recorded
     approval.
   - The template is the text with team names, dates, times and numbers
     removed, plus its 16-hex id.
   - Entries are added only on the owner's approval, never by the agent.
     D-165 (2026-11-21) approved the four Polymarket templates of the
     first review queue: moneyline, total, and spread with the home or
     the away team to cover.
6. **Review queue.**
   - Everything else is `review`, with machine-readable reasons (for
     example `game_unmatched:no_schedule_game_in_window`, `kickoff_moved`,
     `unrecognized_wording`, `line_mismatch`,
     `non_plain_template_not_approved`) and the raw wording.
   - The game and outcome are still filled in where known, so the owner
     sees what the mapping would be.

**Outcomes** are stored in team keys:

- `winner(teamKey)`;
- `spread(teamKey, minMargin, cover|fail)` — the YES of the other team's
  token is "fail";
- `total(threshold, over|under)`.

### Live data (`live-*.ts`, `polymarket/stream.ts`, `feed*.ts`, `runner.ts`)

- **Stream.** Polymarket's public market channel. On open it subscribes
  with `custom_feature_enabled` (adds `best_bid_ask` and
  `market_resolved`), sends `PING` every 10 s, and closes the socket after
  30 s of silence (a half-open connection).
- **Reconnect.** After 1 s, 2 s, 4 s … capped at 30 s, with jitter. A
  disconnect puts every book into resync.
- **Gaps without sequence numbers.**
  - Each `price_change` echoes the venue's best bid and ask after the
    change. A local book that disagrees with the echo, or a delta that
    crosses the book, means a missed message.
  - A separate `best_bid_ask` message is not a check. The venue sends it
    before the `price_change` it reflects, in the same frame (recorded
    2026-11-21), so it only confirms the book is alive.
  - The delta is not applied, the book enters resync, and a REST snapshot
    replaces it. Each contract's resync is retried at most every 10 s.
  - An older message after a newer one is out of order: counted and
    ignored.
  - The exception is a book waiting for a resync: it takes the REST
    snapshot whatever its time. Polymarket stamps a REST book with its
    last change, not the request, so it can be older than the deltas
    already seen.
- **Staleness threshold: 120 s.** Every followed book is refreshed by REST
  each minute. A book is stale when it has no snapshot, is waiting for a
  resync, or nothing confirmed it for 120 s (two missed refreshes and no
  stream message).
- **Heartbeat.** A once-a-minute heartbeat records which books are stale.
  A stale book is an incident the first time it is seen.
- **Schedule (`runFeed`).**
  - Discovery every 15 minutes, for kickoffs from 6 h ago to 8 days ahead.
    The stream is reopened when the followed set changes.
  - Refresh and heartbeat every minute.
  - Resyncs within a second.
- **Followed contracts (`main-lines.ts`).**
  - A Polymarket game has about 56 moneyline, spread and total markets.
    Per game the feed keeps the moneyline, two spread markets and two
    total markets. That is about 10 contracts a game.
  - Among lines with at least $100 of posted liquidity, the narrowest
    quoted spread wins, with liquidity as the tiebreak. Ranking by
    liquidity alone picked books 15–19¢ wide; with this rule the measured
    average is 9¢ for spreads and 13¢ for totals.
  - The quoted spread only ranks lines. It is never stored or shown.
  - A kept contract is followed when its game matched the schedule, mapped
    or queued, so data exists when the owner approves a template.

### Storage (migration 0042)

**Tables.** Nine tables, operator-only. Venue rows carry the Terms'
effective date and `quarantined_at`; a clean stop quarantines, never
deletes.

- `venue_contracts` and `venue_contract_mappings` hold the current state.
  The review queue is `status = 'review'`.
- Append-only:
  - `venue_contract_status` (status history and settlement);
  - `venue_market_stats` (volume 24 h and total, liquidity, open interest
    where published);
  - `venue_book_snapshots`;
  - `venue_top_of_book`;
  - `venue_trades`;
  - `venue_feed_heartbeats` and `venue_feed_incidents`.

**Policy, kept small for the Neon quota.**

- Every top-of-book change and every trade is a row.
- A full book is stored:
  - when it is the first;
  - when it ends a resync;
  - when its hash changed and 5 minutes have passed since the last stored
    book.
- Statistics are appended only when they change.
- Heartbeats are one row a minute.
- **Measured live** (2026-11-21, 3 minutes, local database): 23 games, 230
  contracts, 231 books, 594 top rows, 230 statistics rows, one resync,
  every book fresh at every heartbeat.

**Reads (`read.ts`, `read-executable.ts`).** Every row is the latest at or
before `as_of` **by our received time**, so nothing Mantua had not yet
received is visible.

- `getMarket(gameId, asOf)` lists the contracts first seen by then whose
  mapping names the game. The mapping is the current review state; an
  owner approval is not back-dated.
- Per contract it returns:
  - status and settlement, the top (bid, ask, mid, spread, sizes, both
    timestamps), the last trade and the statistics;
  - staleness: no price, a feed not confirmed within 120 s, or listed stale
    by the heartbeat.
- A stale contract has `top: null`. Its `lastKnownTop` is returned
  labelled.
- `getExecutablePrice(contractId, side, size, asOf)` walks the last stored
  book.
  - It returns the average fill, the worst price, the filled and unfilled
    size, the impact against the mid (positive = cost) and the per-level
    fills.
  - `feesApplied: false`.
  - `result` is null when stale, with `lastKnown` kept.
  - `book_older_than_top` flags a later top-of-book change that disagrees
    with the stored book.

### Quality, cross-venue view, coverage, operator access (Phase D)

- **Quality flags (`quality.ts`, `coverage-quality.ts`).**
  - Always flagged: crossed book (bid ≥ ask), empty book, one-sided book,
    a price outside [0, 1].
  - `extreme_spread`: ask − bid above 0.10.
  - `jump_without_trade`: the mid moves more than 0.05 between two
    consecutive top-of-book rows with no trade received between them.
  - `pair_sum_off`: the two outcome tokens' latest mids sum to more than
    0.03 away from 1.
- **Cross-venue view (`cross-venue.ts`, `read-cross-venue.ts`).** Per game
  at `as_of`, it lists each venue's:
  - home-win price: the mid of the home-winner contract, or 1 − the mid of
    the away-winner contract, with bid and ask mirrored;
  - bid, ask and spread;
  - depth within 2¢ of mid, from the last stored winner book;
  - staleness, mapping status and flags.

  Beside them sit the Task 001 consensus (`getConsensus`) and the Task 008
  synthesis, both at or before `as_of`.

  The stored synthesis lives in a Task 010 shadow store, which only
  evaluation and monitoring code may read (D-162).
  - The script `npm run venue-data:cross-venue -w @mantua/server --
game=… asOf=…` supplies it.
  - The operator route returns the view with `synthesis: null` and a
    `synthesisNote` saying where to read it.
  - Admitting operator routes to that guard is an owner decision. A gap to the consensus, in points, is computed only when:
  - the game is pregame (D-149);
  - the venue price is not stale;
  - the contract is mapped, not merely queued.

  A tie resolving 50-50 is carried as a flag, because the venue price is
  then not exactly P(home wins).

- **Daily coverage report (`coverage*.ts`).** For a UTC day:
  - games kicking off in the next 7 days, each counted as mapped, queued
    only, or without a contract;
  - the average spread of two-sided, uncrossed tops, and the average depth
    within 2¢ of stored winner books;
  - minutes running and connected, and the connected share;
  - stale incidents, resyncs and disconnects;
  - quality-flag counts.

  Command: `npm run venue-data:coverage -w @mantua/server -- date=YYYY-MM-DD`.

- **Review queue (`review-read.ts`).** Contracts awaiting review are
  grouped by wording template, with the reasons, the contract and game
  counts, and one raw wording verbatim. Command:
  `npm run venue-data:coverage -w @mantua/server -- queue`. Approving a
  template is an owner decision. The agent then records it in
  `APPROVED_WORDING_TEMPLATES` with the decision id.
- **Operator routes (`routes/ops-venue-data.ts`).** All behind `Bearer
MANTUA_OPS_KEY`. Parameters are validated before any read.
  - `GET /api/ops/venue-data/market?gameId=&asOf=`
  - `…/executable?contractId=&side=&size=&asOf=`
  - `…/review-queue`
  - `…/coverage?date=&format=md`

  None is public, under D-139 condition 2.

**Running it.**

- Command: `npm run venue-data:run -w @mantua/server -- minutes=N`.
  Nothing runs unless `VENUE_DATA_ENABLED=1`.
- Workflow: `.github/workflows/venue-data.yml`. Each run lasts up to
  5.5 h; runs queue and never overlap. It is gated on the repository
  variable `VENUE_DATA_ENABLED`, scheduled runs included. Schedule (UTC):
  - Sunday 16:30 and 21:30;
  - Monday 23:30 and Thursday 23:30;
  - Saturday 16:30 and 21:30 in December and January.

  Special slates (Thanksgiving day games, international mornings) need a
  dispatch. About 22 runner-hours a regular week.

## Contract specifications (task 013)

What each venue contract pays for, as a structured, versioned spec, used
three ways:

- to convert Mantua probabilities into payout probabilities;
- to decide which contracts are truly equivalent across venues;
- to check settlements.

Code is in `server/src/lib/contract-spec/`, migration 0043. Venue rules
are in `docs/venues/polymarket-settlement.md`.

### Spec schema (`model.ts`)

| Section    | Fields                                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity   | Venue, market, contract, canonical game, home and away keys, outcome, kind, label                                                                                          |
| Event      | `definition`, `overtimeIncluded`, `resultSource`                                                                                                                           |
| Edge       | `tie`, `postponement` (deadline and payout if not played), `cancellation`, `abandonment` (a decided result stands; otherwise), `venueChange`, `forfeit`, `scoreCorrection` |
| Settlement | `mechanism`, `challengeSeconds`, `dispute`, `payoutPerContractUsd`, `noOutcomeHandling`, `lateAfterHours`                                                                  |
| Trading    | `tickSize`, `minOrderSize`, `maxOrderSize`, `positionLimit`, `haltRules`, `lastTradingTime`, `feeScheduleRef` (a reference only; fee maths is the transaction-cost task's) |
| Provenance | Raw text (description plus every clarification, verbatim), source URL, API fields, retrieval time, SHA-256, unread sentences                                               |

**Fields.**

- Every field is `known` (with a value and a source: `venue_api`,
  `rules_text` or `owner_confirmed`) or `unknown` (with a reason).
- Nothing is defaulted.
- A payout is `pays(yes)`, `void(refund)` or `not_applicable`, always from
  the YES token's point of view.

**Payout-affecting fields** (`PAYOUT_FIELDS`):

- the event definition, overtime and the result source;
- every edge rule;
- the settlement mechanism, the payout per contract and no-outcome
  handling.

### Extraction and review

**Polymarket (`polymarket-extract.ts`).**

- **Rules text.** Event and edge rules come from Task 012's exact
  sentence patterns.
- **API.** Settlement and trading terms come from Gamma fields:
  `resolutionSource`, `resolutionMechanism`, `resolvedBy`,
  `customLiveness`, `umaBond`, `fallbackResolutionType`,
  `clearBookOnStart`, `secondsDelay`, the tick size, the minimum order
  size and `feeType`.
- **Owner confirmations.** Facts only the venue's documentation states,
  and rules the text is silent on, stay unknown until the owner confirms
  them in `confirmations.ts`, with a decision id. A confirmation never
  overrides what the venue states.
  D-166 (2026-11-21) confirmed the six Polymarket rules: $1 per contract,
  venue moves, forfeits, score corrections, overtime on totals, and a
  24-hour settlement deadline.

**Spec complete** (`completeness.ts`): every payout field is known and no
rules sentence was left unread.

- Only spec-complete contracts may feed EV, trade quality or trade preview.
- Everything else is listed with its missing fields: the review queue and
  `GET /api/ops/contract-spec`.

### Versioning (`versioning.ts`, `spec-sync.ts`, `store.ts`)

- **When it runs.** After every feed discovery (every 15 minutes), each
  mapped contract's spec is re-extracted, with clarifications re-read at
  most every 6 hours per market.
- **What a change does.** A changed spec appends a version, valid from its
  retrieval time.
  - A change in the raw rules text is `changed_review`. It carries the
    field and line diff and raises the `contract-spec-changed` alert until
    the owner acknowledges it.
  - Other changes (API fields, confirmations) are plain new versions.
- **Reads.** `getSpec(contractId, asOf)` returns the version valid at
  `as_of`, so new rules are never applied to past data.

### Payout probability (`payout.ts`)

`payoutProbability(spec, {homeWin, awayWin, tie, tieSource})`:

- **Winner contracts.** E[payout] = P(team wins) + P(tie) × the tie payout.
  For a voiding tie, E is conditional on no void and P(void) is given.
- **Overtime excluded.** Uses regulation probabilities from the historical
  rate of games tied after regulation (5.50%, 2017–2025 regular season,
  nflverse), stated in `assumptions`.
- **Two-way forecasters.** A forecaster that gives only P(home | decided),
  such as the sportsbook consensus, gets the documented tie rate
  (`outcomeProbs`): 0.336% in the regular season, 0 in the playoffs.
- **No result.** The rules' no-result payout is reported. Its probability
  is not estimated, because nflverse omits cancelled games.
- **Refused.** Spread and total contracts (no forecaster provides a margin
  or total distribution), and any contract whose tie or overtime rule is
  unknown.
- **Every comparison uses it.** Mantua probabilities and venue prices are
  compared only through this function. Task 012's cross-venue gap now uses
  the consensus's payout under the contract's own rules, and only for
  spec-complete contracts.

### Equivalence (`scenarios.ts`, `equivalence.ts`)

**Comparison basis.** Contracts on the same game and outcome are compared
on two things:

- what YES pays in each scenario: win in regulation, win in overtime, loss,
  tie, not played by the deadline, cancelled, abandoned without a result;
- the published resolution source, venue-change, forfeit and
  score-correction rules, mechanism and payout per contract.

**Outcomes.**

- **Equivalent:** identical on all of these.
- **Similar, not equivalent:** any difference, with the differences listed.
- **Unresolved:** a contract with an unknown payout rule, never equivalent.

The cross-venue view shows each venue row's class, and direct comparison
is allowed only within a class.

### Settlements (`settlement*.ts`)

- **Reading.** After kickoff + 2 h, Gamma's closed markets give each
  token's payout, settlement time and the oracle's status history.
- **Prediction.** The predicted payout comes from the spec in force at
  settlement and the official result in `canonical_games`. Overtime only
  matters when the game went to overtime.
- **Flags.**
  - `mismatch` (critical alert);
  - `equal_split`;
  - `disputed`;
  - `late`, only against a known deadline;
  - `no_spec`.
- **History per venue.** On-time rate where judged, mismatches, equal
  splits, disputes, average delay. Available at
  `GET /api/ops/contract-spec/settlements`.

### Summaries (`summary.ts`)

Templated from the spec only. Non-standard rules come first (a half-pay
tie or no-result, overtime excluded or unknown). Unknown fields are shown
as unknown.

## Expected value (task 014)

The expected value of buying one contract, on one side, at one size, at
the price that size fills at. It comes with an interval, a label and what
it includes. Analysis, not a recommendation. Code is in
`server/src/lib/ev/`.

### Inputs, all at as_of

- **Probability (`signal.ts`).**
  - An approved signal from the Task 011 eligibility list, for the
    decision time (`decisionOf`: kickoff − 24 h, kickoff − 1 h) and
    segment. It is read through a loader that only evaluation scripts may
    supply.
  - Otherwise the market consensus, labelled `no approved signal`. The
    consensus is the baseline, never an approved signal.
  - An unreadable list fails closed.
  - Today (D-163) no model is approved, so every EV uses the consensus.
- **Payout probability.** Task 013 `payoutProbability`, with the void
  probability. Never the raw win probability.
- **Price.** The Task 012 book walk at the requested size: average fill,
  worst price, filled and unfilled. Never the mid or the last trade.
- **Gates (`gates.ts`).** A spec in force and complete, an open market, a
  fresh book, a probability, and asks to buy. Otherwise `not evaluable`
  with the reason.
- **NO side.** Buys the other outcome token of the same market, at its own
  book and under its own spec. Polymarket's binary markets are
  complementary tokens.

### Formulas (`formula.ts`)

    EV per contract = (1 − P(void)) × P(pay) + P(void) × refund − c

- `P(pay)` is the expected payout given no void: a half payout counts 0.5.
- `c` is the average fill price.
- The refund on a void is the cost paid. That is the only refund rule
  priced; any other is not evaluable.
- **Outputs:** total = EV × filled contracts; per dollar = EV ÷ c.
- **Break-even payout probability** = c.
- **Gross gap** = P(pay) − the price of one contract. It is reported
  separately from EV at size.
- **Size ladder (`ladder.ts`):** 1, 10, 100 and 1,000 contracts, plus the
  most available at prices up to P(pay). A partial fill shows EV on what
  fills and the unfilled size.
- **Lockup:** days to the spec's settlement deadline, and EV per dollar
  per day.

### Uncertainty and labels (`label.ts`)

- **Interval:** the 95% interval of the payout probability and of EV from
  one joint simulation in Task 015's module (below). Each carries the
  uncertainty object. `label.ts` has no interval code.
- **Labels:**
  - `positive` only when the whole interval is above zero and the 008
    evidence flag is true;
  - `negative` when the whole interval is below zero;
  - `inconclusive` otherwise;
  - `no approved signal` for the consensus;
  - `not evaluable` with a reason.

### Cost hook (`costs.ts`)

- **Signature:** `expected_value(…, costs = null)`.
- **Without a cost model:** every output's `excludes` says "before fees
  and execution costs".
- **With Task 016's model** (`costModelFromDb`): the output adds the costs
  object and `netEv` (per contract, total, interval, hurdle note), and the
  label is on net EV. `includes` and `excludes` list each cost component.
  If costs cannot be estimated, the EV is not evaluable.

### Slate and backtest

- **Slate.** `evSlate` and `npm run ev:slate` cover every mapped winner
  contract of the next seven days, sorted by the EV interval's **low**
  bound, never by central EV. Not-evaluable contracts come last, with
  their reasons.
- **Backtest.** `ev:backtest` and the read-only `ev-backtest` workflow
  take every settled contract (Task 013) and evaluate it at each decision
  time on stored books only, at a flat 10 contracts.
  - Realized EV = payout − price paid.
  - It reports realized ÷ predicted (a ratio of sums) and the mean of
    realized − predicted, each with a seeded bootstrap CI (seed 20261121,
    2,000 resamples).
  - Results are overall, by EV bucket and by label, before costs.

## Transaction costs (task 016)

Every cost of entering a position, per venue, in a versioned form. Code is
in `server/src/lib/costs/`.

### One decomposition (`types.ts`, `estimate.ts`)

    total execution cost = (average fill − mid) + fees + delay + other
                         =  spread + impact      + fees + delay + other

- **Spread** = best price − mid. **Impact** = average fill − best price.
  Both come from Task 012's book walk and are already inside the fill
  price Task 014's EV pays. Each component carries `inFillPrice`.
- **Net EV** subtracts only fees, delay and other. Tests prove the
  identity on hand-computed books.
- **Fees** (`fees.ts`): the schedule's formula per fill, with its
  rounding. Rates never live in code.
- **Delay:** the measured mean adverse move of the best ask over the fill
  horizon (Task 015's price history), with its 80% range. A favourable
  drift is not credited. Its spread enters the interval through Task
  015's price source, once.
- **Other:** the schedule's per-trade costs. Per-account costs (deposit,
  withdrawal, conversion) are listed apart and never spread over trades.
- **Maker path** (`paths.ts`, `fill-prob.ts`): no fee, and a separate,
  approximate estimate of the cost of not getting filled.
- **Exit path:** the closing sale's spread, impact and fee on the book at
  as_of. Informational: EV holds to settlement.

### Fee schedules (`schedule.ts`, `monitor.ts`, `store.ts`)

- **Reviewed versions** are data files, `docs/venues/fee-schedules/`,
  each with sources, retrieval time and valid-from date. See
  `docs/venues/polymarket-fees.md`.
- **as_of:** `scheduleAt` returns the version in force then, never a later
  one. Before the first recorded version there is no estimate.
- **Refused, not guessed:** an unknown fee type, or an exponent other
  than 1.
- **Re-fetch:** at each feed discovery, the followed markets' published
  fee parameters are compared with the version in force. A difference
  stores a new version (`fee_schedule_versions`, migration 0044) from that
  moment with its diff. It is used at once, flagged `detected`, and the
  `fee-schedule-changed` alert stays up until it is acknowledged.

### Hurdle (`hurdle.ts`, `ev/net.ts`)

- **Table:** per venue, price level (every 5¢) and size, the edge over the
  fill price needed for net EV > 0: (fees + delay + other) per contract.
- **Per result:** the edge over the mid needed at that size, with the
  book's spread and impact added, beside the estimate and its interval.
- **Across venues** (`compare.ts`): for one Task 013 equivalence class,
  the lowest all-in price per contract. One priced venue is said to be no
  comparison; D-164 approves Polymarket only.

### Accuracy (`accuracy.ts`, `fills.ts`)

- **Stored books:** predicted cost over the mid at the decision against
  the same order on the first stored book one fill horizon later, split
  into delay and impact errors, by venue, liquidity level and size.
  `costs:report` and the read-only `costs-report` workflow run it.
- **Real fills:** `compareFill` and `fillBias` are ready for the paper
  trading and execution tasks. The alert fires when actual costs exceed
  predictions by more than 0.005 per contract on average over 30 fills.
- **Backtest:** `ev:backtest` runs before and after costs and reports how
  many "positive" results remain.

First run: `docs/benchmarks/costs-016-2026-11-22/`.

## Liquidity and slippage (task 017)

A view of each market's liquidity. Code is in `server/src/lib/liquidity/`.
It prices nothing: every price, EV, interval and cost comes from Tasks
012, 014, 015 and 016, and a test fails if a file here walks a book or
applies a fee.

### Profile (`profile.ts`, `reliability-read.ts`)

- **Depth bands:** contracts and dollars within 1¢, 2¢ and 5¢ of the mid,
  on each side.
- **Spread:** now, and its median over the last 24 hours.
- **Activity:** trades and volume in the last 24 hours, and time since the
  last trade.
- **Concentration:** the share of a side's depth at its largest level.
  Books store price levels, not single orders.
- **Across venues:** total depth per band and each venue's share, for one
  Task 013 equivalence class.

### Labels (`label.ts`)

| Label         | Rule (on the asks)                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| Not tradeable | Stale data; an empty, one-sided or crossed book; ask depth below the minimum order. No EV and no capacity. |
| Deep          | Spread ≤ 0.02, ≥ 1,000 contracts within 2¢, concentration ≤ 0.6, fragile share ≤ 0.25, refill share ≥ 0.5. |
| Adequate      | Spread ≤ 0.04 and ≥ 100 contracts within 2¢.                                                               |
| Thin          | Anything else.                                                                                             |

Depth whose reliability is not measured can be at most adequate.

### Capacity (`capacity.ts`, `ev-liquidity.ts`)

- **EV capacity:** the largest size at which net EV per contract is above
  zero, at the central estimate and at the 95% interval's low bound. The
  low-bound one is the conservative capacity.
- **Impact capacity:** the largest size whose impact (Task 016's impact
  component) stays within 2¢ of the best price.
- **Usable depth:** displayed depth less the measured fragile share.
  Unmeasured depth counts at half. No capacity exceeds it.
- **Curve:** net EV with its interval against size.
- **On every EV result:** `expected_value` returns `capacity` beside the
  EV, with the liquidity label.
- **Split (`split.ts`):** a read-only simulation of dividing one order
  across two venues at each venue's all-in price. No order is placed.

### Reliability (`reliability.ts`)

Both measures are judged at the end of their window, not at the first
dip. Market makers cancel and replace quotes within milliseconds and the
feed stores each step, so a first-dip rule counts ordinary refreshing as
vanished depth.

- **Resilience:** one event per buy (a trade at or above the best ask)
  that took ask depth, never more than the trade's own size. After a
  sizeable buy the price usually moves and depth re-forms at the new best
  price, so depth and price are read separately, 5 minutes later:
  - Refill share: the best ask's size then over its size before the buy,
    at whatever price the best ask now is. This is the label's test.
  - Price move: the best ask then minus the best ask before.
  - Same-price refill: the share of the taken depth back at the old
    price. Reported only: it is near zero whenever prices move.
  - Recovery time: only for buys that left the best ask under 80% of its
    size; when it last returned to 80% and stayed.
- **Quote stability:** the share of newly displayed ask depth that is
  gone 30 seconds later with no buy to explain it (the fragile share),
  and how often depth is pulled within 5 seconds before a trade.
- **By liquidity level:** every event is assigned to the level of the
  book it happened on (spread ≤ 1¢ tight, ≤ 3¢ medium, wider wide; Task
  015's buckets). A book's label and capacity discount use its own
  level's numbers. The venue's pooled numbers are reported but never
  borrowed: they are dominated by wide, far-from-kickoff books.
- Fewer than 30 events leaves a measure unmeasured at that level. A window
  that runs past as_of is not counted.

### Over time (`over-time.ts`) and slippage (`slippage.ts`)

- **Time buckets:** 3+ days, 1–3 days, 6–24 h, 1–6 h, final hour, in play;
  by venue and game type (prime time or daytime; pick'em or favourite).
- **News:** the hour before against the hour after inactives (kickoff − 90
  min), the final injury report and large trades.
- **Timing note:** when liquidity is usually best for the game type,
  beside what would narrow Task 015's interval most.
- **Slippage validation:** Task 016's `accuracyRows`, split by time before
  kickoff. A group underestimated by more than 0.005 per contract over at
  least 30 orders is logged as a fix for Task 016, where the fix is made.

`liquidity:report` and the read-only `liquidity-report` workflow run all
of it, with the week's liquidity slate (`slate.ts`).

## Position sizing (task 018)

A recommended size, possibly zero, for each opportunity. Code is in
`server/src/lib/sizing/`. It recommends only: no order is placed or
prepared, and Stage 3 enforces risk limits again on its own.

### Inputs

- **From Tasks 013–017**, through one function per opportunity that
  returns the result at any size: the EV label, net EV with its interval,
  the net effective price (average fill + fees + other costs), the payout
  probability at its central value and its 25th and 10th percentiles, and
  the void probability. Plus the liquidity label, the conservative
  capacity and the contract's limits.
- **Risk settings** (`settings.ts`): versioned data in
  `docs/sizing/risk-settings.json`. A change is a new version; sizing at
  as_of uses the version in force then. The limits, and since D-177 the
  total Kelly budget and `maxKellyStake`, come from the risk policy
  (`docs/risk/policy.json`) in force at as_of (`kelly-caps.ts`).
- **Portfolio** (`portfolio.ts`): the `PortfolioState` interface (capital,
  available capital, positions, exposure by filter, committed since a
  time). `paperPortfolio` implements it from paper capital and a list of
  positions until the portfolio tasks replace it.

### Method (`kelly.ts`, `size.ts`, `caps.ts`)

1. **Zero first**, each with its reason: the settings' `no_trades` mode;
   any EV label but "positive" (which already needs an approved signal
   and evidence); a not-tradeable contract, or a thin one unless enabled;
   net EV per dollar under the minimum; no available capital.
2. **Kelly** for a contract paying $1 bought at net effective price c
   with payout probability p: f\* = (p − c) / (1 − c). NO is the same
   formula on the other outcome token. With a void probability, a void
   refunds the price but not the fees, and the stake that maximizes
   expected log growth is found by bisection.
3. **Conservative probability:** p is the settings' percentile of Task
   015's payout distribution (25th by default), never the central
   estimate. The size at the central estimate and at the 10th percentile
   are reported for comparison only.
4. **Fractional:** times the settings' Kelly fraction. The full stake is
   also capped at `maxKellyStake`, because Kelly is jumpy near 1¢ and 99¢.
5. **Consistent with the price:** the price rises with size, so the size
   is the largest one the stake at that size's own price still buys
   (bisection).
6. **Caps, in order:** conservative capacity; the venue's maximum order
   and position limit; the owner's limits per position, game, team, day
   and week and total NFL exposure; available capital. Existing exposure
   counts against each. The first cap to give the smallest size is the
   binding limit.
7. **Rounding:** whole contracts; under the minimum order the size is
   zero.
8. **Positive at the size:** net EV is re-read at the final size and must
   still be labelled positive, or the size steps down.

### Slates (`slate.ts`)

- **Same game is one exposure.** Each opportunity pays on one team; YES on
  a team and NO on its opponent are the same exposure. Within a game the
  best by conservative net EV per dollar is kept. One paying the other
  team would offset it, and one paying the same team elsewhere would
  double it; both are left out with the reason. A position already held
  decides the side.
- **Scaling.** If the stakes together exceed the slate limit (the least of
  the total Kelly budget, the day, week and NFL-exposure room, and
  available capital), every stake is scaled down by the same factor.
- **Ranking and what was left out.** Results are ranked by conservative
  net EV per dollar; everything left out is listed with its reason.
- Different games are treated as independent, with a flag saying so.

### Output

`size_position(contract_id, side, as_of, portfolio, settings)` and the
slate version (`size-read.ts`) return: contracts, dollars and share of
capital; the binding limit in plain terms; the chain (probabilities,
price, full and fractional Kelly, every cap); net EV at the size with its
interval, the maximum loss and the probability of loss; the sensitivity
sizes; source ids including the settings version; and the note that it is
a recommendation.

### Backtest and default (`backtest.ts`)

- **Rules:** a flat stake of 1% of starting capital, and Kelly at 0.1,
  0.25 and 0.5, all under the same caps. Seed 20261122, 2,000 resamples.
- **Per rule:** total return with its interval, growth per slate, maximum
  drawdown, longest losing streak, volatility, the chance of ending 20%
  down (resampling seasons), and how often a cap decided the size.
- **Choice:** among Kelly fractions whose return is inside the best one's
  interval, the least likely to end 20% down. If no rule places a bet or
  none makes money, the default is no trades.
- **Today:** no trades. Nothing is sizeable without an approved signal.
  Every figure is labelled a simulation.

`sizing:report` and the read-only `sizing-report` workflow run it. First
run: `docs/benchmarks/sizing-018-2026-11-22/`.

A settled position's P&L is `settlePnl`: `settlePerContract` (the payout
less the net effective price; a void keeps the fees) times the contracts,
rounded to the cent. Tasks 019 and 026 settle with the same two functions.

## Scenario analysis (task 019)

What happens to a trade if something specific turns out a certain way.
Code is in `server/src/lib/scenarios/`. The engine applies overrides to
the inputs at as_of and re-runs Tasks 013–018 on them. It computes nothing
itself; a test fails if a scenario file prices, sizes or writes to a live
store. Every result is marked hypothetical and carries the scenario id and
version, the base as_of and the source ids.

### Override schema (`schema.ts`)

| Field                             | Meaning                                                     |
| --------------------------------- | ----------------------------------------------------------- |
| `p_home_set`                      | P(home) outright, in (0, 1)                                 |
| `p_home_logit_shift`              | A shift of P(home) in log-odds, at most 5 either way        |
| `probability_source: "consensus"` | The market is right: zero edge                              |
| `payout_percentile`               | 10 or 25: that percentile of Task 015's payout distribution |
| `qb_status`, `player_status`      | "out" or "plays", translated by an information model        |
| `price_shift_cents`               | The book moves against a buyer before the fill (−20 to 50)  |
| `depth_multiplier`                | Displayed depth times this (0 to 10)                        |
| `spread_widen_to`                 | The spread widens to this                                   |
| `fee_schedule: "next"`            | The next announced fee version                              |
| `contract_outcome`                | "tie", "postponed" or "void": the P&L if so                 |

Validation rejects unknown fields, impossible values, a team not in the
game, a player not on the roster, overrides that conflict, and overrides
the context cannot honour.

### Engine (`apply.ts`, `engine.ts`)

- **Apply:** only inputs change: the probability, the order book, and
  which fee schedule the cost model is asked about. The live inputs are
  never mutated.
- **Run:** Task 014's `evaluate` (which calls 013, 015 and 016), Task
  017's liquidity and Task 018's sizing, on the overridden inputs.
- **Base:** with no overrides the inputs are the live inputs, so the base
  scenario is the live result exactly.
- **Information model:** a pluggable interface that turns a player's
  status into a log-odds shift. None is wired today: the consensus prices
  status itself and Task 004's models are offline and not approved.

### Standard set (`standard.ts`)

| Kind                | Scenarios                                                                    | Likely            |
| ------------------- | ---------------------------------------------------------------------------- | ----------------- |
| Information         | Each uncertain key input resolved each way                                   | Yes               |
| Model               | The market is right; the 10th percentile; the most bearish eligible model    | No                |
| Price and liquidity | The price 1¢, 3¢, 5¢ against us; depth halved; the spread at its recent high | 1¢ and the spread |
| Cost                | Slippage at Task 016's measured error; the next fee schedule                 | Slippage          |
| Contract            | A tie, a postponement, a void, each with its P&L                             | No                |

A scenario that cannot be built is listed as skipped, with the reason.

### Table (`table.ts`)

- **Decision flips:** a "positive" base turned into another label, or a
  recommended size that changes by half or more.
- **Break-evens:** the price move and the probability shift at which net
  EV at the minimum order is zero, found by bisection on the pipeline.
- **Robustness**, for a base whose net EV is positive: "robust" when net
  EV stays positive under every standard information, price and cost
  scenario; "fragile" when a likely one flips it, naming it; "mixed"
  otherwise. A base that is not positive is "not applicable".
- **Wait:** when an information scenario flips the decision, the table
  says that the information arrives at inactives, before kickoff.

### Own scenarios (`read.ts`, `saved.ts`)

`run_scenario(contract_ids, overrides, as_of)` validates and runs a
scenario on each contract. Named scenarios are saved as versioned
definitions (`saved_scenarios`, migration 0045): the same overrides again
add nothing, changed overrides add the next version. Results are never
stored.

### Slate P&L (`slate-pnl.ts`)

- Each game is won by the home or the away team with the game's
  probability; each position pays $1 per contract when its team wins.
- Up to 12 games every joint outcome is enumerated; beyond that, 20,000
  seeded simulations.
- Reported: expected P&L, probability of a loss, worst case, the 5th
  percentile (a bad week), the median and the best case.
- Slate scenarios: the model wrong on every game; every price 3¢ worse.
- **Games are treated as independent**, and the result says so.

### Validation (`backcheck.ts`)

- The base scenario equals the live result (tested).
- Back-check: the shift an information scenario predicted against the
  shift the closing consensus made. It has no cases while no information
  model is wired, and the report says why.

`scenario:report` and the read-only `scenario-report` workflow run it.
First run: `docs/benchmarks/scenarios-019-2026-11-22/`.

**Correction (2026-11-23, Task 029 finding F4-1).** The slate P&L
(`slate-pnl.ts`, `slate-risk.ts`) settled each position with the raw
consensus P(home) and left ties out. Each position now pays what its own
contract pays across its game's outcomes, by Task 013's payout probability
for that contract (its side and its tie, overtime and void rules):
`scenarios/position-payout.ts` lays a game's outcomes on one line and
`slate-outcomes.ts` cuts it where any position's payoff changes, so a home
and an away contract share the tie band. A position with no spec in force
is valued at its price and listed (`valuedAtPrice`). The script reads each
contract's rule with `exposure/rules-read.ts payoutRuleOf`.

## Trade quality (task 020)

One call per opportunity: Actionable, Investigate, Wait or Pass. Code is
in `server/src/lib/trade-quality/`. It computes no probability, EV, cost,
size or scenario; a test fails if a file there prices, sizes or reaches
an order function. No order is placed or prepared. "Actionable" means
ready for a trade preview.

### Facts (`facts-read.ts`, `assess-read.ts`)

`assess_trade(contract_id, side, as_of)` builds Task 019's scenario
context and standard table, which already run Tasks 013–018 on the live
inputs. The facts are read from those outputs: the signal and its
evidence flag, the spec, staleness and book flags, the liquidity label,
net EV with its interval, the recommended size, the robustness label and
flips, scheduled news times, and the venue's usual liquidity by time
before kickoff.

### Checklist (`checklist.ts`, `checklist-context.ts`)

Each item returns pass, fail or warning with a plain value and its
source.

| #   | Item                | Passes when                                                                                | Source        |
| --- | ------------------- | ------------------------------------------------------------------------------------------ | ------------- |
| 1   | Reliability         | An approved signal is in use and its evidence flag is true                                 | 011, 008      |
| 2   | Contract            | Spec complete; an unreviewed rule change is a warning                                      | 013           |
| 3   | Data                | Not stale; a data-quality flag is a warning                                                | 012           |
| 4   | Executable price    | Liquidity deep or adequate, and the size fills at the quoted prices                        | 017, 012      |
| 5   | Net EV              | Label "positive" after costs, whole interval above zero, per dollar at the owner's minimum | 014, 015, 016 |
| 6   | Size                | A size at or above the minimum order                                                       | 018           |
| 7   | Robustness          | Robust; mixed or fragile is a warning                                                      | 019           |
| 8   | Disagreement        | Not a category the rules name (information timing, unexplained)                            | 009           |
| 9   | Pending information | Nothing due before kickoff would flip the decision                                         | 015, 019      |
| 10  | Portfolio fit       | Within exposure limits; at a limit is a warning                                            | 018           |

### Call rules and precedence (`call.ts`, `outcomes.ts`)

Applied in this order. The first that applies is the call.

1. **Pass** if a blocking item fails: reliability, executable price, net
   EV or size. Every failed item is given as a reason.
2. **Investigate** if net EV is positive but a person needs to look: an
   unreviewed spec change, a data-quality flag, a named disagreement, a
   gap to the market beyond the threshold, or a fragile trade that no
   scheduled information will settle. It lists what to check.
3. **Wait** if scheduled information due before kickoff would flip the
   decision, or liquidity is usually much deeper in a later window.
4. **Actionable** only if nothing above applies and every remaining
   warning is one the rules list as non-blocking. It gives the size, net
   EV, robustness and the conditions that end it, including the average
   fill price above which net EV is no longer positive.

### Rules as versioned settings (`rules.ts`)

`docs/trade-quality/call-rules.json` holds every version: the gap
threshold (10 points), the liquidity ratio for waiting (2×), the
disagreement categories to investigate and the non-blocking warnings. An
assessment uses the version in force at as_of and records its number. A
change is a new version approved by the owner. Nothing changes a rule
automatically.

### Wait triggers (`outcomes.ts`, `waits.ts`)

- **Information.** The trigger is the scheduled time of the information
  that would flip the decision (Task 017's news times, such as inactives
  90 minutes before kickoff).
- **Liquidity.** The trigger is the opening of the time-before-kickoff
  window in which depth within 2¢ is usually at least 2× today's.
- **Re-evaluation.** A recording run re-assesses each wait whose trigger
  has come and records the new call as a `reassessment` linked to the
  wait. If kickoff came first it records an `expiry`. The run then
  assesses the whole slate and records any call that changed. A wait
  that stops being a wait before its trigger (the information arrived
  early) is recorded as a `reassessment` linked to it, so it alerts and
  counts in the track record like one made at the trigger.
- **Alert.** `trade-wait-resolved` (info) on `/api/ops/alerts` when a
  wait became Actionable or Pass, or expired, in the last day.

### Record (`record.ts`, migration 0046)

`trade_calls` holds each call with its facts, checklist, rules version
and summary. A database trigger refuses UPDATE and DELETE. The code and
a database check both refuse a call dated at or after kickoff; an
`expiry` row is the only record made after it. A call is recorded when it differs from the latest
one for the contract and side.

### Summary (`summary.ts`, `render.ts`)

Templated from the assessment's own fields: the call, the rules version,
the count of failed and warned checks, then the reasons, what to check,
the trigger or the size and its conditions. It never tells the reader to
trade. The slate view groups calls by type: actionable by the low end of
net EV per dollar, waits by trigger time, passes by reason.

### Track record (`track.ts`, `track-read.ts`, `replay.ts`)

The result of a call = what the contract paid − the net effective price
at the call (Task 016's costs included), per contract.

- **Actionable against Pass.** The call standing at kickoff, scored at
  its own price. Mean and seeded bootstrap 95% interval for each.
- **Wait.** The result at the trigger's price less the result at the
  original price, for waits re-assessed at their trigger.
- **Investigate.** The share later Actionable and later Pass, and each
  group's mean result.
- **Calibration of Actionable.** Realized ÷ predicted net EV, with an
  interval.
- **Proposals.** With at least 30 settled calls on each side, an
  Actionable interval that overlaps Pass's, or a wait gain at or below
  zero, is reported with a proposed rules review for the owner.
- **Out of sample.** Recorded calls are reported apart from the replay.
  The replay assesses each settled contract at kickoff − 24 h and
  kickoff − 1 h from the books stored then, under today's rules
  (`docs/trade-quality/replay-config.json`, seed 20261122). It never
  reads the vault.
- Closing line value is not measured: no closing price is stored with a
  call.

`trade:calls` and the `trade-calls` workflow run it. A dispatch is
read-only. Recording runs only when the owner sets the repo variable
`TRADE_CALLS_RECORDING` to `1`.

## Investment thesis (task 021)

A structured, falsifiable argument for every Actionable, Wait and
Investigate call. Code is in `server/src/lib/thesis/`. It is built only
from Task 020's assessment, its facts and a detail block of the same
sources. It computes no probability, EV, cost, size or scenario, uses no
language model and cannot place an order; a test fails otherwise. A Pass
has no thesis.

### Structure (`build-*.ts`, `types.ts`)

Structured rows first, prose second. Each row carries its value, the
field path it was read from and the task that produced it.

| #   | Section                | Holds                                                                                                             |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | Headline               | Contract, side, fill price and the call                                                                           |
| 2   | The view               | Payout probability with its interval against the price; net EV after costs per contract and per dollar; the costs |
| 3   | Why Mantua differs     | Task 009's gap in points, the disagreement type and each factor's contribution in log-odds                        |
| 4   | Evidence quality       | Approval and evidence flag, the record of this disagreement type, the main uncertainty driver                     |
| 5   | The market's case      | The market's price, the "market is right" and most-bearish-model scenarios, the timing flag, the market's factors |
| 6   | Execution              | Size and binding limit, liquidity and conservative capacity, the venue                                            |
| 7   | Risks and invalidation | Robustness and flipping scenarios, Task 020's invalidation conditions, tie and void results                       |
| 8   | Catalysts and timing   | Information due before kickoff, and when liquidity is usually best                                                |
| 9   | Plan                   | Hold to settlement by default, and when to re-assess                                                              |
| 10  | Monitoring checklist   | What to watch, each with a source and a threshold (a list, read by the later monitoring task)                     |

For a Wait or an Investigate, sections 6 and 9 say what must happen
first instead of giving a size.

### Generation rules (`writer.ts`, `generate.ts`, `checks.ts`)

- **Fields only.** A value reaches a sentence through a field path
  (`assessment.…`, `facts.…`, `detail.…`). The writer stores the paths
  each sentence used. Templates hold no numbers.
- **Template, not a model.** The prose is written by `template/1`, which
  is recorded with the thesis. The same input gives the same text.
- **Faithful.** Every sentence names a field, and every number and time
  in it is a rendering of a mapped field's value.
- **Balanced.** "The market's case" is present and not shorter in words
  than "Why Mantua differs". The prose names at most two factors; if
  Mantua's case would still be longer, it names one.
- **Clean.** A filter refuses certainty and hype words and any
  instruction to trade.
- **Refused, not shipped.** A thesis that fails a check is returned as
  refused with the reason and is never recorded.
- **Length.** About 220 to 265 words of prose on the review samples.

### Versions and record (`version.ts`, `record.ts`, migration 0047)

- A version's key is Task 020's call and rules version, the EV,
  liquidity and robustness labels, the size, the price to the cent, the
  payout probability to the point, the disagreement type, the flipping
  scenarios and pending information, the wait trigger, what to check and
  the spec version.
- A changed key before kickoff makes a new version linked to the one
  before, with each changed input's old and new value.
- `theses` and `thesis_events` are insert-only: a database trigger
  refuses UPDATE and DELETE, and a check refuses a version dated at or
  after kickoff.

### Lifecycle (`lifecycle.ts`)

| From                       | To          | When                                              |
| -------------------------- | ----------- | ------------------------------------------------- |
| none                       | draft       | The first version is recorded                     |
| draft                      | active      | The user paper-trades or trades it                |
| draft, active              | invalidated | The call became Pass before kickoff               |
| invalidated                | draft       | The call came back before kickoff (a new version) |
| draft, active, invalidated | settled     | The contract settled (Task 013)                   |
| settled                    | reviewed    | The review was written                            |

Each move is an appended event. No other move is allowed.

### Review labels (`review.ts`, `review-read.ts`, `aggregate.ts`)

Applied in this order:

1. **No result (tie or void):** the side was paid neither 1 nor 0.
2. **Unverifiable:** no "Why Mantua differs" factor could be checked.
3. A factor failed, so a key assumption did not hold: **right for the
   wrong reasons** if the side won, **wrong reasoning** if it lost.
4. No factor failed and at least one held: **right for the right
   reasons** if the side won, **wrong but reasonable** if it lost.

- Closing line value is the venue's mid one minute before kickoff less
  the fill price of the last version. Positive means the market moved
  toward Mantua's view.
- P&L is reported only for a thesis that was traded.
- No post-game data on a factor's assumption is stored yet, so the
  stored-data review records each factor as unverifiable.
- The aggregate gives label counts, closing line value, and results by
  disagreement type and by factor. The factor rows are data for Task
  009's track record. Nothing changes a model or a rule automatically.

`theses` and the `theses` workflow run it. A dispatch is read-only.
Recording runs only when the owner sets the repo variable
`THESIS_RECORDING` to `1`. Hand review:
`docs/benchmarks/thesis-021-2026-11-22/`.

## Portfolio ledger (task 022)

One append-only ledger of money and position events is the single source
of truth. Balances and positions are derived from it and never stored.
Code is in `server/src/lib/ledger/`. It is read-only for venues: nothing
there places, changes or cancels an order or moves money, and a test
fails otherwise. No venue account reader exists; each venue's account
access is documented in `docs/venues/` and integrated only after the
owner approves it.

### Accounts

An account is `paper` or `live`, on one venue, in one currency. The two
types are never added together: every read takes the type, and every
output names it. A live account's outside identifier is a public wallet
address. Private keys and seed phrases are refused.

### Ledger schema (`ledger_events`, migration 0048)

| Column                                     | Meaning                                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| `id`                                       | Ledger sequence                                                                     |
| `account_id`, `venue`                      | Whose event, and where                                                              |
| `type`                                     | One of the eight event types below                                                  |
| `contract_id`, `side`, `quantity`, `price` | The contract and the fill, where they apply                                         |
| `amount`, `currency`                       | Signed cash effect in the account's currency; positive is cash in                   |
| `venue_time`, `recorded_at`                | When it happened at the venue, and when Mantua recorded it                          |
| `source`                                   | `venue`, `paper` or `manual`                                                        |
| `venue_record_enc`, `venue_record_key`     | The venue's record id, sealed, and its keyed hash                                   |
| `reverses`                                 | The event this one corrects                                                         |
| `estimated`                                | A fee estimated from Task 016's schedule                                            |
| `note`, `links`                            | Why (required for adjustments and reversals); the Task 020 call and Task 021 thesis |

### Event types (`events.ts`)

| Type         | Cash      | Rule                                                    |
| ------------ | --------- | ------------------------------------------------------- |
| `deposit`    | in        |                                                         |
| `withdrawal` | out       |                                                         |
| `fill`       | out or in | Amount = quantity × price; out for a buy, in for a sell |
| `fee`        | out       | May be estimated                                        |
| `settlement` | in        | Says how many contracts it paid                         |
| `refund`     | in        | With a quantity, a void; without one, a fee refund      |
| `transfer`   | either    | Between venues                                          |
| `adjustment` | either    | The owner's action only, with a note                    |

- **Append-only.** A database trigger refuses UPDATE and DELETE.
- **Corrections.** A new event that reverses the original: same type,
  contract and quantity, opposite amount. An event is reversed at most
  once, and a reversal cannot be reversed.
- **Idempotent ingestion.** A repeated venue record id is skipped, so
  reading a venue's history again adds nothing.
- **Estimated fees.** Reversed and replaced when the venue's fee arrives.

### Derivation rules (`positions.ts`, `balances.ts`)

Events apply in venue-time order, at or before as_of, so any past time
can be reconstructed.

- **Positions.** A buy adds quantity; a sell, a settlement or a void
  removes it. Cost basis, average cost and realized P&L are Task 023's
  lots (`pnl/cost-basis.ts`, through `positionPnl`) under the lot method
  in force. That is FIFO by default, with buy fees in the cost.
  `positions.ts` does no cost arithmetic, and each position names its
  `lotMethod`. Until 2026-11-23 it kept its own float average cost
  (Stage 2 gate finding F3-2); see "One cost-basis definition" under
  Task 023.
- **Status.** Open; pending settlement (the market has closed and not
  paid); settled; voided; closed (sold out before settlement). A
  position that is no longer held takes its status from its last close.
- **Balances.** Cash is the sum of every amount. Locked in positions is
  the cost of open positions; pending settlement is the cost of those
  awaiting payout. Available is cash less collateral behind resting
  orders, which is zero unless a venue reports it.
- **Dollars.** A balance has a dollar value only with a rate: the account
  is in dollars, the owner has set the stablecoin equal to a dollar
  (`docs/portfolio/settings.json`, empty by default), or a rate was
  recorded with its source and time. A total is not shown when any
  account in it has no rate.
- **By game.** Positions carry Task 013's game and team, and are grouped
  by game so that one game across venues is one exposure.

### Marking (`mark.ts`, `mark-read.ts`)

- **Mid value:** quantity × mid.
- **Exit value:** what selling the quantity into the bids returns (Task
  012's `get_executable_price`) less the exit fee (Task 016). It is the
  value used for capital and risk.
- **Stale.** When the data is stale, or the market is paused or closed,
  there is no current value. The mark shows the last stored value with
  its time.
- **Settled.** After Task 013 records the settlement, the value is the
  payout.

### Reconciliation (`reconcile.ts`, `reconcile-run.ts`)

- Derived cash and positions are compared with the venue's report at the
  report's time. A difference above tolerance (cash 0.01, quantity
  0.0001, versioned settings) is an issue with both values, a likely
  cause and the events involved.
- Likely causes: a position opened outside Mantua; settlement timing; a
  missing or duplicated fill; estimated fees not yet replaced; a missing
  deposit, withdrawal or fee.
- An issue is resolved by appending the missing or correcting events and
  running again. Runs and issues are insert-only.
- A venue outage is stored as "venue unavailable" with no issues.
- Alerts on `/api/ops/alerts`: `portfolio-reconciliation` (warn) and
  `portfolio-reconciliation-unavailable` (info).

### PortfolioState (`portfolio-state.ts`, `state-read.ts`)

Task 018's interface from the ledger, one account type at a time.
Capital is cash plus the value of held positions (exit value; last good
value when stale; cost when there is no mark). Exposure is what was paid,
as Task 018 defines it. Sizing, scenarios and trade quality take it
through their existing `portfolio` option with no code change.

### Security (`vault.ts`, `access.ts`)

- **At rest.** Account identifiers and venue record ids are sealed with
  AES-256-GCM under `PORTFOLIO_DATA_KEY`. A keyed hash of the record id
  gives idempotency without storing the id in the clear.
- **Credentials.** Read from the environment by name only; never logged,
  printed, returned in an error or stored. A test scans outputs and
  errors for them.
- **Read-only keys.** A key whose permissions include trading,
  withdrawal or transfer is refused. So is a key the venue cannot show
  to be read-only.
- **Access.** Portfolio reads are operator-only (Bearer `MANTUA_OPS_KEY`).
  Every read of live account data is written to `portfolio_audit_log`;
  a run that cannot write the audit log does not read live data.

`portfolio:report` and the `portfolio-report` workflow run the daily
report. `portfolio:admin` is the owner's tool for creating an account and
for a manual adjustment.

## Realized and unrealized P&L (task 023)

Profit and loss from Task 022's ledger. Code is in `server/src/lib/pnl/`.
Paper and live are never read together, and every result names the
account type, the lot method and the mark method.

### Exact money (`dec.ts`)

- Every amount is a whole number of millionths in a `bigint`. Sums and
  differences are exact.
- A product or quotient is rounded to the millionth, half away from zero.
- A split across parts gives each its floor share and hands the leftover
  millionths to the largest remainders, so the parts add to the total.
- Only `dec.ts` converts between numbers and money. A test fails if
  another file rounds or parses floats. Return ratios are not money.

### Lot methods (`lots.ts`)

| Method           | Opening                        | Closing                      |
| ---------------- | ------------------------------ | ---------------------------- |
| `fifo` (default) | Each buy opens a lot           | The oldest lots first        |
| `average`        | Every buy joins one pooled lot | The pool's share by quantity |

- A buy fee joins the most recent buy lot. A sell fee, and a fee refund
  once nothing is held, join the most recent close.
- A partial close takes each lot's cost and fees in proportion to the
  quantity closed.
- An event and the event that reverses it count for nothing.
- The method is a versioned setting (`docs/portfolio/settings.json`,
  `lotMethod`). The method in force when P&L is produced applies to all
  history. Each stored result (`pnl_records`, migration 0049,
  insert-only) keeps the method it was computed under.

### P&L definitions (`position-pnl.ts`, `account-pnl.ts`)

- **Realized, sale:** proceeds − cost of the lots closed − fees on both
  sides.
- **Realized, settlement:** payout − cost − fees.
- **Realized, void:** refund − cost − fees, less fee refunds. Reported
  apart.
- **Unrealized:** exit value − cost basis (the default) and mid value −
  cost basis beside it. A stale mark gives a stale figure from the last
  good value, with its time.
- **Pending:** a market that has closed and not paid. The expected payout
  from the official result under the Task 013 spec, less cost basis,
  labeled pending and in neither figure above.
- **Account fees:** fees and refunds that belong to no contract.
- **Flows:** deposits, withdrawals, transfers and manual adjustments.
  Money moved, not earned.

### One cost-basis definition (`cost-basis.ts`)

The lots are the only definition of a position's cost basis, average
cost and realized P&L. Task 022's position view takes them from
`positionCost`, which reads `positionPnl` with no mark. Its figures are
the nearest numbers to the exact millionths. Balances (locked in
positions, pending settlement), `PortfolioState` (cost, and capital for
an unmarked holding), exposure (cost, void refund), the positions
endpoint, the assistant's `portfolio` tool and `/ops/flow` therefore
show the figures `get_pnl` reports for the same position. The ledger
reads use the lot method in force now (`lotMethodAt`, in
`ledger/settings.ts`), as `get_pnl` does. Stage 2 gate finding F3-2,
2026-11-23; `ledger/cost-basis.test.ts`.

### Breakdown (`parts.ts`, `dollars.ts`)

`total = trading result − fees − execution cost`, exactly, for every
figure.

- **Trading result:** the result before fees and execution.
- **Fees:** the ledger's fees, less refunds. Estimated fees are counted
  and flagged until the actual fee arrives.
- **Execution cost:** for a trade linked to a Task 020 call, what the
  fill cost above the call's decision-time mid. Zero without a link.
  Each linked fill is compared with Task 016's estimate at the decision
  time through `compareFill` and `fillBias` (`fills-feed.ts`).
- **Currency effect:** only in the dollar view of a period. It is the
  starting equity revalued from the start rate to the end rate. The
  period's flows and P&L are converted at the end rate.

### Return methods (`returns.ts`)

- **Simple:** total P&L ÷ (starting equity + net money added in the
  period).
- **Time-weighted:** the period is cut at every flow. Each piece's
  return is its ending equity just before the flow ÷ its starting equity
  just after the previous one; the pieces are multiplied. Deposits and
  withdrawals do not distort it.

### Tie-out identity (`tie-out.ts`)

In the account's own currency, to one millionth:

`starting equity + deposits − withdrawals + transfers + adjustments + realized P&L + change in unrealized P&L (exit marks) = ending equity`

- Equity = cash + exit value of open positions + cost basis of positions
  awaiting settlement.
- The two sides are computed apart: equity from the sum of ledger
  amounts and the marks, P&L from the lots.
- It runs every time P&L is produced. A difference is shown with the
  events the P&L could not place, raises the critical `pnl-tie-out`
  alert once stored, and the result is not final.
- A result is final only when it ties out, no mark is stale or missing,
  and, for a live account, the latest reconciliation matched.

### Periods, groups and output (`periods.ts`, `group.ts`, `get-pnl.ts`, `csv.ts`)

- **Periods, UTC:** day; NFL week (Tuesday 08:00 to the next); season
  (1 March to the next); all time. A period's P&L is the difference
  between the account's state at its two ends.
- **Groups:** account type, venue, account, game, team, contract type,
  call type, signal version, thesis review label. A missing label is
  "none".
- **`get_pnl(account_type, period, group_by, as_of, mark)`** and
  **`get_position_pnl(position_id, as_of)`**, also on the operator route
  `/api/ops/portfolio/pnl`.
- **CSV:** realized lots and P&L by day, each headed "records, not tax
  advice".

`pnl:report` and the `pnl-report` workflow run it. A dispatch is
read-only and reports paper accounts. Recording runs only when the owner
sets the repo variable `PNL_RECORDING` to `1`.

## Exposure and correlation (task 024)

Where capital is allocated, what it depends on, how positions move
together, and whether a proposed trade fits. Code is in
`server/src/lib/exposure/`. It reports and checks; it places no order
and rebalances nothing. Paper and live are never read together, and
every result states the account type, the as_of time and the correlation
model version.

### Exposure measures (`allocation.ts`, `outcomes.ts`, `concentration.ts`)

| Measure                             | What it is                                                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Capital                             | Equity, cash, open positions at cost and at exit value, pending settlement, available                                |
| Allocation                          | Cost and exit value by venue, account, game, team, week, contract type, call type, signal, thesis, settlement source |
| Limits                              | Each Task 018 limit: used, remaining, share, and ok, warning or breached                                             |
| By game outcome                     | Every position on a game as one P&L for home win, away win, tie and void; the largest loss                           |
| By team                             | Everything that depends on one team, across games and weeks                                                          |
| By factor                           | Capital split across the Task 009 factors behind each edge; "unattributed" when there are none                       |
| By signal, venue, settlement source | Share of capital in open positions on each                                                                           |
| Concentration                       | Largest game, top-five share, HHI, and the effective number of independent bets                                      |

Effective bets = (Σ w)² ÷ Σᵢ Σⱼ wᵢ wⱼ ρᵢⱼ over games, with w a game's
largest loss and ρ from the correlation model. Without correlation it is
1 ÷ HHI.

### Correlation method (`pairs.ts`, `correlation.ts`, `history-read.ts`)

- **Data:** finished games outside the vault with the probability in
  production before kickoff, and the result. A vault season is refused.
- **Error:** (won − p) ÷ √(p(1 − p)) for a team. The correlation of two
  errors is the mean of their products.
- **Kinds of pair:** same team in one season (errors taken for the shared
  team); same week with no shared team; other games.
- **Interval:** a seeded bootstrap that resamples whole weeks.
- **Small samples:** an estimate on fewer than 200 pairs is flagged.

### Shrinkage

Each estimate is multiplied by a factor from {0, 0.25, 0.5, 0.75, 1}.
The factor is chosen walk-forward by week: for each week in turn, the
factor times the estimate from earlier weeks is scored against that
week's own pairs, and the factor with the least squared error is kept
(the smallest on a tie).

### The versioned model (`correlation-model.ts`)

`docs/exposure/correlation-model.json` holds every fit as a version. A
refit that differs is appended; no version is edited. An estimate whose
sign differs from the version before is flagged. Refit after each
completed NFL week with `correlation:fit`.

Between two games' home results: a shared team gives ± the same-team
estimate (plus when the team is at home in both or away in both); the
same week gives the same-week estimate; otherwise the other-games one.

### Simulation approach (`scenarios/slate-risk.ts`, `scenarios/gaussian.ts`)

A Gaussian copula. Each game has a hidden standard normal variable, and
the home team wins when it falls below the point that gives the game its
own probability. The variables are drawn with the model's correlation
matrix through its Cholesky factor, so each game keeps its probability
while games move together. A matrix that is not positive definite is
pulled toward independence until it is, and the result says so.

- Task 019's `slatePnl` keeps the independent figures and adds the
  correlated ones beside them when a model is given.
- Reported for both: expected P&L, probability of loss, the bad-week
  percentile (5th), worst case, expected loss beyond the percentile, and
  each game's mean P&L in the bad weeks.
- 20,000 seeded simulations.

### Pre-trade check (`check.ts`)

`check_exposure(proposed_position, portfolio, as_of)` returns every
limit before and after the trade, the limits it would breach, the change
in correlated bad-week risk against the weekly budget, and the change in
concentration and effective bets. It passes only with no breach and the
budget kept.

- **Task 018:** `sizeOne` takes the check as an optional function. A size
  that fails is scaled down to the largest that passes; the binding limit
  is "limited by correlated exposure". `sizePosition`, `sizeSlateAt` and
  the Task 019 scenario engine pass it (`exposure/fit-read.ts`), built from
  the same portfolio state sizing reads.
- **Task 020:** `assessTrade` runs the check at the recommended size. The
  portfolio-fit item fails when the trade would breach a limit or the
  budget, and a failing fit makes the call Investigate. It warns past the
  warning level.
- Limits are enforced again in the execution layer. This check is one
  safeguard.

### Limit and alert thresholds (`docs/exposure/settings.json`, `monitor.ts`)

| Condition                                            | Threshold            | Alert    |
| ---------------------------------------------------- | -------------------- | -------- |
| A Task 018 limit past its warning level              | 80% of the limit     | warn     |
| A Task 018 limit breached                            | over 100%            | critical |
| Capital in positions on one factor                   | over 50%             | warn     |
| Capital in positions on one team                     | over 40%             | warn     |
| Capital on one signal or one venue                   | not set              | none     |
| Correlated bad-week loss over the weekly risk budget | the budget (not set) | critical |

Every alert names the positions involved. The weekly risk budget is
optional and unset.

### Monitoring (`snapshots.ts`, migration 0050)

Exposure is recalculated from the ledger and the marks each time it is
asked for. The daily run stores a snapshot, and a pre-kickoff snapshot
for an NFL week on the first run inside the 24 hours before its first
kickoff. Operator alerts come from the latest snapshot of each account
type. Snapshots are insert-only.

`exposure:report` and the `exposure-report` workflow run it. A dispatch
is read-only. Snapshots are stored only when the owner sets the repo
variable `EXPOSURE_RECORDING` to `1`.

**Correction (2026-11-23, Task 029 finding F4-1).** Portfolio risk
(`risk.ts`, behind `get_exposure`, `get_portfolio_risk` and
`check_exposure`) simulated held positions with the raw consensus P(home).
`RiskContext` now carries each held contract's payout rule (`rules`: spec
in force and season type; read by `positions-read.ts`, and by
`rules-read.ts payoutRulesAt` for the check), and the simulation values
each position by its contract's payout probability. A NO side held as the
other outcome token takes its game's rule for its team (`ruleFor`). A
position with no spec, or on a game with no consensus, is valued at its
price and its game is listed in `impliedFromPrice`.

## Performance attribution (task 025)

Realized P&L broken into the decisions that produced it, and every trade
evaluated. Code is in `server/src/lib/attribution/`. Every number comes
from an earlier task: Task 023's P&L, the Task 020 call linked to each
buy, Task 021's reviews, and Task 020's own scored calls for the
universe. A test fails if a file here prices, costs, sizes or derives
P&L, or writes anything.

### The trade

A trade is one lot (the buy that opened it) and the part of it one close
event closed. Its cost and fees are Task 023's; a sale's proceeds and
closing fees are shared across its lots by quantity with Task 023's
exact split, and its execution cost is Task 023's rule.

### Attribution method (`identity.ts`)

`realized = expected edge + timing + luck + execution + fees + settlement + unattributed`,
exactly, in micro-units, for every trade and every total.

| Part          | What it is                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| Expected edge | Net EV per contract at the decision (Tasks 014 and 016) × quantity; after a Wait, at the original decision |
| Timing        | After a Wait: (EV at the trigger − EV at the original decision) × quantity                                 |
| Execution     | Predicted execution cost (average price − mid) less the actual one                                         |
| Fees          | Predicted fees and other costs (effective − average price) less the actual fees                            |
| Luck          | The trading result less what was expected of it                                                            |
| Settlement    | What luck would be, for a tie or a void                                                                    |
| Unattributed  | A trade with no linked call: its whole trading result                                                      |

Currency effects stay in Task 023's dollar view. Attribution is not
produced for a period whose Task 023 tie-out fails.

Not in the sum: **closing line value** (the venue's last mid before
kickoff, and the closing consensus, less the entry price) and the
**market move** after entry.

### Decisions and benchmarks (`decisions.ts`, `benchmarks.ts`)

- **Selection:** mean realized per contract of the trades taken against
  every Actionable call, and every positive-EV call, of the period.
- **Sizing:** each trade's realized per contract × (size traded − a flat
  stake of 1% of capital), and × (size traded − Task 018's size).
- **Call type:** Actionable trades, trades against the call, and the
  Actionable calls not taken at their recommended size.
- **Benchmarks, cumulative:** market only (each trade worth minus its
  predicted costs), the same trades at a flat stake, and every Actionable
  call at its recommended size.

### Process grade rules (`grade.ts`)

| Check      | Passes when                                                                       |
| ---------- | --------------------------------------------------------------------------------- |
| Call rules | Opened on an Actionable call, directly or at a Wait's trigger                     |
| Limits     | No larger than Task 018 recommended, and Task 024 found no breach                 |
| Execution  | Fill and fees cost no more than predicted plus 1¢ a contract (versioned)          |
| Plan       | Held to settlement, or sold after the thesis was invalidated (n/a with no thesis) |

A when every check that applies passes; B, C, D for one, two, three or
more failures; "ungraded" with no linked call. The grade is apart from
the outcome.

### Skill against luck (`skill.ts`)

- **Realized against expected:** the luck a total could hold has
  standard deviation √Σ q² p(1 − p), with p the payout probability at
  entry. The result is consistent with zero skill when it is within 1.96
  of those from the zero-skill benchmark (each trade worth minus its
  predicted costs).
- **CLV significance:** mean CLV with a seeded bootstrap interval and a t
  statistic; significant when the interval excludes zero.
- **EV calibration:** realized ÷ expected edge by bucket of net EV per
  dollar at entry, with a bootstrap interval.
- **Sample size:** ((z(1 − α/2) + z(power)) σ ÷ μ)² trades at the current
  mean CLV and its spread (α 0.05, power 0.8, versioned). Below it the
  report is interim.

### Report (`render.ts`, `attribution-report` workflow)

Weekly on Tuesday after each NFL week, and per season on dispatch:
attribution, benchmarks, skill against luck, best and worst groups,
process grades, and findings. A finding needs a group of at least 20
trades. It is a proposal for the owner and changes nothing.
`attribute(period, account_type, group_by)` and
`trade_report_card(trade_id)` return every number with its source ids.
Paper accounts are reported read-only; live accounts only when the owner
sets the repo variable `ATTRIBUTION_LIVE` to `1`.

**Correction (2026-11-23, Task 029 finding F4-3).** CLV "against the
closing consensus" compared the raw closing P(home) for the team with the
entry price. `links-read.ts closingOf` now turns the closing consensus
into the held contract's payout probability (its spec at kickoff, through
`scenarios/position-payout.ts consensusPayout`); with no spec, or a spec on
the other side, there is no closing consensus and no CLV against it.

## Drawdowns, the risk policy and portfolio reports (task 026)

Code is in `server/src/lib/risk/`. The risk policy gates Mantua's
recommendations only: nothing places, cancels or closes an order, and a
breach is reported, never acted on.

### Drawdown methods (`drawdown.ts`, `drawdown-attr.ts`)

- **%:** a time-weighted index. Each day is cut at every flow, and each
  piece's return is its P&L ÷ the money it was made on; drawdown is the
  index ÷ its running peak − 1. Deposits and withdrawals neither make nor
  hide a drawdown.
- **Recovery:** winning back a loss takes the dollars lost, or the
  percentage lost of the money the gain is made on, whichever is more. So a
  win on a smaller account, after a withdrawal or a paper reset, recovers
  only its dollars. A position whose market has closed, or that nobody buys
  any more, keeps its last value until it is paid.
- **$:** cumulative P&L (equity less every flow) − its highest value while
  the index was at its peak, in exact micro-units.
- **Episodes:** from a peak to the low point to the recovery (or ongoing),
  with length and time to recover. One running across a season boundary
  is one episode.
- **Drivers:** the loss from the peak to the low point is split into Task
  025's parts of the trades closed in that window, plus the change in
  unrealized P&L, adding to the loss exactly.

### Forward simulation (`forward.ts`, `forward-read.ts`)

Seeded, the rest of the season, from today's equity and peak. Open
positions settle in the first week. Each later week adds the recent
weekly number of Actionable calls, each like the recent ones on average,
sized by fractional Kelly on the believed probability and capped by the
per-position limit. Trades of one week share a common factor (the
same-week correlation of Task 024's model). The policy's drawdown
responses apply as the season goes. Scenarios: base; no edge (the true
probability is the mid, at the sizes the believed edge gives); high costs
(twice the costs). Each is run at Kelly fractions 0.1, 0.25 and 0.5.
Reported: the probability of reaching 10%, 20% and 30%, the expected
maximum drawdown and the probability of falling below the floor. The
assumptions are in `docs/risk/forward-config.json`. The simulation sizes
with Task 018's `kellyStake` (`sizing/kelly.ts`) and settles each
contract with `settlePerContract` (`sizing/backtest.ts`, the rule inside
`settlePnl`, unrounded); it holds no Kelly or payoff formula of its own
(Stage 2 gate fix F3-1, 2026-11-23).

### The risk policy (`policy.ts`, `changes.ts`)

`docs/risk/policy.json` is the one place every limit is defined:

| Field                                                                                   | Meaning                                                                                                          |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `maxPctPerPosition`, `…PerGame`, `…PerTeam`, `…PerDay`, `…PerWeek`, `maxPctNflExposure` | Task 018's position limits, shares of equity                                                                     |
| `maxPctPerFactor`, `…PerSignal`, `…PerVenue`, `…PerSettlementSource`                    | Capital on one value, a share of equity; null when not set                                                       |
| `warnLevel`, `weeklyRiskBudgetPct`, `badWeekPercentile`, `concentration`                | Task 024's warning level, weekly budget and concentration thresholds                                             |
| `maxLossPctPerDay`, `…PerWeek`, `…PerSeason`                                            | Realized + unrealized loss, a share of the period's starting equity, or of the opening money when there was none |
| `drawdownResponses`                                                                     | Levels with a response each                                                                                      |
| `capitalFloorUsd`                                                                       | Below it, no new Actionable calls                                                                                |
| `drawdownListThreshold`                                                                 | Drawdowns deeper than this are listed with their drivers                                                         |

Tasks 018 and 024 read their limits from it; their own settings files
hold none, and their readers refuse a file that does.

**Change rules.** Every version has `recordedAt` and `effectiveFrom`. A
version that only tightens takes effect at its `effectiveFrom`. One that
loosens anything (a higher limit, a limit removed, a later or weaker or
removed drawdown response, a larger Kelly multiplier, a lower floor)
needs `ownerConfirmed` true, a note, and an `effectiveFrom` at least 24
hours after `recordedAt`; otherwise it is refused and the version before
stays in force. The versions are the log. No code writes the policy; a
test fails if one does.

### Drawdown responses and `risk_status` (`status.ts`, `responses.ts`)

`risk_status(account_type, as_of)` returns every limit's use with
warnings (from 80%) and breaches and the positions involved, the
drawdown and the levels passed, the capital floor, and the responses on.
Each level passed turns its response on; equity below the floor or a
breached loss limit stops new Actionable calls.

| Response              | Task 018 sizing                                                 | Task 020 calls                                            |
| --------------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| `reduce_kelly`        | Kelly fraction × the multiplier; "limited by drawdown response" | —                                                         |
| `require_investigate` | —                                                               | Actionable and Wait become Investigate ("risk policy: …") |
| `stop_actionable`     | No new positions sized                                          | Actionable becomes Pass ("risk policy: …")                |

The original call is kept beside the changed one. Production sizes and
calls are for the paper portfolio; the responses are read once per run.
Alerts on `/api/ops/alerts`: a limit past its warning level or breached,
a new drawdown level, a response turning on or off.

### Reports (`report-read.ts`, `render.ts`, `risk-report` workflow)

- **Daily:** equity, cash, available, the day's realized, unrealized and
  pending P&L, open positions with marks and stale flags, exposure,
  risk status, drawdown, tie-out and reconciliation.
- **Weekly:** adds the pre-kickoff exposure snapshot, the week's calls,
  Task 025's attribution, skill and notable trades, limit events and
  forward drawdown risk.
- **Season:** adds benchmarks, the drawdown history with drivers, the
  policy's versions and refused changes, and findings proposed for the
  owner.
- A report is **INCOMPLETE**, with the reason, when Task 023's tie-out or
  Task 022's reconciliation fails. Each states the run id, the policy
  version and the correlation model, and writes CSV tables (limits,
  drawdowns, underwater, forward) and an underwater SVG.

Paper accounts are reported read-only. Live accounts are read, and risk
status recorded for alerts, only when the owner sets the repo variable
`RISK_RECORDING` to `1`.

**Correction (2026-11-23, Task 029 finding F4-2).** The forward
simulation's open positions paid $1 with the raw consensus P(home) for the
team. `forward-positions.ts` now gives each the expected return of its own
contract (Task 013's payout probability at the consensus, a void refunding
the price); with no spec or no consensus it is the price paid (zero edge).
`forward.ts` is unchanged.

**Check.** `server/src/lib/gate2/payout-route-check.ts` extends the gate's
check 4: in the modules that value positions against prices, a raw P(home)
may only reach a payout function (tested in `payout-route-check.test.ts`).

## Paper trading (task 027)

Code is in `server/src/lib/paper-trading/`. It is separate from the
earlier pool-based paper portfolio of Task 109 (`server/src/lib/paper/`,
migration 0037's `paper_*` tables): this engine trades venue contracts
(Task 012's books) into the Task 022 ledger, and its own tables are
`paper_sim_*` (migration 0052, insert-only). There is no code path to a
venue's trading endpoints: paper orders are filled only by the
simulation, against stored books and trades. A test walks every module
the engine and its scripts can import at runtime and fails on any order,
signing or credential code, or any wallet or venue-trading package.

### Order model (`types.ts`, `lifecycle.ts`, `checks.ts`, `place.ts`)

- **Order:** account, contract, side (buy, or sell of what is held: no
  short sales), quantity, limit price, time in force, the Task 020 call
  and Task 021 thesis it follows, the mode, and the simulation settings
  version in force at placement. Quantities and prices are exact
  millionths (Task 023's `Micro`).
- **Types:** market (IOC, or FOK), limit (GTC, GTD), limit IOC.
- **States:** new → accepted | rejected → partially filled → filled |
  cancelled | expired. Every change is stored with its time and reason.
- **Pre-trade checks**, all reported, not just the first: the account
  (exists, the order's mode, not archived), the order's own fields, the
  spec complete (Task 013), the market open and not paused, the tick size
  (and a price between one tick and one minus a tick), the minimum and
  maximum order and the position limit, the fee rules (Task 016), the
  paper capital after what working buys hold back (or the contracts held,
  for a sell), and for a buy Task 026's `risk_status` (a stop response
  rejects; other responses are warnings) and Task 024's `check_exposure`
  (any breach rejects). Unreadable risk or exposure rejects. A sell only
  reduces a position, so the risk checks do not stop it.
- Orders are the owner's (`paper:admin`, or the `paper-admin` workflow).
  No agent places one. Since Task 028 every live paper order needs a
  confirmed trade preview (see "Trade preview (task 028)").

### Fill rules (`engine.ts`, `taker.ts`, `resting.ts`, `impact.ts`, `fees.ts`)

One time-ordered pass over what was stored (books, trades, status
changes, heartbeats, settlements), each order's arrival, GTD expiries,
the owner's cancels and stale-book deadlines. Data received at t is
applied before orders act at t; nothing after the run's end is read.

| Case                              | Rule                                                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Arrival                           | placement + latency; the book stored then, never the one seen at placement                                                                  |
| Market order                      | walks the book level by level; partial when depth runs out, the rest cancelled; FOK all or nothing                                          |
| Limit crossing the book           | walks up to the limit price as a taker; IOC cancels the rest, GTC/GTD rests it                                                              |
| Resting limit, trade through      | a trade at a better price for us than the limit fills up to that trade's size, at the limit, as a maker                                     |
| Resting limit, trade at the limit | fills only the settings' share of the trade's size (the queue ahead)                                                                        |
| Resting limit, price past         | the other side moved the settings' ticks through the limit: fills from that depth, at the limit                                             |
| Touch only                        | never fills                                                                                                                                 |
| Own impact                        | depth a paper fill took, and trade volume a resting order claimed, are unavailable to any later paper order of the same mode for the window |
| Fees                              | Task 016's schedule in force at the fill, maker or taker, per level                                                                         |
| Cash                              | a buy is capped by paper cash after the fee, a sell by the contracts held, in hundredths of a contract                                      |
| Stale or missing book             | Task 012's rule; the order waits up to the settings' wait for a current book, then is cancelled; resting orders do not fill meanwhile       |
| Pause, close, settle              | a pause keeps resting orders unfilled; a close expires working orders; a settlement or void cancels them                                    |

### Simulation settings (`docs/paper/sim-settings.json`, `settings.ts`)

Version 1: latency 2 s, at-limit share 10%, one tick past, impact window
5 minutes (the longest gap between stored books), stale wait 60 s, a
trade without a size fills nothing; optimism horizon 60 s, threshold half
a cent a contract over at least 30 fills. A version that makes any
setting more generous (shorter latency, larger share, fewer ticks,
shorter window, longer wait, a looser optimism threshold) is refused
unless it carries the owner's confirmation and a note; a more
conservative one applies at once. Each order keeps its version.

### Ledger and settlement (`ledger-events.ts`, `persist.ts`)

Each fill level is a Task 022 `fill` event and its simulated fee a `fee`
event, source `paper`, noted as simulated, linked to the order, the mode
and the settings version; record ids come from the order, so a run
written twice adds nothing. A starting capital is a `deposit`. A held
position whose contract settles gets a `settlement` of what the venue
paid per contract (a void with a refund would be a `refund` of the fill
cost or the mid, per Task 013). Order state changes move no cash and are
kept in the order log, not the ledger. Each fill stores Task 016's
`compareFill` against the costs predicted at placement, labelled paper.
Tasks 023–026 read paper accounts with no change to their code.

### Modes (`tick.ts`, `replay.ts`, `shadow.ts`)

- **Live paper:** the `paper-trading` workflow runs the engine every 15
  minutes from where the last run ended (a gap is filled from stored
  data), when the owner's repo variable `PAPER_TRADING` is 1.
- **Replay:** `docs/paper/replay-config.json`'s seeded orders, priced from
  the book stored at their moment only and checked against the contract
  spec in force at that same moment (Task 013's `getSpec(contract,
as_of)`; `replay-plan.ts`, pure, with the reads in `replay-orders.ts`),
  run through the same checks and engine. An order that cannot be planned
  (no spec yet, tick size unknown, no book, a one-sided book, a limit
  below one tick, or no contracts at all) is counted under that reason;
  the report shows requested, planned and skipped by reason, which add
  up. Until the gate 029 correction (2026-11-23) the tick size was read
  at the period's start, and every production order was dropped. The
  replay runs in one transaction that is always rolled back,
  with an empty temporary table in front of each ledger, paper and
  recorded-results table, so every Task 022–026 reader sees only the
  replay's account; market data comes from the stored tables. The
  connection stays read-only by default; only that transaction is
  read-write.

### Realism (`optimism.ts`, `evidence-read.ts`, `paper-vs-live.ts`)

- **Optimism check:** per replayed fill, the paper advantage per contract
  against what the book and trades showed by the horizon. Taker fill: the
  same size walked on the first book after the horizon, less the paper
  price. Resting fill: zero when trades through the limit, or at it beyond
  the queue ahead, cover it; otherwise taking the other side at the
  horizon less the limit. Reported by order type, venue, size and
  liquidity label. "Optimistic" is a proposal for a more conservative
  settings version.
- **Paper vs live:** each live fill matched with the nearest similar live
  paper fill (contract, side, size bucket, within 10 minutes); the gap
  per contract in price and fee. It reports "no live fills yet" until
  live execution exists.
- Every paper report says SIMULATED and the settings version.

## Trade preview (task 028)

Code is in `server/src/lib/preview/`, the API in
`server/src/routes/ops-preview.ts`, the screen in
`client/src/features/trade-preview/` at `/ops/preview`. A preview is the
required step before any paper order now, and before any live order in
Stage 3. There is no live option anywhere in it.

### Contents (in screen order)

A call that is not Actionable is stated above everything first.

| Section               | From                                                                                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. What you're buying | contract, side, venue, Task 013's plain summary; non-standard rules (ties, voids) as warnings                                                                                                                           |
| 2. Mantua's call      | Task 020's call, reasons, what to check or wait for; Task 021's thesis                                                                                                                                                  |
| 3. Price              | Task 012's average fill and worst price at the size, the mid, Task 014's payout probability (the consensus under D-163), Task 017's label; partial-fill and stale warnings                                              |
| 4. Size               | the chosen size, Task 018's recommendation and what set it, the difference, Task 017's capacity, the minimum order                                                                                                      |
| 5. Money at risk      | Task 018 at the size: total cost, maximum loss, maximum payout (before EV)                                                                                                                                              |
| 6. Expected value     | net EV with its interval and label, the break-even probability, Mantua's estimate, Task 016's hurdle; each says what it includes                                                                                        |
| 7. Costs              | Task 016: fees, spread, impact, delay, in dollars                                                                                                                                                                       |
| 8. Risks              | Task 019's robustness and the scenarios that flip it, Task 020's invalidation conditions, Task 015's pending information                                                                                                |
| 9. Portfolio impact   | Task 024's check_exposure at the size (available capital before and after, game and team exposure before and after with the limit, bad-week loss with correlation, effective number of bets) and Task 026's risk status |

**No number is calculated in the preview.** The modules' outputs are
read into a source snapshot (`sources-read.ts`; fields picked and
renamed only), and every shown number is the snapshot's field at a path
(`pick.ts`), with its task and path. Where a number did not exist, the
owning module gained it: Task 018's `atSize` (total cost, maximum loss
and payout, net EV in dollars, break-even, the difference from the
recommendation) and Task 024's capital after the trade. Tests check that
every number equals its snapshot field and that the assembly code has no
arithmetic.

### Freezing, expiry and tolerance (`freeze.ts`, `docs/preview/settings.json`)

A preview has an id, its creation time, the book snapshot id and every
source version (spec, call rules, thesis, fee schedule, risk policy,
correlation model, settings), and is stored whole with its snapshot.
Version 1: valid for 60 seconds, or until the worst fill price for its
size moves by 0.01 or more either way, whichever comes first. It is also
invalid at once when an input is stale (Task 012), the market is not
open, the spec version changes (Task 013) or the call changes (Task 020).
A refresh makes a new preview from the same inputs (with any edit to the
size, limit price or order type; a new size without a new limit takes the
worst price for that size) and lists what changed.

### Confirmation (`confirm.ts`)

1. The confirmation restates side, size, price limit, total cost and
   maximum loss; anything different is refused.
2. The preview must be undecided and still valid now; otherwise refresh.
3. A breach (Task 024's check, Task 026's risk status) or any of Task
   027's pre-trade reasons blocks the order: recorded as blocked.
4. A Pass needs the acknowledgement box; it is recorded, and the order is
   marked against the call (Task 025's `previewCall` grouping).
5. The decision is recorded as confirmed and the paper order placed with
   the preview's id.

### The preview-id rule (Task 027, `paper-trading/preview-check.ts`)

Every live paper order needs a preview that exists, was confirmed, had
not expired at the order's time, backs no other order (a unique index),
and whose account, contract, side, order type, size and limit the order
repeats exactly. Otherwise Task 027 rejects it with the reason. Replay
orders (the configured test set, in a rolled-back shadow ledger) are the
one exception. Stage 3's live orders will use the same rule.

### Records (migration 0053)

`trade_previews` (every preview, expired and refreshed ones included,
with its snapshot) and `trade_preview_decisions` (confirmed, edited,
refreshed, abandoned, blocked; the size, limit and acknowledgements; the
preview that followed), both insert-only. `paper_sim_orders.preview_id`
links an order to its preview.

### API (operator key, `MANTUA_OPS_KEY`)

| Endpoint                            | Input                                                                                   | Output                                                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `POST /api/ops/preview`             | `contractId`, `accountId` (paper), `kind` (`market` or `limit`), `limitPrice?`, `size?` | the preview (201)                                                                                          |
| `GET /api/ops/preview/:id`          | —                                                                                       | the stored preview, its decisions, and whether it is valid now                                             |
| `POST /api/ops/preview/:id/refresh` | `size?`, `limitPrice?`, `kind?`                                                         | the new preview with `changes` (201); 409 if already decided                                               |
| `POST /api/ops/preview/:id/confirm` | `side`, `size`, `limitPrice`, `totalCostUsd`, `maxLossUsd`, `acknowledgePass?`          | `placed` or `rejected` with the order id (201); `blocked` (422); `refused` or `invalid` with reasons (409) |
| `POST /api/ops/preview/:id/abandon` | —                                                                                       | records the abandonment                                                                                    |

Unknown fields are refused (400): there is no live option to pass.

### Screen

Sections in the order above as labelled regions; each number a term and
value whose screen-reader label says the number, what it includes and
its source; warnings start with the word "Warning"; the expiry is a time,
never a countdown; plain buttons, nothing styled to push towards buying;
44 px touch targets; no horizontal scroll at 360 px. The operator key is
kept in memory for the page's life only. Checked by Playwright on desktop
and on two phone sizes.

## Research agents (task 030)

Research agents read approved outside sources about the games in scope
and record **findings**: structured, attributed claims that never change
a model input or a probability (`server/src/lib/research/`).

Flow of one run (`run.ts`, script `research-run.ts`, workflow
`research-agents.yml` behind the owner's `RESEARCH_AGENTS` switch):

1. **Agent** (`agent/runtime.ts`): `claude-opus-5-5` on the Messages API,
   adaptive thinking, prompt `research-findings/2` (version 1 until 2026-11-23). Five read-only tools
   (`agent/tools.ts`): `list_source_records` (an approved feed, limited to
   the scope's teams, inside the untrusted-data envelope),
   `get_mantua_game`, `get_mantua_injury_inputs`, `get_mantua_market`,
   `get_existing_findings`. The runtime enforces the tool allowlist, the
   budget (tool calls, tokens, wall time) and the output schema
   (`agent/output.ts`); any failure ends the run with no findings.
2. **Sources** (`approved.ts`, `fetch.ts`, `records/`): Sportradar NFL
   (official), nflverse injury reports (official), ESPN site API
   (established). Every URL is checked against the list before a request.
3. **Validation** (`validate.ts`): cited records must have been shown in
   this run and not flagged as instructions; excerpts verbatim and at most
   20 words; the claim supported by its excerpts (`faithful.ts`); names
   linked to one player (`linking.ts`, nflverse roster crosswalk of GSIS,
   ESPN and Sportradar ids).
4. **Versions** (`versioning.ts`): key = source, type, subject, games;
   duplicates merge; a new status or records make a version; retractions
   are versions.
5. **Checks** (`checks.ts`, `finalize.ts`): already in Mantua (Task 004
   injury rows known at as_of); already priced (Task 012 book mid, else
   Task 001 consensus; 2 points); importance (`rules.ts`).
6. **Conflicts** (`conflicts.ts`): available against unavailable for the
   same player and game; official-and-newer or same-tier-newer resolves,
   otherwise unresolved.
7. **Summaries** (`summary.ts`): model sentences citing finding ids,
   checked; the template summary otherwise.
8. **Rules** (`rules.ts`, version 1): R-1 alert, R-2 Investigate (Task 020
   reads the findings in `trade-quality/research-facts.ts`), R-3
   re-evaluate a Wait.
9. **Storage** (migration 0054, all insert-only): `research_runs`,
   `research_records` (metadata, excerpt, content hash; never the text),
   `research_findings`, `research_conflicts`, `research_summaries`,
   `research_actions`.

Task 021 theses gain an **External evidence** section
(`thesis/build-external.ts`): active findings' claims with citations and
source rows, apart from Mantua's numbers; a failing citation refuses the
thesis, and a new finding version makes a new thesis version.

Evaluation (`eval.ts`, script `research-eval.ts`, workflow
`research-eval.yml`, read-only): faithfulness re-checked on everything
stored, a 30-finding hand-check sheet across types, and timeliness of
quarterback "out" events against the official report's release time.

## Event monitoring (task 031)

The event monitor (`server/src/lib/events/`, script `events-run.ts`,
workflow `event-monitoring.yml` behind the owner's `EVENT_MONITORING`
switch, every ten minutes) turns three streams into events, routes them
and alerts on them. Thresholds are versioned data
(`docs/events/monitor-settings.json`). Events never change a model input
and never place or cancel an order; a test proves no events module can
reach order, ledger-ingest or model code.

**Detectors** (`detect-*.ts`, run together by the pure `engine.ts` tick,
the same code live and in replay):

| Stream      | Source                                                                                           | Signal                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| News        | Task 030 finding versions recorded in the window (`versionsRecordedBetween`)                     | medium or high importance; retractions too                                                                    |
| Status      | Task 004 report rows at filing time or the report rule; the `injuries` feed (reported, resolved) | a player's status class changing for a game                                                                   |
| Market      | Task 012 top of book, trades and venue incidents for mapped winner contracts                     | price jump, spread widening, depth drop, volume spike; an incident within five minutes makes it a venue issue |
| Unexplained | market price signals                                                                             | a move with no news or status on the game from two hours before to 15 minutes after                           |

**Merge** (`merge.ts`): one event per player, games and status (12 hours)
or per contract and kind (30 minutes), linking every source; a later
signal makes the logged event's next version.

**Severity** (`severity.ts`, rules S-1 to S-7) and **reaction** (the
home-win price change since publication).

**Routing** (`route.ts`, rules R-1 to R-6; `apply.ts` carries them out):
invalidate every open Task 028 preview on the game
(`preview_event_invalidations`, read by `preview/current-read.ts`, so the
preview's validity lists the event); re-assess open Task 020 calls and
re-evaluate waits now (recorded only under `TRADE_CALLS_RECORDING`);
check draft and active Task 021 theses against their monitoring checklist
(`thesis-check.ts`; invalidated under `THESIS_RECORDING` when the call is
now Pass); flag position games with their Task 024 exposure; set the game's
Task 009 information-timing flag (`event_timing_flags`) for price and
unexplained moves.

**Alerts** (`alerts.ts`, `alert-run.ts`, `deliver.ts`): low events are
logged only; one alert per game per run; once per event; bundling,
quiet hours and an hourly limit from versioned per-user settings
(`event_alert_settings`); high priority never held. In-app always (the
operator's `/ops/events` page; users' `GET /api/alerts`), phone push
through the web-push dispatch, email recorded as unavailable (no
provider).

**Latency** (`latency.ts`): per run, publication to detection by stream
and detection to alert against the targets; a run over target, an
unreadable stream or no run for 30 minutes raises a high operator alert,
at most once an hour.

**Event log** (migration 0055, all insert-only): `monitor_runs`,
`monitor_events` (by event id and version), `monitor_actions` (with
outcomes), `monitor_alerts`, `monitor_alert_deliveries`,
`event_alert_settings`, `preview_event_invalidations`,
`event_timing_flags`.

**Replay** (`replay.ts`, `replay-score.ts`, script `events-replay.ts`,
workflow `events-replay.yml`, read-only): the tick over past weeks on the
official report and the recorded consensus; recall on quarterbacks ruled
out, the false alert rate and latency.

| API                          | Auth           | Returns                                                      |
| ---------------------------- | -------------- | ------------------------------------------------------------ |
| `GET /api/ops/events?hours=` | operator key   | recent events with their actions, operator alerts, last runs |
| `GET /api/alerts`            | signed-in user | the user's alerts, last 7 days                               |
| `GET /api/alerts/settings`   | signed-in user | settings and version                                         |
| `PUT /api/alerts/settings`   | signed-in user | saves a new version                                          |

## Analytics assistant (task 032)

A chat at `/ops/assistant` (operator key; `POST /api/ops/assistant`,
`GET /api/ops/assistant/:id` to resume) that answers from Mantua's read
modules only (`server/src/lib/assistant/`).

**Turn** (`runtime.ts`): refusals first (`rules.ts`: live trading,
settings and limits, credentials, bypass, guarantees — each with what the
assistant can do instead); then `claude-opus-5-5` (prompt `assistant/2`)
calls tools from the allowlist (`tools.ts`), run one at a time in the
process, each result numbered (R1, R2, …), carrying its input, capped in
size, and third-party text wrapped as untrusted (`execute.ts`); a turn
makes at most 20 model requests (`request.ts`); the
answer is checked (`faithful.ts`, `rules.ts`), rewritten once on failure,
and replaced by the results table (`table.ts`) if it fails again.

**Tools** (one per analytics area, typed strict inputs):

| Tool                                          | Reads                                                             |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `list_games`, `game_market`                   | schedule (Task 001), contracts and books (012)                    |
| `slate_opportunities`, `assess_contract`      | calls (020)                                                       |
| `compare_game`                                | Task 009 explanation (dated), live consensus (001), venue rows B1 |
| `expected_value`                              | EV and uncertainty (014–015)                                      |
| `costs`, `liquidity`                          | 016, 017                                                          |
| `size_position`, `scenarios`, `thesis`        | 018, 019, 021 (paper portfolio)                                   |
| `portfolio`, `pnl`, `exposure`, `risk_status` | 022–024, 026 (paper)                                              |
| `attribution`, `paper_orders`                 | 025, 027 (paper)                                                  |
| `research_findings`, `events`                 | 030, 031                                                          |
| `create_preview` (action)                     | creates a Task 028 preview on the default paper account           |
| `start_paper_order` (action)                  | returns the preview's confirmation link; places nothing           |
| `decisions`, `open_decision`, `decision_step` | Task 033's decisions (read; open or resume; run a step)           |

**Faithfulness**: numbers match tool values in their usual forms within
written precision, or appear word for word in a tool's text; calls and
names must appear in the results; identifiers, dates and list numbers are
ignored. **Answer rules**: call and uncertainty with EV, "paper" on
portfolio figures, no hype or trade instructions.

**Context**: conversations and turns are stored insert-only (migration
0056: `assistant_conversations`, `assistant_turns`) with sources, checks,
focus, model and prompt version; the default paper account comes from
`docs/assistant/settings.json`. **Evaluation**: `eval-set.json` (119
questions; 126 since Task 033), `eval.ts` scoring, `eval-run.ts` (read-only, dry-run
actions), workflow `assistant-eval.yml`.

## Connected flow (task 033)

A **decision** joins research, analysis, the paper order and monitoring
into one flow, shared by the page at `/ops/flow` and the assistant
(`server/src/lib/decisions/`; operator key; `/api/ops/decisions*` and
`/api/ops/watchlist`). The flow layer calls existing modules only; a
static test keeps arithmetic out of it (`timing.ts` aside).

**Object** (migration 0057, insert-only): `decisions` (game, contract,
side, origin, conversation) and `decision_steps` (kind, actor, source
task, ref ids, summary, duration) — status, latest step per kind and the
next step are derived (`state.ts`); `watchlist_entries` (add/remove,
latest wins). Opening the same game and contract while a decision is open
resumes it, from any device or from chat.

**Steps** (`steps.ts`) run through the assistant's tool layer, so the UI
and chat read the same thing:

```
findings (030) → comparison (009) → call (020) → thesis (021)
  → scenarios (019) → size (018) → preview (028, size pre-filled)
  → paper order (027, confirmed in 028) → position and monitoring
```

A refreshed preview and an order confirmed from it join the decision
from any screen (`follow.ts`, in the Task 028 routes). **Monitoring**
(`monitor.ts`): position P&L (023), game exposure (024), risk (026),
events (031), call and wait (020), the thesis checklist now (021) and,
after settlement, the review (021) and report cards (025). **Links**
(`links.ts`): position contract → decisions, preview → decision. **Entry
points** (`slate.ts`): the slate's calls and the watchlist with each
entry's call and events. **Chat**: `decisions`, `open_decision`,
`decision_step`. **Timing**: targets p95 step 3 s, view 2.5 s,
monitoring 4 s; durations recorded per step,
`GET /api/ops/decisions/timing`.

## Uncertainty (task 015)

One module, `server/src/lib/uncertainty/`, measures every source of
uncertainty in a probability or an EV and combines them by joint
simulation. Task 008's synthesis and Task 014's expected value both use
it and have no interval code of their own.

### The simulation (`simulate.ts`, `measure.ts`)

- **Joint, in log-odds.** For each draw, every included source draws from
  its own seeded stream (Mulberry32, seed + 7919 × source index). The
  log-odds shifts of P(home) are summed, so probabilities stay inside
  (0, 1). The tie rate, the regulation-tie rate and the price shift are
  drawn in the same pass.
- **Per draw.** The quantity is computed per draw: a payout probability
  under the contract's rules (Task 013), or EV at the moved fill price
  (Task 014's formula). Intervals are read from the joint draws. Widths
  are never added.
- **Switchable.** Any source can be switched off. Its own stream leaves
  the others' draws unchanged.
- **Defaults.** 4,000 draws, seed 15015. The interval is stable within
  0.005 from 4,000 to 16,000 draws (tested).

### The uncertainty object

Every probability and EV carries:

- the central value;
- 50, 80 and 95% intervals;
- every source, included or not, with a note saying what it measured or
  why it is out;
- the draw count and the seed;
- attribution: each source switched off in turn, its share of the 80%
  width removed (approximate: joint widths are not additive);
- the main driver, in plain words;
- what would narrow it: the 80% width with each source resolved.

Labels read the 95% interval, as Task 008's evidence flag does.

### Sources (`sources-named.ts`, `weight-bootstrap.ts`, `price.ts`)

| Source     | Measured from                                                                                                                                                                                                              | Today, on the consensus                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Estimation | The consensus: a seeded bootstrap of the contributing books' no-vig P(home) (median per resample, centred on the consensus). A synthesis: the Task 008 weight refits, one draw per refit.                                  | Included. One book: excluded, with the reason.                                                  |
| Model      | Disagreement among approved signals, drawn by weight.                                                                                                                                                                      | Excluded: the market consensus has no model. One approved signal: none, and the output says so. |
| Input      | Player scenarios (each uncertain player plays or not, by probability). Staleness: drift k·√hours with k = 0.0184 log-odds, measured on 2025. A missing input counts as 24 hours of drift. Never narrows.                   | Staleness only: the consensus prices player status itself.                                      |
| Price      | The best ask on a 5-minute grid from stored Task 012 top of book, 7 days before as_of. RMS change by liquidity bucket (spread ≤ 0.01, ≤ 0.03, wider). Fewer than 30 steps: excluded. Partial fill is reported in the note. | Included where the history exists.                                                              |
| Contract   | Jeffreys Betas on the tie count (8 in 2,383) and the regulation-tie count (131 in 2,383). A void on a tie follows the drawn tie rate. Playoffs cannot tie.                                                                 | Included.                                                                                       |

### Reruns with only the estimation source

- **008:** matches the old 95% interval to 1e-12.
- **014:** matches the old EV interval within 0.0001, the four-decimal
  rounding. The consensus's old interval was [m, m]; with every source
  off it still is.

### Out-of-sample checks (`checks.ts`, `checks-read.ts`, `label-change.ts`)

`npm run uncertainty:checks` and the read-only `uncertainty-checks`
workflow run these at kickoff − 24 h and kickoff − 90 min:

- **Closing-line coverage.** Observed coverage of the close (Wilson CI)
  against the expected coverage, 2Φ(z·σᵢ/√(σᵢ² + σ꜀² + σₘ²)) − 1:
  - σ꜀ is the close's own noise (its book bootstrap);
  - σₘ is the measured drift from the decision to the close.
- **Width vs error.** The standardized error (y − p)² ÷ p(1 − p) by third
  of log-odds width, and widest minus narrowest third, with bootstrap
  CIs.
- **The width scale factor.** One factor, fitted by maximum likelihood on
  the training seasons only. It is reported, and applied only once a test
  season confirms it. Never per game, never on the vault.
- **EV coverage.** Realized against predicted EV summed over settled
  entries, as a z-score.
- **Label changes.** Each slate contract evaluated with estimation only
  and with all sources. The report also gives the slate's scope (games in
  the next seven days, mapped winner contracts, contracts still awaiting
  mapping review) and the reason for every contract that could not be
  evaluated, so an empty report explains itself.

First run: `docs/benchmarks/uncertainty-015-2026-11-21/`.

## Season analysis (task 115)

One module, `server/src/lib/season/`, adds up what the current NFL season's
stored games show, for bettors before and during the playoffs. It predicts
nothing: every figure is a record of past games, carries the games behind
it and a noise label, and the closing prices already reflect most of it.

### Data (stored rows only, `season-read.ts`)

- `events` of the season window (March 1 to March 1, `seasonYearOf`), any
  status: finals for the analyses, scheduled ones for games left.
- `market_observations`: the closing line is the last recorded line before
  kickoff (Task 089's rule); the spread is the home team's line.
- `game_plays` scoring plays, one provider's log per game; points per
  period are kept only when they add up to the final score.
- `events.team_totals` box score for turnovers.
- `team_records` for the official seeds (`conference_rank` is ESPN's
  `playoffSeed`); clinching is not stored and is never computed.
- The scored forecast ledger through `readScoredRecords`, the same read as
  `/api/calibration`.
- Twin event rows of one game (two providers) are merged before counting,
  and every twin id maps to the merged game. The rows are memoised per
  instance for ten minutes (`cachedSeasonRows`), because a slate builds a
  brief per game.

### Analyses (pure)

| Module                    | Figure                                                                                                  | Interval and label                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `vs-market.ts`            | wins above the closing prices; covers on the closing spread                                             | ±1.96√Σp(1−p); Wilson for the cover rate      |
| `trends.ts`, `records.ts` | points per quarter (OT apart), turnovers, close games, last 4 vs earlier, results against winning teams | the form difference with a pooled-SD interval |
| `playoff-picture.ts`      | official seeds by conference, games left and opponents' win rate, results against seeds 1–7             | none: counts only                             |
| `track-record.ts`         | the agent's Brier against the reference, by team and by favourite band, one view per game               | seeded bootstrap of the paired difference     |

`noise.ts` decides the label: under 6 games (10 for a team's track record)
it is "too few to judge"; an interval holding the no-difference value is
"within the noise"; only otherwise a direction word.

### Surfaces

- `mantua_season_analysis` (`season-tool.ts`): both chat surfaces and the
  logged-out analyst; listed as untrusted data (team names come from feeds).
- The matchup brief's `keyFactors.season` ("Season context" on the card):
  `AnalyzeDeps.season` supplies the rows; a failed read is "not read",
  never a failed analysis, and it never moves the probability.
- `season-prompt.ts`: the one rule both chat prompts carry (sample sizes,
  no picks, no clinch claims).

## Research visualizations (task 116)

Both chats draw charts from the tool results they already receive. One
module, `client/src/features/visualizations/`, turns a result into a
visualization and draws it; no endpoint was added and the model writes no
chart data. Specification: `docs/specs/generative-research-ui.md` (P0).

```
tool_result (SSE) → adapter (guards.ts) → Visualization[] → registry
(select, pair, dedupe, cap) → StepVisualizations → component
```

### Decisions

- **Deterministic selection.** `visualization-registry.ts` maps a tool
  name to its adapters. The model never names a chart and never supplies a
  value: a visualization is built only from a validated tool result.
- **Validation without a schema library.** The client has none, so
  `guards.ts` is the validation layer: basis points must be 0–10 000,
  fractions 0–1, timestamps must parse. A value that fails is left out,
  never coerced; a result that fails draws nothing and the pills, cards and
  prose are unchanged. An adapter that throws is caught by the registry.
- **No chart dependency.** SVG and CSS in the theme tokens. The history
  chart reuses the comparison page's `chartGeometry` (made generic over
  the series key), which already draws a lone point as a dot and adds no
  anchor. Recharts was not needed: nothing is interactive beyond range
  buttons.
- **What each number is.** A sportsbook line and a venue quote are
  "reference"; a Mantua pool price is "executable on Mantua" only while
  the pool is open and the game has not started, and a price history is
  "recorded"; a model is "model, not a price". Mantua's model is drawn only while the slot
  serves a model: `production.source` on an analysis, and the additive
  `mantuaSource` on gap rows and slate rows (with `phase` on gap rows).
- **Like with like.** Only pregame analyses and pregame model gap rows
  are drawn; a finished game is not priced across platforms; an in-play
  row never shows the pregame line; quotes in different states are listed
  but share no axis; a venue-to-venue gap is its own chart; a missing
  price is "unavailable", never zero.
- **Pairing.** Two `get_team_stats` reads become a comparison only when
  exactly two teams were read in the turn: arrival order is not a matchup.
- **Observed points only.** A series sent as its first and last
  observation is drawn as those two points joined by a dashed line, says
  how many observations exist, and offers no time range. Ranges (6H, 24H,
  7D) appear only when every observation is drawn and the data reaches
  back past them, counted from the latest observation.
- **Stable while streaming.** Charts are keyed by an id built from their
  games or teams and placed beside the step that produced them; `steps`
  keeps its identity while text deltas arrive, so the memoised charts
  neither redraw nor move, and an adapter sees only the reads up to its
  own. The first read of a dataset keeps its chart; a turn shows at most
  six.

### Tool → visualization

| Tool                                                   | Visualization                                                                             |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `mantua_analyze_market`                                | `matchup_probability`, `team_comparison` (records), `probability_history` (recorded line) |
| `get_team_stats` for exactly two teams of one season   | `team_comparison`                                                                         |
| `get_head_to_head`                                     | `team_comparison` (meetings won)                                                          |
| `mantua_season_analysis` with an opponent              | `team_comparison` (season against the market)                                             |
| `mantua_probability_gaps`, `mantua_slate_intelligence` | `divergence` (the same games read by both draw once)                                      |
| `mantua_prediction_market_prices`                      | `venue_comparison`, `divergence` (Polymarket − Kalshi)                                    |
| `mantua_compare_platforms`                             | `venue_comparison`, `probability_history` (first and last per platform)                   |
| `get_market_history`                                   | `probability_history` (every capture)                                                     |

### P1, part 1 (task 118)

Three more kinds through the same adapters, registry and renderer. One
additive server field (`scoreAsOf`).

| Tool                                                 | Visualization                                                                                      |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `get_live_game_state`                                | `live_game` (score, period, clock, possession, box score)                                          |
| `get_play_by_play`                                   | `live_game` (points by quarter; the box score only when no live-state read of the game came first) |
| `mantua_analyze_market`                              | also `ev_simulator` (collapsed)                                                                    |
| `mantua_get_portfolio`, `mantua_get_paper_portfolio` | `portfolio_exposure` (real and simulated, one chart each)                                          |

- **Live.** A scoreboard holds no probability, so nothing live sits
  beside a pregame number. It carries two times, kept apart: the score's
  (`scoreAsOf`, the event's last poll, added to both live reads) and the
  box score's own. Quarters are drawn only from a play log that starts at
  the first quarter.
- **Expected value.** `ev-math.ts` is the arithmetic of a $1 binary
  contract (cost n·c, gross expected profit n·(p − c), return (p − c)/c).
  The price is seeded from an open pool, else from the sportsbook line as
  a reference; the probability only when a model is served, never
  defaulted. `pool.ts` decides "executable": an open pool whose price is
  at most fifteen minutes old. A changed field is "your input". There is no order button.
- **Portfolio.** The portfolio tools exist only in the signed-in Agent
  chat, so these charts are authenticated-only by construction. Real and
  simulated are never added; an unpriced position is out of the shares;
  shares are arithmetic, not a risk estimate; no P&L history is drawn
  because no result carries one.
- A step may carry four visualizations; the calculator opens collapsed
  and does not count toward a turn's six. A card's id includes its
  content, so a changed later read is a new card.

### Model comparison and the forecast record (task 119)

| Tool result                   | Visualization                                               |
| ----------------------------- | ----------------------------------------------------------- |
| `mantua_analyze_market`       | `matchup_probability` rows now carry a role and a version   |
| `mantua_forecast_calibration` | `calibration` (reliability chart, bins, matched Brier pair) |

- **Rows have roles.** Sportsbook line: reference. Mantua pool price:
  executable or not (`pool.ts`). The served model: "a model's estimate,
  not a price", with its version and its distance from the line. The
  calibrated blend: display only. The status block repeats the server's
  `production.statement`; the client never says "production" itself,
  because a served model may still be under evaluation. No ensemble and
  no interval exist in a result, so neither is drawn.
- **`mantua_forecast_calibration`** (`lib/forecast/calibration-tool.ts`,
  `calibration-games.ts`, `calibration-pair.ts`) is read-only, NFL only,
  in both chats. One forecast a game (the last before kickoff, home
  side), shadow and checkpoint rows excluded. Both Brier scores are on
  the same games, and the direction of their difference is named only
  with the autonomy rule's minimum sample and a bootstrap interval that
  excludes zero. The ledger read is held for a minute in process.
- **Not in the record:** a model served from the live store (scored
  there) and every shadow model. Versions in the record are hashes of the
  prompt, tools and weights, not registry version numbers.
- **Model provenance is internal (task 122, owner, 2026-12-10).** The
  probability chart no longer draws a row's version, and its status
  block no longer says which model and version is served or repeats
  `production.statement` while a model is served. The result, the
  row's `version` field and the server's records are unchanged; only the
  reader's view is. The consensus sentence (no model served) stays. The
  model's internal name (`production.model`) is out of the row label and
  the expected-value calculator's label too: both read "Mantua model".

### P2, part 1 (task 120)

What a turn shows now also depends on the reader's own question. Client
only.

- **Decision: the question selects, not the model.** `prompt-intent.ts`
  is a fixed word list per kind, matched as whole words in the first 500
  characters of the question. §7 allows model-selected intents later,
  behind an allowlist; none is used.
- **Decision: order and reserve, never remove.** Within a read the
  asked-for kinds come first. When a question asked for something, the
  other charts stop at `MAX_OFF_TOPIC` (one short of the turn's six), so
  a place is held. It is one place, not more, because a held place that
  nothing claims is a chart not drawn; the word list avoids everyday
  words for the same reason. The registry marks an asked-for
  chart (`asked`), which opens the calculator and puts that chart's
  prompts first.
- **Stability is unchanged.** Every choice reads only the question and
  the reads so far.
- **Chart prompts** (`follow-ups.ts`, `ChartFollowUps.tsx`): fixed
  sentences around names the chart shows; at most two per chart and
  three per turn, none already asked in the thread; one row at the end
  of the latest reply, after it finishes. A name is used only when it is
  exactly an NFL team's name (`nfl-teams.ts`), because a prompt is text
  the model will read.
- **Decision: Analyst chat only for prompts.** The Agent chat's cards
  already carry follow-up chips (Task 110) and its confirm flow is not
  touched; it gets the question-aware order and nothing else.

### P2, part 2 (task 121)

Two small charts of one read may share a row. Client only.

- **Decision: pair by kind, within one read.** `visualization-layout.ts`
  groups a read's charts into rows: two neighbouring compact charts
  (win-probability bars, team comparison) share a row, and every other
  chart keeps the full width. Order is never changed, and a read is grouped only
  with itself, so nothing moves when a later read lands.
- **Decision: the chat's width decides, not the window's.** A shared row
  is two columns at a container width of 42rem or more (a CSS container
  query on `StepVisualizations`), one column below. Phones and narrow
  panels look exactly as before.
- **Both chats** draw through `StepVisualizations`, so both get it. No
  card, chip or confirm step is touched.

### Limits (specification §13)

- Follow-up questions send the prior turns' text, as before; chart data is
  not part of the history the model receives, and does not need to be: the
  model already saw the tool result the chart was drawn from in that turn.
- Per-platform history points are not in a tool result; the chart links
  the comparison page for them.
- Yards, third-down and red-zone figures are in no payload and are not drawn.
- The word list is English and literal: a question that asks for a chart
  in other words prefers nothing and is drawn as before.
- The layout pairs by kind only; it does not measure a chart's content.

## Agent card validation (task 117)

The Agent chat's cards read their tool result directly, so a result that
said "ok" but lacked a part a card dereferences crashed the whole panel.
Two layers in `client/src/features/agent/` now contain a bad result to its
own card:

- **Check, then draw.** `cardVerdict` (`card-check.ts`) runs the tool's
  spec (`card-shapes.ts`, `card-shapes-research.ts`) through
  `shape-check.ts` before `renderResult` reads anything. A spec lists only
  what would throw (containers that are mapped or indexed, values a method
  is called on), so a card that works is never hidden. A result that is
  not "ok" draws nothing; one that claims to be fine but is incomplete
  draws "This result could not be displayed."
- **Boundary.** `CardBoundary` wraps each card and turns an unforeseen
  render error into the same line, logged with the tool's name.
- **Pending is not filled.** A trade whose receipt timed out
  (`status: "pending"`) draws "Submitted, not confirmed yet", never the
  green receipt.

The specs are hand-written, like `guards.ts` (task 116): the client has no
schema library. A spec must be kept in step with its card; the boundary is
what makes the guarantee hold when one is not.

## Decision log

See `docs/decisions/v2-open-decisions.md` for the per-decision reasoning and `docs/tasks/v2-roadmap.md` for the locked task list.

### Dynamic Market Hook (spec §43)

Spec: `docs/specs/dynamic-market-hook.md`. Code:
`contracts/src/hooks/dynamic-market/`. Review:
`docs/security/dynamic-market-hook-review.md`. Deploy:
`deploy/dynamic-market/`.

#### Roles and the v3 stack (reviews F-8, F-17; deployed 2026-12-19)

The stack before it (registry `0xEA8c…c7a6`, hook `0x5E9a…28c0`, router v2 `0xcC4e…05A3`; retired 2026-12-19) had two roles on the registry:

- the **operator**, the Circle seeder wallet, which registers and pauses pools and seeds through the router;
- the **keeper**, which writes event state and live prices.

The **v3 stack** (`contracts/script/DeployMarketStackV3.s.sol`; addresses and deployment record in `docs/security/market-stack-v3-manifest.md`) is what the server uses. It changes three things:

1. **One-way finality.** `MarketStateRegistry` refuses any write that leaves FINAL except to RESOLVED or VOID, and any write after RESOLVED or VOID. No role can reopen a finished pool.
2. **The operator seat is held by `OperatorRecovery`.**
   - Its _primary_ (the seeder) does the day-to-day writes through it.
   - An offline _recovery_ key can pause and lock at once.
   - After 72 hours, the recovery key can replace the primary, set the keeper, rotate itself or hand the seat on.
3. **`SeederLiquidityRouter` v3 follows the recovery contract.** The seeder is the primary while unlocked, nobody while locked, and the registry operator if the seat has moved elsewhere.

On the server, `lib/sports/operator-routing.ts` reads who acts as operator and where its writes go from the chain on every call. Seeding, the halt watchdog and the key check all use it. `DynamicMarketDeployment.operatorRecovery` is null until v3 is deployed and configured, and with null everything goes to the registry exactly as before. The halt watchdog stays, with its own dead-man's switch (`halt_watchdog_stale`, migration 0089).

The eight questions §43 requires answering:

1. **One hook instance across many markets.** v4 allows one hook per pool key,
   but nothing requires one hook _contract_ per pool. Every prediction market
   needs identical logic, so a per-market deployment would mean mining a fresh
   CREATE2 salt and verifying a fresh contract for every game — hundreds a
   season — with no behavioural difference. One instance, state keyed by
   `PoolId`, is the same code path for all of them.

2. **State keyed by `PoolId`.** It is the value v4 already derives from the pool
   key and passes to every callback, so no lookup table or reverse mapping is
   needed. Using the market id instead would require the hook to translate
   pool → market on every swap.

3. **The keeper cannot control pricing.** It writes exactly three fields —
   model probability, confidence, event state — and every other input is derived
   on-chain from the pool and the block. Probability comes from `sqrtPriceX96`,
   not from the keeper. This is the "agent proposes, protocol enforces" split
   (§2.1): the model's opinion enters as a _risk premium_ weighted by its own
   stated confidence, never as the price.

4. **Risk bounds are immutable.** `MIN_RATE`, `MAX_RATE` (0.70%, per D-105
   — formerly `BASE_FEE`/`MAX_FEE`), `ABS_MAX_TRADE`, `MIN_TRADE_CAP` are
   `constant` in a library, not storage, so there is no setter to protect
   and no governance path to compromise. An attacker holding every key still
   cannot charge above the ceiling or lift the size cap. Storage plus an
   owner check would have made those the same class of risk as the keys.

5. **The close is state-driven, with a timestamp backstop.** _Superseded by
   D-103 (2026-09-06) — see `docs/decisions/v2-open-decisions.md`._ This item
   originally argued that kickoff protection must be timestamp-driven, because
   a crashed or lagging keeper at kickoff would leave a started game tradeable
   against people who can see the field. That hazard was accepted, not
   refuted: the owner decided in-play trading, so a started game **is**
   tradeable by design, and the live-play defence moved to the hook's
   degradation ladder (dynamic fees, per-trade caps, and the stale-keeper
   clamp to `MAX_FEE` / `MIN_TRADE_CAP`) plus the server-side quoting halt on
   a dark feed (P-012) — priced and sized, not forbidden. What survives from
   the original argument is its real point, that a close must not depend on
   keeper liveness: the halt is the keeper's `FINAL` write, and
   `kickoff + MAX_EVENT_DURATION` (12 h) is a keeper-independent backstop that
   fires with no keeper write at all, matching `Market.MAX_EVENT_DURATION` so
   the hook halts swaps at the same instant `freeze()` turns permissionless.
   The kickoff timestamp itself is unchanged: registration is once-only and
   there is no kickoff setter, so nobody can push the backstop out either.

6. **Stale keeper state fails closed, not shut.** Past `STALE_AFTER` the
   rate clamps to `MAX_RATE` and the cap to `MIN_TRADE_CAP`, and the
   model-deviation premium drops out (in every season since task 076). Reverting instead would let keeper downtime brick a live
   market, turning an availability problem into a total loss of access;
   ignoring staleness would price against numbers nobody is maintaining.
   Expensive-but-open is the middle, and LPs are compensated for the
   uncertainty while it lasts.

7. **LP removal stays open during a halt.** The hook has no
   `BEFORE_REMOVE_LIQUIDITY` permission, so the callback does not exist. A halt
   is a statement about _trading_, not about custody: trapping LP capital
   because a game was postponed would make providing liquidity a strictly worse
   bet, and there is no risk it mitigates — an exiting LP takes no directional
   position.

8. **Fee, size cap, halt — and nothing else.** These three need no changes to
   the AMM curve, no custody of funds, and no new accounting, so they are
   auditable in isolation. Curve modification, liquidity provisioning, and LP
   incentives all touch value flow directly and would each need their own
   invariants; bundling them into the first deployment would have meant shipping
   an unreviewable surface for a market that has not traded yet.

**Deviations from spec §30:** nine files rather than seven — `MarketFlow.sol`
was extracted to keep every file inside the 150-line limit, and
`MarketFeeFormula.sol` (D-105) isolates the fee formula so spec-to-code
compliance can be checked against one 70-line library. The Nezlobin
directional _shape_ is reused from the dynamic-fee hook, but not its code: that
library keys off an oracle-deviation zone, and a prediction market has no
external reference price to deviate from, so the analogue is the pool's own
imbalance.

### Dynamic Market Hook fee model (D-105, task 049)

Spec: the owner's fee model (2026-09-11), recorded as **D-105** in
`docs/decisions/v2-open-decisions.md` and superseding spec §16–§18, §27,
§29 and §34 of `docs/specs/dynamic-market-hook.md`. Code:
`MarketFeeFormula.sol`, `MarketFeeCalculator.sol`, `RiskPolicy.sol`. User
page: `docs/fee-model.md`. Review: `docs/security/dynamic-market-fee-review.md`.

1. **Why the hook returns `rate × (1 − p)` and not `rate × p × (1 − p)`.**
   The formula `Fee = C × rate × p × (1 − p)` is stated per contract, but
   Uniswap v4 charges the LP fee as a fraction of the swap's gross input.
   Dividing the per-contract fee by the contract's value `p` gives the pip
   rate on the input, and with `C` defined as the contract-equivalent of the
   gross input at the pre-trade price the equality is exact in every swap
   shape — USDC in, YES in, exact-in, exact-out. Charging `rate × p × (1 − p)`
   on the input instead would have under-charged every trade by a factor `p`.

2. **Why the season flag is per pool and write-once.** The NFL and WNBA
   calendars overlap, so a global "playoffs" switch would be wrong for one
   league at a time; a game's phase is known when its market is created;
   and a flag no key can flip cannot be used to turn fees on against
   traders mid-market. It rides `registerPool` next to the kickoff
   timestamp, which is immutable for the same reason. Unknown season data
   defaults to the regular season.

   **Amended 2026-10-10 (task 076).** The owner withdrew the regular-season
   exemption: every pool pays the dynamic rate. `MarketFeeCalculator.rate`
   no longer reads the flag except to copy it into the breakdown, and
   `REGULAR_SEASON_FEE` is gone from `RiskPolicy`. The flag was kept rather
   than removed because it is part of the registry and hook ABIs, the
   `PoolRegistered` and `MarketFeeUpdated` events, the `market_fills`
   telemetry and the ticket's season line; it is now a label, and the
   invariant suite proves it never changes the rate. The hook deployed on
   Arc Mainnet on 2026-09-30 predates the amendment and must be redeployed
   for regular-season pools to be charged.

3. **Why the ceiling is a `constant`.** As with `MAX_FEE` before it: no
   storage, no setter, no governance path, so an attacker holding every key
   cannot exceed 0.70%; lifting it is a redeploy and a new hook address.

4. **Why the rate has four bounded drivers with shares summing to 100%.**
   Each driver (liquidity, volatility, activity, uncertainty) owns a quarter
   of the 0.60% headroom, so a calm, deep, agreed, pre-game market pays
   exactly the floor and only every driver at maximum reaches the ceiling.
   Bounded shares are what make the manipulation analysis tractable: an LP
   pulling all liquidity, a whale leaning on one side, a griefer thrashing
   the price, or a rogue keeper can each move the rate by at most their
   share, never below the floor, and never outside the band.

5. **Why the quote is a view on the hook.** `quoteFee` runs the same
   private pricing path as `beforeSwap`. The server's trade build calls it
   and the UI prints Position / Estimated fee / Total from that number; the
   TypeScript mirror of the formula exists only to turn pips into token
   amounts for display and telemetry, and is pinned to the Solidity library
   by a shared vector file both test suites read.

6. **Why fee telemetry comes from the receipt, not the client.** The fills
   route already verifies the transaction receipt before believing a fill;
   the hook's `MarketFeeUpdated` log in that receipt is the only source the
   fee columns accept, filtered to the deployed hook address, so a client
   cannot report a fee it did not pay.

### Live-sports reliability — transport, status, trade state (D-113, task 051)

1. **Why SSE and not a WebSocket.** The API is one Express function on
   Vercel with no long-lived process to own a socket registry and no
   pub/sub bus. SSE rides plain HTTP through the same rewrite, reconnects
   for free (`retry:` + `Last-Event-ID`), and the client already parses
   `text/event-stream` for the agent chat. The WebSocket grammar above
   (subscribe by id, event_type frames, snapshot-then-deltas, heartbeat) is
   honored over SSE; a socket server is the upgrade path if the API ever
   leaves the single function.
2. **Why the status is computed from the enforcement points' inputs.** A
   banner that used its own thresholds would eventually say "live" while
   the trade gate said "halted". `assessPlatformStatus` reads
   `IN_PLAY_FEED_MAX_AGE_MS` and `CANONICAL_FRESH_MS` — the trade gate's and
   the slate route's constants — and the kill switch through the gate's own
   reader.
3. **Why a pending register on the client, not a pending table on the
   server.** The user signs and broadcasts; the server has no hash until
   the client tells it. The register persists that hash per wallet and the
   server verifies every claim against the chain (`/api/markets/trade/
status`, `/api/markets/fills`). A server-side indexer is the upgrade
   path for trades the client never reports at all.
4. **Why a 5-minute GitHub schedule.** Vercel Hobby crons are daily; the
   P-012 halt needs `last_polled_at` at game cadence. The read-only
   `/api/cron/live-sync` is cheap enough for 5 minutes and exempt from the
   kill switch, so a paused platform still shows live scores.

### Agent policies — the user's limits on the agent (D-109, task 057)

1. **Why one row with defaults, not required setup.** A user who never
   opens the settings still gets a bounded agent ($25 per trade, $100
   exposure per market, $100 hedge budget per day) — the defaults are the
   conservative policy, and a missing row reads as those defaults.
2. **Why the agent cannot write it.** A-012: the agent must not change its
   own caps. The C-010 attested raise is one bounded exception for the
   daily cap; the policy has no chat path at all — `mantua_get_policy`
   reads, `PATCH /api/agent/policy` (the user, audited) writes.
3. **Where each limit bites.** Per-trade stake, leagues, status and
   per-market exposure block in the simulation (so the model sees the
   reason before asking the user to confirm); hedge size clamps and the
   market-type / confidence / cooldown / budget holds run in the strategy
   executor before the daily-cap ledger, independent of the model (A-041).
   Holds a later tick can pass (cooldown, budget) release the claim; holds
   that need a person (paused, market type, confidence) leave the strategy
   `triggered` and recorded.

### Agent tool architecture — the five layers (A-019, task 056)

The agent is a proposer inside a stack where no layer trusts the one
above it:

| Layer                   | What it is                                                                                                                                                                                                                                                                                                                      | Where                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1. Skill                | Prompt guidance: how to analyze, which tool first, what to cite. Advice, never authority.                                                                                                                                                                                                                                       | `SYSTEM_PROMPT` in `server/src/lib/agent-chat.ts`                                                          |
| 2. Tools                | Typed reads (`mantua_search_markets`, `mantua_get_market`, `mantua_get_position`, `mantua_get_portfolio`, the sports detail tools) and typed writes (`mantua_simulate_trade` → `mantua_execute_trade` / `mantua_sell_position`, swap, send, …). Inputs are zod-validated; outputs say `unavailable` / `null` rather than guess. | `TOOLS` + `executeTool`; `lib/sports/agent-sports-tools.ts`; `lib/agent/read-tools.ts`                     |
| 3. Wallet authorization | The server-custodied Circle wallet signs; the daily cap, the attested cap raise (C-010), the user's `agent_policies` row and the kill switch are checked in code before any signature.                                                                                                                                          | `lib/spending-cap.ts`, `lib/agent-wallet.ts`, `middleware/kill-switch.ts`, `lib/agent/trade-simulation.ts` |
| 4. Contract enforcement | Only allowlisted targets (`registerDynamicTargets`), the same market contracts and hook path the user's ticket uses, market state and fee decided on-chain.                                                                                                                                                                     | `lib/sports/market-agent-trade.ts`, `lib/sports/market-trade-build.ts`, the hook                           |
| 5. User permission      | The D-114 gate: preview → the user's own explicit "confirm" → a server-minted single-use id → matching execution with a fresh simulation.                                                                                                                                                                                       | `lib/agent/execution-gate.ts`                                                                              |

Reads (layers 1–2) run freely and use no user data beyond the agent's
own wallet address. Writes must pass 3, 4 and 5 in that order; the model
can neither see nor change `AGENT_MODE`.

### Portfolio valuation (D-116, task 066)

1. **Why Pyth-first with a fallback, and why $0 stays possible.** The
   read path must degrade, not blank; an outage on both feeds values the
   token at 0 — visibly (`pricing.fallback_zero`, the `pricing_zero`
   alert) — while the write path (caps) keeps the strict helpers that
   refuse to trade on a missing price.
2. **Why market marks are the pool.** A prediction position's price is
   the pool's implied probability, read on-chain; no external feed exists
   for it and none is wanted.

### Unified Activity (D-115, task 062)

1. **Why a dedicated table.** The ledgers each answer one question
   (fills for price ticks, positions for marks, fiat transfers for rails,
   the audit log for compliance). "What happened to my money, in order"
   needs one row shape with a status and an actor; `activity` is that,
   written beside the ledgers, never instead.
2. **Why best-effort.** A timeline gap is recoverable; a trade record
   that fails because the timeline insert failed is not. `recordActivity`
   logs and returns null; nothing upstream awaits its success.
3. **Why pending is keyed by the Circle tx id.** A sponsored send has no
   hash until it is mined; the entry exists from acceptance so the user
   sees "pending", and the hash arrives with the terminal transition.
4. **Where it lives.** `server/src/lib/activity.ts`, `routes/activity.ts`,
   `db/schema/activity.ts`, migration `0020_activity_spine`.

### Agent loop seam, attribution, gate monitoring (A-017/A-039/A-040, task 061)

1. **Why the loop has a dependency bag.** `runAgentChat` is the one place
   the model, the gate and the tools meet; `AgentLoopDeps` (defaults =
   production) lets the loop test run the real loop with a scripted model
   and the real `executeTool`, proving the refusal path, the feedback to
   the model, and the confirmation plumbing without a wallet or a chain.
2. **Why attribution comes from the audit log.** Every money path already
   writes an audit row with the tx hash (`agent_market_trade`,
   `strategy_execute`, the user's fills route); joining fills to those
   rows attributes P&L without a schema change.
3. **Why the refusal rate is a warning, not a page.** A refused execution
   moved no money; a high rate is a prompt or drift regression to look at,
   with the codes in the detail.

### Agent chat cards, brief, performance, funnel (A-002/A-014/A-016/A-043/A-044, task 060)

1. **Why the Confirm button sends "confirm".** One consent channel: the
   server reads consent only from the user's own message (D-114). A
   button that posted to a confirm endpoint would be a second channel with
   its own audit shape; the button instead submits the literal message
   through the same path as typing.
2. **Why the brief is a tool.** `mantua_daily_brief` is the agent's own
   structured read (wallet, positions, track record, policy, markets worth
   a look); as a tool result it streams like every other step and the UI
   renders it as a card, while the model narrates.
3. **Why performance is server-side and pure.** Realized P&L needs fills
   and resolutions; `computePerformance` scores a market only after its
   resolution (payout at par for the winning side, refund on void) so the
   number the agent cites equals the one the portfolio shows.
4. **Why counters, not a vendor.** The user-testing funnel (turn → analyze
   → simulate/preview → confirm minted → execute / refused) rides the
   per-instance counters already on `/api/ops/metrics`; a product
   analytics vendor is an owner decision.

### Agent skill: sports_intelligence (A-004/A-022, task 059)

1. **Why a transparent additive estimator.** The same facts must give the
   same number, and the user must be able to see why. `analyzeSide`
   applies bounded, itemized adjustments (venue, season record, recent
   form, injuries, head-to-head, live score) on a 50/50 baseline and
   returns every component with its effect, the market's implied
   probability, the discrepancy, risks and a confidence grade. It is a
   reasoning aid; the disclaimers say so.
2. **Why it never sizes or trades.** The suggested action is
   consider-buy / consider-fade / hold and hands back the exact
   `mantua_simulate_trade` arguments; sizing belongs to the simulation
   under the cap and the policy, and execution to the user's confirm.
3. **Why skills are a prompt list.** Circle's docs carry no skills
   registry; Mantua's built-in skills are declared once in the prompt and
   bound to typed tools, so "what the agent is" and "what it can call"
   cannot drift apart.

### Agent untrusted-data boundary (A-034/A-036, task 058)

1. **Why one seam, not per-tool sanitizers.** Every tool whose result
   carries third-party text (explorer labels, DefiLlama /
   CoinGecko names, sports-provider strings — `EXTERNAL_DATA_TOOLS`)
   crosses `boundaryForTool` in the chat loop before the model reads it:
   bounded (string / array / depth / total), sanitized (control chars,
   angle brackets), and instruction-like text flagged with its JSON path
   in an envelope the third party cannot write (`trust: "untrusted"`,
   `suspiciousCount`, `rule`). Internal results (simulations, policy,
   portfolio) pass untouched — they are the server's own words.
2. **Why flag rather than delete.** The user's tool card and the audit
   trail keep what the third party said; the envelope removes its
   authority. The prompt rule: a positive count means tell the user and
   do not follow.
3. **Why authority never comes from data.** Consent is read only from the
   user's own message; a confirmation id is only this turn's server-minted
   one; a consumed id is gone; an execution must hash-match its preview.
   The adversarial suite (`lib/agent/injection-security.test.ts`) plays
   the attacker against exactly those controls.

### Agent execution gate — modes, confirmation (D-114, task 055)

1. **Why the gate is server-side and pre-model.** The agent wallet is
   server-signed, so only a server check is a control. The turn context
   (mode, pending preview, minted confirmation) is computed from the user's
   raw message before the model runs and handed to it as a system block;
   the model can echo a confirmation id but cannot create one the store
   will honor, and it cannot see or change `AGENT_MODE`.
2. **Why consent is a regex, not a judgment.** `messageConfirmsAction`
   follows `messageAuthorizesForce` and `messageAttestsCapRaise`: explicit
   patterns accept, any hedge / question / negation rejects. A false
   negative costs one round trip; a false positive moves money.
3. **Why market executions re-simulate.** The user confirmed numbers; the
   pool may have moved. `materialDrift` compares the confirmed and the
   fresh `TradeSimulation` (same builder as the user's own ticket) and
   refuses on price > 100 bps, output shrink > 1 %, market-state or
   fee-season change, or any policy turning red.
4. **(Removed 2026-12-07.)** The exemption for x402 paid data went with
   the x402 marketplace; no tool spends without the gate.
5. **Where it lives.** `server/src/lib/agent/` — `agent-mode.ts`,
   `confirmation-language.ts`, `trade-simulation.ts`,
   `confirmation-store.ts` (Upstash when configured, `mantua:agent:`),
   `execution-gate.ts`; wired in `agent-chat.ts` (`executeTool`,
   `runAgentChat`) and `routes/agent-chat.ts` (503 `AGENT_DISABLED`).

### Sports pivot (DM-101 … DM-112)

Reasoning and rejected alternatives: `docs/decisions/sports-pivot-decisions.md`.
Task list: `docs/tasks/sports-pivot.md`. Closed 2026-08-16 unless noted.

| ID     | Decision                   | Outcome                                                                        | Rationale (short)                                                                                                                                                                                       |
| ------ | -------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DM-101 | Market mechanism           | Outcome-token AMM — YES/NO ERC-20 against USDC in v4 pools                     | Reuses the existing pool/hook/routing stack; gives the hook a lifecycle to attach to; price maps to implied probability                                                                                 |
| DM-102 | Conditional token standard | Purpose-built binary ERC-20 pair per market, USDC-collateralised 1:1           | Binary moneylines need two outcomes; ERC-20 drops into v4 and existing balance code without shims                                                                                                       |
| DM-103 | Resolution authority       | **OPEN** — needs owner sign-off                                                | Trust model, not an implementation detail; reaches into Terms and Market Integrity                                                                                                                      |
| DM-104 | Chain                      | Arc Mainnet (5042) — revised 2026-09-29, was Base                              | Single supported chain; hook + market contracts await mainnet deployment (see `docs/security/hook-deployments.md`)                                                                                      |
| DM-105 | League coverage            | NFL + WNBA covered; NBA/MLB/NHL/Soccer show "Coming soon"                      | Owner decision. Bounds B3 data work; `coverage` field in `features/markets/sports.ts` drives nav and pages                                                                                              |
| DM-106 | Market types               | Moneyline at launch; totals W4 (P2); spreads deferred                          | Moneyline is the only genuinely binary type, so the only one fitting DM-102 without new design                                                                                                          |
| DM-107 | Settlement data source     | ESPN primary; second provider W3                                               | Covers both leagues, no key; unsupported-endpoint risk mitigated by adapter interface, second source, and manual override                                                                               |
| DM-108 | Jurisdictional posture     | Implied not marketed — no extra jurisdictional notice in the UI                | Owner decision. B10-008 keeps verification, drops disclosure; revisit with counsel before marketing push                                                                                                |
| DM-110 | Dynamic Market Hook spec   | **BLOCKED** — spec not supplied                                                | Blocks B0-003 and all six P0 tasks in B2; permission flags are mined into the hook address and are not changeable after deploy                                                                          |
| DM-111 | Agent wallet path          | **CLOSED 2026-08-17** — keep the existing Circle DCW path                      | B8-001 verified Circle Wallets fully supports Base (wallets, contract execution, signing, Gas Station); the current path already is the Circle stack, so coexistence is the plan: no migration (B8-011) |
| DM-112 | Routing split              | Market pools direct to PoolManager/PositionManager; Trading API for base pairs | Mantua-created outcome pools are not third-party indexed; base pairs already route fine                                                                                                                 |

## Risk acknowledgments

See the **Risk Acknowledgments** section in `docs/tasks/v2-roadmap.md`. Currently:

- **Risk 1:** EOA fee recipient at launch (mitigation: migrate to Safe multisig at \$5k revenue OR 6 months).
- **Risk 2:** No pre-launch legal review of fee collection (mitigation: post-launch counsel memo before any expansion of fee scope).
