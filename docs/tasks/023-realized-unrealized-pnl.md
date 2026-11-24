# Task 023 — Realized and unrealized P&L (P1, Stage 2)

Owner brief, 2026-11-22. Branch `023-realized-unrealized-pnl`.

## Description

Task 022 built the append-only event ledger, positions with cost basis,
mid and exit marks, and reconciliation. This task calculates profit and
loss from that ledger: realized on closed and settled positions,
unrealized on open ones, broken down into trading result, fees and
execution cost, with the currency effect apart, and tied back to account
balances so the numbers can be trusted.

Money is exact. Every amount is a whole number of millionths, so no
binary floating point touches it.

No venue account is integrated (D-167), so P&L runs on paper accounts
and recorded fixtures. Nothing here places an order or moves money.

## Success criteria

- Realized, unrealized and pending P&L are correct for every event type,
  proven by hand-computed tests.
- The breakdown into trading result, fees, execution cost and currency
  effect adds up exactly.
- P&L works by period and group, with an equity curve and both return
  measures.
- The tie-out passes for every account and period, and failures are
  shown and alerted.
- Actual against predicted execution costs flow into Task 016's
  real-fill comparison.
- Paper and live are never mixed, and every output states its methods.

## Failure conditions

- Showing P&L as final when the tie-out fails.
- Mixing paper and live, or realized and unrealized, in one number
  without labels.
- Using binary floating point for money.
- Counting a pending settlement as realized.
- Treating currency effects as trading P&L.
- Changing the lot method without labeling past results.

## Edge cases

- **Partial fills and partial closes.** Each buy is a lot; a close takes
  cost and fees in proportion, with leftover millionths placed so
  nothing is lost.
- **Both sides of a game.** Each contract is its own position; the game
  grouping shows them together.
- **A void after a partial close.** The sale is realized as a sale and
  the rest as a void, reported apart.
- **Fees reported after the fill.** The estimate is reversed and the
  actual fee appended (Task 022); the reversed pair counts for nothing.
- **Settlement corrections.** The venue's correction is a reversing
  event and a new settlement; P&L follows the corrected ledger.
- **Transfers between venues** are flows, like deposits and withdrawals.
  They are not P&L.
- **A position opened outside Mantua.** It has no linked call, so no
  execution-cost breakdown; its whole result is trading result.
- **Prices at 1¢ or 99¢.** Tested; the parts still add exactly.
- **A period with no activity.** Zero P&L, and it ties out.

## What is not built

- **Spread, impact and delay as separate execution costs.** A call
  records its decision-time mid, not the best price beside it. Execution
  cost is one figure: what the fill cost above that mid.
- **Sell-side execution cost.** Only the opening trade is linked to a
  call, so a sale's result is all trading result.
- **Fees linked to a fill by id.** A fee row carries its contract and
  side only. A buy fee joins the most recent buy lot of that contract.
- **An NFL week number in labels.** A week is labeled by its Tuesday
  start date.
- **Flows at the rate of their own day.** In the dollar view, a period's
  flows and P&L are converted at the period-end rate.
- **Factor and decision attribution** belongs to the later performance
  attribution task.
- **Recording in production** is off until the owner sets the repo
  variable `PNL_RECORDING` to `1`.

## Checklist

- [x] Exact decimal money with documented rounding.
- [x] Lot accounting: FIFO by default, average cost as a versioned
      setting; results recorded with their method.
- [x] Realized P&L on sales, settlements and voids, each with its lots,
      method and ledger event ids.
- [x] Unrealized P&L on exit marks and on mid marks; stale marks flagged.
- [x] Pending settlement shown apart at the expected payout.
- [x] Breakdown that adds exactly; currency effect apart.
- [x] Execution costs fed to Task 016's fill comparison.
- [x] Daily, NFL-week and season P&L; nine groupings; equity curve;
      simple and time-weighted returns.
- [x] Tie-out on every result, with a failing case tested; alert.
- [x] `get_pnl`, `get_position_pnl`, CSV exports labeled as records.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Correction (2026-11-23): the lots are the only cost-basis definition

Stage 2 gate finding F3-2 (Task 029). Task 022's position view kept its
own float average cost alongside these lots, so a position could show two
realized P&L figures. Task 022's `realized`, `costBasis` and
`averageCost` now come from `pnl/cost-basis.ts`. That file reads this
task's lots through `positionPnl` under the lot method in force. Balances,
`PortfolioState`, exposure, the assistant and `/ops/flow` therefore show
the figures `get_pnl` reports.

The tie-out is unchanged and still holds. Equity already carried unmarked
and pending holdings at the lots' cost basis. Task 022's cost basis is
now the same number, so an unmarked holding gives the same capital in
`PortfolioState` as equity here. `lotMethodAt` moved to
`ledger/settings.ts` so the ledger reads can use it.
`pnl/inputs-read.ts` re-exports it.
