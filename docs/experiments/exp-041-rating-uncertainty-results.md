# EXP-041: rating uncertainty in the NFL playoff simulation, results

**Registration:** `docs/experiments/exp-041-rating-uncertainty-preregistration.md`, first on `main` at `588f95d6` (2026-12-19 12:08:04Z, #550). Amendment 1 (σ frozen at 150, #555) and Amendment 2 (test data pinned, #557) were both merged before the Stage 2 run.
**Stage 2 run:** once, 2026-12-19 12:41:06Z, from a clean checkout of `main` at `0fc02e8b` (no uncommitted changes under `server/src`). Timing check: pass. No database, no network.
**Test data:** `fixtures/nfl-games-2010-2019.csv`, sha256 `f5841f354602bf76e0cd200aa0d2eb7dcba83679e69f281a7f9445f7347a7d99`, 2,670 games. Holdout `nfl-playoff-odds-2011-2019`, read for a verdict this once and now spent.
**Artifacts:** `docs/experiments/exp-041-artifacts/exp-041-stage1-grid.json` (Stage 1) and `exp-041-result.json` (Stage 2: config, seeds, engine check, every run, all 1,440 forecasts with outcomes, the full analysis).

## Verdict

**Not supported.** Adding a spread of 150 Elo points to each team's rating did not measurably improve the playoff odds on the sealed seasons, and it over-corrected: the odds went from overconfident to underconfident.

| Question                                                        | Result                                                                                                                                                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| H1: Elo with spread more accurate than fixed Elo                | **Inconclusive.** d = −0.0019 Brier, 95% interval [−0.0053, +0.0016], p = 0.27 (Holm-adjusted 0.27); better in 5 of 9 seasons (7 needed).                                                  |
| H2: Elo with spread more accurate than the coin-flip simulation | **Inconclusive.** d = −0.0049, interval [−0.0097, −0.0001], p = 0.044, Holm-adjusted 0.088; better in 7 of 9 seasons. Misses on the adjusted p and, narrowly, on the 0.005 size threshold. |
| Calibration of Elo with spread                                  | **Underconfident.** Slope 1.18, interval [1.03, 1.38], entirely above 1. Calibration error 0.014, within the 0.05 limit.                                                                   |
| Overall reading (fixed in the registration)                     | **Not supported** (H1 is not "better").                                                                                                                                                    |

All three simulations are again far better than the base rate (Brier 0.118, 0.120 and 0.123 against 0.234).

## The two tests in full

d = difference in mean Brier score on finishing as seed 1 to 6, 1,440 forecasts (9 seasons × 5 checkpoints × 32 teams), cluster bootstrap over 18 season-conferences, 10,000 resamples, seed 20261222.

|                           | H1: spread − fixed Elo | H2: spread − coin flip |
| ------------------------- | ---------------------: | ---------------------: |
| d                         |              −0.001910 |              −0.004880 |
| 95% interval              | [−0.005270, +0.001620] | [−0.009670, −0.000110] |
| p, unadjusted             |                 0.2670 |                 0.0440 |
| p, Holm-adjusted          |                 0.2670 |                 0.0880 |
| Seasons with d below zero |                 5 of 9 |                 7 of 9 |
| Verdict                   |           inconclusive |           inconclusive |

d by season, H1: 2011 +0.0033, 2012 −0.0086, 2013 −0.0046, 2014 +0.0049, 2015 −0.0050, 2016 −0.0049, 2017 +0.0038, 2018 −0.0074, 2019 +0.0014.
d by season, H2: 2011 −0.0075, 2012 −0.0003, 2013 −0.0060, 2014 −0.0133, 2015 −0.0109, 2016 +0.0021, 2017 +0.0064, 2018 −0.0119, 2019 −0.0026.

H2 is the nearest miss: unadjusted it would pass α, but two tests were registered and the correction is part of the design; and the size, 0.0049, is just under the 0.005 the registration required. It is reported as inconclusive, not as a near-pass.

## Calibration

**Elo with spread (σ = 150), the model under test:** underconfident. Slope 1.180 [1.025, 1.379], intercept 0.051, calibration error 0.0139, failed fits 0 of 10,000.

| Forecast band | Forecasts | Mean forecast | Share that qualified |
| ------------- | --------: | ------------: | -------------------: |
| Under 5%      |       317 |          0.9% |                 0.6% |
| 5–25%         |       328 |         14.0% |                11.9% |
| 25–75%        |       534 |         47.4% |                47.0% |
| 75–95%        |       143 |         84.8% |                90.9% |
| Over 95%      |       118 |         98.9% |               100.0% |

**Fixed Elo (not tested):** overconfident. Slope 0.788 [0.694, 0.908], intercept -0.063, calibration error 0.0306, failed fits 0 of 10,000.

| Forecast band | Forecasts | Mean forecast | Share that qualified |
| ------------- | --------: | ------------: | -------------------: |
| Under 5%      |       454 |          0.9% |                 3.5% |
| 5–25%         |       273 |         13.2% |                16.8% |
| 25–75%        |       373 |         49.6% |                46.1% |
| 75–95%        |       159 |         85.7% |                81.8% |
| Over 95%      |       181 |         98.8% |                97.2% |

**Coin flip (not tested):** underconfident. Slope 1.279 [1.092, 1.525], intercept 0.087, calibration error 0.0209, failed fits 0 of 10,000.

| Forecast band | Forecasts | Mean forecast | Share that qualified |
| ------------- | --------: | ------------: | -------------------: |
| Under 5%      |       302 |          1.0% |                 0.3% |
| 5–25%         |       295 |         14.9% |                10.5% |
| 25–75%        |       607 |         45.8% |                46.8% |
| 75–95%        |       127 |         84.4% |                90.6% |
| Over 95%      |       109 |         99.1% |               100.0% |

The spread chosen on 2021–2025 was too wide for 2011–2019. Fixed Elo is overconfident here too (slope 0.79), as it was in EXP-040 (0.70), so the direction of the fix was right; a correctly sized spread lies somewhere between 0 and 150. This run cannot say where, and choosing one now from these seasons would be fitting to the test data.

## Descriptive tables (not tested)

"Base rate" gives every team the share that reach the target (6/16, 1/4, 1/16). Division and top seed are scored against the tiebreak engine's final standings.

**Finishing as seed 1 to 6 (the tested target)** (Brier; lower is better)

|               | Elo with spread | Fixed Elo | Coin flip | Base rate |
| ------------- | --------------: | --------: | --------: | --------: |
| All 1,440     |          0.1176 |    0.1195 |    0.1225 |    0.2344 |
| After week 3  |          0.1819 |    0.1874 |    0.1975 |    0.2344 |
| After week 6  |          0.1453 |    0.1425 |    0.1554 |    0.2344 |
| After week 9  |          0.1222 |    0.1254 |    0.1231 |    0.2344 |
| After week 12 |          0.0874 |    0.0903 |    0.0894 |    0.2344 |
| After week 15 |          0.0510 |    0.0520 |    0.0469 |    0.2344 |
| 2011          |          0.1135 |    0.1102 |    0.1210 |    0.2344 |
| 2012          |          0.1403 |    0.1489 |    0.1406 |    0.2344 |
| 2013          |          0.1161 |    0.1206 |    0.1220 |    0.2344 |
| 2014          |          0.1116 |    0.1067 |    0.1249 |    0.2344 |
| 2015          |          0.1078 |    0.1128 |    0.1187 |    0.2344 |
| 2016          |          0.1278 |    0.1327 |    0.1257 |    0.2344 |
| 2017          |          0.1002 |    0.0964 |    0.0938 |    0.2344 |
| 2018          |          0.1454 |    0.1528 |    0.1573 |    0.2344 |
| 2019          |          0.0956 |    0.0942 |    0.0982 |    0.2344 |

**Winning the division** (Brier; lower is better)

|           | Elo with spread | Fixed Elo | Coin flip | Base rate |
| --------- | --------------: | --------: | --------: | --------: |
| All 1,440 |          0.0919 |    0.0904 |    0.1017 |    0.1875 |

**Top seed** (Brier; lower is better)

|           | Elo with spread | Fixed Elo | Coin flip | Base rate |
| --------- | --------------: | --------: | --------: | --------: |
| All 1,440 |          0.0355 |    0.0350 |    0.0386 |    0.0586 |

Log loss on the tested target (clipped to 0.5%–99.5%): spread 0.360, fixed Elo 0.371, coin flip 0.372, base rate 0.662.

Things the tables show, none of them tested:

- **Fixed Elo against the coin flip on new seasons** (EXP-040's question again): d = −0.0030, interval [−0.0099, +0.0036], p = 0.40; better in 6 of 9 seasons. Inconclusive again, this time leaning the other way from EXP-040 (+0.0064). Across both experiments there is no sign that fixed Elo beats the coin flip for making the playoffs.
- **By checkpoint,** the spread helps most early (week 3) and both Elo versions lose to the coin flip late (week 15: 0.051 and 0.052 against 0.047).
- **Division title and top seed:** both Elo versions beat the coin flip (division 0.092 and 0.090 against 0.102; top seed 0.035 against 0.039), and the spread adds nothing over fixed Elo there. This matches EXP-040's top-seed table and is still untested.
- **Engine check:** the tiebreak engine's final top six per conference equals the actual playoff field in all nine seasons, 2011–2019. That extends its verified range, for playoff fields only (seed order was not checked).

## Reading the result (interpretation, not tested)

- One spread for the whole season is too blunt. Stage 1 already showed the best spread differing by checkpoint and by season, and the value that fitted 2021–2025 over-corrected 2011–2019. Part of that may be the target (seven seeds in development, six in the test), which the registration flagged.
- Rating uncertainty is real (fixed Elo is overconfident in both samples), but the gain available from modelling it this simply is small next to season-to-season noise: at most a few thousandths of Brier on eighteen clusters.
- Where Elo seems to earn its place is the top of the table (division title, top seed), not the playoff cut line, which the standings and schedule mostly settle on their own.

## Consequences (as registered)

- **No model is adopted.** Neither Elo simulation is validated for playoff odds. The spread version is underconfident, the fixed version overconfident.
- **No tuning on these seasons.** 2011–2019 is spent as a holdout. A further model (a spread that shrinks through the season, ratings that update inside the simulation, a different σ) needs a new registration and different untouched data, of which little remains: the vault seasons are closed and spent, and 2002–2005 and prospective seasons are what is left.
- **No production change, nothing shown to users, no promotion.** The market stays the served forecast (D-163, D-178).
- EXP-040's stored 2026 week-15 forecast is unchanged and still to be scored in January 2027. No spread-model forecast for 2026 was stored.

## Deviations

None from the registration as amended before the run. Grid, σ, seeds, checkpoints, thresholds and criteria are as registered; each stage was executed once.
