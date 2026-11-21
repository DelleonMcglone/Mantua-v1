# Task 015 — Uncertainty measurement on probabilities and EV (P1, Stage 2)

Owner brief, 2026-11-21. Branch `015-uncertainty-measurement`, stacked on
Task 014 (`014-expected-value`, PR #256).

## Description

One shared uncertainty module measures each source separately and combines
them by joint simulation:

- estimation;
- model;
- input;
- price;
- contract.

One uncertainty object travels with every probability and EV: draws, the
sources included, the draw count and the seed. Task 008's synthesis and
Task 014's expected value both use it, and their own interval code goes.
The module also explains which source drives each interval and what would
narrow it. The intervals are checked out of sample.

## What applies today

The Task 011 gate (D-163) approves no model. Task 008's production
synthesis versions have no eligible model and no bootstrap samples. Every
Stage 2 probability is therefore the market consensus. How each source
applies to it:

| Source     | Applied to the consensus                                                                                                                                                                                                                                                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estimation | Disagreement among the sportsbooks behind the consensus: a bootstrap over the contributing books' no-vig probabilities. For a synthesis with eligible models, the Task 008 weight bootstrap, moved into this module.                                                                                                                                       |
| Model      | Not applicable with one approved signal. The output says so; the weight bootstrap covers it when models are eligible.                                                                                                                                                                                                                                      |
| Input      | The consensus prices player status itself, so no player scenarios are applied to it. A stale consensus widens the interval by the measured drift of consensus lines over the stale gap; never narrows it. Player scenarios (Task 004 play probabilities) are built and tested for model signals, but the model code is frozen (Task 007) and not approved. |
| Price      | Movement of the best ask over a documented horizon, by liquidity bucket, measured from the stored Task 012 top-of-book history. Excluded, with a note, when the history is too short. Partial-fill risk is reported.                                                                                                                                       |
| Contract   | The tie rate's sampling uncertainty (Beta from 8 ties in 2,383 games), and the void probability where a spec has one.                                                                                                                                                                                                                                      |

## Data for the checks

- **Locally:** the full 2025 season (285 games, about 65 consensus
  snapshots each, per-book no-vig probabilities), and a little of 2026.
- **Width scale factor:** fitted on 2025 only (training).
- **Test:** 2026 to date, small locally. The read-only `uncertainty-checks`
  workflow runs the same checks on production.
- **The vault (2006–2009)** is never used.
- **EV coverage** needs settled contracts with stored books. There are
  none yet (see Task 014).

## Success criteria

- One module covers all five sources, and 008 and 014 use it, with no
  interval code left in them.
- With only the estimation source on, the reruns match the old intervals
  exactly.
- Every probability and EV carries:
  - its central value;
  - 50%, 80% and 95% intervals;
  - the sources included;
  - the main driver;
  - what would narrow it.
- The out-of-sample checks are reported with CIs: width vs error,
  closing-line coverage with an allowance for the closing line's own
  noise, and EV coverage. Any recalibration is a single factor fitted on
  training seasons.
- A report shows how labels change with all sources on.

## Failure conditions

- An interval that leaves out a known source without saying so.
- Missing or stale inputs that narrow an interval.
- Adding interval widths instead of simulating jointly.
- Fitting the width factor on test or vault data, or adjusting per game.
- Interval logic left in 008 or 014.

## Edge cases

- A QB questionable at the Friday decision time but confirmed by the
  90-minute one; several uncertain players at once.
- Very thin books, where price uncertainty dominates.
- Probabilities near 0 or 1: the simulation runs in log-odds.
- One approved signal: model uncertainty is none, and the output says so.
- Contracts with a void probability.
- Small samples in the coverage checks.

## Checklist

- [ ] Uncertainty object; seeded joint simulation in log-odds; per-source
      streams; sources switchable.
- [ ] Sources:
  - [ ] estimation (008 bootstrap moved; consensus book bootstrap);
  - [ ] model;
  - [ ] input (scenarios; staleness widening);
  - [ ] price (measured; partial fill);
  - [ ] contract (tie rate, void).
- [ ] Attribution, main driver, what would narrow it.
- [ ] 008 and 014 migrated; exact match with estimation only; label-change
      report.
- [ ] Out-of-sample checks: width vs error, closing-line coverage, EV
      coverage, single scale factor (training only).
- [ ] Stability as the draw count increases.
- [ ] `docs/architecture.md`; lint, typecheck and tests clean.
