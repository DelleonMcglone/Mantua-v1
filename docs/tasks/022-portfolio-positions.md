# Task 022 — Portfolio balances and position tracking (P1, Stage 2)

Owner brief, 2026-11-22. Branch `022-portfolio-positions`.

## Description

Task 018 defined `PortfolioState` and gave it a temporary paper-capital
implementation. This task builds the real portfolio record: one ledger of
every money and position event, balances and positions derived from it,
current values from live markets, and reconciliation against what each
venue reports. Paper and live accounts are both supported and kept
strictly separate.

Read-only for venues. This task reads account data. It places, changes
or cancels no order and moves no money.

**No venue account is integrated.** The brief requires the owner's
approval of each venue's account API first. Polymarket's is documented in
`docs/venues/polymarket-account-api.md`, with a recommendation to hold.
The owner decided on 2026-11-22 to hold it (D-167).
Everything else is built and tested on paper accounts and recorded,
anonymized fixtures.

## Success criteria

- The append-only ledger records every event type, with idempotent
  ingestion and reversing corrections.
- Balances and positions derive correctly from the ledger and can be
  reconstructed at any past time.
- Open positions show mid and exit value, with stale values clearly
  marked.
- Reconciliation finds mismatches, explains likely causes and alerts the
  owner. The daily report runs.
- `PortfolioState` is implemented from the ledger, and Tasks 018–021 work
  unchanged.
- Paper and live are never mixed, credentials never leak, and live
  account reads are audited.
- No order placement, cancellation or money movement anywhere.

## Failure conditions

- Account integration before the owner approves each venue's API.
- Using or accepting keys with trading or withdrawal permissions where
  scopes can be checked.
- Asking for, storing or using private keys or seed phrases.
- Editing or deleting ledger events, or fixing reconciliation by changing
  derived numbers.
- Mixing paper and live in any total.
- Presenting stale marks as current.

## Edge cases

- **Partial fills.** Each fill is its own event; quantity and cost add
  up, and the average cost is over all of them.
- **Fees reported later.** A fill with no fee row gets a fee estimated
  from Task 016's schedule, marked estimated. When the venue's fee
  arrives the estimate is reversed and the actual fee appended.
- **Voids.** A refund with a quantity closes the position as voided. A
  fee refund is a refund without a quantity.
- **Settlement delays.** A position whose market has closed and not paid
  is "pending settlement"; its cost is shown apart from open positions.
- **Venue outage during reconciliation.** The run is stored as "venue
  unavailable", compares nothing and raises a notice, not an issue.
- **Positions opened outside Mantua.** They appear as a reconciliation
  issue and are added as buy events with source "venue", at the venue's
  average price.
- **Currency and stablecoins.** A stablecoin is its own balance. It has a
  dollar value only with a recorded rate or the owner's setting.
- **A postponed game.** The position stays open on its contract; its
  game comes from Task 013's mapping, whatever the kickoff.
- **History older than the venue returns.** Not derivable from the venue.
  The opening balance is a manual adjustment with a note, and the
  positions are added from the venue's position report.

## What is not built

- **Any live venue reader.** `readerFor` returns none. Deliverable 1 is
  the documentation and recommendation; integration waits for approval.
- **The paper engine.** A later task writes its fills into this ledger as
  paper events. Until then a paper account has only what is added by hand.
- **Linking a fill to its call and thesis automatically.** The event
  carries the links and positions show them; the paper engine or a live
  reader has to supply them when it writes the fill.
- **A fee-refund rule per venue.** A fee refund is recorded when the
  venue reports one; nothing predicts it.
- **Reconciliation in production** is off until the owner sets the repo
  variable `PORTFOLIO_RECONCILIATION` to `1`, and compares nothing until
  a reader is approved.

## Checklist

- [x] Venue account API documented with a recommendation (stop for
      approval).
- [x] Append-only ledger: eight event types, validation, reversing
      corrections, idempotent ingestion (migration 0048).
- [x] Balances and positions derived at any time; average cost includes
      fees.
- [x] Paper and live separate in every balance, position, total and
      report.
- [x] Mid and exit marks; stale marks never shown as current; payout
      after settlement.
- [x] Reconciliation: issues with both values, likely cause and events;
      tolerances as versioned settings; alert; daily report.
- [x] `PortfolioState` from the ledger; sizing gives the same answer on
      it as on the paper state.
- [x] Security: sealed identifiers, read-only key check, private keys
      and seed phrases refused, audit log of live reads, output scan.
- [x] `.env.example` with variable names only.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Correction (2026-11-23): cost basis and realized P&L come from Task 023's lots

Stage 2 gate finding F3-2 (Task 029). `positions.ts` computed each
position's `realized`, `costBasis` and `averageCost` by its own float
average cost. Task 023's `pnl/lots.ts` computes the same figures in exact
money under the owner's `lotMethod` setting, which is FIFO by default.
After a partial sale of lots bought at different prices, the two gave
different numbers. Both were on Stage 2 surfaces: the positions endpoint,
the assistant's `portfolio` tool, `/ops/flow`'s position line, balances,
`PortfolioState` and exposure showed Task 022's figure, while
`/api/ops/portfolio/pnl` showed Task 023's.

Task 023's lots are now the only definition:

- `positions.ts` does no cost arithmetic. It derives quantity, status and
  `openedAt`, and takes cost basis, average cost and realized P&L from
  `pnl/cost-basis.ts`. That file reads the lots through `positionPnl`,
  the code the P&L itself uses.
- Each position names its `lotMethod`. `getPositions`, `getBalances` and
  the reconciliation run use the method in force now, which is what
  `get_pnl` uses. `positionsAt` uses FIFO, the settings default, when a
  caller does not pass a method.
- The fields keep their names and their number type. Each is the nearest
  number to the exact millionths figure, so it equals Task 023's output
  for the same position exactly. `PortfolioState`'s shape is unchanged.
- Under FIFO, the figures for an open position after a partial sale
  differ from before. Once a position is fully closed, both methods give
  the same realized P&L. An oversold contract, or a fee with nothing to
  join, is flagged `inconsistent`, as Task 023 flags it.

`server/src/lib/ledger/cost-basis.test.ts` checks one position's figures
on every surface. It also checks the tie-out and that `positions.ts`
reads no money.
