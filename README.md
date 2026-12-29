# Mantua.AI

**Mantua.AI is an agent-native intelligence and execution platform for sports prediction
markets.** Users can research, analyze, paper trade, and execute trades themselves or delegate
decisions to autonomous AI agents that evaluate games, identify opportunities, execute trades,
and manage positions within user-defined limits. By integrating market data, research,
analytics, and execution into a unified experience, Mantua enables users to move seamlessly
from insight to action. Built on Arc with USDC-native settlement, Mantua transforms natural
language intent into actionable trading strategies and onchain execution.

## The MVP

One loop, end to end, with markets on one league and one chain:

> **Research a market → paper trade it → trade it for real → track the results**, yourself or
> through your agent, in plain language.

What the MVP is:

- **NFL moneyline markets on Arc Mainnet.** One market per scheduled game, a YES/NO pair
  collateralised 1:1 in USDC, traded in a Uniswap v4 pool carrying the **Dynamic Market Hook**
  (pricing, dynamic fee, risk caps and circuit breakers inside the pool). Open before and
  during the game; frozen when the game goes final; settled from the final score; redeemable
  1:1.
- **Schedules and standings for sixteen competitions.** The NBA, WNBA, MLB, NHL, college
  football and basketball, MLS, five European leagues, Liga MX and the Champions and Europa
  Leagues show their real schedule, live status, results and tables. They are facts only:
  nothing on those pages has odds or can be traded.
- **Research and analysis** on every NFL game: the live market price against the sportsbook
  line, a win probability, market depth and history, injuries, form and head-to-head. The
  probability shown is the sportsbook market consensus (D-178); Mantua's own models keep
  being scored against it in the background.
- **Paper trading**: a simulated portfolio funded with a one-time snapshot of your wallet's
  USDC, priced from the same market as a real trade (or, where Mantua has no market, from
  Polymarket, Kalshi or the sportsbook line), settled from the final score. Nothing is
  spent, signed or moved; simulated and real results are never combined; a paper trade never
  becomes a real one on its own.
- **Real trading** from a three-tap ticket (price, amount, Confirm) with the hook's exact fee
  shown, gas sponsored by Circle, and a public forecast-and-performance record.
- **An autonomous agent** per user: a Circle Developer-Controlled Wallet that researches,
  simulates, paper trades, trades and hedges under the limits you set (daily cap, per-trade
  limit, paper limits, leagues), with every money-moving action previewed and executed only
  after your explicit confirmation.
- **Settlement and accountability**: resolution from live game data with provider
  disagreement flagged for review; an append-only forecast ledger scored publicly at
  `/api/calibration`; a chain-derived agent record at `/agents/<handle>` that cannot be edited.

## Features

**Research and analysis**

- **Ask Mantua**, a floating assistant on every page with two tabs, Research and Sports
  Agent. It opens from the launcher, from the home page's cards, or with an offer drawn
  from the page you are on ("Analyze this game", "What's on today?").
- A home page with the Mantua Intelligence cards, today's matches across every league, a Featured Matchup (the NFL
  on Sunday, Monday and Thursday when it plays, then the NBA) and the Mantua Intelligence
  cards for research and your agent.
- Discover and the NFL page with every game priced by the live market and labelled by source
  (market price vs. projection).
- Schedule pages for fifteen more competitions: games by day, week, matchday or round, live
  status, how a game ended, standings and division tables, the college national poll, a
  team's results and next games, broadcast networks, neutral sites, and a notice when a
  start time moved.
- Conversational research with cited data cards, charts drawn from the tool results and
  AI-streamed answers; market depth curves, price history, volume and liquidity per market.
- A sports-intelligence estimator (venue, record, form, injuries, head-to-head, live score)
  and a quarterback-aware model, both recorded and scored in the open. Users are shown the
  market consensus; the quarterback-aware model can be shown beside it as the "Mantua
  score" behind an owner switch (D-181).
- Public calibration: Brier and log loss against the sportsbook reference, calibration bins,
  closing-line value, a historical trade simulation on the pool's own curve, and a confidence
  read, all at `/api/calibration` and in a weekly scorecard.

**Paper trading**

- A Real trade / Paper trade toggle on every ticket; real is the default, paper is one tap.
- Virtual capital snapshotted once from your wallet's USDC ($100 floor), reset only
  deliberately, so performance is measured against a stable starting amount.
- Fills priced by the market's own quoter and fee where a pool exists; otherwise from
  Polymarket, then Kalshi, then the sportsbook reference line, with the market's ceiling fee
  and no price impact (D-182). The source is on every fill.
- Paper positions settle from the final score like the market (win $1, loss $0, void 50¢).
- A paper portfolio on your profile: equity, simulated realised and open P&L, return, win
  rate, drawdown, every position and fill, kept apart from real positions.
- "Trade for real" opens the real ticket with a fresh quote and the normal Confirm.

**Trading and execution**

- A three-tap trade ticket (price, amount, Confirm), two taps to close, with the hook's exact
  fee lines; an explicit Trade executed card; Add funds inline when the balance is short.
- State-aware market execution: dynamic fee bounded in every season, per-risk trade caps, an
  in-play data-outage halt on new buys, and a freeze on the final with a keeper-independent
  12-hour backstop.
