# Task 016 — Transaction fee and execution cost analysis (P1, Stage 2)

Owner brief, 2026-11-21. Branch `016-transaction-costs`.

## Description

Every cost of entering a position (and, optionally, of closing it), per
venue, in a versioned form:

- trading fees from the venue's sourced, versioned fee schedule;
- spread and price impact from Task 012's book walk;
- delay cost from Task 015's measured price movement;
- other costs (settlement, network, deposit and withdrawal).

The costs plug into Task 014's `expected_value` as `costs`, which then
returns net EV with the costs inside Task 015's interval. The task also
gives the break-even edge (hurdle) and checks the estimates against
stored books.

## One decomposition

    total execution cost = (average fill − mid) + fees + delay + other
                         =  spread + impact      + fees + delay + other

Task 014's EV already pays the average fill price, which contains spread
and impact. Net EV subtracts only fees, delay and other.

## Approved venues

D-164 approves one venue: Polymarket international. Its schedule is
`docs/venues/fee-schedules/polymarket.json`, described in
`docs/venues/polymarket-fees.md`. Kalshi and Polymarket US are not
approved, so they have no schedule; the cross-venue comparison says when
only one venue is priced.

## Success criteria

- Every approved venue has a sourced, versioned fee schedule.
- `estimate_costs` covers fees, spread, impact, delay and other costs.
- Task 014 returns net EV with costs in the Task 015 intervals, and labels
  apply to net EV.
- Tests prove there is no double counting.
- The hurdle table, the per-result hurdle note and the cross-venue
  comparison work.
- The cost-accuracy report runs on stored books, and the real-fill
  comparison is ready for later tasks.
- The EV backtest re-runs with costs and reports how many "positive"
  results remain.

## Failure conditions

- A fee number without a cited source, or from memory.
- Subtracting spread or impact on top of an average fill that already
  contains them.
- Net EV shown without listing what it includes.
- Today's fees used for a historical as_of.
- Per-account costs spread over trades without the owner's allocation.

## Edge cases

- Price-dependent fees near 1¢ and 99¢; fee rounding on small orders.
- Orders too large for the book (costs on what fills, unfilled size shown).
- One-sided or empty books.
- Fee promotions and waivers: a new schedule version, like any change.
- Contracts that void: the fee is assumed not refunded (the venue's pages
  do not say), and the assumption travels with every estimate.
- An undocumented fee parameter (an exponent other than 1) or an unknown
  fee type: costs are refused, not guessed.
- Network fees: paid by the venue's relayer for deposit wallets; the
  externally-owned-account case is not estimated.

## Checklist

- [x] Sourced, versioned fee schedule; formula with rounding; as_of lookup.
- [x] `estimate_costs`: spread, impact, fees, delay, other; per-account
      costs apart; maker and exit paths.
- [x] Net EV in Task 014, costs in the Task 015 interval, labels on net
      EV, includes and excludes listed.
- [x] No-double-counting tests.
- [x] Hurdle table and chart, per-result note, cross-venue comparison.
- [x] Schedule re-fetch, new version on change, diff and alert.
- [x] Cost accuracy on stored books; real-fill comparison setup.
- [x] EV backtest with costs.
- [x] `docs/architecture.md`, `docs/venues/polymarket-fees.md`; lint,
      typecheck and tests clean.

## Results (2026-11-22)

- **Schedule:** two dated versions for Polymarket, every number cited
  (`docs/venues/polymarket-fees.md`). Sports taker rate 0.05; makers pay
  nothing.
- **Hurdle:** the fee alone needs up to 1.25 points of edge at 50¢.
- **Not measured yet:** delay and cost accuracy need stored books, which
  only production has (`costs-report` workflow). The backtest has no
  settled contracts, so both "positive" counts are zero.
- **Left as stated limits:**
  - partial fills are fixed at the book at as_of; depth changing before
    the fill is not modelled (Task 017 measures displayed-depth
    reliability);
  - real-fill records have no storage yet: the comparison functions are
    ready, and the paper-trading task supplies the fills;
  - only Polymarket is priced, so the cross-venue comparison has nothing
    to compare.
