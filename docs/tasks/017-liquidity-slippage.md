# Task 017 — Liquidity and slippage assessment (P1, Stage 2)

Owner brief, 2026-11-21. Branch `017-liquidity-slippage`, built on Task 016
(`016-transaction-costs`, PR #260), which the owner chose to build first.

## Description

A view of each market's liquidity itself:

- how deep each contract is (the profile);
- how much can be traded before the edge is gone (capacity);
- how liquidity changes as kickoff approaches and around news;
- whether displayed depth is reliable;
- whether Task 016's slippage estimates hold up on stored books;
- one liquidity label per contract.

Every price, EV, interval and cost comes from Tasks 012, 014, 015 and 016.
This task computes no fee and no impact of its own; a test enforces it.

## Success criteria

- `liquidity_profile` returns depth, capacity (central and conservative),
  label, timing notes and reliability for every evaluable contract.
- Capacity is correct on hand-computed books and uses Task 016 for every
  cost.
- The liquidity-over-time and news analyses run on stored data.
- Fragile depth is measured and discounted, and the discount is tested.
- The slippage validation report runs, and any fix needed is logged for
  Task 016.
- Every EV result shows its liquidity label and conservative capacity, and
  the weekly slate view runs.

## Failure conditions

- Computing fees or impact here instead of using Task 016.
- Reporting only central capacity, or capacity for stale or not-tradeable
  books.
- Treating displayed depth as fully reliable without the fragility
  measure.
- Placing any order: the cross-venue split is a simulation only.
- Fitting any adjustment on test or vault data.

## Edge cases

- One very large level holding most of the depth: it cannot be `deep`.
- Books that empty right before kickoff: the final hour is then not the
  best window.
- Markets paused during games: a market that is not open has no EV (Task
  014's gate), so no capacity.
- Equivalent contracts with different minimum orders: a split leg under a
  venue's minimum is not used.
- Very low-volume games: reliability with fewer than 30 events is
  unmeasured, and depth then counts at half.
- Sudden depth after news: the before-and-after comparison shows it.
- Prices near 1¢ or 99¢: profiled like any other.
- A game with contracts on one venue: the combined view and the split say
  there is nothing to add.

## Checklist

- [x] Profile: depth bands on each side, spread, concentration, recent
      volume and trades, cross-venue combination.
- [x] Labels with each not-tradeable reason; no EV for those contracts.
- [x] Capacity: EV (central and conservative), impact, the curve, usable
      depth.
- [x] Cross-venue split simulation.
- [x] Resilience, quote stability, fragile-depth discount.
- [x] Liquidity over time and around news and large trades; timing note.
- [x] Slippage validation through Task 016, with fixes logged for it.
- [x] `liquidity_profile`, the liquidity slate, and capacity on every EV
      result.
- [x] A test that this module never computes fees or impact.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Results (2026-11-22)

- **Built and tested** on hand-computed books and synthetic histories,
  and end to end on stored data in the scratch database.
- **Not measured yet:** reliability, liquidity over time, the news windows
  and the slippage validation all need stored books and trades, which only
  production has, and only since 2026-11-21. Run the read-only
  `liquidity-report` workflow there.
- **No fix is logged for Task 016 yet**, because nothing has been measured.
- **Stated limits:**
  - books store price levels, not single orders, so concentration is the
    share at the largest level, and quote stability is measured at the
    best ask only;
  - only Polymarket is approved (D-164), so the cross-venue view and the
    split have one venue in production. Both are tested on two;
  - the final injury report time is taken as the last Friday 21:00 UTC
    before kickoff, which is approximate for Thursday games;
  - capacity is computed for the consensus too. Its EV label stays "no
    approved signal" and is shown beside every capacity.

## Correction (2026-11-22): reliability measured at the end of the window

The first production run reported a fragile share of 0.58, a refill share
of 0.36 and a median refill time of 0 seconds. A three-minute recording of
the public feed showed two distortions in the first version:

- **Quote churn counted as fragile depth.** Makers cancel and replace
  quotes within milliseconds (median 381 ms on the recording). Of the
  depth flagged as withdrawn, about a third was back within the 30-second
  window.
- **More "depth taken" events than trades** (7 events from 5 trades): any
  size drop within 2 seconds of a trade counted, whatever its size or
  side.

Both measures now judge the state at the end of the window; resilience is
one event per buy at or above the best ask, capped at the trade's size;
and recovery time is reported only for trades that dented the level. On
the same recording the fragile share falls from 0.25 to 0.19 and the 5
trades give 2 events.

## Correction (2026-11-22): reliability by liquidity level

The brief asks for resilience and quote stability by venue and liquidity
level; the first version pooled the venue. Corrected pooled numbers on
production were a fragile share of 0.39 and a refill share of 0.09, but
they mix tight near-kickoff books with markets more than three days out
(spreads of 9–11¢, no depth near the mid). Each event is now assigned to
the level of the book it happened on, and a book's label and capacity
discount use its own level. A level with fewer than 30 events is
unmeasured there.

## Correction (2026-11-22): refill read at the new best price

By level, production showed tight books with a fragile share of 0.22 but a
refill share of 0.09, and none of the 39 buys that dented the best level
saw it return. The measure looked only at the old price or better. After a
sizeable buy the price usually moves and depth re-forms at the new best
price, so a price move was being counted as missing depth.

The refill share is now the best ask's size five minutes after a buy over
its size before, at whatever price the best ask then is. The lasting price
move and the same-price refill are reported beside it. The label's test
(refill share of at least 0.5) uses the new definition.