- Automated hedging strategies described in plain language, armed through the game under their
  own USDC cap, audited at every transition.
- Prediction-market combos: a parlay-style ticket across games minted as one full-collateral
  conjunction market.
- Gas sponsored end to end by Circle (Paymaster for users, Gas Station for agents); nobody
  holds ETH.

**Autonomous agents**

- A tool-using Claude loop over a server-custodied Circle wallet, reading Mantua's canonical
  sports and market data, never the open web.
- Research → simulate → your "confirm" → execute, with a single-use confirmation id minted
  from your own message and a re-simulation immediately before execution.
- Paper trading on request with a recorded thesis and probability, bounded by your paper
  policy (on/off, per-trade, daily budget).
- Your limits, written only by you: daily spending cap, per-trade limit, allowed leagues,
  hedge and combo limits, paper limits. The agent reads them and cannot change them.
- Baskets (several approved buys in one preview), daily briefings, position sizing, exits
  armed on take-profit and stop levels.

**Track record and voice**

- A public agent page per handle derived from chain-verified fills: P&L, ROI, drawdown,
  exposure, every market including the losses, labelled by execution mode, beside a forecast
  record scored by the same functions as the calibration report.
- A read-only support agent for markets, deposits, withdrawals and positions, with a hand-off
  to a person.

**Platform**

- Portfolio and activity: user and agent portfolios, realised and unrealised P&L, settlement
  history, one activity timeline across every money path.
- Notifications: an in-app inbox with a header bell, toasts, a daily portfolio summary, agent
  authorization requests and market probability alerts, with opt-in email for the summary
  and failed actions.
- Mobile-first and installable: bottom-sheet ticket, live-glance cards, Web Push, PWA.
- A private beta front door: a visitor without the access code sees the landing page; with
  it, or once signed in, `/` is the home page.
- Anonymous usage counts for the assistant and the home cards (no user, wallet, address or
  text), stored only when the owner's `USAGE_EVENTS` switch is on.
- Institutional custody: a segregated Circle wallet set per institution with dual-control
  withdrawals, roles and period statements.
- Safety rails everywhere: hard daily caps, slippage bounds, a global kill switch, an audit log
  of every write, and append-only ledgers for forecasts and fills.

