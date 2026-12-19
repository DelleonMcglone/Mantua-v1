# EXP-042: Elo for the division title and the top seed, results

**Registration:** `docs/experiments/exp-042-division-topseed-preregistration.md`, first on `main` at 2026-12-19 13:17:09Z (#562); Amendment 1 (data pinned, reference script fix) merged with the harness before the run (#564).
**Run:** once, 2026-12-19 13:31:04Z, from a clean checkout of `main` at `108ec28e` (no uncommitted changes under `server/src`). Timing check: pass. No database, no network.
**Data:** `fixtures/nfl-games-2001-2005.csv` (sha256 `f9b052f2…5e86c`, 1,327 games) and `fixtures/nfl-final-standings-2002-2005.nflseedr.csv` (sha256 `0685a333…c05f1`, nflseedR 2.1.0). Holdout `nfl-division-topseed-2002-2005`, read for a verdict this once and now spent.
**Artifact:** `docs/experiments/exp-042-artifacts/exp-042-result.json` (config, seeds, hashes, checks, every run, all 640 forecasts with outcomes, the full analysis).

## Verdict

| Question                                                                           | Result                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1: Elo odds of winning the division more accurate than the coin-flip simulation's | **Elo better, by the registered test.** d = −0.0084 Brier, 95% interval [−0.0149, −0.0024], p = 0.005, Holm-adjusted 0.011; lower in 4 of 4 seasons; larger than the practical size (0.00375). |
| H2: Elo odds of the top seed more accurate                                         | **Inconclusive.** d = −0.0015, interval [−0.0070, +0.0046], adjusted p = 0.60; lower in 2 of 4 seasons.                                                                                        |

**H1 passes every registered condition, and it should still be held loosely.** The registered sensitivity check, the same difference with one cluster per season and division (32 clusters), gives a much wider interval, [−0.0204, +0.0041], p = 0.18. With only eight clusters the registered bootstrap is coarse and very probably understates the uncertainty. The fair reading is: a result in the expected direction in every season, on a small sample, that agrees with what 2011–2019 showed untested; not a settled finding.

## The two tests in full

d = mean Brier(Elo) − mean Brier(coin flip), 640 forecasts (4 seasons × 5 checkpoints × 32 teams), cluster bootstrap over 8 season-conferences, 10,000 resamples, seed 20261224.

|                           |   H1: division title |         H2: top seed |
| ------------------------- | -------------------: | -------------------: |
| d                         |             −0.00842 |             −0.00150 |
| 95% interval              | [−0.01487, −0.00240] | [−0.00701, +0.00455] |
| p, unadjusted             |               0.0054 |               0.6003 |
| p, Holm-adjusted          |               0.0108 |               0.6003 |
| Practical size required   |              0.00375 |              0.00117 |
| Seasons with d below zero |               4 of 4 |               2 of 4 |
| Verdict                   |           Elo better |         inconclusive |

d by season, H1: 2002 −0.0121, 2003 −0.0057, 2004 −0.0133, 2005 −0.0026.
d by season, H2: 2002 −0.0036, 2003 +0.0032, 2004 +0.0001, 2005 −0.0057.

**Sensitivity for H1 (registered, decides nothing):** clusters = season-division, 32 clusters: d = −0.00842, interval [−0.02039, +0.00410], p = 0.177. The registration expected this version to be the less conservative one. It is the more conservative one here, which says the division-level variation is larger than the eight conference clusters capture.

## Checks on the outcomes

- The tiebreak engine's division winners and top seeds equal nflseedR's in all four seasons.
- nflseedR's top six per conference equal the teams that played a postseason game in all four seasons. No season is suspect, so no second analysis was needed.
- A points step or coin toss decided a place among the top seeds in at most 0.36% of simulated seasons at any checkpoint.

## Calibration of the Elo odds (descriptive, criteria declared)

**Division title:** calibrated within what this sample can show. Slope 0.843 [0.613, 1.265], intercept -0.103, calibration error 0.0206, failed fits 0 of 10,000.

| Forecast band | Forecasts | Mean forecast | Share that happened |
| ------------- | --------: | ------------: | ------------------: |
| Under 5%      |       298 |          0.8% |                3.0% |
| 5–25%         |       114 |         12.2% |               11.4% |
| 25–75%        |       147 |         47.0% |               44.2% |
| 75–95%        |        44 |         86.3% |               84.1% |
| Over 95%      |        37 |         99.0% |               97.3% |

**Top seed:** calibrated within what this sample can show. Slope 0.908 [0.666, 1.374], intercept -0.221, calibration error 0.0163, failed fits 0 of 10,000.

| Forecast band | Forecasts | Mean forecast | Share that happened |
| ------------- | --------: | ------------: | ------------------: |
| Under 5%      |       490 |          0.5% |                1.4% |
| 5–25%         |       102 |         12.9% |                9.8% |
| 25–75%        |        41 |         44.0% |               39.0% |
| 75–95%        |         5 |         90.2% |              100.0% |
| Over 95%      |         2 |        100.0% |              100.0% |

Both pass the declared criteria, but the slope intervals are wide (four seasons), so "calibrated" here means only that this sample cannot show otherwise. The point slopes are below 1, the same direction as the overconfidence found for making the playoffs.

## Descriptive tables (not tested)

**Winning the division (H1)** (Brier; lower is better)

|               |    Elo | Coin flip | Base rate | Elo − coin flip |
| ------------- | -----: | --------: | --------: | --------------: |
| All 640       | 0.0962 |    0.1047 |    0.1875 |         -0.0084 |
| After week 3  | 0.1613 |    0.1676 |    0.1875 |         -0.0063 |
| After week 6  | 0.1332 |    0.1426 |    0.1875 |         -0.0094 |
| After week 9  | 0.0887 |    0.0997 |    0.1875 |         -0.0110 |
| After week 12 | 0.0614 |    0.0706 |    0.1875 |         -0.0091 |
| After week 15 | 0.0365 |    0.0428 |    0.1875 |         -0.0063 |
| 2002          | 0.1128 |    0.1249 |    0.1875 |         -0.0121 |
| 2003          | 0.1180 |    0.1238 |    0.1875 |         -0.0057 |
| 2004          | 0.0759 |    0.0891 |    0.1875 |         -0.0133 |
| 2005          | 0.0782 |    0.0808 |    0.1875 |         -0.0026 |

**Top seed (H2)** (Brier; lower is better)

|               |    Elo | Coin flip | Base rate | Elo − coin flip |
| ------------- | -----: | --------: | --------: | --------------: |
| All 640       | 0.0389 |    0.0404 |    0.0586 |         -0.0015 |
| After week 3  | 0.0546 |    0.0567 |    0.0586 |         -0.0021 |
| After week 6  | 0.0540 |    0.0535 |    0.0586 |         +0.0005 |
| After week 9  | 0.0461 |    0.0461 |    0.0586 |         -0.0001 |
| After week 12 | 0.0318 |    0.0323 |    0.0586 |         -0.0006 |
| After week 15 | 0.0082 |    0.0135 |    0.0586 |         -0.0053 |
| 2002          | 0.0478 |    0.0514 |    0.0586 |         -0.0036 |
| 2003          | 0.0593 |    0.0562 |    0.0586 |         +0.0032 |
| 2004          | 0.0272 |    0.0271 |    0.0586 |         +0.0001 |
| 2005          | 0.0213 |    0.0270 |    0.0586 |         -0.0057 |

**Finishing as seed 1 to 6 (not tested)** (Brier; lower is better)

|         |    Elo | Coin flip | Base rate | Elo − coin flip |
| ------- | -----: | --------: | --------: | --------------: |
| All 640 | 0.1157 |    0.1211 |    0.2344 |         -0.0055 |
| 2002    | 0.1969 |    0.1821 |    0.2344 |         +0.0148 |
| 2003    | 0.1096 |    0.1118 |    0.2344 |         -0.0022 |
| 2004    | 0.0738 |    0.0905 |    0.2344 |         -0.0167 |
| 2005    | 0.0824 |    0.1002 |    0.2344 |         -0.0179 |

Log loss (clipped to 0.5%–99.5%): division, Elo 0.305, coin flip 0.325, base rate 0.562; top seed, 0.143, 0.145, 0.234; seed 1 to 6, 0.355, 0.368, 0.662.

- For the division title, Elo is ahead at every checkpoint, by 0.006 to 0.011.
- For the top seed, the two are level until week 15.
- Seed 1 to 6 (the EXP-040 question, a third look): d = −0.0055, interval [−0.0204, +0.0080], p = 0.46. Inconclusive again.

## The three samples side by side (only the last column is a test)

Brier, Elo − coin flip:

|                     | 2021–2025 (EXP-040, untested) | 2011–2019 (EXP-041, untested) | 2002–2005 (this test) |
| ------------------- | ----------------------------: | ----------------------------: | --------------------: |
| Division title      |                       −0.0022 |                       −0.0113 |           **−0.0084** |
| Top seed            |                       −0.0035 |                       −0.0036 |               −0.0015 |
| Making the playoffs |                       +0.0064 |                       −0.0030 |               −0.0055 |

The division-title difference has the same sign in all three samples and in 16 of 18 seasons. That consistency is the most persuasive thing here, and most of it was seen before this test was designed, so it is not independent confirmation.

## Reading the result (interpretation, not tested)

- A division race is four teams playing each other twice, so relative strength inside the division matters and the remaining schedule discriminates less; that may be why Elo helps there more than at the conference-wide cut line. This is a guess.
- The size is modest: about 8% of the coin-flip simulation's Brier score for the division title.
- Nothing here compares to a market. There is no market benchmark for these odds in the repository.

## Consequences (as registered)

- **No production change, nothing shown to users, no model promoted.** A pass on this test does not approve a signal (D-163); the market stays the served forecast (D-178).
- The fixed-rating Elo simulation has one small pre-registered result in its favour for division titles and none for the top seed or for making the playoffs. It remains research code.
- The holdout is spent. No untouched historical NFL seasons with the present divisions remain outside the vault, so further evidence has to be prospective: the 2026 season, whose week-15 Elo forecast is already stored (it includes division-title and top-seed odds), and later seasons.
- No re-run with other settings.

## Deviations

None from the registration as amended before the run. Thresholds, seeds, checkpoints and criteria are as registered; the evaluation was executed once.
