# Task 018 — Position sizing (P1, Stage 2)

Owner brief, 2026-11-22. Branch `018-position-sizing`.

## Description

A recommended size, which may be zero, for each opportunity: fractional
Kelly on an uncertainty-adjusted probability, capped by every applicable
limit, with the limit that decided it explained.

- Inputs come from Tasks 013–017: net EV with its interval and label, the
  payout probability and its distribution, the net effective price, the
  liquidity label and conservative capacity, and the contract's limits.
- The owner's risk settings are versioned data.
- The portfolio is read through a `PortfolioState` interface.

This task recommends sizes only. It places and prepares no order. Stage
3's execution layer enforces risk limits again, independently.

## Success criteria

- `size_position` returns a size (or zero with a reason), the binding
  limit, the full calculation chain, risk measures and sources.
- Kelly is computed from the conservative probability, scaled by the
  owner's fraction, and capped by capacity, venue limits and every owner
  limit, proven by tests.
- Slate sizing respects the total limits and treats a game as one
  exposure.
- The backtest compares sizing rules out of sample, and a default is
  chosen and documented.
- `PortfolioState` is ready for the portfolio tasks to replace its
  implementation.
- No order placement anywhere.

## Failure conditions

- Sizing from the central probability instead of the conservative one.
- A size above conservative capacity, a venue limit or an owner limit.
- A size where net EV at that size is not positive.
- Same-game contracts sized separately, or offsetting positions
  recommended.
- Risk settings in code, or changed without a new version.
- Placing or preparing an order.

## Edge cases

- A very small edge: the stake rounds under the minimum order, so zero.
- Prices near 1¢ or 99¢: the full Kelly stake is capped (`maxKellyStake`).
- A void probability: a void refunds the price but not the fees.
- Capital fully committed, or zero or negative: zero.
- Many positive opportunities on one slate: scaled down together.
- The same game on several venues at different prices: one exposure, the
  better one used.
- Settings changed mid-slate: the version in force at as_of.

## Checklist

- [x] Versioned risk settings with conservative defaults.
- [x] `PortfolioState` and its paper implementation.
- [x] Kelly for a $1 contract, with void refunds; the conservative
      probability; fractional Kelly.
- [x] Zero rules with reasons; caps in order; whole contracts and the
      minimum order; net EV re-read at the final size.
- [x] Slate sizing: same game as one exposure, scaling, ranking, what was
      left out and why.
- [x] `size_position` and the slate from stored data, with sources.
- [x] Backtest of sizing rules (simulation) and the default it supports.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.

## Results (2026-11-22)

- **Default: no trades.** No model is approved (D-163), so every EV is
  labelled "no approved signal" and nothing is sizeable. The backtest
  placed no bet under any rule, and settings version 1 is in `no_trades`
  mode with that reason.
- **Kelly fraction 0.25 is recorded, not chosen.** It is the candidate
  the brief names. The backtest could not compare fractions without
  bets; it chooses one when a signal is approved and settled contracts
  with stored books exist.
- **Stated limits:**
  - the venue publishes no maximum order or position limit, so those two
    caps are shown as "not published" and do not bind;
  - sizes are whole contracts; the venue's tick applies to prices;
  - a half-paying tie enters Kelly through the expected payout, not as
    its own outcome (0.34% of regular-season games);
  - the backtest settles each slate before the next, so no position
    carries across slates;
  - different games are treated as independent; correlated exposure is
    the later portfolio exposure task's.