> **Status: live at [mantua.ai](https://mantua.ai) on Arc Mainnet (5042).** The app (markets,
> agent, portfolio, analytics) runs against Arc Mainnet. **Mantua's own contracts are deployed
> there**: the market stack (PoolManager, MarketStateRegistry, MarketFactory, Resolver, periphery)
> on 2026-09-30, the Dynamic Market Hook redeployed for the amended fee model on 2026-10-10
> (task 076), and the agent-commerce escrow on 2026-10-01 — see [_Deployed contracts_](#deployed-contracts).
> What stays configuration-gated: on-chain market creation, the registry keeper and settlement
> run only where the operator's signing key (`MARKET_SIGNER_PRIVATE_KEY`) is set; agent wallets
> and gas sponsorship need the Circle credentials; the escrow is read from
> `AGENTIC_COMMERCE_ADDRESS`. Without them the app degrades gracefully (markets are planned, not
> minted; settlement reports a dry run). The site is in private beta: a visitor who has not
> entered the access code sees the landing page, and everyone else lands on the home page.
> [`docs/tasks/v2-roadmap.md`](docs/tasks/v2-roadmap.md) tracks the build plan and
> [`docs/security/hook-deployments.md`](docs/security/hook-deployments.md) attests the hook
> deployment.

## Network

Mantua runs on a single chain: **Arc Mainnet** — Circle's L1, where USDC is also the gas token.

| Network         | Chain id | RPC                          | Explorer                |
| --------------- | -------- | ---------------------------- | ----------------------- |
| **Arc Mainnet** | `5042`   | `https://rpc.mainnet.arc.io` | https://explorer.arc.io |

RPC overrides: `VITE_ARC_RPC_URL` (client), `ARC_RPC_URL` (server); fallback
`https://rpc.mainnet.arc.io`. Every transaction is gas-sponsored: Circle Gas Station
covers the agent wallet and Circle Paymaster covers user transactions, so no wallet ever needs
ETH. Contract addresses live in
[`server/src/lib/v4-contracts.ts`](server/src/lib/v4-contracts.ts) and
[`server/src/lib/markets-contracts.ts`](server/src/lib/markets-contracts.ts); the hook
deployment status is attested in
[`docs/security/hook-deployments.md`](docs/security/hook-deployments.md).

## The problem and who it's for

Prediction markets are static. Odds and depth sit passively while the world moves, so quotes
go stale the moment news breaks and bettors trade against yesterday's price. Mantua makes the
market itself programmable: fees adapt to the state of the game, trading halts under
conditions the market defines in advance, and settlement is enforced on-chain rather than by
a house. **Bettors and the agents acting for them** drive all of it from natural-language
instructions.

## Why it's better

Prediction markets today are passive. Mantua makes them **state-aware, fee-adaptive,
oracle-enforced, and agent-managed** by embedding these behaviors directly into market
execution through the Dynamic Market Hook. By letting AI agents price, take, and manage
positions in response to real-time game conditions, Mantua turns a sports market from a
static book into an automated, verifiable settlement system.

## How a market works

One scheduled game produces one market. Each market mints a **YES/NO ERC-20 pair** fully
collateralised 1:1 by USDC, and the YES token trades against USDC in a Uniswap v4 pool carrying
the Dynamic Market Hook. A YES pays 1 USDC if the outcome happens and 0 if it does not, so its
price **is** the market's implied probability: a YES at 0.62 is a 62% chance.

```
create → seed → trade → freeze → resolve → redeem
                                     └────→ void (postponed / cancelled)
```

- **split**: 1 USDC in, 1 YES + 1 NO out. **merge** reverses it. Both are fee-free, and
  together they are the arbitrage floor that keeps the price inside [0, 1].
- **trade in play**: buy and sell run before **and** during the game.
- **freeze** when the game goes final, plus a permissionless backstop 12 hours after kickoff so
  no market outlives its event even if the service is down. Both are enforced by the hook, so
  they hold even if the interface is bypassed.
- **resolve** from live game data, with provider disagreement flagged for review and a manual
  override so a bad feed cannot auto-settle a market.
- **redeem** the winning token 1:1 for USDC. A voided game returns collateral instead.

Collateral held is always at least the outstanding redeemable supply. That invariant is fuzzed
over half a million calls in `contracts/test/markets/MarketInvariant.t.sol`.

Full specification: [`docs/specs/market-lifecycle.md`](docs/specs/market-lifecycle.md).

## Coverage

**The NFL is the only league with markets.** Analysis, forecasts, paper trading, the agent and
settlement all cover the NFL alone, and the server's covered-league lists gate ingestion, the
slate, the live stream and the agent.

Fifteen more competitions are **schedule only**: NBA, WNBA, MLB, NHL, college football, men's
and women's college basketball, MLS, the Premier League, La Liga, the Bundesliga, Serie A,
Ligue 1, Liga MX, the Champions League and the Europa League. Their pages show schedules,
live status, results and standings, and the home chat answers schedule and standings
questions about them from stored facts. They have no odds and nothing on them can be traded.
The one list is
[`server/src/lib/schedule/registry.ts`](server/src/lib/schedule/registry.ts); listing a league
there never gives it a market, which is a separate, owner-approved change. How it works:
[`docs/multisport-schedule.md`](docs/multisport-schedule.md).

## The autonomous loop

Autonomous agents turn intent into action: **they research the game, then deploy capital
with what they found.**

1. **Researches from Mantua's own data and the public Polymarket and Kalshi prices**: game
   state, injuries, form, market depth, price movement, settlement history.
2. **Executes through the Dynamic Market Hook and a Circle Developer-Controlled Wallet**: takes
   a position and sizes it under its cap.
3. **Manages the position**: hedging strategies fire on price and game-state ticks under a
   policy cap, and auto-disarm when a market freezes.

**Programmable Sports Agents**

---

## App capabilities

- **Ask Mantua.** A floating launcher on every page opens one assistant panel with two tabs:
  **Research** (the analyst) and **Sports Agent** (your Circle Agent). A first-visit note
  introduces it once. The panel offers what the page has to hand: the game you are looking
  at, the Featured Matchup, or a schedule league's day. Escape minimizes it.
- **Home.** The **Mantua Intelligence** cards on top, then Today's League Matches across
  every league and the Featured Matchup. Of the cards, one opens research, the other shows your agent's status and
  balance and opens the agent or its settings.
- **Schedules and standings.** A page per competition with its own navigation (day, week,
  matchday or round), a team filter, a facts card per game (records, table place, results
  this season), standings with division and conference tables, the college poll, and a
  team's results and next games from its row.
- **Sports markets.** A **Discover** page (filter by league, team, game, status,
  start time, liquidity, popularity, or just type "What can I trade right now?") and
  full-screen per-league pages: date-grouped games with contract prices fed by the **live
  market price**, each labelled with its source (market price vs. projection), and a **trade
  ticket**: price tap, amount tap, Confirm. Three taps to a position, two to close. The
  ticket shows the hook's exact fee (Position / Fee / Fee rate / Total, 0% in the regular
  season), ends in an explicit **Trade executed** card, offers **Add funds** inline (a USDC
  transfer on the Arc network) when the balance is short, and never mentions gas, a network, or an address. Browsing
  and matchup details are open to everyone; a signed-out visitor can also ask the
  analyst **three questions** (counted by the server), after which chat requires login, as
  every transaction does.
