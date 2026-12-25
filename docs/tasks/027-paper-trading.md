# Task 027 — Paper trading with simulated position tracking (P1, Stage 2)

Owner brief, 2026-11-23. Branch `027-paper-trading`.

## Description

A paper trading engine for testing a thesis without real capital. Paper
accounts are Task 022 paper accounts with a starting capital the owner
chooses. Orders go through the same pre-trade checks live execution will
use, are filled conservatively against stored order books (Task 012),
and every fill, fee and settlement is written to the Task 022 ledger as
a paper event, so Tasks 023–026 work for paper accounts unchanged. Live
paper fills against books as they are stored; historical replay runs the
same engine against recorded books, without look-ahead, in its own
accounts. The optimism check measures how realistic the fills are, and
the paper-vs-live comparison is ready for when live fills exist.

No real trading: there is no code path to any venue's trading endpoints,
proven by a test. Orders are the owner's; no agent places one.

Separate from the earlier pool-based paper portfolio of Task 109
(`server/src/lib/paper/`, migration 0037's `paper_*` tables). This
engine's tables are `paper_sim_*` (migration 0052).

## Success criteria

- Paper accounts and the full order lifecycle work, with the same
  pre-trade checks live will use.
- Fills are simulated conservatively for market, crossing limit and
  resting limit orders, with own impact, fees and stale-data handling,
  proven by hand-computed tests.
- Paper events flow into the Task 022 ledger, and Tasks 023–026 work for
  paper accounts unchanged.
- Live paper and historical replay both work, replay without look-ahead.
- The optimism check runs, and the paper-vs-live comparison is ready.
- No code path to real trading exists, proven by a test.

## Failure conditions

- Filling resting orders when the price only touched the limit.
- Several paper orders filling at the same price without own impact.
- Filling against stale data.
- Skipping the risk policy or spec checks for paper orders.
- Mixing paper and live, or live paper and replay.
- Any path to real order placement.
- Making simulation settings more generous without the owner's approval.

## Decisions taken in the build

- **Cancellations are in the order log, not the ledger.** The ledger
  holds money and position events; a cancellation moves neither. Every
  order state change, cancellations included, is stored with its time
  and reason in `paper_sim_order_events`, linked to the order the
  ledger's fill events name. Adding a non-cash event type to the ledger
  would have changed what Tasks 023–026 read.
- **Risk checks are per account type.** `risk_status` and
  `check_exposure` add up all live paper accounts, as Task 026 does for
  live, so one strategy's drawdown stop applies to every live paper
  account. That errs towards rejecting.
- **Replays keep nothing.** A replay runs in a transaction that is always
  rolled back, behind temporary tables, so it can never mix with live
  paper. Its results are the report.
- **Paper money is USD.** Paper accounts are in dollars, so no exchange
  rate is needed.

## Edge cases

- **An order larger than the book:** fills what is there; the rest is
  cancelled (market, IOC) or rests (GTC, GTD).
- **A market pausing with orders resting:** they stay, unfilled, until it
  reopens. A close expires them.
- **An order placed just before trading closes:** if the market closes
  before the order reaches the book (placement + latency), it expires
  unfilled.
- **A contract that settles or voids with open orders:** the orders are
  cancelled; held positions get what the venue paid (a void refund
  would be the fill cost or the mid, per the spec). Polymarket settles a
  tie or cancellation by paying each side, so it arrives as a settlement.
- **Prices at 1¢ or 99¢:** accepted on the tick; the fee follows
  p × (1 − p).
- **Several paper accounts on one contract:** own impact applies across
  all accounts of the same mode.
- **Gaps in recorded data:** a stale or missing book makes an order wait
  up to 60 s, then cancels it; a gap between engine runs is filled from
  what was stored.

## Correction (2026-11-23): the replay reads each order's spec at its own time

The Stage 2 gate (Task 029, production audit run 45302908877) found the
week-12 replay planned no orders. The planner read each contract's tick
size from the spec in force at the **start** of the 7-day window. None of
the 854 contracts with enough recorded books had a spec at that moment:
796 got one later in the week, and 58 never did. Every tick lookup was
empty, so every order was skipped without being counted.

- Each order now reads the spec (its tick size) as of the order's own
  decision time, with Task 013's as-of reader, as placement already did.
  A contract whose spec arrives mid-week is replayed from then on.
- An order that cannot be planned is counted under its reason:
  `no_spec`, `tick_unknown`, `no_book`, `one_sided_book`,
  `limit_below_tick`, or `no_contracts`. The report shows requested,
  planned and skipped by reason, and they add up.
- The replay is still one rolled-back transaction: it writes nothing
  durable and places no order.

The gate re-runs the production replay after this merges.

## Correction (2026-12-24): buy orders waiting to fill use up the limits

Until this correction the exposure limits counted held positions only. Two
resting 140 dollar buys on one contract could each pass a 200 dollar limit
and both fill, and orders sent at the same moment did not see each other.

- **What counts.** A buy order that can still fill counts as the position it
  can become: the contracts left, at the most they can cost (its reserve at
  placement, taker fee included). It counts in every limit, as opened now,
  in every paper account. `portfolioStateAt` adds it, so the size and
  scenario tools, typed sizes, previews and placement all count it the same
  way. The venue's own position limit counts it too.
- **A new order's own cost includes its fee** in the placement check, as in
  sizing, the preview and the ledger. Before, placement left it out, so an
  order that costs exactly a limit before its fee is now refused.
- **One at a time.** Checking and recording an order, and saving an engine
  run, each hold the mode's turn (`paper-trading/turn.ts`). An order that
  waited is checked against everything recorded before it. After ten
  seconds of waiting it fails, nothing is written, and the preview can be
  confirmed again.
- **Release.** Capacity is freed only when the order log says the order was
  filled, cancelled, expired or rejected. A cancel request frees nothing:
  the order can fill until the engine applies it. An engine run is saved
  whole or not at all, so an order is never marked filled without its
  holding, and of two overlapping runs only one is saved.
- **Day and week limits** count money on the day it was bought. Before,
  adding to an older position counted on the day that position was opened.
- **A buy spends at most its reserve.** If the price or the fee schedule
  moves before it fills, it fills what the reserve covers. The rest of a
  market or IOC order is cancelled (FOK: all of it is).
  The rest of a resting order stays open but cannot spend more, until it is
  cancelled or the market closes.
- **Fails closed.** When a working order has no readable reserve, no mapped
  game and team, or fills the ledger does not hold, no paper buy is
  accepted in any account and no size is given. The reason names the order.
  To clear it, cancel it (`npm run paper:admin -w @mantua/server --
action=cancel order=<id>`); the engine's next run ends it.
  An order that has already ended with both a missing fill and no readable
  reserve or mapped game cannot be cancelled: it blocks until its contract
  settles. The audit below lists it.
- **A fill the ledger never got.** Runs were not saved whole before, so an
  order may say it filled more than the ledger holds. Once it has ended,
  the missing part counts against the limits, at its share of the reserve,
  until the contract settles. The ledger is not changed.
- **Past orders** are listed by the read-only `paper-exposure-audit`
  workflow, each checked as of its own placement, with fills missing from
  the ledger and placements that never finished. No record is changed.

Not changed: slate and contract assessments (trade calls, the slate and
contract assistant tools) size against an empty paper portfolio, as before;
an order made from them still passes the checks above. The exposure and
risk reports still show held positions only, dated by when each position was
first opened, so their day and week use can read lower than the checks'.

## Correction (2026-12-24): a reset does not add capital

Until this correction the cash of an account archived by a reset still
counted as capital. One reset of a 10,000 account gave 20,000 of capital, so
a buy of 380 dollars passed a per-position limit that should be 200.

- **What an archived account gives.** Nothing: neither its cash nor what its
  positions are worth is capital, and none of it is available. It takes no
  orders, so none of it can be traded with again. When a position in it
  pays out, capital does not change.
- **What still counts.** Its positions, and any order the engine has not yet
  cancelled, count in every limit until they end.
- **When.** An account is archived from the moment its replacement opens
  (`ledger/archived.ts`). A time before that reads as it was.
- **Everywhere the same.** Sizing, previews, placement, exposure, risk
  status, the portfolio totals and reports, and attribution use this
  capital. An account's own cash, equity and P&L stay in its own rows, marked
  archived.
- **Losses are kept.** The loss limits and the drawdown still count what an
  archived account lost, measured on that account's own money. After an
  account loses everything the drawdown stays at 100%.
- **The size of an account never makes a recovery** (owner's decision,
  2026-12-24). A drawdown restriction is lifted only by winning back what
  was lost: not by a reset to any size, a deposit, a withdrawal or another
  account. Winning back a loss takes the dollars lost, or the percentage lost
  of the money the gain is made on, whichever is more. So 50,000 that lost
  15,000, was reset to
  1,000, won 380 there and was reset to 50,000 has a drawdown of 29.2%, not
  3.4%. On a larger account a gain counts as its share of that account, as
  after any deposit. With no change of size nothing differs from before.
- **A 30% drawdown can be final.** From there new paper buys are refused. Once
  no position is held and no buy is still working, no trading can win the loss
  back. No rule in the policy ends that today.
- **Nor does it make a loss.** A position held through a reset moves the
  drawdown as it would have with no reset, whatever the new size, and price
  swings that cancel out leave nothing behind.
- **A gain goes to its own account's losses first, the latest one first.** So
  shrinking another account between a fall and the rise after it lifts nothing.
- **With no more profit than before, the drawdown is never smaller than it was
  then.** Opposite bets in an archived account and a new one do not end it. The
  price of this rule: when both are down and the first recovers, the drawdown
  can read higher than the second one's loss alone until that is won back too.
- **A loss after a real recovery is measured on the money it is made on.**
  Dollars won back on a small account end a drawdown. Losing as many afterwards
  on a much larger one is a small percentage, and so a small drawdown.
- **A market that closes, or has no buyers left, is no recovery.** Until it is
  paid, a position keeps its last value in the drawdown, or what it was since offered
  at or is expected to pay when that is less. Contracts bought after the
  last buyer left count for no more than they cost. Before, it went back to its cost, so
  a drawdown could end, and its restrictions with it, while the loss was still
  to be booked.
- **Losing everything is 100% for good:** all the money in use, or a loss
  booked in an archived account that takes all of its own money with no other
  strategy beside it. The account can be a small one a reset opened. No rule in
  the policy ends it.
- **Money that comes or goes changes no earlier result.** Each day is cut at
  every deposit, withdrawal and reset. Before, money added later on the day of
  a loss made that loss a smaller share: opening a 90,000 account beside one
  that had just lost 3,000 of 10,000 turned a drawdown of 30% into 3% and its
  restrictions off.
- Accounts opened side by side, without a reset, still add up.
- Nothing recorded was changed. Orders accepted before this correction stay,
  and the read-only `paper-exposure-audit` now checks them against the
  corrected capital.

## Correction (2026-12-24): a reset waits its turn and is saved whole

A reset read the account's working orders without taking the order book's
turn. An order being placed at that moment could be accepted on the account
just archived, with no cancel request, and stay there until it filled or was
cancelled by hand. A reset that failed part-way could also leave cancel
requests, or an account without its deposit.

- **The turn.** A reset now takes the same turn as placing an order and
  saving an engine run (`turn.ts`). It requests the cancel of every order
  accepted before it, and an order that waited for it is refused because the
  account is archived.
- **Saved whole.** The cancel requests, the new account and its deposit are
  one transaction: all are saved, or none.
- **Its time** is the later of the time given and the latest order or engine
  run recorded, so it is never dated before an order it cancels.

## What is not built

- **Live execution and its fills:** the paper-vs-live comparison reports
  "no live fills yet" until Stage 3 records them.
- **Sells in the replay set:** replay orders are buys (a sell needs a
  holding).
- **Venue voids with refunds:** handled by the settlement code, but
  Polymarket has no such path, so the stored settlement is always a
  payout.

## Owner's switches

- Repo variable `PAPER_TRADING` = `1`: the engine fills orders every 15
  minutes and the `paper-admin` workflow works. Needs the secret
  `PORTFOLIO_DATA_KEY`. Off, nothing is filled or written.
- The starting capital, strategy labels and every paper order.
- Any more generous simulation settings version.

## Checklist

- [x] Paper accounts with the owner's starting capital, side by side,
      reset with the old one archived and its history kept.
- [x] Orders, the lifecycle and the pre-trade checks, including risk
      policy and exposure rejections.
- [x] Fill simulation: latency, book walking, crossing limits, resting
      rules (trade through, at-limit share, price past, never on a touch),
      own impact, fees, stale data.
- [x] Versioned simulation settings; generous changes refused without the
      owner.
- [x] Ledger events, settlement, predicted vs simulated costs; Tasks
      023–026 read paper accounts unchanged.
- [x] Live paper and historical replay without look-ahead, kept apart.
- [x] Optimism check and the paper-vs-live comparison.
- [x] A test proving no path to real trading.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.
