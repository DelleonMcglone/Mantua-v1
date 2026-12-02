# Task 014 — Expected value: probability versus executable price (P1, Stage 2)

Owner brief, 2026-11-21. Branch `014-expected-value`, from `main` after
Task 013 (PR #255, D-166).

## Description

A probability gap is not an opportunity. This task computes the expected
value of buying one contract, on one side, at one size, at the price that
size would actually fill at, with its uncertainty and a label saying what
it includes. Transaction costs come in the next task; this task defines
where they plug in. It is analysis, not a recommendation.

| Input              | Source                                                                                                               | Never                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Probability        | An approved signal from the Task 011 eligibility list; otherwise the market consensus, labelled "no approved signal" | An unapproved signal      |
| Payout probability | Task 013 `payoutProbability`, with the void probability                                                              | The raw win probability   |
| Price              | Task 012 executable price (`walkBook`): average fill, worst price, available size                                    | The mid or the last trade |
| Spec               | Task 013: spec-complete contracts only; others are "not evaluable" with the reason                                   | —                         |

**State of the gate.** The Task 011 list (D-163) approves no model signal.
Only `market consensus` is approved, as the baseline. Task 008's
market-only synthesis has the degenerate interval [m, m] and evidence
false. So every EV today:

- uses the consensus and is labelled **no approved signal**;
- has a single-point interval;
- can never be labelled positive.

That is the gate working as designed, not a gap to fill.

## Success criteria

- `expected_value` is correct for YES and NO at any size, including partial
  fills, proven on hand-computed books.
- Tests prove that only approved signals, payout probabilities and
  executable prices are used.
- Every EV has:
  - an interval;
  - a break-even probability;
  - a label;
  - an includes / excludes note;
  - its source ids (signal, spec version, book snapshot time).
- The slate runs for the current week, sorted by the interval's low bound.
- The backtest reports realized ÷ predicted with CIs (seeded, saved
  config), overall, by EV bucket and by label, marked "before costs".
- The cost hook takes the next task's cost model unchanged.

## Failure conditions

- Using the mid, the last trade, or the raw win probability.
- Using a signal the Task 011 gate did not approve.
- Labelling EV "positive" when its interval crosses zero or the evidence
  flag is false.
- Showing EV without saying it is before costs.
- Ranking by central EV instead of the interval's low bound.

## Edge cases

- **Partial fills:** EV on what is available, with the unfilled size
  reported.
- **Thin books:** an empty or one-sided book, or prices at 1¢ or 99¢.
- **Voids and ties:** contracts with a void probability; ties.
- **Not evaluable:** a stale book; a paused or closed market.
- **Equivalence:** equivalent contracts on several venues are evaluated
  each, side by side, with their Task 013 class.

## Checklist

- [x] EV formulas (YES, NO, void) with hand-computed tests.
- [x] Size ladder (1, 10, 100, 1,000 and the most available within a price
      limit) and break-even probability.
- [x] Signal gate from the eligibility list; the spec gate; as_of reads.
- [x] Interval and labels; includes / excludes; source ids.
- [x] `expected_value` with the cost hook; the weekly slate.
- [x] EV bias backtest: seeded, saved config, CIs, by bucket and label.
- [x] `docs/architecture.md`; lint, typecheck and tests clean.
- [x] Slate run (2026-11-21, local scratch database with the live feed and
      the upcoming consensus): 30 contracts across the 15 mapped games of
      the week, all spec complete, all labelled "no approved signal" with
      single-point intervals, before costs, sorted by the interval's low
      bound.
- [x] Backtest run: no entries yet (no settled contract with a stored book
      at a decision time). Report in `docs/benchmarks/ev-014-2026-11-21/`;
      the production run is the `ev-backtest` workflow.