- **Automated hedging strategies.** Describe one in plain language ("take profit at 80% on the
  Chiefs"), confirm the structured preview, and it arms: evaluated on price and game-state
  ticks, sized under its own USDC cap, armed straight through the game and auto-disarmed when
  the market closes. Kill switches at every level; every transition audited.
- **Prediction market combos.** Build a parlay-style ticket across two or more games (up to a
  configured leg cap) and buy it as one position: a combo is a full-collateral conjunction
  market minted through the same factory as a single game, priced at the product of its legs'
  fair probabilities, settled YES only if every leg wins (any loss means NO; a void leg drops
  out). One transaction, one confirmation, one position, not a bundle of separate bets.
- **Mobile, installable.** Below `lg` the trade ticket is a bottom sheet reachable from a price
  tap, a Discover tap, or a push notification; a live-glance card tracks each in-progress game
  (score, both prices, held-side P&L, Sell / Lock in); Web Push covers trades, positions, games,
  agent actions and settlement; and the app installs from the browser as a PWA with its own
  manifest, icons and offline-capable shell.
- **State-aware market execution.** The Dynamic Market Hook embeds pricing, fee logic, risk
  caps, and circuit breakers directly into the market pool: a bounded dynamic fee on every trade
  in every season, per-risk trade caps, and a freeze that fires on the
  event's final state with a keeper-independent backstop (see
  [The Dynamic Market Hook](#the-dynamic-market-hook)).
- **Analyze and research.** Conversational research: deterministic cited data cards for known
  topics, charts from the tool results, and AI-streamed answers for free-form questions.
- **Notifications.** A header bell with an unread count, an inbox, toasts, switches per kind,
  a daily summary, and opt-in email.
- **Portfolio and activity.** User and agent portfolios: open positions, realised and
  unrealised P&L, settlement history, and one unified activity timeline across every money
  path.

## Agent capabilities (your Circle Agent)

A research analyst and market operator running a tool-using Claude loop over a
server-custodied Circle wallet on Arc Mainnet, gas-sponsored by Circle Gas Station and bounded
by a daily USD spending cap. Reads run as the conversation goes; anything that moves money is
previewed in the chat and executed only after you reply "confirm". The server mints a
single-use confirmation id from your own message and re-simulates a market trade right before
it runs (`AGENT_MODE`).

- **Wallet**: auto-provisioned; view/manage, set the daily cap, and fund it by transferring
  USDC from your own wallet.
- **Positions**: take and close YES/NO positions and combos on covered games, every one
  cap-checked, simulated immediately before execution, and recorded to the activity spine.
- **Move funds**: send USDC from the agent wallet.
- **Research workflow.** Slate intelligence, a single-game brief, "research further" (every
  free read: injuries, stats, form, head-to-head, standings, pool history, Polymarket,
  Kalshi), season analysis, the forecast record, and a comparison of the same team's price
  across Mantua, Polymarket and Kalshi.
- **Daily brief.** "Give me my daily briefing" reads the agent wallet, open positions with
  mark value and P&L, the track record, your policy and the markets worth a look, figures
  first.
- **Paper trading and exits.** Paper trades with a recorded thesis and probability, position
  sizing, baskets, and exits armed on take-profit and stop levels.
- **Analyst advisor.** If the agent can't afford a position (balance or cap), it reads _your_
  wallet and, if you hold enough, delivers its analysis with a concrete "execute this
  yourself" recommendation.
- **Public track record and voice.** Claim a handle and the agent gets a public performance
  page derived from its chain-verified trades (realised/unrealised P&L, ROI, drawdown,
  exposure, risk, every market including the losses, labelled by execution mode) that nobody
  can edit.
- **Support desk.** A read-only support agent, signed in or not: how markets work, your own
  deposits, withdrawals, positions and transactions, deterministic troubleshooting, and a
  ticket to a person when it cannot resolve the problem.

## Institutional custody

An institution is a segregated Circle wallet set, not a new money path. Members sign in with
Privy like anyone else; every member's agent wallet is created inside the institution's own
Circle wallet set (`provisionInstitutionWalletSet`, distinct from the retail wallet set), so
Circle's per-set Gas Station policy, screening, and reported balances scope to the institution
alone. Enforced at the three places money already passes:

- **Spend**: `checkSpendingCap` adds institution-wide per-trade and daily caps (summed across
  every member wallet) on top of the per-wallet cap, gated to members whose role may trade.
- **Send**: the agent's send path admits an institutional wallet only as the execution of an
  approved custody withdrawal, to its verified destination, for exactly that amount.
- **Wallet creation**: an institution without a provisioned wallet set refuses to create
  member wallets rather than silently falling back to the retail set.

**Dual control:** a destination is verified by someone other than whoever added it; a
withdrawal is approved by someone other than whoever requested it (auto-approved only below a
configurable threshold). Roles: owner, admin, trader, approver, viewer. Period statements and
Circle-vs-chain reconciliation are available as JSON or CSV. The institution's custody-grade
_principal_ stays with its own qualified custodian (Anchorage, BitGo, Coinbase Prime,
Fireblocks, Copper, and others): recorded, never integrated. Full spec:
[`docs/tasks/074-institutional-custody.md`](docs/tasks/074-institutional-custody.md).

---

## Built with

### Uniswap v4

- **The Dynamic Market Hook**: Mantua's one hook, deployed at a mined CREATE2 address, carried
  by every market's YES/USDC pool. Live on Arc Mainnet at `0x5E9a…28c0` since 2026-10-10 (task
  076; markets created before that keep their pool key on the 2026-09-30 hook `0xb23d…28c0`);
  the address is pinned per chain in `v4-contracts.ts`. Source:
  [`contracts/src/hooks/dynamic-market/`](contracts/src/hooks/dynamic-market).
- **v4 periphery**: Arc has no canonical Uniswap v4 stack; the market periphery is Mantua's own (PoolManager, PositionManager,
  StateView, V4Quoter) plus the market pool's own periphery (its swap and liquidity routers,
  lens, and quoter), recorded per chain in `markets-contracts.ts`.
