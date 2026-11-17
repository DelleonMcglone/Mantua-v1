# Forecast metrics — definitions

Every probability Mantua produces is scored by one module,
`server/src/lib/calibration/` (Task 006, D-158). This page defines each
number that module reports: what it measures, how it is computed, and how
to read it. Notation: a forecast _p_ is the home team's win probability;
the outcome _y_ is 1 when the home team won and 0 when it lost; _N_ is
the number of scored games. Ties are excluded and counted (the Task 002
rule).

## Scores

| Metric                 | Formula                                                                                                 | Reading                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Brier score            | (1/N) Σ (p − y)²                                                                                        | 0 is perfect; 0.25 is a coin flip. Lower is better.                                                                                                                                  |
| Log loss               | −(1/N) Σ [y ln p + (1 − y) ln(1 − p)], p clipped to [ε, 1 − ε], ε = 10⁻⁶                                | Punishes confident misses hard. The scorecard reports how many forecasts the clip touched; a forecast of exactly 0 or 1 is kept, clipped and counted, never dropped.                 |
| Accuracy               | share of games where the side above ½ won; p = ½ counts as a miss                                       | Secondary only: it ignores how confident the forecast was.                                                                                                                           |
| Favourite hit rate     | the same, with p = ½ left out                                                                           | Used by the older replay reports.                                                                                                                                                    |
| Skill score            | 1 − score / reference score, on the games both forecast                                                 | Above 0: better than the reference. Reported for Brier and log loss against two references: the market (the nflverse closing line, no vig, by default) and the base-rate forecaster. |
| Paired loss difference | mean over games of loss(forecaster) − loss(reference), with a bootstrap interval                        | The like-for-like comparison. Negative: the forecaster is better. A verdict needs the interval to exclude 0.                                                                         |
| Base-rate forecaster   | the home-win rate of every season before the game's season (from 2016)                                  | The no-information benchmark. It never uses the season being forecast.                                                                                                               |
| AUC                    | share of (home win, home loss) pairs where the win had the higher forecast; ties count ½ (Mann–Whitney) | Discrimination only: 0.5 is no ranking skill, 1 is perfect. A forecaster can rank well and still be miscalibrated.                                                                   |

## Brier decomposition (Murphy)

With forecasts grouped into _K_ groups, group _k_ holding _n_k_ games,
mean forecast _f̄_k_ and observed home-win rate _ō_k_, and overall rate
_ō_:

- **Reliability** REL = (1/N) Σ n_k (f̄_k − ō_k)²: calibration error;
  lower is better.
- **Resolution** RES = (1/N) Σ n_k (ō_k − ō)²: how far the groups'
  outcomes spread from the base rate; higher is better.
- **Uncertainty** UNC = ō(1 − ō): the difficulty of the base rate itself;
  no forecaster changes it.

When each group holds one forecast value, Brier = REL − RES + UNC exactly
(the "exact" row). Continuous forecasts are almost all unique, and then
the exact form degenerates: each game is its own group, so REL equals
the Brier score and RES equals UNC. The report says so and points to the
binned row. With ten fixed bins the identity needs two within-bin terms
(Stephenson, Coelho and Jolliffe 2008):

Brier = REL − RES + UNC + WBV − WBC, where WBV = (1/N) Σ (p_i − f̄_k)²
and WBC = (2/N) Σ (y_i − ō_k)(p_i − f̄_k).

Both forms are exact, and the tests check the identity to 10⁻¹².

## Reliability

Two binnings, both always reported:

- **Fixed**: ten equal-width bins [0, 0.1), …, [0.9, 1]. A forecast of 1
  falls in the last bin. Empty bins are kept in the table and marked
  "empty", so the extremes are visible even when nothing lands there.
- **Equal-count**: ten bins of (almost) equal size over the sorted
  forecasts. None is empty, which helps where fixed bins are sparse.

Each bin shows its count, mean forecast, observed home-win rate and a
**Wilson 95% interval** for that rate:

centre = (p̂ + z²/2n) / (1 + z²/n), half-width = z √(p̂(1 − p̂)/n + z²/4n²) / (1 + z²/n), z = 1.96.

Wilson is used because it stays inside [0, 1] and behaves at 0 or n
successes. The diagrams draw it as a whisker on every bin. Bins under
**10 games** (`MIN_BIN_N`) are drawn hollow, marked "under 10 games" in
the tables, and left out of MCE.

- **ECE** (expected calibration error) = Σ (n_k/N) |f̄_k − ō_k| over
  non-empty bins, for each binning, with a bootstrap interval.
- **MCE** (maximum calibration error) = the largest |f̄_k − ō_k| among
  bins with at least 10 games, for each binning. The number of smaller
  bins left out is printed beside it.
- **Sharpness**: the histogram of forecasts in the ten fixed bins (under
  every diagram) and the mean distance from ½.

ECE is biased upward on small samples. A perfectly calibrated forecaster
scores about 0.08 on 100 games, against under 0.02 on 1,400. Compare
ECEs only at similar N, which is why the drift rule compares
same-size windows.

## Calibration slope and intercept

A logistic regression of the outcome on the forecast's log-odds,
y ~ σ(a + b · logit p), fitted by maximum likelihood (Newton's method,
the shared solver).

- **Slope b**: 1 is calibrated. Below 1, the forecasts are too extreme
  (overconfident). Above 1, they are too compressed (underconfident, the
  Task 003 pattern).
- **Intercept a**: 0 is calibrated. Above 0, home teams won more often
  than forecast; below 0, less often.
- **Intervals**: the bootstrap percentile interval (used for verdicts) and
  the Wald interval from the inverse Fisher information (shown beside it).
- **Degenerate data**: one outcome only, or perfectly separable forecasts,
  gives no fit (reported as "—"), never an infinite slope.
