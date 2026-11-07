# Task 109 — Paper trading: research → paper trade → real trade → track (roadmap P1, Phase 20)

Owner, 2026-11-07: "I would add Paper Trading as a core feature of Mantua.AI,
not simply as a trading simulator. … Add paper trading to the roadmap now,
design it around the existing Mantua research and execution experience, and
implement."

## Task description

A persistent, user-facing paper portfolio: virtual USDC snapshotted once
from the user's wallet, simulated YES positions priced from the same market
the real ticket trades, settled from the final score, with simulated P&L
reported apart from realised onchain P&L. Users research a market, paper
trade it, evaluate, and decide whether to commit USDC; agents research and
paper trade under the user's explicit paper limits with a recorded thesis.
A paper fill never becomes a real trade on its own. NFL only, moneyline
YES/NO sides only, no automatic real execution. Decision record: D-145.

### What already existed and what this adds

Existing: the forecast ledger (Task 077/081) records probabilities; the
agent ledger (Task 070) derives a public record from chain-verified fills
and lists simulations in their own block; `trade-sim.ts` (Task 083/094)
replays the ledger's forecasts historically on the pool's own curve; the
agent's `mantua_simulate_trade` (A-025) is a pre-execution check. None of
them is a portfolio a user holds, trades against and watches settle. This
task adds that, in its own tables, with the existing pieces as its pricing
and settlement inputs.

### Server

- `db/schema/paper.ts`, migration `0037_paper_trading.sql`:
  `paper_portfolios` (one active per user — partial unique index; a reset
  closes the row and opens a new one), `paper_positions` (one per
  portfolio × game × side, average-cost basis, status open | closed |
  settled | voided), `paper_fills` (every simulated fill with `fill_source`
  pool | reference, fee, impact, depth, actor user | agent, the agent's
  probability and thesis).
- `lib/paper/paper-core.ts` (pure, tested): the snapshot rule
  (`startingCapital`: wallet USDC, floor $100), the tradability window
  (before and during the game; closed on final/void/12 h backstop —
  the hook's own rule), `referenceFill` (hook ceiling fee 70 bps × (1 − p)
  on the gross input, no price impact) and `poolFill` (the real quoter's
  output), position arithmetic (`applyBuy`, `applySell`, `settlePosition`:
  win 1, loss 0, void 0.50), `outcomeFromScore` (tie → void),
  `valuePosition`, `paperAnalytics` (equity, realised/unrealised, return,
  win rate, drawdown on the realised curve, Brier of the agent's recorded
  probabilities), `checkAgentPaperTrade` (code enforces the paper policy).
- `lib/paper/paper-quote.ts` (pure over readers, tested): pool quote via
  `quoteMarketTrade` when a market exists, else the reference line; typed
  builder errors map to closed/halted; everything else falls back with a
  note. `fillSource` is on every quote and fill.
