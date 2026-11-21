# Task 006 — Measure calibration: Brier score, log loss, reliability analysis (Stage 1, P0)

Owner brief, 2026-11-17. Branch `006-calibration-measurement`, stacked on
`005-independent-and-specialist-models` (PR #239). It includes the branch
of PR #238, the forecast-module generator fix, because this task
consolidates the same files. Decision D-158. Metric definitions:
[docs/metrics.md](../metrics.md).

## Task description

Make calibration measurement one standard module: one source of truth for
how every probability Mantua produces is scored, decomposed, tested and
tracked over time, on history and on live games. Move every existing
metric onto it, produce a scorecard for the market and every registered
model, and record live forecasts so calibration on new games is measured
as they resolve.

## What was built

- **Shared module `server/src/lib/calibration/`.** It holds:
  - scores (Brier, log loss with a clip count, accuracy, skill, AUC, paired
    losses);
  - the exact and binned Murphy decomposition;
  - fixed and equal-count reliability with Wilson intervals, ECE and MCE;
  - the slope and intercept with Fisher and bootstrap intervals;
  - Spiegelhalter's test and the seeded bootstrap;
  - segments, rolling windows with the drift rule, and verdicts;
  - the scorecard, the comparison, the same-games view, Markdown and SVG
    reports, and the run writer.
- **Refactor.** Every duplicate now imports the shared module:
  - Task 002's `benchmark/metrics.ts` and `benchmark/calibration.ts` were
    deleted. Their importers (the harness, segments, bias, calibrators,
    diagnostics, charts, version forecaster, weights grid, scripts) and
    the forecast generator from PR #238 now use the module.
  - Duplicates removed from the production scoring code: `forecast/scoring.ts`
    (feeds `/api/calibration`), `calibration-blend.ts`, `reconstruct.ts`,
    `confidence.ts` and `confidence-fit.ts`.
  - Duplicates removed from the team-strength code: `replay-lib.ts`,
    `shadow-report.ts` and `efficiency-model.ts`.
  - Duplicates removed from the Task 003–005 code: `favourites-eval.ts`,
    `adj-eval.ts`, `adj-models.ts`, `elo-tune.ts`, `fit-select.ts` and
    `info-test.ts`.
  - Per-game losses in `home-gap.ts`, `paper-core.ts`, `forecast-record.ts`,
    `venue-benchmark.ts`, `odds/join.ts` and `estimator-reconstruct.ts` now
    use the shared functions.
  - The calibrators' 3×3 Newton solver is now the shared ridge solver.
- **Scorecards.** `npm run calibration:scorecards` builds 26 backtest
  scorecards:
  - the nine Task 004–005 forecasters at both decision times;
  - the 2025 sportsbook consensus at both times;
  - the five Task 003 registry versions;
  - the closing line.

  It writes the comparison, four same-games views, `run.json` and three
  charts per scorecard.

- **Live recording.**
  - Migration 0040 adds the tables.
  - `npm run calibration:record-live` records due forecasts hourly and
    exits early when nothing is due.
  - `npm run calibration:score-live` records outcomes and writes the live
    scorecards.
  - The workflow `.github/workflows/calibration-live.yml` runs both
    hourly.

## The 002 rerun matches

Runs `2026-11-17-95852c99` (kickoff − 1 h) and `2026-11-17-ad781f4c`
(closing) were rerun on the refactored code into a scratch folder.

| Check                            | Result                                                 |
| -------------------------------- | ------------------------------------------------------ |
| Run ids                          | identical (same configuration)                         |
| Numbers in run.json compared     | 1,065 and 1,062                                        |
| Largest difference               | 2.2 × 10⁻¹⁶                                            |
| Reliability and sharpness charts | byte-identical                                         |
| report.md                        | identical after formatting, except the run's timestamp |

Two expected differences remain:

- **Iteration count.** The calibration fit's iteration count can differ by
  one, because the shared Newton solver starts from 0 rather than slope
  1. It converges to the same estimate.
- **New fields.** run.json gains new fields per bin (Wilson interval,
  small-bin flag) and per fit (slope and intercept intervals). Every
  number that was there before is unchanged.

The production and team-strength modules were checked the same way.
Synthetic inputs went through `scoreRecords`, `scoreBlend`,
`fitLogistic`, `bootstrapSlope`, `temperatureGrid`, the replay helpers,
the shadow-report bootstrap and `scoreReconstruction`, before and after.
The largest difference was 1.1 × 10⁻¹⁶. `/api/calibration` serves the
same numbers. Its calibration error is now computed from the unrounded
bins, so it can differ by at most 1 bps from the old value, which was
computed from bins rounded to whole bps.

## Results (run `calibration-2026-11-17-3efd2cc7`, seed 20261116, 2,000 resamples)

Market reference for skill: the nflverse closing line, no vig. Models are
walk-forward from 2016 and scored on 2021–2025, 1,420 games. The 2025
consensus and the Task 003 versions are scored on 2025 only (284 games,
the out-of-sample season of Task 003's split).

### Headline

- **Every forecaster is well calibrated except `v_current`.** The
  pre-D-154 estimator is underconfident: slope 1.60 [1.09, 2.20],
  Spiegelhalter p = 0.04. That is the Task 003 diagnosis, confirmed by a
  separate test.
- **The structural fix now running in production is calibrated.**
  `v_fix_structural` has slope 1.09 [0.74, 1.52] on 2025.
- **The closing line is the best-calibrated and the sharpest.**
  - Brier 0.2115, ECE 0.017.
  - Slope 1.06 [0.91, 1.22].
  - Binned reliability 0.0006 and resolution 0.0355.
- **The models trail the closing line by 0.009–0.018 Brier.** That is the
  Task 005 result, reproduced on the same 1,420 games. Their slopes run
  0.86–0.99, all intervals include 1, and no model is significantly
  overconfident. The lean is consistently below 1.
- **The 2025 sportsbook consensus at decision time is indistinguishable
  from the close.** At kickoff − 1 h its Brier is 0.0007 worse [−0.0003,
  0.0017]; at kickoff − 24 h, 0.0009 worse [−0.0011, 0.0030].
- **No drift alert on any backtest.** The worst single windows are 2024
  ones, for example the QB specialist's slope 2.03 on one 100-game
  window. They never reach three in a row.

### Kickoff − 1 h, the same 1,420 games

| Forecaster          | Brier  | ECE (fixed) | AUC   | Slope [95% Fisher] | Δ Brier vs close [95%]  |
| ------------------- | ------ | ----------- | ----- | ------------------ | ----------------------- |
| closing line        | 0.2115 | 0.0171      | 0.722 | 1.06 [0.91, 1.21]  | —                       |
| qb                  | 0.2209 | 0.0287      | 0.695 | 0.99 [0.83, 1.16]  | 0.0094 [0.0051, 0.0137] |
| v_adjustments       | 0.2229 | 0.0258      | 0.687 | 0.92 [0.76, 1.08]  | 0.0114 [0.0068, 0.0160] |
| elo                 | 0.2237 | 0.0336      | 0.686 | 0.94 [0.77, 1.11]  | 0.0122 [0.0077, 0.0171] |
| margin-rating       | 0.2259 | 0.0295      | 0.678 | 0.91 [0.75, 1.08]  | 0.0144 [0.0094, 0.0194] |
| efficiency          | 0.2276 | 0.0260      | 0.669 | 0.89 [0.72, 1.06]  | 0.0161 [0.0114, 0.0208] |
| team-stats-logistic | 0.2296 | 0.0331      | 0.660 | 0.86 [0.69, 1.03]  | 0.0181 [0.0126, 0.0235] |

The full tables, both decision times, every segment and every chart are
in `docs/benchmarks/calibration-2026-11-17-3efd2cc7/report.md`.

### What the analysis adds beyond Tasks 002–005

- **The drift rule needed a same-size baseline.** The first run compared
  100-game window ECEs with the pooled 1,420-game ECE. It flagged every
  window, the closing line's included: window ECEs run 0.07–0.13 against
  a pooled 0.017. The baseline is now the mean ECE of the backtest's own
  windows. Simulated false-alarm rates are about 2% per five seasons and
  about 1% per live season. This is in the tests.
- **The exact decomposition is uninformative for continuous models.** Each
  forecast is unique, so reliability equals the Brier score. The binned
  form is the one to read, and the report says so.

## Live recording

| Piece                     | What it does                                                                                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `live_model_forecasts`    | one row per (model, version, game, decision time); the database stamps `recorded_at`, refuses inserts at or after kickoff, and refuses UPDATE, DELETE and TRUNCATE                                                                                 |
| `live_model_outcomes`     | one insert-only row per final game, with the closing line read after the game                                                                                                                                                                      |
| `calibration:record-live` | finds games inside a decision window from a fresh schedule; reloads the season's data; runs the backtested walk-forward code with the current season as the test season (Task 004–005 models) and the frozen Task 003 versions; inserts row by row |
| `calibration:score-live`  | records outcomes for forecasts now final; joins at read time; writes live scorecards with drift baselines from the newest backtest run; lists excluded forecasts (pending, ties, rescheduled, after kickoff)                                       |
| `calibration-live.yml`    | runs both hourly; uploads the live scorecards as an artifact                                                                                                                                                                                       |

Verified:

- **Dry run.** A dry run at Thursday's report time (`now=2026-11-19T12:00Z`)
  produced 14 forecasts for `2026_11_IND_HOU`, one per registered model,
  in 22 seconds on real 2026 nflverse data.
- **Store and scoring.** The store and the live scorer ran end to end on a
  scratch Postgres:
  - duplicates were ignored;
  - a late row was refused by the database;
  - outcomes were joined;
  - the excluded-games table was written.
- **Automated test.** The database rules are proven by the integration test
  `live-store.test.ts`, which runs when `CALIBRATION_TEST_DATABASE_URL`
  names a database with migration 0040.

> **Task 011 audit, 2026-11-21.** Superseded: live recording has run in
> production since 2026-11-20 (migration 0040 applied, secrets set). See
> `docs/benchmarks/gate-011-2026-11-21/prod/prod-audit.json`.

Not yet running (as of Task 006):

- **Production database.** Migration 0040 has not been applied there.
- **Database secret.** The workflow needs the repo secret `DATABASE_URL`,
  which only the owner can set.
- **Actions budget.** GitHub Actions minutes are blocked by the account's
  $0 budget.

Until all three change, no live forecast is recorded.

## Success criteria

- [x] One shared calibration module used by the 002 harness and every
      report. No second implementation of a metric remains; the inventory
      and the moves are above.
- [x] All metrics match hand-computed values in tests (Wilson, AUC,
      Spiegelhalter, decomposition, ECE, clipping), and the Brier
      decomposition identity holds to 10⁻¹².
- [x] A scorecard for market consensus and every registered model from
      Tasks 003–005, plus the side-by-side comparison and same-games
      views.
- [x] Rolling calibration and the drift alert work on historical data,
      with simulated error rates under test.
- [x] Live forecasts are recorded before kickoff, stored immutably and
      scored on resolution. This is built and verified locally. It is not
      running in production until the owner sets the secret, applies 0040
      and Actions minutes are available.
- [x] The rerun 002 reports match the previous results (largest difference
      2.2 × 10⁻¹⁶).

## Failure conditions

- **Two implementations of one metric.** None remains. The one remaining
  near-twin is the logit transform in `calibration-blend.ts` and
  `adjust/features.ts`. It is a transform, not a metric.
- **Bins without counts or intervals, or verdicts from tiny samples.**
  Every bin carries its count and Wilson interval. Verdicts need 200
  games and a slope interval.
- **Mixing live and backtest.** Separate tables, scripts, runs and labels.
- **Editing or backfilling a live forecast.** Refused by the database.
- **Hiding clipped forecasts or empty bins.** The clip count is in every
  scorecard, and empty bins are listed and marked.

## Edge cases

- **Forecasts of exactly 0 or 1.** Stored as they are, clipped at 10⁻⁶ for
  log loss and counted. A value outside [0, 1] is refused before writing.
- **Empty or near-empty bins.** Kept, marked "empty" or "under 10 games",
  and left out of MCE. The equal-count binning has none.
- **Ties.** Excluded and counted (Task 002 rule).
- **Postponed or rescheduled games.** A kickoff moved by more than 15
  minutes after the forecast excludes the game from scoring. It is
  counted.
- **Very small segments.** Marked under 30 games; no slope is fitted.
- **A model with no forecasts in a period.** Its season segment is listed
  with n = 0.
- **The same game at two decision times.** Scored separately, one
  scorecard each.

## Checklist

- [x] Inventory of duplicate metric code; branch
- [x] Shared module, tests first (hand-computed values, identity, binnings, Wilson, slope on known miscalibration, clipping)
- [x] Refactor of every consumer; 002 reruns and production modules proven unchanged
- [x] Segments, rolling, drift (with simulated error rates), verdicts, scorecard, comparison, same games, charts
- [x] Scorecard run for the market and every registered model
- [x] Live tables (migration 0040), recorder, scorer, workflow; immutability test
- [x] docs/metrics.md, this doc, architecture notes, D-158
