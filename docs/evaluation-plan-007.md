# Evaluation plan 007 — the historical vault and the prospective test (pre-registered)

**Plan id:** `evaluation-plan-007`. Written and committed on 2026-11-19,
**before the vault was opened**. The vault opens only through
`openVault` (`server/src/lib/vault/access.ts`), which refuses unless this
file is committed and unchanged. Each opening and completion is logged in
`docs/vault/access-log.jsonl` with this file's commit and hash.

Nothing in this plan may change after the vault is opened. A change
before then is a new commit of this file, and the log records which
commit the run used.

## 1. What has been looked at before this plan

None of the following read a vault season:

- **The Task 007 audit.** It counted games, finals, closing moneylines,
  QB ids, stadium ids and rest days per season in `games.csv`. No outcome
  rate, forecast or score.
- **The power study,** `docs/benchmarks/power-007-2026-11-19`, on
  development data 2021–2025.
- **The rehearsals,** `docs/benchmarks/rehearsal-007-2026-11-19`. They
  ran the same pipeline on 2004–2005 (forecasts only) and on 2014–2015
  (the full evaluation).
- **The vault data files themselves.** They were never downloaded. The
  loaders refuse vault seasons without access, and tests prove it.

## 2. The vault

| Item                   | Value                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Seasons                | 2006, 2007, 2008, 2009 (owner approval 2026-11-18)                                                                |
| Games                  | 1,068; 933 with a closing moneyline                                                                               |
| Market                 | nflverse closing moneyline, vig removed proportionally                                                            |
| Primary sample         | regular-season games with both a forecast and a market. Playoff games (44) are described separately, never tested |
| Games without a market | counted in coverage, left out of the tests                                                                        |
| Ties                   | excluded and counted (Task 002 rule)                                                                              |

## 3. The candidates, frozen

There are 14 candidates, frozen by version and code hash. The manifest is
`docs/vault/frozen.json`, which lists every file each hash covers.

| Family                                                              | Candidates                                                                                                           | Frozen version           |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Task 004–005 models (one pipeline, `lib/models/model-series.ts`)    | margin-rating, efficiency, team-stats-logistic, elo, qb, injury, rest, home (`1.0.0`) and v_adjustments (`task-004`) | `<version>+0f45c5191a20` |
| Task 003 estimator versions (`lib/benchmark/version-forecaster.ts`) | v_current, v_fix_structural, v_fix_structural_platt, v_fix_structural_beta, v_fix_structural_isotonic                | `task-003+82bd451eb7f9`  |

The evaluation script refuses to run if either hash differs from the
manifest.

**How the vault is forecast.**

- **Task 004–005 models.** Each is fitted once on 2001–2005, using its
  own selection procedure (inner hold-outs, grids, ridge penalties) inside
  that window. The fit is then frozen and forecasts every vault season
  unchanged.
- **Task 003 versions.** The weights are pinned. Calibrators are fitted
  on 2004–2005.
- **Warm-up.** 1999–2000 serve as Elo warm-up and prior-season history.
- **No refitting inside the vault.** Results inside the vault enter only
  as in-season inputs (Elo updates, records, form), as they would live.
- **Base rate.** The base-rate forecaster is the 2001–2005 home-win rate.
- **Known data gaps.** There are no injury reports before 2009. The
  report-time QB adjustment and the injury specialist are silent where
  reports are missing. There are no snap counts.

## 4. Decision times

Kickoff − 24 h and kickoff − 1 h are the times every candidate was built
and validated at. Each is scored separately.

## 5. Tests

All intervals are seeded bootstrap intervals (seed 20261116, 2,000
resamples, games resampled).

1. **Encompassing.** A logistic regression of the outcome on the market's
   log-odds and the model's log-odds, fitted on the vault games. The
   statistic is the model coefficient: a Wald z and a one-sided p
   (H1: > 0), with a 95% Fisher interval.
2. **Out-of-sample combination gain.**
   - The blends are "market alone" and "market + model", both logistic.
   - They are fitted on the candidate's 2021–2025 walk-forward forecasts
     against the closing line. No vault data enters the fit.
   - They are applied unchanged to the vault.
   - The statistic is the per-game log-loss difference, market + model
     minus market alone. The p-value is one-sided (H1: mean < 0) from the
     Diebold–Mariano statistic at lag 0. Brier is reported alongside.
3. **Paired loss.** The candidate's own log loss minus the market's, per
   game. Two-sided Diebold–Mariano p. Brier alongside.
4. **Calibration.** The Task 006 scorecard on the primary sample.
5. **Closing line value is not run on the vault.** No decision-time or
   opening line exists before 2020. See §8.

## 6. Multiple comparisons, sample sizes, verdicts

- **α = 0.05.** The verdict family is every candidate × decision time ×
  the three tests in §5 (1–3): 84 p-values in one Benjamini–Hochberg
  family. Raw and adjusted values are both reported.
- **Minimum sample.** 200 regular-season games with a market per
  candidate and decision time. Below that, the verdict is "insufficient
  data".