- **Shrinkage option**: Task 108's live confidence measure fits the same
  model with a small penalty, r/2 · (a² + (b − 1)²) with r = 10⁻³, pulling
  toward calibrated. This keeps tiny live samples finite. It is one
  option of the same function, not a second implementation.

## Spiegelhalter's z-test

Z = Σ (y − p)(1 − 2p) / √(Σ (1 − 2p)² p (1 − p)), with a two-sided normal
p-value. Under perfect calibration Z is approximately standard normal.

Assumptions:

- Outcomes are independent across games.
- The forecasts were fixed before the outcomes. Every backtest forecast
  here is walk-forward, never fitted on the game it scores.
- There are enough games for the normal approximation. The test is
  reported from 30 games.

It tests calibration only: a calibrated coin flip passes. When every
forecast is exactly ½ there is nothing to test, and it reports "—".

## Intervals: the seeded bootstrap

Games are resampled with replacement (2,000 resamples, seed 20261116,
Mulberry32 generator), every statistic is recomputed, and the 2.5th and
97.5th percentiles form the interval. One set of resamples serves Brier,
log loss, both ECEs, AUC, slope and intercept. A resample that cannot
produce a value (a slope on one outcome) is dropped. An interval needs at
least half the resamples. The same seed gives the same interval on every
machine.

## Minimum sample sizes

| Unit               | Minimum   | Below it                                      |
| ------------------ | --------- | --------------------------------------------- |
| Reliability bin    | 10 games  | drawn hollow, marked, left out of MCE         |
| Segment            | 30 games  | marked "small (under 30)"; no slope is fitted |
| Spiegelhalter test | 30 games  | not reported                                  |
| Verdict            | 200 games | "insufficient data"                           |
| Rolling window     | 100 games | a trailing window needs 50                    |

## Segments

Every scorecard repeats Brier, log loss, mean forecast, observed rate, ECE
and slope by:

- season
- the forecast's favourite band (max(p, 1 − p): 50–60, 60–70, 70–80,
  80+)
- the market's favourite band
- home or away favourite
- stage of season (weeks 1–6, 7–12, 13+, playoffs)
- regular season or playoffs
- QB change
- short rest
- neutral site

The decision time is not a segment. Each scorecard is one decision time:
kickoff − 24 h (report time, the Friday injury-report stand-in) or
kickoff − 1 h (after inactives, which come 90 minutes before kickoff).
Two forecasts of the same game at the two times are scored separately,
never averaged. A segment with no games stays listed with n = 0.

## Rolling calibration and the drift alert

Forecasts in kickoff order are cut into non-overlapping windows of 100
games. A trailing window is kept when it holds at least 50. Each window
gets its Brier score, ECE and slope. The scorecards also report every
metric per season.

**Drift rule.** A window breaches when either holds:

- its slope is outside the baseline slope ± 0.5;
- its ECE exceeds the baseline ECE + 0.05.

Three consecutive breaches raise the alert. The baseline is the
forecaster's out-of-sample backtest: its pooled slope, and the mean ECE
of its own 100-game windows. Using the pooled ECE would flag every window
(see above). Live scorecards take the baseline of the matching backtest
scorecard. In simulation, a calibrated forecaster raises a false alarm in
under 5% of five-season backtests (about 2%). A forecaster that turns
overconfident halfway (log-odds × 3) is caught in over 80% of runs. Both
rates are tested.

## Verdicts

From the bootstrap intervals only:

| Verdict           | Rule                                       |
| ----------------- | ------------------------------------------ |
| insufficient data | fewer than 200 games, or no slope interval |
| overconfident     | slope interval entirely below 1            |
| underconfident    | slope interval entirely above 1            |
| well calibrated   | otherwise                                  |

The intercept is reported beside the verdict, not folded into it. An
interval above 0 adds "under-rates home"; below 0, "over-rates home".
No verdict is ever drawn from a single bin or a small segment.

## Backtest and live

Backtest scorecards (`npm run calibration:scorecards`) are walk-forward
and labelled `backtest`. Live scorecards (`npm run calibration:score-live`)
score forecasts that were recorded before kickoff. They are labelled
`live`, written to separate runs, and never pooled with a backtest.

Live forecasts live in `live_model_forecasts` (migration 0040):

- The database stamps the recording time with its own clock, whatever
  the client sends.
- An insert at or after kickoff is refused.
- UPDATE, DELETE and TRUNCATE are refused.

Outcomes are insert-only. At scoring time these are excluded and
counted, never dropped silently:

- games still pending
- ties
- games whose kickoff moved by more than 15 minutes after the forecast
  (rescheduled or postponed)
- any row stamped at or after the actual kickoff

## Where the code is

| What                                                 | File                                                                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Brier, log loss, accuracy, skill, AUC, paired losses | `scores.ts`                                                                                              |
| Murphy decomposition                                 | `decomposition.ts`                                                                                       |
| Bins, Wilson, ECE, MCE, sharpness                    | `reliability.ts`                                                                                         |
| Slope, intercept, Fisher errors                      | `logistic.ts`                                                                                            |
| Spiegelhalter                                        | `spiegelhalter.ts`                                                                                       |
| Bootstrap, generator                                 | `bootstrap.ts`, `random.ts`                                                                              |
| Segments, rolling, drift, verdict                    | `segments.ts`, `rolling.ts`, `verdict.ts`                                                                |
| Scorecard, comparison, same games, report            | `scorecard.ts`, `comparison.ts`, `same-games.ts`, `scorecard-md.ts`, `scorecard-svg.ts`, `run-writer.ts` |
| Live recording and scoring                           | `live.ts`, `live-store.ts`, scripts `calibration-record-live.ts`, `calibration-score-live.ts`            |