- `lib/paper/paper-store.ts`: create/reset in a transaction, `placePaperTrade`
  with the portfolio row locked (virtual cash and held contracts checked),
  `settleDuePaperPositions` from the canonical final, `readPaperPortfolio`
  (settle-on-read, marks from the pool's latest price or the line),
  `agentPaperSpentToday`.
- `routes/paper.ts` (tested with injected deps): `GET /api/paper/portfolio`,
  `POST /api/paper/portfolio` (create or deliberate reset, audited
  `paper_portfolio_reset`), `POST /api/paper/quote` (writes nothing),
  `POST /api/paper/trade` (quotes fresh, opens the portfolio on the first
  trade, audited `paper_trade`). Typed refusals: `PAPER_CLOSED`,
  `PAPER_NOT_TRADABLE`, `INSUFFICIENT_PAPER_CASH`, `NO_PAPER_POSITION`.
- `cron-live-sync.ts`: `settleDuePaperPositions` runs each tick (no
  signer needed — virtual cash only); `paperSettlement` in the response.
- `agent/policy.ts`: `paper { enabled, maxStakePerTradeUsd, dailyBudgetUsd }`
  (defaults on / $25 / $100), written only through `PATCH /api/agent/policy`.
- `agent-chat.ts`: `mantua_paper_trade` (thesis required, probabilityBps
  recorded; not a money tool, no confirmation; refused in code by the paper
  policy; audited `agent_paper_trade`) and `mantua_get_paper_portfolio`;
  prompt rules: research first, call it paper every time, never combine
  paper and real numbers, a paper trade never becomes real on its own.

### Client

- Trade ticket: `TicketModeToggle` (Real trade | Paper trade; real is the
  default so the three-tap budget is untouched). `PaperTicket` +
  `use-paper-ticket.ts` + `paper-ticket-core.ts` (pure, tested): same
  sides and amount row, review lines naming the price source, "Place paper
  buy/sell", a "Paper trade recorded" card with "View paper portfolio" and
  "Trade for real" — which re-mounts the real ticket with the side and
  amount for a FRESH quote and the user's own Confirm.
- Profile: `PaperPortfolioSection` (+ `paper-portfolio-core.ts`, tested;
  `use-paper-portfolio.ts`) under the real positions and settled history,
  titled "Paper portfolio · simulated": tiles, open positions with
  "Close (paper)", settled ones with their result, the disclaimer, a
  two-step Reset.
- Agent chat: `paperTradeCard` / `paperPortfolioCard` (tested) rendered
  for the two tools, every card labelled simulated.

## Success criteria

- [x] A paper buy spends no USDC: no wallet call beyond reading the balance
      for the snapshot, no calldata, no cap ledger, no `market_fills` row,
      no activity trade kind, no agent-ledger or forecast-ledger row.
- [x] Starting capital is a snapshot (wallet USDC, floor $100) and is not
      re-synced when the wallet changes; a reset is a deliberate, audited
      action that keeps the old row as history.
- [x] Fills are priced from the pool's own quoter and fee when a market
      exists and from the reference line with the ceiling fee otherwise;
      the source is stored on the fill and shown on the ticket and cards.
- [x] Paper and real portfolios, positions and histories are separate
      tables, separate routes, separate sections, separate cards.
- [x] The agent paper trades only under the user's paper policy (on/off,
      per-trade, daily), with a thesis, and the refusal is code's.
- [x] Real trading keeps the existing authorisation: the paper ticket has
      no path to calldata; "Trade for real" produces a fresh real quote
      and the existing Confirm (and the agent's `mantua_simulate_trade` →
      confirm → `mantua_execute_trade` protocol).
- [x] Settlement scores paper positions against the game's final (tie,
      postponed, cancelled → void at 0.50), on the live-sync tick and on
      read.
- [x] Server: tsc, eslint --max-warnings 0, prettier; paper-core,
      paper-quote, paper route, policy, strategy-execute tests pass.
      Client: tsc, eslint, prettier; paper-ticket-core,
      paper-portfolio-core, agent-cards tests pass.

## Failure conditions

- A paper fill written to any real-money table or ledger.
- A paper fill converted to a real trade without a fresh quote and the
  user's Confirm.
- Simulated P&L shown in the same number as realised onchain P&L.
- The agent paper trading past the user's limits, or without a thesis.
- A paper trade accepted on a final game or 12 h after kickoff.

## Edge cases

- No Mantua market exists (production today: `factory.marketCount()` = 0):
  every fill is a reference fill and says so; the moment a pool exists the
  same ticket uses the real quoter.
- A wallet with less than $100 USDC (or no wallet address): the floor,
  labelled "started at the $100 minimum".
- A user buys the same side again after it settled: the row reopens with a
  fresh basis; the old result stays in `realized_pnl_usdc`.
- A sell larger than the held paper contracts: refused (`NO_PAPER_POSITION`
  / short), never a negative position.
- A settlement arriving while a user is selling: both paths lock the rows;
  the settlement path re-reads the status and skips a row no longer open.

## Out of scope

- Paper trades on combos; activity-feed rows for paper fills; paper
  results on the public agent page (that page is chain-verified by rule,
  Task 070); writing paper fills into the forecast ledger (its sources and
  actions are fixed by the calibration report; the paper record scores its
  own Brier from the agent's recorded probability).
- A leaderboard or any cross-user comparison.
- Milestone 4's scheduled, unprompted agent paper trading (the agent paper
  trades when asked in chat, within the policy); an autonomous paper loop
  is a follow-up once the recorded theses have a sample.