- **Verdict rules,** applied in this order (`lib/evidence/verdict.ts`):
  1. Below the minimum → **insufficient data**.
  2. Encompassing coefficient > 0, and combination log-loss gain < 0,
     both with adjusted p ≤ 0.05 → **adds information beyond market**.
  3. Model − market log loss > 0 with adjusted two-sided p ≤ 0.05 →
     **market is more reliable**.
  4. Otherwise → **no measurable information**.
- **Power, declared now.** From the power study on development data:

  | Test                       | σ per game | Games needed for δ = 0.003, α 0.05 | Smallest δ detectable on the vault (~889 games), α 0.05 / α 0.05 ÷ 84 |
  | -------------------------- | ---------- | ---------------------------------- | --------------------------------------------------------------------- |
  | Combination gain, log loss | 0.0748     | 3,846                              | 0.0062 / 0.0102                                                       |
  | Model − market, log loss   | 0.2079     | — (δ 0.02 needs 849)               | 0.0195 / 0.0298                                                       |

  The vault can detect only large gains. The gains seen in development,
  0.002–0.003, would need 3,800–8,700 games. **A verdict of "no
  measurable information" therefore cannot rule out a small gain.** The
  report must say so beside every such verdict.

## 7. Segment map and economic check

- **Segment map.** For every candidate × decision time and each value of
  the market's favourite band, QB change, injury load, short rest and
  stage of season with at least 30 regular-season games with a market:
  - the combination gain (one-sided p) and the paired loss (two-sided p);
  - one Benjamini–Hochberg family, separate from the verdicts;
  - the reading is "model adds" (gain survives), "market more reliable"
    (paired loss survives, model worse) or "—";
  - cells under 30 games are counted and not tested.
- **Economic check, illustrative only, never a verdict.**
  - Kickoff − 1 h forecasts.
  - Flat one-unit stakes at the closing moneyline, vig included.
  - Bet the side whose expected profit after fees exceeds 3% of the
    stake.
  - Fee on winnings of 0% and 2%.
  - Return per unit staked with a bootstrap interval.

## 8. The prospective test

- **Candidates.** The same 14, recorded under their frozen versions by
  `calibration:record-live` (migration 0040: database-stamped, refused at
  or after kickoff, no edits).
- **New versions.** A code change gives a new version string. The new
  version's record starts at zero, and the old record is kept and
  reported apart.
- **Decision times.** Kickoff − 24 h and kickoff − 1 h. The brief's
  "Friday" and "kickoff − 90 minutes" are not added: no candidate has
  been built or validated at those times. Kickoff − 90 minutes is also
  when inactives are announced, so they may not be known yet. Adding
  either time would mean a new version of the feature code and an owner
  decision.
- **Market at the same times.**
  - The Odds API consensus is captured hourly by `odds:incremental`.
  - The value at a decision time is the latest snapshot at or before it.
  - The close is the last snapshot before kickoff, from the same source.
    The 2025 check showed that mixing sources (Odds API at decision time,
    nflverse at close) distorts closing line value.
  - The nflverse closing line is also kept, for comparison with the
    vault.
  - A forecast with no decision-time market is counted, and is left out
    of the market tests only.
- **Targets, from the power study.** Until a target is reached, the
  results it governs are labelled **interim** and no verdict is drawn.

  | Test                   | Games per decision time | Detects                | About                                                     |
  | ---------------------- | ----------------------- | ---------------------- | --------------------------------------------------------- |
  | Outcome tests (§5 1–3) | 1,385                   | combination gain 0.005 | 5 seasons                                                 |
  | Market more reliable   | 849                     | log-loss gap 0.02      | 3 seasons                                                 |
  | Closing line value     | 300                     | slope 0.03             | rest of 2026 plus 2027 at kickoff − 24 h; sooner at − 1 h |

  **Amended 2026-12-16 (owner, D-184):** the outcome-test target is
  **1,470**, not 1,385. The power study re-run with games grouped by week
  (`docs/benchmarks/power-clustered-2026-12-16`, EXP-031) found a median
  design effect of 1.067 for the combination gain; 1,470 is about 1,385 ×
  1.06. The other two targets are unchanged (design effects 1.008 and
  0.800). Raising a target only delays a verdict; no result read so far
  was powered under either number.

  The rest of 2026 holds about 136 games. Every 2026 result is interim.

- **Weekly report** (`prospective:report`). Running metrics against the
  decision-time market and the close, with intervals, each marked
  interim or powered.
- **Same rules as the vault.** The same tests, FDR family and verdict
  rules apply once powered. Prospective results confirm or contradict the
  vault verdict only then.

## 9. Re-runs and bugs

- **The vault is evaluated once.** A second evaluation is allowed only to
  fix a documented bug in the evaluation code, never in the models.
  `openVault` requires the reason, logs it, and the report records it.
- **A failed run** that writes no result (a download failure, a crash) is
  a documented failure: the log shows it, and the repeat names it as the
  reason.
