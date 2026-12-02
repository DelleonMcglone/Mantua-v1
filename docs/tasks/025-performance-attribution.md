# Task 025 — Performance attribution and historical trade evaluation (P1, Stage 2)

Owner brief, 2026-11-23. Branch `025-performance-attribution`.

## Description

P&L alone cannot tell skill from luck. NFL samples are small, and a good
process can lose for a season while a bad one wins. This task breaks
realized P&L (Task 023) into the decisions that produced it, separates
expected edge from luck, gives every trade a report card with a process
grade apart from its outcome, and says how much of the result could be
luck.

Every number comes from an earlier task. The money is Task 023's, the
expectations are the Task 020 call's, the reviews are Task 021's, and the
universe of calls is Task 020's own track record. Nothing is
recalculated, and a finding changes nothing: it is a proposal for the
owner.

## Success criteria

- Attribution parts sum exactly to realized P&L for every trade and
  period.
- Decision-level attribution (signal, factor, selection, sizing, call
  type) and the benchmarks work.
- Every trade has a report card with a process grade separate from its
  outcome, and aggregates run for every grouping.
- Skill vs. luck is reported with CIs, CLV significance, EV calibration,
  and the sample size needed.
- Weekly and season reports run, with recommendations proposed for the
  owner's approval.
- Paper and live are never mixed, and no number from earlier tasks is
  recalculated.

## Failure conditions

- Attribution parts that don't sum to P&L, or a hidden residual.
- Calling results "skill" without CIs, or from an underpowered sample.
- Judging a trade only by its outcome.
- Recalculating EV, costs or P&L instead of reusing the earlier tasks.
- Changing anything automatically from the findings.
- Mixing paper and live.

## Edge cases

- **A trade opened outside Mantua** has no call, thesis or EV. Its
  trading result is "unattributed" and its fees are still fees; it is
  "ungraded".
- **A partly closed position.** A trade is one lot and the part of it one
  close event closed. A sale's proceeds and closing fees are shared
  across its lots by quantity with Task 023's exact split, so the trades
  add up to the event.
- **Voids and ties** are "settlement and voids", not luck.
- **Several venues for one opportunity.** Each venue's lot is its own
  trade; grouping by venue compares them.
- **A different size or side than recommended.** Sizing compares each
  trade with Task 018's recommendation; a trade against the call is
  graded on the call rules.
- **No closing price.** CLV is unavailable and says why.
- **Very few trades.** Every skill figure says how many more trades are
  needed, and the report is labeled interim.
- **Open positions at report time** are listed with their unrealized P&L
  and are not attributed.

## What is not built

- **Attribution by Task 009 factor.** The factor behind each edge is not
  stored with a trade, so every trade's factor is "unattributed".
- **Execution split into spread, impact and delay.** A call records its
  decision-time mid, so execution is one figure: actual against
  predicted.
- **Market move after entry for open positions.** `marketMove` takes the
  two mids; the report does not read a current mid for open positions
  yet.
- **Real trades.** Production has no portfolio account, and no signal is
  approved (D-163), so every call is Pass. Everything is tested on
  constructed trades; the production report is empty.

## Checklist

- [x] Trade-level attribution with an exact sum; totals sum too.
- [x] Luck, execution and fees against prediction, timing after a Wait,
      settlement and voids, unattributed.
- [x] CLV against the venue's close and the closing consensus; market move.
- [x] Selection, sizing and call type; three benchmarks, cumulative.
- [x] Report cards with process grades; eleven groupings.
- [x] Skill vs. luck: realized vs. expected with a luck interval, CLV
      significance, EV calibration, sample size.
- [x] Weekly and season report with findings proposed for approval.
- [x] No attribution when Task 023's tie-out fails.
- [x] `attribute` and `trade_report_card` with source ids.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Correction (2026-11-23): CLV against the closing consensus's payout probability

The Stage 2 gate (Task 029, finding F4-3) found that CLV "against the
closing consensus" subtracted the entry price from the raw closing
consensus P(home) for the team. It now subtracts it from the held
contract's payout probability at the closing consensus (Task 013, the
contract's spec at kickoff: its side and its tie, overtime and void
rules). With no spec, or a spec on the other side, there is no closing
consensus and no CLV against it; CLV against the venue's closing mid is
unchanged.
