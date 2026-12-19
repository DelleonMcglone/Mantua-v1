# EXP-037: Glicko-2 vs schedule-league Elo, results

**Pre-registration:** `docs/experiments/exp-037-glicko-preregistration.md`, on `main` at `1c021d7e` (2026-12-19 01:37:53Z, #514).
**Run:** 2026-12-19 01:50:16Z, workflow `glicko-study` run 50427701296 on `main` at `11b2c0f6` (code from #518). Timing check (`lib/gate/prereg.ts`): pass. Production `team_game_stats` was read in one READ ONLY transaction; nothing was written.
**Artifact:** `docs/experiments/exp-037-artifacts/exp-037-result.json` (config, seed 20261219, 2,000 resamples, every count below).

## Verdict

**Glicko-2 is not better than the current Elo in any league, and it is worse in nine of fourteen.** The early-season hypothesis is not supported either. No Glicko-2 shadow version is added, and nothing changes in production or on screen.

| Outcome                                        | Tests                                                                                                |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Glicko-2 better                                | none                                                                                                 |
| Glicko-2 worse (Holm p ≤ 0.05 and d ≥ +0.0005) | MLB, NHL, men's college basketball, EPL, La Liga, Bundesliga, Serie A, Ligue 1, Liga MX              |
| Inconclusive                                   | NBA, WNBA, college football, women's college basketball, Champions League, **early season (pooled)** |
| Not tested (under 300 scored games)            | MLS (43), Europa League (277)                                                                        |

## Confirmatory family (day-clustered bootstrap, Holm across 15 tests, α = 0.05)

d = mean Brier(Glicko-2) − Brier(Elo). Negative would favour Glicko-2.

| Test         | Scored games | Day clusters |       d | 95% interval       |     p | p (Holm) | Verdict        |
| ------------ | -----------: | -----------: | ------: | ------------------ | ----: | -------: | -------------- |
| H-nba        |       12,844 |        2,099 | +0.0005 | [−0.0013, +0.0024] |  0.61 |     1.00 | inconclusive   |
| H-wnba       |        2,341 |          961 | +0.0045 | [−0.0004, +0.0093] | 0.073 |     0.36 | inconclusive   |
| H-mlb        |       22,834 |        1,716 | +0.0139 | [+0.0118, +0.0160] | 0.001 |    0.015 | Glicko-2 worse |
| H-nhl        |       13,157 |        2,157 | +0.0172 | [+0.0140, +0.0204] | 0.001 |    0.015 | Glicko-2 worse |
| H-ncaaf      |        8,596 |          825 | +0.0030 | [+0.0000, +0.0060] | 0.047 |     0.28 | inconclusive   |
| H-ncaam      |       56,842 |        1,426 | +0.0025 | [+0.0017, +0.0034] | 0.001 |    0.015 | Glicko-2 worse |
| H-ncaaw      |       51,917 |        1,380 | −0.0000 | [−0.0010, +0.0009] |  0.91 |     1.00 | inconclusive   |
| H-epl        |        3,655 |        1,127 | +0.0083 | [+0.0033, +0.0133] | 0.003 |    0.021 | Glicko-2 worse |
| H-laliga     |        3,693 |        1,348 | +0.0172 | [+0.0126, +0.0216] | 0.001 |    0.015 | Glicko-2 worse |
| H-bundesliga |        2,964 |          975 | +0.0140 | [+0.0086, +0.0197] | 0.001 |    0.015 | Glicko-2 worse |
| H-seriea     |        3,629 |        1,149 | +0.0107 | [+0.0064, +0.0157] | 0.001 |    0.015 | Glicko-2 worse |
| H-ligue1     |        3,351 |        1,009 | +0.0136 | [+0.0087, +0.0185] | 0.001 |    0.015 | Glicko-2 worse |
| H-ligamx     |        1,195 |          491 | +0.0205 | [+0.0098, +0.0326] | 0.001 |    0.015 | Glicko-2 worse |
| H-ucl        |          420 |          140 | +0.0086 | [−0.0132, +0.0319] |  0.45 |     1.00 | inconclusive   |
| **H-early**  |       60,790 |        5,065 | +0.0010 | [−0.0001, +0.0021] | 0.081 |     0.36 | inconclusive   |

p = 0.001 is the smallest value 2,000 resamples can give: no resampled mean fell on the other side of zero.

## Data

| League                 | Source             | Finals read | In window | Scored | Ties | No forecast | Extra-time games in window |
| ---------------------- | ------------------ | ----------: | --------: | -----: | ---: | ----------: | -------------------------: |
| NBA                    | sdv-hoopr-nba      |      41,511 |    12,862 | 12,844 |    0 |          18 |                          0 |
| WNBA                   | sdv-wehoop-wnba    |       5,513 |     2,388 |  2,341 |    0 |          47 |                          0 |
| MLB                    | retrosheet         |     235,291 |    22,850 | 22,834 |    1 |          15 |                          0 |
| NHL                    | sdv-fastrhockey    |      21,908 |    13,187 | 13,157 |    0 |          30 |                          0 |
| College football       | sdv-cfbfastr-espn  |      18,436 |     8,727 |  8,596 |    0 |         131 |                          0 |
| College basketball (M) | sdv-hoopr-mbb      |     125,404 |    59,021 | 56,842 |    0 |       2,179 |                          0 |
| College basketball (W) | sdv-wehoop-wbb     |      68,002 |    54,020 | 51,917 |   18 |       2,085 |                          0 |
| MLS                    | openfootball-other |         164 |       164 |     43 |    0 |         121 |                          0 |
| EPL                    | openfootball       |       6,080 |     3,800 |  3,655 |    0 |         145 |                          0 |
| La Liga                | openfootball       |       5,320 |     3,800 |  3,693 |    0 |         107 |                          0 |
| Bundesliga             | openfootball       |       4,896 |     3,060 |  2,964 |    0 |          96 |                          0 |
| Serie A                | openfootball       |       4,930 |     3,790 |  3,629 |    0 |         161 |                          0 |
| Ligue 1                | openfootball       |       4,236 |     3,476 |  3,351 |    0 |         125 |                          0 |
| Liga MX                | openfootball-other |       1,291 |     1,291 |  1,195 |    0 |          96 |                          1 |
| Champions League       | openfootball-other |       1,307 |       682 |    420 |    0 |         262 |                          5 |
| Europa League          | openfootball-other |         815 |       815 |    277 |    0 |         538 |                         22 |

Every source passed `assertUse(source, "model_training")`; none was refused. "No forecast" means either side had fewer finals than the league's minimum, for both models alike. Soccer scores are the stored 90-minute result, so the extra-time games are scored on their 90-minute result (usually a draw), as the pre-registration said; their count is shown.

## Descriptive (not tested)

| League                 | Brier Elo | Brier Glicko-2 | Log loss Elo | Log loss Glicko-2 | Calibration slope Elo | Slope Glicko-2 | ECE Elo | ECE Glicko-2 | Mean RD |
| ---------------------- | --------: | -------------: | -----------: | ----------------: | --------------------: | -------------: | ------: | -----------: | ------: |
| NBA                    |    0.4480 |         0.4485 |       0.6440 |            0.6415 |                  0.66 |           0.74 |   0.066 |        0.057 |      90 |
| WNBA                   |    0.4327 |         0.4372 |       0.6252 |            0.6309 |                  0.77 |           0.72 |   0.058 |        0.053 |     112 |
| MLB                    |    0.4848 |         0.4987 |       0.6777 |            0.6932 |                  0.88 |           0.46 |   0.007 |        0.056 |      72 |
| NHL                    |    0.4779 |         0.4951 |       0.6705 |            0.6902 |                  1.08 |           0.49 |   0.011 |        0.057 |      87 |
| College football       |    0.3717 |         0.3746 |       0.5523 |            0.5547 |                  1.43 |           1.11 |   0.055 |        0.041 |     172 |
| College basketball (M) |    0.3672 |         0.3697 |       0.5453 |            0.5479 |                  1.10 |           1.03 |   0.020 |        0.025 |     125 |
| College basketball (W) |    0.3388 |         0.3388 |       0.5088 |            0.5086 |                  1.27 |           1.18 |   0.037 |        0.023 |     126 |
| EPL                    |    0.5771 |         0.5855 |       0.9714 |            0.9852 |                  1.07 |           0.75 |   0.025 |        0.043 |     119 |
| La Liga                |    0.5872 |         0.6044 |       0.9863 |            1.0101 |                  1.11 |           0.75 |   0.031 |        0.040 |     119 |
| Bundesliga             |    0.5967 |         0.6107 |       0.9991 |            1.0208 |                  1.05 |           0.66 |   0.030 |        0.047 |     121 |
| Serie A                |    0.5829 |         0.5937 |       0.9797 |            0.9955 |                  1.13 |           0.79 |   0.049 |        0.050 |     119 |
| Ligue 1                |    0.6003 |         0.6139 |       1.0050 |            1.0250 |                  1.06 |           0.71 |   0.032 |        0.049 |     119 |
| Liga MX                |    0.6092 |         0.6297 |       1.0168 |            1.0469 |                  1.07 |           0.50 |   0.024 |        0.063 |     130 |
| Champions League       |    0.5898 |         0.5984 |       0.9895 |            0.9999 |                  2.27 |           0.68 |   0.091 |        0.076 |     199 |

Brier here is the two-sided (multi-class) form, so a coin flip scores 0.50 in two-way leagues.

Early-season games only (Brier, Elo → Glicko-2): men's college basketball 0.3289 → 0.3269 and women's 0.3342 → 0.3278 lean toward Glicko-2; every other league leans toward Elo (for example MLB 0.4896 → 0.5235, NHL 0.4837 → 0.5134). Pooled, the difference is +0.0010 and inconclusive.

## Reading the result (interpretation, not tested)

1. **Where Glicko-2 loses badly, it is overconfident.** In MLB, the NHL and soccer its calibration slope is about 0.45–0.8, meaning its probabilities sit too far from 50%. The Elo models for those leagues use small, sport-specific step sizes (K = 4 for MLB, 6 for the NHL). Glicko-2's standard constants settle at a rating deviation of roughly 70–130 points, which moves ratings much faster than that after each game. In low-signal sports that reads noise as strength. This is the published method with its standard constants, as pre-registered; tuning them would be a new model and a new registration.
2. **The pre-registered expectation was half right.** It said Glicko-2 would be "no better and probably worse" overall, and that held. It expected the damage in high-scoring sports because Glicko-2 ignores margin of victory; in fact the NBA is level, and the large losses are in low-scoring, high-noise sports for the reason above.
3. **The one hint of value** is early-season college basketball, where teams' ratings are least certain. It is descriptive only, pooled early-season is inconclusive, and it would need its own pre-registered design (the decision rule already says so).

## What it means

- **No Glicko-2 shadow version.** The decision rule adds one only for a league where Glicko-2 is better; there is none.
- **The Elote package (open-source audit candidate) is not needed for Glicko-2.** The method was implemented in about 290 lines of TypeScript and has now been tested. TrueSkill and Bradley-Terry remain untested and would be separate entries, and this result gives no reason to prioritise them.
- **Elo's own calibration is uneven** (slope 0.66 in the NBA, 1.43 in college football). That is a finding about the current shadow model, already visible to rule v2's calibration check, and not something this study changes.

## Deviations from the pre-registration

None. Data, window, models, constants, metric, bootstrap, seed, family, threshold and decision rule are as registered.