- Prices read through **StateView**; quotes through **V4Quoter**; all addresses live in
  [`server/src/lib/v4-contracts.ts`](server/src/lib/v4-contracts.ts) and
  [`server/src/lib/markets-contracts.ts`](server/src/lib/markets-contracts.ts).

### Circle

- **Developer-Controlled Wallets** (`@circle-fin/developer-controlled-wallets`): server-managed
  agent wallets (smart-contract accounts) that sign and execute on Arc Mainnet; the user's
  signing key is never touched by the agent path.
- **Gas Station**: every agent transaction is sponsored by Circle Gas Station. Arc's gas token
  is USDC, so no wallet on the platform ever holds ETH.
- **USDC**: Circle's stablecoin, native on Arc Mainnet (it is the chain's gas token), the
  collateral behind every market and the unit every balance and payout is quoted in.

### Arc

- **Arc Mainnet** (chain id `5042`): Circle's USDC-native L1. RPC `https://rpc.mainnet.arc.io`
  (set `ARC_RPC_URL` to a dedicated provider in production); explorer
  [explorer.arc.io](https://explorer.arc.io), with Sourcify verification.

### Application

- **Client**: Vite + React + TypeScript SPA; Privy auth (embedded and external wallets), viem.
- **Server**: Express + TypeScript API; Anthropic **Claude** (`claude-opus-4-8` for the agent
  and research chats, `claude-opus-5-5` for the operator assistant and research agents),
  Drizzle ORM + Postgres (Neon). Deployed on **Vercel** (serverless, `main` only) with daily
  crons: schedule-sync (every league's schedule and standings), sports-sync (NFL ingest plus
  on-chain market/pool creation), resolution (settlement), strategies (hedging ticks) and
  combos. The five-minute live passes (`/api/cron/live-sync` for the NFL,
  `/api/cron/schedule-sync` in live mode for the other leagues) are called by an external
  scheduler with the cron secret.
- **Scheduled workflows**: GitHub Actions record forecasts at kickoff − 24 h and − 1 h,
  ingest multi-book odds hourly, and run the weekly model reports, the daily summary and the
  portfolio, risk and paper-trading jobs. Several are off until the owner turns their
  switch on.

---

## The Dynamic Market Hook

Mantua ships **one** Uniswap v4 hook. Every market's YES/USDC pool is created with it, so the
market's rules travel with the pool rather than living in the interface: fees, risk caps, and
the trading freeze all hold even if the app is bypassed. Its eight Solidity modules live in
this repo under
[`contracts/src/hooks/dynamic-market/`](contracts/src/hooks/dynamic-market), alongside the
market primitives in [`contracts/src/markets/`](contracts/src/markets) and the Foundry deploy
scripts in [`contracts/script/`](contracts/script). The stack is live on Arc Mainnet (see
_Deployed contracts_ below).

> The hook shipped against the authoritative spec in
> [`docs/specs/dynamic-market-hook.md`](docs/specs/dynamic-market-hook.md) and the Mantua fee
> model (user page [`docs/fee-model.md`](docs/fee-model.md)): **a dynamic 0.10% to 0.70% rate in
> every season, regular season and playoffs alike** (liquidity, volatility, trading activity,
> market uncertainty; the 0.70% ceiling is an immutable constant) applied as
> `Fee = C × rate × p × (1 − p)`, so 50/50 contracts pay the most and near-certain ones almost
> nothing. Plus per-risk trade caps, in-play trading that halts on the event's `FINAL` state
> with a keeper-independent 12-hour backstop that fires even with no keeper write, and
> fail-closed behaviour on stale keeper state. Security review:
> [`docs/security/dynamic-market-fee-review.md`](docs/security/dynamic-market-fee-review.md);
> the ship gate ([`docs/security/sign-off.md`](docs/security/sign-off.md)) awaits re-signing
> for the fee model.

Hook permission bits and PoolManager wiring are verified by `npm run verify:hooks`, attested in
[`docs/security/hook-deployments.md`](docs/security/hook-deployments.md).

---

## Deployed contracts

The single supported chain is **Arc Mainnet `5042`** (verifiable on
[explorer.arc.io](https://explorer.arc.io)). The canonical machine-readable source is
[`server/src/lib/v4-contracts.ts`](server/src/lib/v4-contracts.ts) and
[`server/src/lib/markets-contracts.ts`](server/src/lib/markets-contracts.ts); the deployment
records are in [`deploy/dynamic-market/README.md`](deploy/dynamic-market/README.md) and
[`deploy/agentic-commerce/README.md`](deploy/agentic-commerce/README.md).

Arc has no canonical Uniswap v4 stack, so the market stack is Mantua's own, deployed
2026-09-29/30:

| Contract            | Address                                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| PoolManager         | `0xee196B3F83Fe6f57E074C399DBdeFe07e1407636`                                                                            |
| PositionManager     | `0x17a69A23F3c0F7F0dCA6391f967C020BaC0906da`                                                                            |
| StateView           | `0x8F76Bba1695798E9ddDb0Da6c67c2900fe0f5deF`                                                                            |
| V4Quoter            | `0x1791972C76a8Bcb9da83E50B9435612590a0102f`                                                                            |
| MarketStateRegistry | `0xEA8c2f329E7eBD9a67FA7E502CEcc938bE3ec7a6`                                                                            |
| DynamicMarketHook   | `0x5E9a32fb180A2ACE6a17D85eB696a27Ce5C028c0` (task 076 hook, 2026-10-10; markets created earlier stay on `0xb23d…28c0`) |
| MarketFactory       | `0x52e8c370Ff772408b925f8524f49BFd1B96Beb93`                                                                            |
| Resolver            | `0x448E16702C19fF0b0AF7b51D675Cc40f1b2D5281`                                                                            |
| AgenticCommerce     | `0xC8972dd832f4465ad068c754062B01d2f7216b8D` (UUPS proxy, 2026-10-01)                                                   |
| USDC (collateral)   | `0x3600000000000000000000000000000000000000`                                                                            |

Each game's Market contract and YES/NO tokens are minted by the factory at ingest time, with
deterministic ids and one market per side per game. The Resolver is the fixed settlement
authority every market burns in as an immutable; the keys behind it rotate without redeploying
a single market.

---

## Architecture

```
client/      Vite + React + TypeScript SPA (port 5173): the landing page, the home page, the
             Ask Mantua assistant, schedule and standings pages, market pages, the combo
             builder, the profile and paper portfolio, notifications, docs, legal, the
             public agent page (/agents/<handle>), the support panel, and the operator
             pages (/ops/...)
server/      Express + TypeScript API (port 3001): market calldata builders, quotes, agent,
             portfolio, schedules and standings (lib/schedule), the forecast ledger and
             model lifecycle (lib/forecast, lib/lifecycle), odds history (lib/odds), paper
             trading (lib/paper), notifications, the derived performance ledger
             (lib/agent), the support agent (lib/support), custody (lib/custody), Drizzle
             schema
contracts/   Foundry contracts: market primitives (MarketFactory, Market, OutcomeToken,
             Resolver, pool bootstrap), the Dynamic Market Hook (8 modules), the Arc fork
             E2E, and the deploy scripts (contracts/script/)
deploy/      Deploy runbooks, the deploy wrapper, and per-chain deployment records for the
             market stack and the agent-commerce escrow
docs/        Architecture, specs, decision memos, task lists, benchmarks, runbooks, the
             risk policy, strategy, legal drafts
```

- **Wallets.** Users connect via Privy (embedded and external). Agents use **Circle
  Developer-Controlled Wallets** (server-managed smart-contract accounts on Arc); the user's
  signing key is never touched by the agent path.
- **Market pools.** Every market pool lives on Mantua's own v4 PoolManager on Arc, with the
  market periphery the factory bootstraps; the pool's hook is always the Dynamic Market Hook.

---

## Documentation

| Document                                                                                               | What it covers                                                                                 |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| [`docs/architecture.md`](docs/architecture.md)                                                         | Living architecture notes and the decision log                                                 |
| [`docs/tasks/v2-roadmap.md`](docs/tasks/v2-roadmap.md)                                                 | The build plan and what is done                                                                |
| [`docs/decisions/v2-open-decisions.md`](docs/decisions/v2-open-decisions.md)                           | Every design decision, its reasoning, and what it rules out                                    |
| [`docs/specs/market-lifecycle.md`](docs/specs/market-lifecycle.md)                                     | Market states, transitions, failure modes                                                      |
| [`docs/specs/market-id.md`](docs/specs/market-id.md)                                                   | Deterministic market ids                                                                       |
| [`docs/specs/dynamic-market-hook.md`](docs/specs/dynamic-market-hook.md)                               | The authoritative hook spec (§1 to §46) plus implementation record                             |
| [`docs/fee-model.md`](docs/fee-model.md)                                                               | The fee model in user terms                                                                    |
| [`docs/security/sign-off.md`](docs/security/sign-off.md)                                               | Ship-gate security sign-off: findings, rails, E2E proofs                                       |
| [`docs/security/hook-deployments.md`](docs/security/hook-deployments.md)                               | Hook deployment status and verification                                                        |
| [`deploy/dynamic-market/README.md`](deploy/dynamic-market/README.md)                                   | The Dynamic Market Hook deploy runbook and deployment record                                   |
| [`docs/ops/incident-runbook.md`](docs/ops/incident-runbook.md)                                         | Kill switches, mis-resolution, provider failover, comms                                        |
| [`docs/ops/monitoring.md`](docs/ops/monitoring.md)                                                     | Latency budgets, metrics reads, the alert/paging policy                                        |
| [`docs/tasks/live-sports-reliability.md`](docs/tasks/live-sports-reliability.md)                       | Real-time stream, status ladder, trade state, load/chaos                                       |
| [`docs/tasks/070-agent-extended.md`](docs/tasks/070-agent-extended.md)                                 | The performance ledger, AI support (social posting removed, D-151)                             |
| [`docs/tasks/071-mobile-experience.md`](docs/tasks/071-mobile-experience.md)                           | The phone: sheet ticket, live glance, push, PWA, budgets                                       |
| [`docs/tasks/072-prediction-market-combos.md`](docs/tasks/072-prediction-market-combos.md)             | Combos as conjunction markets                                                                  |
| [`docs/tasks/074-institutional-custody.md`](docs/tasks/074-institutional-custody.md)                   | Segregated wallet sets, dual control, statements, reconciliation                               |
| [`docs/tasks/075-home-page-restructure.md`](docs/tasks/075-home-page-restructure.md)                   | The earlier home page restructure (the landing page has since returned as the beta door)       |
| [`docs/multisport-schedule.md`](docs/multisport-schedule.md)                                           | Schedules and standings for the sixteen listed competitions: the registry, sync, season states |
| [`docs/shadow-promotion-criteria.md`](docs/shadow-promotion-criteria.md)                               | The predeclared criteria a model must meet before it can replace production                    |
| [`docs/runbook-shadow-mode.md`](docs/runbook-shadow-mode.md)                                           | Model lifecycle: shadow, promote, rollback, kill switch, restore                               |
| [`docs/strategy/data-sovereignty-gap-analysis.md`](docs/strategy/data-sovereignty-gap-analysis.md)     | What data Mantua holds and under what terms, the gaps, and the phased plan                     |
| [`docs/tasks/001-historical-odds-consensus-feed.md`](docs/tasks/001-historical-odds-consensus-feed.md) | The historical odds and sportsbook consensus feed: provider, schema, as_of rules, commands     |
| [`docs/tasks/002-market-consensus-benchmark.md`](docs/tasks/002-market-consensus-benchmark.md)         | The market-consensus benchmark harness: interface, comparison rules, significance, first run   |

An in-app documentation site covering the same ground for users is reachable from the home
page's footer.

---

## Local development

```bash
npm install
# server (port 3001) + client (port 5173)
npm run dev
```

Requires Postgres and a `.env` (see `server/.env.example`, `client/.env.example`). Verify with:

```bash
npm run typecheck            # all workspaces
npm run lint                 # eslint, zero warnings tolerated
npm test -w @mantua/server   # node:test via tsx; needs a .env for the chain/provider suites
npm test -w @mantua/client   # node:test via tsx over the pure *-core modules
npm run e2e                  # browser suite: the real client in Chromium, auth shimmed, API + chain scripted
npm run e2e:mobile -w @mantua/client   # mobile suite: 360×740 + 430×932, touch, mobile UA
```

**Market depth.** The market page's deeper layer (depth ladder, live game, research, fees and
execution, past markets) is served by `GET /api/markets/depth`, `/analysis`, and `/history`
and proven by `client/e2e/market.spec.ts`.

**Voice input.** A hold-to-speak microphone in the chat input produces text and hands it to
the same submit the Send button uses, so a spoken command takes the pipeline a typed one
takes. `ELEVENLABS_API_KEY` stays server-side: `POST /api/voice/token` spends it on a
single-use token the browser opens the transcription socket with. Set no key and the
microphone is simply not offered. Speech can ask for anything but can never confirm a trade:
the server refuses to mint a confirmation from a spoken turn, so Confirm stays a press
(`client/e2e/voice.spec.ts`).

**Public record, support.** `GET /api/agents/<handle>` serves the canonical
performance ledger, derived on read from chain-verified fills, market resolutions and the
audit trail and never stored, with realised and unrealised P&L, ROI, drawdown, exposure, a
risk block, every market including the losses, a breakdown by execution mode (simulated /
user-confirmed / autonomous), and a digest over all entries; the fills table refuses UPDATE
and DELETE at the database. The app answers `/agents/<handle>` as a public page. A user
claims the handle, name, bio and visibility at `PATCH /api/agent/profile`. The agent does not
post anywhere and cannot be connected to a social account (D-151).
`POST /api/support/chat` (SSE) and `POST /api/support/message` (JSON) run a read-only support
agent with a knowledge base, the caller's own account context, deterministic troubleshooting
flows and a human-escalation ticket.

**Browser suite.** `client/e2e/` needs no Privy app id, database, or chain: it starts Vite
with `VITE_E2E_AUTH=shim` and answers the API and the RPC from Playwright routes. Set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use a preinstalled Chromium.

**Mobile.** The desktop code runs at two breakpoints (`client/src/lib/mobile.ts`): below `lg`
the trade ticket becomes a bottom sheet, below `md` the header nav moves behind a hamburger.
Web Push (`server/src/lib/push/`) runs on `node:crypto` alone (RFC 8291/8292, no external
push library) across five topics (trades, positions, games, agent, settlement), dark unless
its three VAPID env vars are set. The install prompt, manifest and service worker live under
`client/src/features/pwa/`. `client/playwright.mobile.config.ts` runs `client/e2e/mobile/` at
360×740 and 430×932 against a production build so the mobile budgets in
`client/src/lib/mobile-budgets.ts` are enforced for real.

**Combos.** A combo is a full-collateral conjunction market minted through the existing
factory, priced at the product of its legs' fair probabilities, and settled YES only if every
leg wins. `POST /api/combos/prepare`, `/quote`, and `/calldata` create, price, and execute it
in a single transaction; `combo-rules.ts` and the user's `combo` policy block gate what can
be combined.

**Institutional custody.** An institution is a segregated Circle wallet set: members' agent
wallets are created inside it, institution-wide caps sit on top of the per-wallet cap,
withdrawals go only to verified custodian addresses under dual control, and period statements
plus Circle-vs-chain reconciliation are available as JSON or CSV. Operator surface:
`/api/ops/institutions` behind `requireOpsAuth` (`MANTUA_OPS_KEY`).

**Historical odds feed.** Multi-book NFL odds from The Odds API (D-152), converted to no-vig
probabilities and a per-game consensus at every snapshot, with `as_of` on every value so a
backtest can only read what existed at the time. Tables in migration 0039; code in
`server/src/lib/odds/`. Set `ODDS_API_KEY` (paid plan) and run, from the repo root:

```bash
npm run odds:backfill -w @mantua/server -- seasons=2020-2025 dry=1   # the plan and its credit cost
```

```bash
npm run odds:backfill -w @mantua/server -- seasons=2020-2025         # resumable; stops at ODDS_API_CREDIT_FLOOR
```

```bash
npm run odds:incremental -w @mantua/server                          # the current board, once; for the cron job
```

```bash
npm run odds:report -w @mantua/server -- seasons=2020-2025 join=2025 # coverage, flags, market baseline, sample join
```

```bash
npm run odds:baseline-nflverse -w @mantua/server -- seasons=2020-2025 # free cross-check from nflverse closing lines
```

**Market benchmark.** Every model is scored against the market consensus in one harness
(D-153): one forecaster interface, matched decision time (kickoff − 1 h by default),
intersection of games, ties excluded, seeded bootstrap interval before any verdict, declared
train/test seasons the harness enforces. Writes `docs/benchmarks/<runId>/` with `run.json`,
`report.md` and the reliability and sharpness charts:

```bash
npm run benchmark:market -w @mantua/server -- test=2025 train=2020-2024
```

```bash
npm run benchmark:market -w @mantua/server -- test=2025 train=2020-2024 decision=closing
```

The estimator's weights are chosen the same way (`estimator:grid`, walk-forward on the seasons
before each test season; `estimator:calibration` for the logit-stretch alternative) and only
change in production once the benchmark confirms them out of sample (D-154). `estimator:diagnose`
runs the root-cause ablations and `benchmark:favourites` the versioned before-and-after with a
train / calibration / test split and the promotion rule (Task 003, D-155).
`adjust:run` scores the core adjustments — Elo strength, home field and rest, QB availability,
other injuries — one at a time, walk-forward and against the market at kickoff − 24 h and
kickoff − 1 h, from free nflverse data (Task 004, D-156).
`models:run` benchmarks three independent models (margin rating, efficiency, team-stats logistic)
and five specialists (Elo, QB, injury, rest, home) for accuracy, information beyond the market and
diversity (Task 005, D-157).

**Home page and the beta door.** A visitor without beta access sees the landing page
(`client/src/features/landing/`); the access code is checked only on the server
(`POST /api/beta-access`). With access, or once signed in, `/` is the home page: today's
matches, the Featured Matchup and the Mantua Intelligence cards, with the Ask Mantua launcher
on every page (`client/src/features/ask/`). The Documentation link, social channels and legal
links live in the footer (`client/src/components/shell/Footer.tsx`).

**Schedules.** `GET /api/sports/leagues`, `/today`, `/featured`, `/standings`, `/team-games`
and `/game-facts` serve the schedule pages from stored rows. `npm run schedule:audit -w
@mantua/server` is a read-only check of what those pages serve.

**Usage counts.** `POST /api/usage` accepts a fixed list of anonymous event names and stores
them only when `USAGE_EVENTS=1`; `GET /api/ops/usage?days=N` (cron secret) returns the
summary.

### Contracts

```bash
cd contracts
forge test    # market primitives, the Dynamic Market Hook suite, invariants, the Arc fork E2E
```

> **Dependencies are not vendored.** `contracts/lib/` is gitignored, so a fresh checkout has no
> forge-std, solmate, OpenZeppelin, v4-core, or v4-periphery and the Solidity will not compile
> until they are installed into `contracts/lib/` (the exact commands are in
> [`contracts/README.md`](contracts/README.md)).

## Deploying the on-chain stack

The Dynamic Market Hook stack (a dedicated PoolManager, the MarketStateRegistry, and the hook
at its mined CREATE2 address) deploys to Arc Mainnet with
`deploy/dynamic-market/deploy.sh hook`, followed by `deploy.sh periphery` against the
PoolManager the first step printed. The wrapper checks the chain id, prints the deployer
address and balance, runs the salt-mine and hook suites, shows the fork dry run with the gas
estimate, and only broadcasts after an explicit `yes`. The deployer key lives in an encrypted
Foundry keystore (`cast wallet import mantua-deployer --interactive`), never in an environment
variable. Full procedure, prerequisites, and the post-deploy steps (register the market, then
initialise the pool with the dynamic-fee flag) are in
[`deploy/dynamic-market/README.md`](deploy/dynamic-market/README.md); every `forge script`
run uses `--via-ir --optimizer-runs 200`, the project defaults.
