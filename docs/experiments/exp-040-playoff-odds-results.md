# EXP-040: accuracy of the simulated NFL playoff odds, results

**Registration:** `docs/experiments/exp-040-playoff-odds-preregistration.md`, first on `main` at `9ba711c8` (2026-12-19 03:26:37Z, #540); Amendment 1 (pre-run: pinned inputs, fit failure rule, prior use of the seasons) at `7f710141` (11:35:41Z, #545).
**Run:** once, 2026-12-19 11:35:55Z, from a clean checkout of `main` at `7f710141` (no uncommitted changes under `server/src`). Timing check: pass. No database, no network.
**Dataset:** the committed game fixture, sha256 `793ba265a4a1c2810f7cb7ed23cdb4d3bad5e6f8c3feb232eb96e09e5b9baac7`, 1,615 games.
**Code under test:** `playoff-sim.ts` and `playoff-sim-input.ts` at `5988ba1e`, `nfl-tiebreak.ts` at `5d8d044b`, `forecast/elo.ts` at `51f761ce`. Harness and script at `7f710141`.
**Artifact:** `docs/experiments/exp-040-artifacts/exp-040-result.json` (config, seeds, every run, all 800 forecasts with outcomes, the full analysis).

## Verdict

**The hypothesis is not supported. The Elo-driven playoff odds are not shown to be more accurate than the coin-flip simulation, and they are overconfident.**

| Question                                                             | Result                                                                                                                                 |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| H1: Elo odds more accurate than coin-flip odds (making the playoffs) | **Inconclusive.** d = +0.0064 Brier (Elo slightly worse), 95% interval [−0.0075, +0.0221], p = 0.43; Elo was better in 3 of 5 seasons. |
| Calibration of the Elo odds                                          | **Overconfident.** Slope 0.70, 95% interval [0.58, 0.90], entirely below 1; calibration error 0.057 against a limit of 0.05.           |

Both simulations are far better than giving every team the base rate (Brier 0.142 and 0.135 against 0.246), so the standings and the schedule, run through the tiebreak engine, carry most of the information. Adding Elo team strength on top did not measurably improve the playoff odds in these five seasons.

## H1 in full

d = mean Brier(Elo) − mean Brier(coin flip) over 800 forecasts (5 seasons × 5 checkpoints × 32 teams), cluster bootstrap over 10 season-conferences, 10,000 resamples.

| Measure                                |                                                   Value |
| -------------------------------------- | ------------------------------------------------------: |
| d                                      |                                               +0.006446 |
| 95% interval                           |                                  [−0.007458, +0.022061] |
| Two-sided p                            |                                                  0.4258 |
| Seasons with d below zero              |                               3 of 5 (2022, 2023, 2024) |
| Registered conditions for "Elo better" | p ≤ 0.05, d ≤ −0.005, at least 4 of 5 seasons: none met |

The interval spans the practical threshold on both sides (−0.005 and +0.005), so this run can say neither that Elo helps nor that it hurts.

## Calibration of the Elo odds in full

| Forecast band | Forecasts | Mean forecast | Share that qualified |
| ------------- | --------: | ------------: | -------------------: |
| Under 5%      |       201 |          1.0% |                 2.5% |
| 5–25%         |       144 |         13.3% |                27.1% |
| 25–75%        |       219 |         50.4% |                47.0% |
| 75–95%        |       113 |         85.7% |                77.0% |
| Over 95%      |       123 |         98.7% |                94.3% |

Calibration error over the bands 0.0570. Logistic fit: intercept −0.040, slope 0.700, slope interval [0.580, 0.896] from 10,000 cluster resamples, none of which failed to fit. The amendment's failure rule was therefore not needed.

In plain terms the Elo odds are too extreme at both ends: teams given about 13% made the playoffs 27% of the time, and teams given about 99% made it 94% of the time.

## Descriptive tables (not tested)

"Base rate" gives every team the share that reach the target (7/16, 1/4, 1/16).

**Making the playoffs** (Brier; lower is better)

|               |    Elo | Coin flip | Base rate | Elo − coin flip |
| ------------- | -----: | --------: | --------: | --------------: |
| All 800       | 0.1418 |    0.1353 |    0.2461 |         +0.0064 |
| After week 3  | 0.1952 |    0.1961 |    0.2461 |         -0.0010 |
| After week 6  | 0.1542 |    0.1535 |    0.2461 |         +0.0007 |
| After week 9  | 0.1520 |    0.1375 |    0.2461 |         +0.0146 |
| After week 12 | 0.1266 |    0.1164 |    0.2461 |         +0.0102 |
| After week 15 | 0.0807 |    0.0731 |    0.2461 |         +0.0076 |
| 2021          | 0.1684 |    0.1492 |    0.2461 |         +0.0192 |
| 2022          | 0.1216 |    0.1332 |    0.2461 |         -0.0116 |
| 2023          | 0.1575 |    0.1589 |    0.2461 |         -0.0014 |
| 2024          | 0.0898 |    0.1055 |    0.2461 |         -0.0158 |
| 2025          | 0.1715 |    0.1297 |    0.2461 |         +0.0418 |

**Winning the division** (Brier; lower is better)

|               |    Elo | Coin flip | Base rate | Elo − coin flip |
| ------------- | -----: | --------: | --------: | --------------: |
| All 800       | 0.1249 |    0.1271 |    0.1875 |         -0.0022 |
| After week 3  | 0.1651 |    0.1719 |    0.1875 |         -0.0068 |
| After week 6  | 0.1174 |    0.1302 |    0.1875 |         -0.0128 |
| After week 9  | 0.1419 |    0.1396 |    0.1875 |         +0.0022 |
| After week 12 | 0.1299 |    0.1233 |    0.1875 |         +0.0066 |
| After week 15 | 0.0702 |    0.0704 |    0.1875 |         -0.0002 |
| 2021          | 0.0994 |    0.1122 |    0.1875 |         -0.0128 |
| 2022          | 0.0960 |    0.1126 |    0.1875 |         -0.0165 |
| 2023          | 0.1461 |    0.1480 |    0.1875 |         -0.0019 |
| 2024          | 0.0904 |    0.1195 |    0.1875 |         -0.0290 |
| 2025          | 0.1924 |    0.1432 |    0.1875 |         +0.0492 |

**Top seed** (Brier; lower is better)

|               |    Elo | Coin flip | Base rate | Elo − coin flip |
| ------------- | -----: | --------: | --------: | --------------: |
| All 800       | 0.0380 |    0.0415 |    0.0586 |         -0.0035 |
| After week 3  | 0.0559 |    0.0563 |    0.0586 |         -0.0003 |
| After week 6  | 0.0491 |    0.0508 |    0.0586 |         -0.0017 |
| After week 9  | 0.0330 |    0.0419 |    0.0586 |         -0.0089 |
| After week 12 | 0.0343 |    0.0381 |    0.0586 |         -0.0038 |
| After week 15 | 0.0176 |    0.0204 |    0.0586 |         -0.0028 |
| 2021          | 0.0450 |    0.0491 |    0.0586 |         -0.0041 |
| 2022          | 0.0217 |    0.0314 |    0.0586 |         -0.0098 |
| 2023          | 0.0474 |    0.0462 |    0.0586 |         +0.0012 |
| 2024          | 0.0253 |    0.0299 |    0.0586 |         -0.0046 |
| 2025          | 0.0507 |    0.0509 |    0.0586 |         -0.0002 |

Log loss over all 800 (forecasts clipped to 0.5%–99.5%): making the playoffs, Elo 0.432, coin flip 0.410, base rate 0.685; division, 0.394, 0.381, 0.562; top seed, 0.128, 0.146, 0.234.

Things the tables show, none of them tested:

- For making the playoffs, Elo is level with the coin flip early (weeks 3 and 6) and worse from week 9 on.
- 2025 and 2021 are the seasons where Elo loses; 2022 and 2024 are where it wins. 2025 is the season this Elo had been looked at before (Amendment 1); setting it aside leaves d at about −0.002 over four seasons, still nowhere near the threshold. That four-season figure was not registered and is given only because the registration said the table would let a reader set 2025 aside.
- For the top seed, Elo has the lower Brier in four of five seasons and overall (0.038 against 0.042). For the division title the two are level overall.
- A place among seeds 1–8 came down to a points step or a coin toss in at most 0.2% of simulated seasons at any checkpoint (0.05% on average), so the nominal scores given to simulated games did not matter.

## Reading the result (interpretation, not tested)

- **Why the Elo odds are overconfident.** The simulation holds each team's rating fixed for the rest of the season and treats it as known exactly. Real strength is uncertain and moves, and a rating built on a few games is noisy, so the simulated spread of outcomes is too narrow. The coin flip has the opposite fault (every remaining game 50%), which happens to act as a hedge. This is the likely cause, not a demonstrated one.
- **This does not say Elo carries no information about games.** Earlier work found it does, at game level. It says that turning these ratings into playoff odds this way does not beat the schedule-only baseline.
- **Ten clusters is few.** The interval is wide and, on so few clusters, probably too narrow. Five more seasons could move the point estimate either way.

## Consequences (as registered)

- **The Elo playoff odds are unvalidated and overconfident, and should be described that way.** That includes the 2026 production table of 2026-12-19: its near-certain and long-shot figures are probably too extreme.
- **The coin-flip simulation remains usable** for questions that depend only on the standings and the schedule.
- **No correction is fitted.** Shrinking the odds, or adding rating uncertainty to the simulation, would be a new model and needs a new registration. No re-run with other settings.
- **No production change, nothing shown to users, no model promoted.** The market stays the served forecast (D-163, D-178).

## Prospective record

`docs/experiments/exp-040-artifacts/2026-week15-forecast.json` (the 2026 production forecast of 2026-12-19) is unchanged and is to be scored against the final 2026 standings after week 18, in January 2027.

## Deviations

None from the registration as amended before the run. Thresholds, model settings, checkpoints and criteria are as registered; the evaluation was executed once.
