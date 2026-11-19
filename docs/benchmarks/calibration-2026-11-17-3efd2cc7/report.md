# Calibration scorecards (run calibration-2026-11-17-3efd2cc7)

2026-11-17T02:55:30.870Z. Backtest only. Seed 20261116, 2000 bootstrap resamples per interval. Models walk-forward from 2016, scored on 2021–2025; the 2025 consensus and the Task 003 versions on 2025 only. Market reference for skill: closing line (nflverse, no vig). Definitions and verdict rules: docs/metrics.md.

## Comparison

| Forecaster                      | Kind                         | Decision       | Source   | Seasons   | Games | Brier  | Log loss | Δ Brier vs market [95%] (games) | Brier skill vs base rate | AUC   | ECE fixed | ECE equal-count | Slope [95%]       | Spiegelhalter p | Verdict         | Drift |
| ------------------------------- | ---------------------------- | -------------- | -------- | --------- | ----- | ------ | -------- | ------------------------------- | ------------------------ | ----- | --------- | --------------- | ----------------- | --------------- | --------------- | ----- |
| sportsbook consensus            | market                       | kickoff − 1 h  | backtest | 2025      | 284   | 0.2116 | 0.6089   | 0.0007 [-0.0003, 0.0017] (284)  | 0.150                    | 0.721 | 0.0484    | 0.0434          | 1.01 [0.73, 1.35] | 0.902           | well calibrated | —     |
| sportsbook consensus            | market                       | kickoff − 24 h | backtest | 2025      | 284   | 0.2118 | 0.6097   | 0.0009 [-0.0011, 0.0030] (284)  | 0.150                    | 0.719 | 0.0472    | 0.0339          | 1.02 [0.73, 1.36] | 0.981           | well calibrated | —     |
| v_fix_structural                | estimator version (Task 003) | kickoff − 1 h  | backtest | 2025      | 284   | 0.2191 | 0.6254   | 0.0082 [-0.0041, 0.0208] (284)  | 0.120                    | 0.694 | 0.0816    | 0.0664          | 1.09 [0.74, 1.52] | 0.697           | well calibrated | —     |
| v_fix_structural_platt          | estimator version (Task 003) | kickoff − 1 h  | backtest | 2025      | 284   | 0.2199 | 0.6276   | 0.0090 [-0.0029, 0.0214] (284)  | 0.117                    | 0.694 | 0.0667    | 0.0718          | 1.26 [0.86, 1.77] | 0.399           | well calibrated | —     |
| v_fix_structural_beta           | estimator version (Task 003) | kickoff − 1 h  | backtest | 2025      | 284   | 0.2200 | 0.6271   | 0.0091 [-0.0027, 0.0218] (284)  | 0.117                    | 0.694 | 0.0746    | 0.0700          | 1.24 [0.83, 1.77] | 0.418           | well calibrated | —     |
| qb                              | specialist                   | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2209 | 0.6320   | 0.0094 [0.0051, 0.0137] (1420)  | 0.109                    | 0.695 | 0.0287    | 0.0302          | 0.99 [0.83, 1.18] | 0.878           | well calibrated | —     |
| v_fix_structural_isotonic       | estimator version (Task 003) | kickoff − 1 h  | backtest | 2025      | 284   | 0.2210 | 0.6271   | 0.0101 [-0.0029, 0.0241] (284)  | 0.113                    | 0.703 | 0.0781    | 0.0930          | 1.01 [0.66, 1.45] | 0.914           | well calibrated | —     |
| qb                              | specialist                   | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2228 | 0.6367   | 0.0114 [0.0069, 0.0159] (1420)  | 0.101                    | 0.689 | 0.0306    | 0.0302          | 0.95 [0.79, 1.15] | 0.589           | well calibrated | —     |
| v_current                       | estimator version (Task 003) | kickoff − 1 h  | backtest | 2025      | 284   | 0.2223 | 0.6349   | 0.0114 [-0.0025, 0.0257] (284)  | 0.107                    | 0.696 | 0.0457    | 0.0743          | 1.60 [1.09, 2.20] | 0.040           | underconfident  | —     |
| v_adjustments                   | reference                    | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2229 | 0.6365   | 0.0114 [0.0068, 0.0160] (1420)  | 0.101                    | 0.687 | 0.0258    | 0.0328          | 0.92 [0.76, 1.10] | 0.440           | well calibrated | —     |
| injury                          | specialist                   | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2236 | 0.6378   | 0.0121 [0.0075, 0.0168] (1420)  | 0.098                    | 0.685 | 0.0295    | 0.0440          | 0.93 [0.77, 1.12] | 0.349           | well calibrated | —     |
| elo                             | specialist                   | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2237 | 0.6387   | 0.0122 [0.0077, 0.0171] (1420)  | 0.098                    | 0.686 | 0.0336    | 0.0291          | 0.94 [0.77, 1.13] | 0.476           | well calibrated | —     |
| elo                             | specialist                   | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2237 | 0.6387   | 0.0122 [0.0077, 0.0171] (1420)  | 0.098                    | 0.686 | 0.0336    | 0.0291          | 0.94 [0.77, 1.13] | 0.476           | well calibrated | —     |
| rest                            | specialist                   | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2237 | 0.6385   | 0.0122 [0.0076, 0.0171] (1420)  | 0.098                    | 0.685 | 0.0268    | 0.0302          | 0.93 [0.77, 1.13] | 0.454           | well calibrated | —     |
| rest                            | specialist                   | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2237 | 0.6385   | 0.0122 [0.0076, 0.0171] (1420)  | 0.098                    | 0.685 | 0.0268    | 0.0302          | 0.93 [0.77, 1.13] | 0.454           | well calibrated | —     |
| injury                          | specialist                   | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2238 | 0.6386   | 0.0123 [0.0078, 0.0170] (1420)  | 0.097                    | 0.685 | 0.0277    | 0.0332          | 0.92 [0.76, 1.11] | 0.350           | well calibrated | —     |
| home                            | specialist                   | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2240 | 0.6399   | 0.0125 [0.0077, 0.0176] (1420)  | 0.097                    | 0.686 | 0.0374    | 0.0398          | 0.93 [0.76, 1.13] | 0.679           | well calibrated | —     |
| home                            | specialist                   | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2240 | 0.6399   | 0.0125 [0.0077, 0.0176] (1420)  | 0.097                    | 0.686 | 0.0374    | 0.0398          | 0.93 [0.76, 1.13] | 0.679           | well calibrated | —     |
| v_adjustments                   | reference                    | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2248 | 0.6411   | 0.0133 [0.0085, 0.0180] (1420)  | 0.093                    | 0.681 | 0.0245    | 0.0332          | 0.89 [0.73, 1.08] | 0.296           | well calibrated | —     |
| margin-rating                   | independent                  | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2259 | 0.6434   | 0.0144 [0.0094, 0.0194] (1420)  | 0.089                    | 0.678 | 0.0295    | 0.0391          | 0.91 [0.74, 1.11] | 0.270           | well calibrated | —     |
| margin-rating                   | independent                  | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2262 | 0.6439   | 0.0147 [0.0098, 0.0196] (1420)  | 0.088                    | 0.677 | 0.0318    | 0.0311          | 0.90 [0.73, 1.08] | 0.185           | well calibrated | —     |
| efficiency                      | independent                  | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2276 | 0.6465   | 0.0161 [0.0114, 0.0208] (1420)  | 0.082                    | 0.669 | 0.0260    | 0.0359          | 0.89 [0.72, 1.08] | 0.189           | well calibrated | —     |
| efficiency                      | independent                  | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2277 | 0.6466   | 0.0162 [0.0116, 0.0210] (1420)  | 0.082                    | 0.669 | 0.0295    | 0.0393          | 0.89 [0.73, 1.09] | 0.204           | well calibrated | —     |
| team-stats-logistic             | independent                  | kickoff − 24 h | backtest | 2021–2025 | 1420  | 0.2296 | 0.6509   | 0.0181 [0.0126, 0.0235] (1420)  | 0.074                    | 0.660 | 0.0331    | 0.0456          | 0.86 [0.70, 1.05] | 0.107           | well calibrated | —     |
| team-stats-logistic             | independent                  | kickoff − 1 h  | backtest | 2021–2025 | 1420  | 0.2296 | 0.6509   | 0.0181 [0.0126, 0.0235] (1420)  | 0.074                    | 0.660 | 0.0331    | 0.0456          | 0.86 [0.70, 1.05] | 0.107           | well calibrated | —     |
| closing line (nflverse, no vig) | market                       | closing        | backtest | 2021–2025 | 1420  | 0.2115 | 0.6103   | —                               | 0.147                    | 0.722 | 0.0171    | 0.0264          | 1.06 [0.91, 1.22] | 0.570           | well calibrated | —     |

## Same games

### kickoff − 24 h: five-season forecasters — 1420 games every forecaster scored

| Forecaster                      | Decision       | Brier  | Log loss | ECE    | AUC   | Slope [95% Fisher] | Δ Brier vs market [95%] |
| ------------------------------- | -------------- | ------ | -------- | ------ | ----- | ------------------ | ----------------------- |
| qb                              | kickoff − 24 h | 0.2228 | 0.6367   | 0.0306 | 0.689 | 0.95 [0.79, 1.12]  | 0.0114 [0.0069, 0.0159] |
| elo                             | kickoff − 24 h | 0.2237 | 0.6387   | 0.0336 | 0.686 | 0.94 [0.77, 1.11]  | 0.0122 [0.0077, 0.0171] |
| rest                            | kickoff − 24 h | 0.2237 | 0.6385   | 0.0268 | 0.685 | 0.93 [0.77, 1.10]  | 0.0122 [0.0076, 0.0171] |
| injury                          | kickoff − 24 h | 0.2238 | 0.6386   | 0.0277 | 0.685 | 0.92 [0.76, 1.09]  | 0.0123 [0.0078, 0.0170] |
| home                            | kickoff − 24 h | 0.2240 | 0.6399   | 0.0374 | 0.686 | 0.93 [0.77, 1.10]  | 0.0125 [0.0077, 0.0176] |
| v_adjustments                   | kickoff − 24 h | 0.2248 | 0.6411   | 0.0245 | 0.681 | 0.89 [0.73, 1.05]  | 0.0133 [0.0085, 0.0180] |
| margin-rating                   | kickoff − 24 h | 0.2262 | 0.6439   | 0.0318 | 0.677 | 0.90 [0.73, 1.06]  | 0.0147 [0.0098, 0.0196] |
| efficiency                      | kickoff − 24 h | 0.2277 | 0.6466   | 0.0295 | 0.669 | 0.89 [0.72, 1.06]  | 0.0162 [0.0116, 0.0210] |
| team-stats-logistic             | kickoff − 24 h | 0.2296 | 0.6509   | 0.0331 | 0.660 | 0.86 [0.69, 1.03]  | 0.0181 [0.0126, 0.0235] |
| closing line (nflverse, no vig) | closing        | 0.2115 | 0.6103   | 0.0171 | 0.722 | 1.06 [0.91, 1.21]  | —                       |

### kickoff − 24 h: every forecaster — 284 games every forecaster scored

| Forecaster                      | Decision       | Brier  | Log loss | ECE    | AUC   | Slope [95% Fisher] | Δ Brier vs market [95%]  |
| ------------------------------- | -------------- | ------ | -------- | ------ | ----- | ------------------ | ------------------------ |
| sportsbook consensus            | kickoff − 24 h | 0.2118 | 0.6097   | 0.0472 | 0.719 | 1.02 [0.69, 1.34]  | 0.0009 [-0.0011, 0.0030] |
| qb                              | kickoff − 24 h | 0.2191 | 0.6282   | 0.0311 | 0.703 | 1.00 [0.64, 1.35]  | 0.0082 [-0.0009, 0.0171] |
| v_adjustments                   | kickoff − 24 h | 0.2195 | 0.6289   | 0.0335 | 0.702 | 0.98 [0.63, 1.33]  | 0.0086 [-0.0008, 0.0177] |
| rest                            | kickoff − 24 h | 0.2208 | 0.6320   | 0.0519 | 0.701 | 0.97 [0.61, 1.33]  | 0.0099 [0.0003, 0.0194]  |
| home                            | kickoff − 24 h | 0.2211 | 0.6324   | 0.0575 | 0.698 | 0.98 [0.61, 1.34]  | 0.0102 [0.0008, 0.0197]  |
| elo                             | kickoff − 24 h | 0.2213 | 0.6327   | 0.0452 | 0.698 | 0.98 [0.61, 1.34]  | 0.0104 [0.0011, 0.0200]  |
| injury                          | kickoff − 24 h | 0.2217 | 0.6328   | 0.0517 | 0.695 | 0.95 [0.60, 1.31]  | 0.0108 [0.0014, 0.0204]  |
| margin-rating                   | kickoff − 24 h | 0.2257 | 0.6419   | 0.0549 | 0.684 | 0.93 [0.57, 1.29]  | 0.0148 [0.0044, 0.0254]  |
| team-stats-logistic             | kickoff − 24 h | 0.2311 | 0.6548   | 0.0460 | 0.658 | 0.79 [0.44, 1.14]  | 0.0202 [0.0074, 0.0327]  |
| efficiency                      | kickoff − 24 h | 0.2375 | 0.6677   | 0.0618 | 0.637 | 0.68 [0.33, 1.02]  | 0.0266 [0.0159, 0.0384]  |
| closing line (nflverse, no vig) | closing        | 0.2109 | 0.6070   | 0.0465 | 0.723 | 1.01 [0.69, 1.33]  | —                        |

### kickoff − 1 h: five-season forecasters — 1420 games every forecaster scored

| Forecaster                      | Decision      | Brier  | Log loss | ECE    | AUC   | Slope [95% Fisher] | Δ Brier vs market [95%] |
| ------------------------------- | ------------- | ------ | -------- | ------ | ----- | ------------------ | ----------------------- |
| qb                              | kickoff − 1 h | 0.2209 | 0.6320   | 0.0287 | 0.695 | 0.99 [0.83, 1.16]  | 0.0094 [0.0051, 0.0137] |
| v_adjustments                   | kickoff − 1 h | 0.2229 | 0.6365   | 0.0258 | 0.687 | 0.92 [0.76, 1.08]  | 0.0114 [0.0068, 0.0160] |
| injury                          | kickoff − 1 h | 0.2236 | 0.6378   | 0.0295 | 0.685 | 0.93 [0.76, 1.09]  | 0.0121 [0.0075, 0.0168] |
| elo                             | kickoff − 1 h | 0.2237 | 0.6387   | 0.0336 | 0.686 | 0.94 [0.77, 1.11]  | 0.0122 [0.0077, 0.0171] |
| rest                            | kickoff − 1 h | 0.2237 | 0.6385   | 0.0268 | 0.685 | 0.93 [0.77, 1.10]  | 0.0122 [0.0076, 0.0171] |
| home                            | kickoff − 1 h | 0.2240 | 0.6399   | 0.0374 | 0.686 | 0.93 [0.77, 1.10]  | 0.0125 [0.0077, 0.0176] |
| margin-rating                   | kickoff − 1 h | 0.2259 | 0.6434   | 0.0295 | 0.678 | 0.91 [0.75, 1.08]  | 0.0144 [0.0094, 0.0194] |
| efficiency                      | kickoff − 1 h | 0.2276 | 0.6465   | 0.0260 | 0.669 | 0.89 [0.72, 1.06]  | 0.0161 [0.0114, 0.0208] |
| team-stats-logistic             | kickoff − 1 h | 0.2296 | 0.6509   | 0.0331 | 0.660 | 0.86 [0.69, 1.03]  | 0.0181 [0.0126, 0.0235] |
| closing line (nflverse, no vig) | closing       | 0.2115 | 0.6103   | 0.0171 | 0.722 | 1.06 [0.91, 1.21]  | —                       |

### kickoff − 1 h: every forecaster — 284 games every forecaster scored

| Forecaster                      | Decision      | Brier  | Log loss | ECE    | AUC   | Slope [95% Fisher] | Δ Brier vs market [95%]  |
| ------------------------------- | ------------- | ------ | -------- | ------ | ----- | ------------------ | ------------------------ |
| sportsbook consensus            | kickoff − 1 h | 0.2116 | 0.6089   | 0.0484 | 0.721 | 1.01 [0.69, 1.33]  | 0.0007 [-0.0003, 0.0017] |
| qb                              | kickoff − 1 h | 0.2170 | 0.6228   | 0.0280 | 0.708 | 1.03 [0.67, 1.38]  | 0.0061 [-0.0022, 0.0141] |
| v_adjustments                   | kickoff − 1 h | 0.2172 | 0.6233   | 0.0346 | 0.706 | 1.00 [0.65, 1.34]  | 0.0063 [-0.0019, 0.0146] |
| v_fix_structural                | kickoff − 1 h | 0.2191 | 0.6254   | 0.0816 | 0.694 | 1.09 [0.69, 1.48]  | 0.0082 [-0.0041, 0.0208] |
| v_fix_structural_platt          | kickoff − 1 h | 0.2199 | 0.6276   | 0.0667 | 0.694 | 1.26 [0.81, 1.72]  | 0.0090 [-0.0029, 0.0214] |
| v_fix_structural_beta           | kickoff − 1 h | 0.2200 | 0.6271   | 0.0746 | 0.694 | 1.24 [0.78, 1.70]  | 0.0091 [-0.0027, 0.0218] |
| rest                            | kickoff − 1 h | 0.2208 | 0.6320   | 0.0519 | 0.701 | 0.97 [0.61, 1.33]  | 0.0099 [0.0003, 0.0194]  |
| v_fix_structural_isotonic       | kickoff − 1 h | 0.2210 | 0.6271   | 0.0781 | 0.703 | 1.01 [0.61, 1.41]  | 0.0101 [-0.0029, 0.0241] |
| home                            | kickoff − 1 h | 0.2211 | 0.6324   | 0.0575 | 0.698 | 0.98 [0.61, 1.34]  | 0.0102 [0.0008, 0.0197]  |
| elo                             | kickoff − 1 h | 0.2213 | 0.6327   | 0.0452 | 0.698 | 0.98 [0.61, 1.34]  | 0.0104 [0.0011, 0.0200]  |
| injury                          | kickoff − 1 h | 0.2219 | 0.6320   | 0.0509 | 0.691 | 0.95 [0.60, 1.30]  | 0.0110 [0.0008, 0.0209]  |
| v_current                       | kickoff − 1 h | 0.2223 | 0.6349   | 0.0457 | 0.696 | 1.60 [1.03, 2.18]  | 0.0114 [-0.0025, 0.0257] |
| margin-rating                   | kickoff − 1 h | 0.2254 | 0.6412   | 0.0549 | 0.685 | 0.94 [0.57, 1.30]  | 0.0145 [0.0041, 0.0251]  |
| team-stats-logistic             | kickoff − 1 h | 0.2311 | 0.6548   | 0.0460 | 0.658 | 0.79 [0.44, 1.14]  | 0.0202 [0.0074, 0.0327]  |
| efficiency                      | kickoff − 1 h | 0.2372 | 0.6671   | 0.0642 | 0.639 | 0.67 [0.34, 1.01]  | 0.0263 [0.0152, 0.0380]  |
| closing line (nflverse, no vig) | closing       | 0.2109 | 0.6070   | 0.0465 | 0.723 | 1.01 [0.69, 1.33]  | —                        |

## Scorecards

### margin-rating — kickoff − 24 h (backtest)

Version `1.0.0`, independent. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.73, 1.08] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2262         | [0.2176, 0.2343]                 |
| Log loss (0 forecasts clipped)                                  | 0.6439         | [0.6251, 0.6622]                 |
| Accuracy (secondary)                                            | 63.2%          |                                  |
| AUC                                                             | 0.677          | [0.649, 0.707]                   |
| ECE, 10 fixed bins                                              | 0.0318         | [0.0240, 0.0612]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.1788         |                                  |
| ECE, 10 equal-count bins                                        | 0.0311         | [0.0250, 0.0645]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0880         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.896          | [0.729, 1.084]; [0.731, 1.061]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.018         | [-0.140, 0.104]; [-0.133, 0.097] |
| Spiegelhalter z (p)                                             | 1.33 (p 0.185) |                                  |
| Mean distance from ½ (sharpness)                                | 0.140          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2262      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0026      | 0.0224     | 0.2478      | 0.0008              | 0.0027                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.069      | -0.055         | 0.0147 [0.0098, 0.0196]    | 0.0337 [0.0231, 0.0442]    |
| base rate (prior seasons)       | 1420  | 0.088       | 0.065          | -0.0218 [-0.0299, -0.0139] | -0.0451 [-0.0629, -0.0276] |

![reliability, fixed bins](margin-rating-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](margin-rating-kickoff-24-h-reliability-quantile.svg) ![rolling](margin-rating-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 2     | 0.094         | 0.500    | [0.095, 0.905] | under 10 games |
| 0.10–0.20      | 20    | 0.171         | 0.350    | [0.181, 0.567] |                |
| 0.20–0.30      | 73    | 0.256         | 0.411    | [0.305, 0.526] |                |
| 0.30–0.40      | 157   | 0.359         | 0.325    | [0.257, 0.402] |                |
| 0.40–0.50      | 268   | 0.453         | 0.410    | [0.353, 0.470] |                |
| 0.50–0.60      | 315   | 0.550         | 0.533    | [0.478, 0.588] |                |
| 0.60–0.70      | 291   | 0.649         | 0.629    | [0.572, 0.682] |                |
| 0.70–0.80      | 209   | 0.744         | 0.746    | [0.683, 0.801] |                |
| 0.80–0.90      | 83    | 0.836         | 0.819    | [0.723, 0.887] |                |
| 0.90–1.00      | 2     | 0.908         | 1.000    | [0.342, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.34      | 142   | 0.264         | 0.352    | [0.278, 0.434] |      |
| 0.34–0.42      | 142   | 0.382         | 0.338    | [0.265, 0.419] |      |
| 0.42–0.47      | 142   | 0.442         | 0.394    | [0.318, 0.477] |      |
| 0.47–0.51      | 142   | 0.492         | 0.493    | [0.412, 0.574] |      |
| 0.52–0.56      | 142   | 0.538         | 0.507    | [0.426, 0.588] |      |
| 0.56–0.60      | 142   | 0.581         | 0.563    | [0.481, 0.642] |      |
| 0.61–0.65      | 142   | 0.628         | 0.592    | [0.509, 0.669] |      |
| 0.65–0.70      | 142   | 0.679         | 0.676    | [0.595, 0.748] |      |
| 0.70–0.76      | 142   | 0.732         | 0.754    | [0.677, 0.817] |      |
| 0.76–0.91      | 142   | 0.816         | 0.796    | [0.722, 0.854] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 583   | 0.2448 | 0.6826   | 0.505         | 0.477    | 0.0282 | 1.40  |      |
| 60–70   | 448   | 0.2263 | 0.6445   | 0.547         | 0.522    | 0.0247 | 1.11  |      |
| 70–80   | 282   | 0.2099 | 0.6120   | 0.618         | 0.660    | 0.0416 | 0.66  |      |
| 80+     | 107   | 0.1672 | 0.5149   | 0.699         | 0.729    | 0.0553 | 0.68  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2580 | 0.7111   | 0.523         | 0.497    | 0.0708 | 0.11  |      |
| 60–70   | 452   | 0.2379 | 0.6703   | 0.531         | 0.504    | 0.0623 | 0.81  |      |
| 70–80   | 337   | 0.2070 | 0.6062   | 0.598         | 0.593    | 0.0904 | 0.96  |      |
| 80+     | 148   | 0.1298 | 0.4305   | 0.640         | 0.730    | 0.1323 | 1.23  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 900   | 0.2189 | 0.6269   | 0.654         | 0.641    | 0.0143 | 1.08  |          |
| away favourite | 520   | 0.2387 | 0.6735   | 0.384         | 0.383    | 0.0622 | 0.27  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2264 | 0.6445   | 0.553         | 0.541    | 0.0359 | 0.90  |      |
| playoffs       | 65    | 0.2206 | 0.6319   | 0.603         | 0.662    | 0.1608 | 0.73  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2375 | 0.6699   | 0.596         | 0.590    | 0.0841 | 0.55  |      |
| no QB change | 1337  | 0.2255 | 0.6423   | 0.553         | 0.544    | 0.0314 | 0.92  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2251 | 0.6370   | 0.564         | 0.552    | 0.0854 | 0.93  |      |
| normal rest | 1333  | 0.2262 | 0.6444   | 0.555         | 0.546    | 0.0333 | 0.89  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2335 | 0.6610   | 0.497         | 0.594    | 0.2041 | 0.93  |      |
| home venue | 1388  | 0.2260 | 0.6435   | 0.557         | 0.545    | 0.0373 | 0.90  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2285 | 0.6505   | 0.517         | 0.518    | 0.0465 | 0.79  |      |
| 2022    | 282   | 0.2282 | 0.6478   | 0.560         | 0.567    | 0.0304 | 0.87  |      |
| 2023    | 285   | 0.2296 | 0.6513   | 0.571         | 0.565    | 0.0403 | 0.83  |      |
| 2024    | 285   | 0.2189 | 0.6283   | 0.565         | 0.547    | 0.0723 | 1.11  |      |
| 2025    | 284   | 0.2257 | 0.6419   | 0.563         | 0.535    | 0.0549 | 0.93  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2342 | 0.6612   | 0.549         | 0.511    | 0.0648 | 0.83  |      |
| mid (wk 7–12)  | 430   | 0.2253 | 0.6432   | 0.553         | 0.560    | 0.0345 | 0.87  |      |
| late (wk 13+)  | 461   | 0.2196 | 0.6290   | 0.557         | 0.553    | 0.0472 | 0.98  |      |
| playoffs       | 65    | 0.2206 | 0.6319   | 0.603         | 0.662    | 0.1608 | 0.73  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### efficiency — kickoff − 24 h (backtest)

Version `1.0.0`, independent. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.73, 1.09] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2277         | [0.2198, 0.2355]                 |
| Log loss (0 forecasts clipped)                                  | 0.6466         | [0.6288, 0.6637]                 |
| Accuracy (secondary)                                            | 63.2%          |                                  |
| AUC                                                             | 0.669          | [0.641, 0.699]                   |
| ECE, 10 fixed bins                                              | 0.0295         | [0.0226, 0.0597]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.2496         |                                  |
| ECE, 10 equal-count bins                                        | 0.0393         | [0.0300, 0.0699]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1045         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.893          | [0.725, 1.086]; [0.723, 1.062]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.004          | [-0.117, 0.128]; [-0.110, 0.118] |
| Spiegelhalter z (p)                                             | 1.27 (p 0.204) |                                  |
| Mean distance from ½ (sharpness)                                | 0.134          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2277      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0023      | 0.0227     | 0.2478      | 0.0008              | 0.0005                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.077      | -0.060         | 0.0162 [0.0116, 0.0210]    | 0.0364 [0.0262, 0.0468]    |
| base rate (prior seasons)       | 1420  | 0.082       | 0.062          | -0.0202 [-0.0282, -0.0129] | -0.0424 [-0.0601, -0.0258] |

![reliability, fixed bins](efficiency-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](efficiency-kickoff-24-h-reliability-quantile.svg) ![rolling](efficiency-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 24    | 0.167         | 0.417    | [0.245, 0.612] |                |
| 0.20–0.30      | 66    | 0.255         | 0.348    | [0.245, 0.469] |                |
| 0.30–0.40      | 153   | 0.357         | 0.373    | [0.300, 0.451] |                |
| 0.40–0.50      | 284   | 0.453         | 0.398    | [0.343, 0.456] |                |
| 0.50–0.60      | 340   | 0.550         | 0.535    | [0.482, 0.588] |                |
| 0.60–0.70      | 305   | 0.648         | 0.643    | [0.587, 0.694] |                |
| 0.70–0.80      | 169   | 0.746         | 0.740    | [0.669, 0.800] |                |
| 0.80–0.90      | 77    | 0.836         | 0.883    | [0.793, 0.937] |                |
| 0.90–1.00      | 2     | 0.919         | 1.000    | [0.342, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.10–0.35      | 142   | 0.266         | 0.359    | [0.285, 0.441] |      |
| 0.35–0.42      | 142   | 0.384         | 0.437    | [0.358, 0.519] |      |
| 0.42–0.47      | 142   | 0.443         | 0.338    | [0.265, 0.419] |      |
| 0.47–0.51      | 142   | 0.491         | 0.458    | [0.378, 0.540] |      |
| 0.51–0.55      | 142   | 0.533         | 0.542    | [0.460, 0.622] |      |
| 0.55–0.60      | 142   | 0.575         | 0.507    | [0.426, 0.588] |      |
| 0.60–0.64      | 142   | 0.617         | 0.634    | [0.552, 0.709] |      |
| 0.64–0.69      | 142   | 0.663         | 0.662    | [0.581, 0.735] |      |
| 0.69–0.76      | 142   | 0.719         | 0.725    | [0.647, 0.792] |      |
| 0.76–0.93      | 142   | 0.811         | 0.803    | [0.730, 0.860] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 624   | 0.2469 | 0.6870   | 0.506         | 0.473    | 0.0331 | 1.04  |      |
| 60–70   | 458   | 0.2305 | 0.6536   | 0.551         | 0.552    | 0.0091 | 0.92  |      |
| 70–80   | 235   | 0.2063 | 0.6045   | 0.608         | 0.630    | 0.0310 | 0.75  |      |
| 80+     | 103   | 0.1477 | 0.4673   | 0.682         | 0.777    | 0.0951 | 0.76  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2588 | 0.7124   | 0.517         | 0.497    | 0.0451 | 0.01  |      |
| 60–70   | 452   | 0.2411 | 0.6774   | 0.526         | 0.504    | 0.0639 | 0.73  |      |
| 70–80   | 337   | 0.2086 | 0.6085   | 0.592         | 0.593    | 0.0779 | 0.98  |      |
| 80+     | 148   | 0.1290 | 0.4252   | 0.637         | 0.730    | 0.1137 | 1.25  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 893   | 0.2191 | 0.6271   | 0.646         | 0.642    | 0.0131 | 1.09  |          |
| away favourite | 527   | 0.2422 | 0.6797   | 0.387         | 0.385    | 0.0572 | 0.14  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2278 | 0.6471   | 0.548         | 0.541    | 0.0335 | 0.90  |      |
| playoffs       | 65    | 0.2253 | 0.6379   | 0.587         | 0.662    | 0.1464 | 0.63  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2401 | 0.6750   | 0.583         | 0.590    | 0.1330 | 0.50  |      |
| no QB change | 1337  | 0.2269 | 0.6449   | 0.548         | 0.544    | 0.0295 | 0.92  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2342 | 0.6579   | 0.549         | 0.552    | 0.0652 | 0.79  |      |
| normal rest | 1333  | 0.2273 | 0.6459   | 0.550         | 0.546    | 0.0290 | 0.90  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2638 | 0.7218   | 0.422         | 0.594    | 0.2348 | 0.79  |      |
| home venue | 1388  | 0.2269 | 0.6449   | 0.553         | 0.545    | 0.0320 | 0.92  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2305 | 0.6524   | 0.555         | 0.518    | 0.0747 | 0.86  |      |
| 2022    | 282   | 0.2195 | 0.6286   | 0.551         | 0.567    | 0.0554 | 1.20  |      |
| 2023    | 285   | 0.2340 | 0.6608   | 0.552         | 0.565    | 0.0453 | 0.72  |      |
| 2024    | 285   | 0.2171 | 0.6236   | 0.551         | 0.547    | 0.0520 | 1.15  |      |
| 2025    | 284   | 0.2375 | 0.6677   | 0.542         | 0.535    | 0.0618 | 0.68  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2354 | 0.6629   | 0.547         | 0.511    | 0.0658 | 1.04  |      |
| mid (wk 7–12)  | 430   | 0.2224 | 0.6360   | 0.549         | 0.560    | 0.0352 | 0.96  |      |
| late (wk 13+)  | 461   | 0.2252 | 0.6414   | 0.549         | 0.553    | 0.0403 | 0.80  |      |
| playoffs       | 65    | 0.2253 | 0.6379   | 0.587         | 0.662    | 0.1464 | 0.63  |      |

Rolling check: 14 windows of 100 games; no drift alert (4 windows breached).

### team-stats-logistic — kickoff − 24 h (backtest)

Version `1.0.0`, independent. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.70, 1.05] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2296         | [0.2217, 0.2371]                 |
| Log loss (0 forecasts clipped)                                  | 0.6509         | [0.6335, 0.6675]                 |
| Accuracy (secondary)                                            | 61.7%          |                                  |
| AUC                                                             | 0.660          | [0.631, 0.688]                   |
| ECE, 10 fixed bins                                              | 0.0331         | [0.0228, 0.0623]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.2504         |                                  |
| ECE, 10 equal-count bins                                        | 0.0456         | [0.0319, 0.0740]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0985         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.862          | [0.698, 1.050]; [0.692, 1.032]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.007          | [-0.113, 0.127]; [-0.106, 0.120] |
| Spiegelhalter z (p)                                             | 1.61 (p 0.107) |                                  |
| Mean distance from ½ (sharpness)                                | 0.134          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2296      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0021      | 0.0195     | 0.2478      | 0.0008              | 0.0016                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.085      | -0.067         | 0.0181 [0.0126, 0.0235]    | 0.0406 [0.0286, 0.0528]    |
| base rate (prior seasons)       | 1420  | 0.074       | 0.055          | -0.0184 [-0.0257, -0.0110] | -0.0381 [-0.0542, -0.0220] |

![reliability, fixed bins](team-stats-logistic-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](team-stats-logistic-kickoff-24-h-reliability-quantile.svg) ![rolling](team-stats-logistic-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 12    | 0.166         | 0.417    | [0.193, 0.680] |                |
| 0.20–0.30      | 71    | 0.264         | 0.380    | [0.276, 0.497] |                |
| 0.30–0.40      | 182   | 0.357         | 0.313    | [0.250, 0.384] |                |
| 0.40–0.50      | 261   | 0.453         | 0.475    | [0.415, 0.536] |                |
| 0.50–0.60      | 342   | 0.550         | 0.523    | [0.470, 0.576] |                |
| 0.60–0.70      | 281   | 0.647         | 0.658    | [0.601, 0.711] |                |
| 0.70–0.80      | 203   | 0.746         | 0.700    | [0.633, 0.758] |                |
| 0.80–0.90      | 66    | 0.832         | 0.833    | [0.726, 0.904] |                |
| 0.90–1.00      | 2     | 0.933         | 1.000    | [0.342, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.12–0.34      | 142   | 0.279         | 0.345    | [0.272, 0.426] |      |
| 0.34–0.41      | 142   | 0.379         | 0.331    | [0.259, 0.412] |      |
| 0.41–0.47      | 142   | 0.437         | 0.479    | [0.398, 0.561] |      |
| 0.47–0.51      | 142   | 0.491         | 0.500    | [0.419, 0.581] |      |
| 0.51–0.55      | 142   | 0.533         | 0.486    | [0.405, 0.567] |      |
| 0.55–0.60      | 142   | 0.574         | 0.570    | [0.488, 0.649] |      |
| 0.60–0.64      | 142   | 0.619         | 0.676    | [0.595, 0.748] |      |
| 0.64–0.70      | 142   | 0.665         | 0.613    | [0.531, 0.689] |      |
| 0.70–0.75      | 142   | 0.725         | 0.627    | [0.545, 0.702] |      |
| 0.75–0.95      | 142   | 0.804         | 0.838    | [0.769, 0.890] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 603   | 0.2494 | 0.6920   | 0.508         | 0.502    | 0.0246 | 0.59  |      |
| 60–70   | 463   | 0.2225 | 0.6371   | 0.533         | 0.523    | 0.0242 | 1.16  |      |
| 70–80   | 274   | 0.2180 | 0.6273   | 0.621         | 0.617    | 0.0645 | 0.68  |      |
| 80+     | 80    | 0.1605 | 0.5020   | 0.735         | 0.775    | 0.0404 | 0.61  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2610 | 0.7174   | 0.521         | 0.497    | 0.0866 | 0.04  |      |
| 60–70   | 452   | 0.2412 | 0.6765   | 0.527         | 0.504    | 0.0352 | 0.71  |      |
| 70–80   | 337   | 0.2090 | 0.6110   | 0.588         | 0.593    | 0.0735 | 1.02  |      |
| 80+     | 148   | 0.1381 | 0.4468   | 0.633         | 0.730    | 0.1248 | 1.37  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 894   | 0.2239 | 0.6378   | 0.647         | 0.630    | 0.0246 | 1.00  |          |
| away favourite | 526   | 0.2392 | 0.6731   | 0.388         | 0.405    | 0.0475 | 0.57  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2301 | 0.6522   | 0.550         | 0.541    | 0.0374 | 0.85  |      |
| playoffs       | 65    | 0.2179 | 0.6252   | 0.572         | 0.662    | 0.0896 | 1.09  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2245 | 0.6385   | 0.583         | 0.590    | 0.1035 | 0.90  |      |
| no QB change | 1337  | 0.2299 | 0.6517   | 0.549         | 0.544    | 0.0318 | 0.86  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2343 | 0.6574   | 0.563         | 0.552    | 0.0902 | 0.82  |      |
| normal rest | 1333  | 0.2293 | 0.6505   | 0.550         | 0.546    | 0.0340 | 0.87  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2566 | 0.7096   | 0.424         | 0.594    | 0.2014 | 0.98  |      |
| home venue | 1388  | 0.2289 | 0.6496   | 0.554         | 0.545    | 0.0317 | 0.88  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2405 | 0.6727   | 0.553         | 0.518    | 0.0897 | 0.69  |      |
| 2022    | 282   | 0.2247 | 0.6409   | 0.549         | 0.567    | 0.0423 | 1.03  |      |
| 2023    | 285   | 0.2302 | 0.6513   | 0.553         | 0.565    | 0.0892 | 0.86  |      |
| 2024    | 285   | 0.2214 | 0.6349   | 0.553         | 0.547    | 0.0511 | 1.01  |      |
| 2025    | 284   | 0.2311 | 0.6548   | 0.545         | 0.535    | 0.0460 | 0.79  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2380 | 0.6694   | 0.548         | 0.511    | 0.0707 | 0.73  |      |
| mid (wk 7–12)  | 430   | 0.2311 | 0.6543   | 0.551         | 0.560    | 0.0321 | 0.79  |      |
| late (wk 13+)  | 461   | 0.2213 | 0.6327   | 0.550         | 0.553    | 0.0488 | 1.07  |      |
| playoffs       | 65    | 0.2179 | 0.6252   | 0.572         | 0.662    | 0.0896 | 1.09  |      |

Rolling check: 14 windows of 100 games; no drift alert (3 windows breached).

### elo — kickoff − 24 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.77, 1.13] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2237         | [0.2156, 0.2319]                 |
| Log loss (0 forecasts clipped)                                  | 0.6387         | [0.6207, 0.6568]                 |
| Accuracy (secondary)                                            | 63.6%          |                                  |
| AUC                                                             | 0.686          | [0.658, 0.714]                   |
| ECE, 10 fixed bins                                              | 0.0336         | [0.0238, 0.0635]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1816         |                                  |
| ECE, 10 equal-count bins                                        | 0.0291         | [0.0287, 0.0669]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0806         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.940          | [0.771, 1.133]; [0.774, 1.107]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.014         | [-0.134, 0.110]; [-0.128, 0.101] |
| Spiegelhalter z (p)                                             | 0.71 (p 0.476) |                                  |
| Mean distance from ½ (sharpness)                                | 0.140          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2237      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0020      | 0.0252     | 0.2478      | 0.0008              | 0.0017                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.058      | -0.047         | 0.0122 [0.0077, 0.0171]    | 0.0284 [0.0186, 0.0391]    |
| base rate (prior seasons)       | 1420  | 0.098       | 0.073          | -0.0242 [-0.0321, -0.0164] | -0.0504 [-0.0679, -0.0328] |

![reliability, fixed bins](elo-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](elo-kickoff-24-h-reliability-quantile.svg) ![rolling](elo-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 24    | 0.152         | 0.333    | [0.180, 0.533] |                |
| 0.20–0.30      | 83    | 0.260         | 0.361    | [0.266, 0.469] |                |
| 0.30–0.40      | 146   | 0.361         | 0.336    | [0.264, 0.416] |                |
| 0.40–0.50      | 270   | 0.450         | 0.411    | [0.354, 0.471] |                |
| 0.50–0.60      | 326   | 0.549         | 0.509    | [0.455, 0.563] |                |
| 0.60–0.70      | 285   | 0.649         | 0.667    | [0.610, 0.719] |                |
| 0.70–0.80      | 208   | 0.744         | 0.750    | [0.687, 0.804] |                |
| 0.80–0.90      | 70    | 0.839         | 0.829    | [0.724, 0.899] |                |
| 0.90–1.00      | 8     | 0.910         | 1.000    | [0.676, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.11–0.34      | 142   | 0.257         | 0.338    | [0.265, 0.419] |      |
| 0.34–0.41      | 142   | 0.380         | 0.373    | [0.298, 0.455] |      |
| 0.41–0.46      | 142   | 0.438         | 0.387    | [0.311, 0.469] |      |
| 0.46–0.51      | 142   | 0.489         | 0.430    | [0.351, 0.512] |      |
| 0.51–0.56      | 142   | 0.534         | 0.486    | [0.405, 0.567] |      |
| 0.56–0.60      | 142   | 0.579         | 0.570    | [0.488, 0.649] |      |
| 0.60–0.65      | 142   | 0.624         | 0.627    | [0.545, 0.702] |      |
| 0.65–0.70      | 142   | 0.675         | 0.697    | [0.617, 0.767] |      |
| 0.70–0.76      | 142   | 0.729         | 0.732    | [0.654, 0.798] |      |
| 0.76–0.92      | 142   | 0.816         | 0.824    | [0.753, 0.878] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 596   | 0.2465 | 0.6862   | 0.504         | 0.465    | 0.0394 | 1.09  |      |
| 60–70   | 431   | 0.2227 | 0.6374   | 0.551         | 0.555    | 0.0206 | 1.14  |      |
| 70–80   | 291   | 0.2013 | 0.5919   | 0.606         | 0.639    | 0.0332 | 0.80  |      |
| 80+     | 102   | 0.1589 | 0.4998   | 0.683         | 0.725    | 0.0567 | 0.70  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2574 | 0.7096   | 0.518         | 0.497    | 0.0681 | 0.08  |      |
| 60–70   | 452   | 0.2387 | 0.6734   | 0.528         | 0.504    | 0.0895 | 0.76  |      |
| 70–80   | 337   | 0.2007 | 0.5928   | 0.593         | 0.593    | 0.0842 | 1.04  |      |
| 80+     | 148   | 0.1205 | 0.4054   | 0.644         | 0.730    | 0.1121 | 1.29  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 897   | 0.2152 | 0.6190   | 0.652         | 0.644    | 0.0232 | 1.21  |          |
| away favourite | 523   | 0.2383 | 0.6725   | 0.381         | 0.379    | 0.0516 | 0.26  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2245 | 0.6405   | 0.549         | 0.541    | 0.0376 | 0.92  |      |
| playoffs       | 65    | 0.2067 | 0.6009   | 0.609         | 0.662    | 0.1200 | 1.33  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2299 | 0.6523   | 0.589         | 0.590    | 0.0479 | 0.68  |      |
| no QB change | 1337  | 0.2233 | 0.6378   | 0.550         | 0.544    | 0.0347 | 0.96  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2281 | 0.6470   | 0.546         | 0.552    | 0.0854 | 0.86  |      |
| normal rest | 1333  | 0.2234 | 0.6381   | 0.552         | 0.546    | 0.0345 | 0.95  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2241 | 0.6413   | 0.531         | 0.594    | 0.1731 | 1.27  |      |
| home venue | 1388  | 0.2237 | 0.6386   | 0.553         | 0.545    | 0.0346 | 0.94  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2320 | 0.6588   | 0.558         | 0.518    | 0.0713 | 0.77  |      |
| 2022    | 282   | 0.2237 | 0.6366   | 0.551         | 0.567    | 0.0382 | 0.97  |      |
| 2023    | 285   | 0.2330 | 0.6593   | 0.553         | 0.565    | 0.0549 | 0.75  |      |
| 2024    | 285   | 0.2087 | 0.6059   | 0.553         | 0.547    | 0.0651 | 1.31  |      |
| 2025    | 284   | 0.2213 | 0.6327   | 0.546         | 0.535    | 0.0452 | 0.98  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2355 | 0.6637   | 0.549         | 0.511    | 0.0543 | 0.94  |      |
| mid (wk 7–12)  | 430   | 0.2207 | 0.6329   | 0.550         | 0.560    | 0.0413 | 0.98  |      |
| late (wk 13+)  | 461   | 0.2171 | 0.6241   | 0.549         | 0.553    | 0.0411 | 0.88  |      |
| playoffs       | 65    | 0.2067 | 0.6009   | 0.609         | 0.662    | 0.1200 | 1.33  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### qb — kickoff − 24 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.79, 1.15] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2228         | [0.2148, 0.2310]                 |
| Log loss (0 forecasts clipped)                                  | 0.6367         | [0.6188, 0.6548]                 |
| Accuracy (secondary)                                            | 63.8%          |                                  |
| AUC                                                             | 0.689          | [0.661, 0.717]                   |
| ECE, 10 fixed bins                                              | 0.0306         | [0.0218, 0.0601]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1815         |                                  |
| ECE, 10 equal-count bins                                        | 0.0302         | [0.0286, 0.0676]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0683         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.955          | [0.786, 1.151]; [0.788, 1.121]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.015         | [-0.134, 0.108]; [-0.130, 0.100] |
| Spiegelhalter z (p)                                             | 0.54 (p 0.589) |                                  |
| Mean distance from ½ (sharpness)                                | 0.140          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2228      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0016      | 0.0254     | 0.2478      | 0.0008              | 0.0020                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.054      | -0.043         | 0.0114 [0.0069, 0.0159]    | 0.0264 [0.0165, 0.0371]    |
| base rate (prior seasons)       | 1420  | 0.101       | 0.076          | -0.0251 [-0.0329, -0.0175] | -0.0523 [-0.0700, -0.0350] |

![reliability, fixed bins](qb-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](qb-kickoff-24-h-reliability-quantile.svg) ![rolling](qb-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 24    | 0.152         | 0.333    | [0.180, 0.533] |                |
| 0.20–0.30      | 83    | 0.258         | 0.337    | [0.245, 0.444] |                |
| 0.30–0.40      | 149   | 0.359         | 0.329    | [0.259, 0.408] |                |
| 0.40–0.50      | 262   | 0.448         | 0.416    | [0.358, 0.477] |                |
| 0.50–0.60      | 330   | 0.549         | 0.515    | [0.461, 0.569] |                |
| 0.60–0.70      | 282   | 0.648         | 0.670    | [0.613, 0.722] |                |
| 0.70–0.80      | 211   | 0.743         | 0.739    | [0.676, 0.794] |                |
| 0.80–0.90      | 71    | 0.840         | 0.831    | [0.727, 0.901] |                |
| 0.90–1.00      | 8     | 0.911         | 1.000    | [0.676, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.11–0.33      | 142   | 0.256         | 0.324    | [0.252, 0.405] |      |
| 0.33–0.41      | 142   | 0.377         | 0.387    | [0.311, 0.469] |      |
| 0.41–0.46      | 142   | 0.437         | 0.373    | [0.298, 0.455] |      |
| 0.46–0.51      | 142   | 0.490         | 0.430    | [0.351, 0.512] |      |
| 0.51–0.55      | 142   | 0.534         | 0.493    | [0.412, 0.574] |      |
| 0.55–0.60      | 142   | 0.579         | 0.577    | [0.495, 0.656] |      |
| 0.60–0.65      | 142   | 0.624         | 0.641    | [0.559, 0.715] |      |
| 0.65–0.70      | 142   | 0.675         | 0.683    | [0.603, 0.754] |      |
| 0.70–0.76      | 142   | 0.730         | 0.718    | [0.639, 0.786] |      |
| 0.76–0.92      | 142   | 0.816         | 0.838    | [0.769, 0.890] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 592   | 0.2464 | 0.6859   | 0.504         | 0.471    | 0.0330 | 1.10  |      |
| 60–70   | 431   | 0.2212 | 0.6343   | 0.548         | 0.552    | 0.0250 | 1.18  |      |
| 70–80   | 294   | 0.2009 | 0.5905   | 0.606         | 0.626    | 0.0250 | 0.83  |      |
| 80+     | 103   | 0.1573 | 0.4959   | 0.685         | 0.728    | 0.0556 | 0.70  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2576 | 0.7099   | 0.518         | 0.497    | 0.0678 | 0.06  |      |
| 60–70   | 452   | 0.2373 | 0.6706   | 0.527         | 0.504    | 0.0835 | 0.80  |      |
| 70–80   | 337   | 0.1989 | 0.5886   | 0.593         | 0.593    | 0.0790 | 1.06  |      |
| 80+     | 148   | 0.1200 | 0.4040   | 0.644         | 0.730    | 0.1059 | 1.27  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 902   | 0.2146 | 0.6175   | 0.651         | 0.645    | 0.0216 | 1.23  |          |
| away favourite | 518   | 0.2372 | 0.6702   | 0.378         | 0.375    | 0.0461 | 0.26  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2237 | 0.6386   | 0.549         | 0.541    | 0.0344 | 0.94  |      |
| playoffs       | 65    | 0.2054 | 0.5980   | 0.606         | 0.662    | 0.0780 | 1.39  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2253 | 0.6424   | 0.586         | 0.590    | 0.0719 | 0.78  |      |
| no QB change | 1337  | 0.2227 | 0.6364   | 0.550         | 0.544    | 0.0310 | 0.97  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2283 | 0.6479   | 0.545         | 0.552    | 0.1011 | 0.84  |      |
| normal rest | 1333  | 0.2225 | 0.6360   | 0.552         | 0.546    | 0.0308 | 0.96  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2256 | 0.6444   | 0.530         | 0.594    | 0.2386 | 1.17  |      |
| home venue | 1388  | 0.2228 | 0.6365   | 0.552         | 0.545    | 0.0309 | 0.95  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2319 | 0.6584   | 0.557         | 0.518    | 0.0733 | 0.77  |      |
| 2022    | 282   | 0.2229 | 0.6346   | 0.551         | 0.567    | 0.0326 | 0.99  |      |
| 2023    | 285   | 0.2336 | 0.6606   | 0.552         | 0.565    | 0.0606 | 0.73  |      |
| 2024    | 285   | 0.2067 | 0.6018   | 0.553         | 0.547    | 0.0644 | 1.36  |      |
| 2025    | 284   | 0.2191 | 0.6282   | 0.545         | 0.535    | 0.0311 | 1.00  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2349 | 0.6624   | 0.549         | 0.511    | 0.0522 | 0.95  |      |
| mid (wk 7–12)  | 430   | 0.2195 | 0.6300   | 0.549         | 0.560    | 0.0422 | 1.00  |      |
| late (wk 13+)  | 461   | 0.2163 | 0.6226   | 0.549         | 0.553    | 0.0326 | 0.89  |      |
| playoffs       | 65    | 0.2054 | 0.5980   | 0.606         | 0.662    | 0.0780 | 1.39  |      |

Rolling check: 14 windows of 100 games; no drift alert (2 windows breached).

### injury — kickoff − 24 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.76, 1.11] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2238         | [0.2156, 0.2322]                 |
| Log loss (0 forecasts clipped)                                  | 0.6386         | [0.6203, 0.6572]                 |
| Accuracy (secondary)                                            | 63.7%          |                                  |
| AUC                                                             | 0.685          | [0.657, 0.714]                   |
| ECE, 10 fixed bins                                              | 0.0277         | [0.0213, 0.0584]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1509         |                                  |
| ECE, 10 equal-count bins                                        | 0.0332         | [0.0325, 0.0714]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1057         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.924          | [0.762, 1.114]; [0.761, 1.088]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.011         | [-0.134, 0.112]; [-0.126, 0.103] |
| Spiegelhalter z (p)                                             | 0.93 (p 0.350) |                                  |
| Mean distance from ½ (sharpness)                                | 0.142          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2238      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0017      | 0.0256     | 0.2478      | 0.0008              | 0.0010                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.058      | -0.046         | 0.0123 [0.0078, 0.0170]    | 0.0284 [0.0181, 0.0391]    |
| base rate (prior seasons)       | 1420  | 0.097       | 0.073          | -0.0241 [-0.0320, -0.0164] | -0.0504 [-0.0678, -0.0328] |

![reliability, fixed bins](injury-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](injury-kickoff-24-h-reliability-quantile.svg) ![rolling](injury-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 2     | 0.085         | 0.500    | [0.095, 0.905] | under 10 games |
| 0.10–0.20      | 26    | 0.157         | 0.308    | [0.165, 0.500] |                |
| 0.20–0.30      | 76    | 0.258         | 0.355    | [0.257, 0.467] |                |
| 0.30–0.40      | 158   | 0.359         | 0.323    | [0.255, 0.399] |                |
| 0.40–0.50      | 267   | 0.451         | 0.423    | [0.365, 0.483] |                |
| 0.50–0.60      | 306   | 0.549         | 0.516    | [0.460, 0.572] |                |
| 0.60–0.70      | 298   | 0.648         | 0.654    | [0.599, 0.706] |                |
| 0.70–0.80      | 205   | 0.745         | 0.741    | [0.677, 0.797] |                |
| 0.80–0.90      | 71    | 0.837         | 0.845    | [0.743, 0.911] |                |
| 0.90–1.00      | 11    | 0.917         | 1.000    | [0.741, 1.000] |                |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.08–0.34      | 142   | 0.253         | 0.359    | [0.285, 0.441] |      |
| 0.34–0.41      | 142   | 0.377         | 0.324    | [0.252, 0.405] |      |
| 0.41–0.46      | 142   | 0.437         | 0.423    | [0.344, 0.505] |      |
| 0.46–0.51      | 142   | 0.486         | 0.458    | [0.378, 0.540] |      |
| 0.51–0.56      | 142   | 0.533         | 0.451    | [0.371, 0.533] |      |
| 0.56–0.60      | 142   | 0.583         | 0.585    | [0.502, 0.662] |      |
| 0.60–0.65      | 142   | 0.626         | 0.613    | [0.531, 0.689] |      |
| 0.65–0.70      | 142   | 0.677         | 0.697    | [0.617, 0.767] |      |
| 0.70–0.77      | 142   | 0.730         | 0.739    | [0.662, 0.805] |      |
| 0.77–0.93      | 142   | 0.820         | 0.817    | [0.745, 0.872] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 573   | 0.2474 | 0.6880   | 0.503         | 0.473    | 0.0301 | 0.93  |      |
| 60–70   | 456   | 0.2244 | 0.6412   | 0.548         | 0.539    | 0.0169 | 1.12  |      |
| 70–80   | 281   | 0.2040 | 0.5983   | 0.613         | 0.637    | 0.0290 | 0.77  |      |
| 80+     | 110   | 0.1488 | 0.4743   | 0.670         | 0.727    | 0.0570 | 0.76  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2586 | 0.7122   | 0.518         | 0.497    | 0.0789 | 0.04  |      |
| 60–70   | 452   | 0.2389 | 0.6738   | 0.528         | 0.504    | 0.0770 | 0.75  |      |
| 70–80   | 337   | 0.1995 | 0.5902   | 0.593         | 0.593    | 0.0729 | 1.04  |      |
| 80+     | 148   | 0.1195 | 0.4014   | 0.644         | 0.730    | 0.0924 | 1.28  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 891   | 0.2156 | 0.6194   | 0.655         | 0.646    | 0.0159 | 1.16  |          |
| away favourite | 529   | 0.2377 | 0.6710   | 0.380         | 0.378    | 0.0476 | 0.29  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2247 | 0.6406   | 0.549         | 0.541    | 0.0322 | 0.91  |      |
| playoffs       | 65    | 0.2051 | 0.5977   | 0.612         | 0.662    | 0.1141 | 1.41  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2300 | 0.6522   | 0.589         | 0.590    | 0.0417 | 0.68  |      |
| no QB change | 1337  | 0.2234 | 0.6378   | 0.550         | 0.544    | 0.0278 | 0.94  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2293 | 0.6514   | 0.549         | 0.552    | 0.0935 | 0.81  |      |
| normal rest | 1333  | 0.2235 | 0.6378   | 0.552         | 0.546    | 0.0266 | 0.93  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2204 | 0.6333   | 0.525         | 0.594    | 0.1801 | 1.42  |      |
| home venue | 1388  | 0.2239 | 0.6388   | 0.553         | 0.545    | 0.0278 | 0.92  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2314 | 0.6573   | 0.558         | 0.518    | 0.0716 | 0.78  |      |
| 2022    | 282   | 0.2253 | 0.6396   | 0.550         | 0.567    | 0.0337 | 0.90  |      |
| 2023    | 285   | 0.2326 | 0.6590   | 0.553         | 0.565    | 0.0428 | 0.74  |      |
| 2024    | 285   | 0.2081 | 0.6046   | 0.554         | 0.547    | 0.0650 | 1.30  |      |
| 2025    | 284   | 0.2217 | 0.6328   | 0.547         | 0.535    | 0.0517 | 0.95  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2362 | 0.6656   | 0.548         | 0.511    | 0.0523 | 0.91  |      |
| mid (wk 7–12)  | 430   | 0.2205 | 0.6322   | 0.551         | 0.560    | 0.0345 | 0.96  |      |
| late (wk 13+)  | 461   | 0.2170 | 0.6234   | 0.549         | 0.553    | 0.0483 | 0.87  |      |
| playoffs       | 65    | 0.2051 | 0.5977   | 0.612         | 0.662    | 0.1141 | 1.41  |      |

Rolling check: 14 windows of 100 games; no drift alert (2 windows breached).

### rest — kickoff − 24 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.77, 1.13] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2237         | [0.2155, 0.2320]                 |
| Log loss (0 forecasts clipped)                                  | 0.6385         | [0.6204, 0.6569]                 |
| Accuracy (secondary)                                            | 63.8%          |                                  |
| AUC                                                             | 0.685          | [0.658, 0.714]                   |
| ECE, 10 fixed bins                                              | 0.0268         | [0.0214, 0.0583]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1786         |                                  |
| ECE, 10 equal-count bins                                        | 0.0302         | [0.0280, 0.0651]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1098         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.933          | [0.768, 1.128]; [0.768, 1.098]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.001         | [-0.121, 0.122]; [-0.115, 0.113] |
| Spiegelhalter z (p)                                             | 0.75 (p 0.454) |                                  |
| Mean distance from ½ (sharpness)                                | 0.140          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2237      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0017      | 0.0245     | 0.2478      | 0.0008              | 0.0021                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.058      | -0.046         | 0.0122 [0.0076, 0.0171]    | 0.0283 [0.0183, 0.0392]    |
| base rate (prior seasons)       | 1420  | 0.098       | 0.073          | -0.0242 [-0.0323, -0.0165] | -0.0505 [-0.0687, -0.0327] |

![reliability, fixed bins](rest-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](rest-kickoff-24-h-reliability-quantile.svg) ![rolling](rest-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 27    | 0.155         | 0.333    | [0.186, 0.522] |                |
| 0.20–0.30      | 78    | 0.257         | 0.359    | [0.261, 0.470] |                |
| 0.30–0.40      | 151   | 0.359         | 0.351    | [0.279, 0.430] |                |
| 0.40–0.50      | 286   | 0.449         | 0.406    | [0.350, 0.463] |                |
| 0.50–0.60      | 309   | 0.548         | 0.528    | [0.472, 0.582] |                |
| 0.60–0.70      | 286   | 0.647         | 0.650    | [0.593, 0.703] |                |
| 0.70–0.80      | 197   | 0.743         | 0.756    | [0.692, 0.811] |                |
| 0.80–0.90      | 78    | 0.836         | 0.821    | [0.721, 0.890] |                |
| 0.90–1.00      | 8     | 0.913         | 1.000    | [0.676, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.11–0.34      | 142   | 0.255         | 0.338    | [0.265, 0.419] |      |
| 0.34–0.41      | 142   | 0.377         | 0.401    | [0.324, 0.484] |      |
| 0.41–0.46      | 142   | 0.434         | 0.324    | [0.252, 0.405] |      |
| 0.46–0.51      | 142   | 0.483         | 0.479    | [0.398, 0.561] |      |
| 0.51–0.55      | 142   | 0.530         | 0.507    | [0.426, 0.588] |      |
| 0.55–0.60      | 142   | 0.574         | 0.549    | [0.467, 0.629] |      |
| 0.60–0.64      | 142   | 0.623         | 0.627    | [0.545, 0.702] |      |
| 0.64–0.70      | 142   | 0.671         | 0.683    | [0.603, 0.754] |      |
| 0.70–0.76      | 142   | 0.729         | 0.725    | [0.647, 0.792] |      |
| 0.76–0.92      | 142   | 0.817         | 0.831    | [0.761, 0.884] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 595   | 0.2449 | 0.6828   | 0.500         | 0.469    | 0.0315 | 1.31  |      |
| 60–70   | 437   | 0.2267 | 0.6457   | 0.548         | 0.547    | 0.0048 | 1.04  |      |
| 70–80   | 275   | 0.1982 | 0.5850   | 0.605         | 0.644    | 0.0382 | 0.83  |      |
| 80+     | 113   | 0.1628 | 0.5079   | 0.679         | 0.717    | 0.0596 | 0.70  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2579 | 0.7105   | 0.514         | 0.497    | 0.0728 | 0.06  |      |
| 60–70   | 452   | 0.2382 | 0.6725   | 0.524         | 0.504    | 0.0694 | 0.77  |      |
| 70–80   | 337   | 0.2006 | 0.5923   | 0.592         | 0.593    | 0.0882 | 1.04  |      |
| 80+     | 148   | 0.1205 | 0.4050   | 0.645         | 0.730    | 0.1092 | 1.28  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 878   | 0.2149 | 0.6181   | 0.653         | 0.649    | 0.0133 | 1.15  |          |
| away favourite | 542   | 0.2379 | 0.6717   | 0.382         | 0.380    | 0.0487 | 0.30  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2245 | 0.6402   | 0.547         | 0.541    | 0.0295 | 0.92  |      |
| playoffs       | 65    | 0.2081 | 0.6038   | 0.609         | 0.662    | 0.1114 | 1.17  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2337 | 0.6612   | 0.585         | 0.590    | 0.0569 | 0.61  |      |
| no QB change | 1337  | 0.2231 | 0.6371   | 0.547         | 0.544    | 0.0277 | 0.96  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2279 | 0.6465   | 0.548         | 0.552    | 0.0587 | 0.87  |      |
| normal rest | 1333  | 0.2235 | 0.6380   | 0.550         | 0.546    | 0.0301 | 0.94  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2241 | 0.6413   | 0.531         | 0.594    | 0.1731 | 1.27  |      |
| home venue | 1388  | 0.2237 | 0.6385   | 0.550         | 0.545    | 0.0294 | 0.93  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2313 | 0.6572   | 0.555         | 0.518    | 0.0643 | 0.78  |      |
| 2022    | 282   | 0.2230 | 0.6351   | 0.550         | 0.567    | 0.0342 | 0.98  |      |
| 2023    | 285   | 0.2330 | 0.6590   | 0.551         | 0.565    | 0.0692 | 0.75  |      |
| 2024    | 285   | 0.2105 | 0.6095   | 0.550         | 0.547    | 0.0522 | 1.24  |      |
| 2025    | 284   | 0.2208 | 0.6320   | 0.541         | 0.535    | 0.0519 | 0.97  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2348 | 0.6622   | 0.546         | 0.511    | 0.0606 | 0.95  |      |
| mid (wk 7–12)  | 430   | 0.2208 | 0.6329   | 0.546         | 0.560    | 0.0476 | 0.97  |      |
| late (wk 13+)  | 461   | 0.2175 | 0.6249   | 0.547         | 0.553    | 0.0499 | 0.87  |      |
| playoffs       | 65    | 0.2081 | 0.6038   | 0.609         | 0.662    | 0.1114 | 1.17  |      |

Rolling check: 14 windows of 100 games; no drift alert (2 windows breached).

### home — kickoff − 24 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.76, 1.13] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2240         | [0.2160, 0.2319]                 |
| Log loss (0 forecasts clipped)                                  | 0.6399         | [0.6222, 0.6575]                 |
| Accuracy (secondary)                                            | 64.6%          |                                  |
| AUC                                                             | 0.686          | [0.658, 0.715]                   |
| ECE, 10 fixed bins                                              | 0.0374         | [0.0282, 0.0674]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.1228         |                                  |
| ECE, 10 equal-count bins                                        | 0.0398         | [0.0349, 0.0712]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1309         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.931          | [0.762, 1.127]; [0.765, 1.096]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.090          | [-0.024, 0.211]; [-0.021, 0.201] |
| Spiegelhalter z (p)                                             | 0.41 (p 0.679) |                                  |
| Mean distance from ½ (sharpness)                                | 0.136          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2240      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0031      | 0.0270     | 0.2478      | 0.0008              | 0.0009                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.059      | -0.049         | 0.0125 [0.0077, 0.0176]    | 0.0296 [0.0190, 0.0408]    |
| base rate (prior seasons)       | 1420  | 0.097       | 0.071          | -0.0240 [-0.0320, -0.0160] | -0.0491 [-0.0669, -0.0311] |

![reliability, fixed bins](home-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](home-kickoff-24-h-reliability-quantile.svg) ![rolling](home-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 3     | 0.093         | 0.667    | [0.208, 0.939] | under 10 games |
| 0.10–0.20      | 32    | 0.161         | 0.281    | [0.156, 0.454] |                |
| 0.20–0.30      | 95    | 0.256         | 0.379    | [0.288, 0.479] |                |
| 0.30–0.40      | 190   | 0.358         | 0.363    | [0.298, 0.434] |                |
| 0.40–0.50      | 298   | 0.452         | 0.409    | [0.355, 0.466] |                |
| 0.50–0.60      | 318   | 0.551         | 0.563    | [0.508, 0.616] |                |
| 0.60–0.70      | 257   | 0.649         | 0.673    | [0.614, 0.728] |                |
| 0.70–0.80      | 169   | 0.744         | 0.811    | [0.745, 0.863] |                |
| 0.80–0.90      | 52    | 0.839         | 0.827    | [0.703, 0.906] |                |
| 0.90–1.00      | 6     | 0.904         | 1.000    | [0.610, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.31      | 142   | 0.235         | 0.366    | [0.291, 0.448] |      |
| 0.32–0.39      | 142   | 0.353         | 0.345    | [0.272, 0.426] |      |
| 0.39–0.44      | 142   | 0.412         | 0.366    | [0.291, 0.448] |      |
| 0.44–0.49      | 142   | 0.462         | 0.465    | [0.385, 0.547] |      |
| 0.49–0.53      | 142   | 0.508         | 0.465    | [0.385, 0.547] |      |
| 0.53–0.58      | 142   | 0.554         | 0.549    | [0.467, 0.629] |      |
| 0.58–0.62      | 142   | 0.596         | 0.620    | [0.538, 0.695] |      |
| 0.62–0.68      | 142   | 0.650         | 0.718    | [0.639, 0.786] |      |
| 0.68–0.74      | 142   | 0.708         | 0.775    | [0.699, 0.836] |      |
| 0.74–0.91      | 142   | 0.800         | 0.796    | [0.722, 0.854] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 616   | 0.2441 | 0.6813   | 0.503         | 0.489    | 0.0266 | 1.41  |      |
| 60–70   | 447   | 0.2254 | 0.6432   | 0.526         | 0.541    | 0.0158 | 1.04  |      |
| 70–80   | 264   | 0.1930 | 0.5749   | 0.569         | 0.655    | 0.0867 | 0.88  |      |
| 80+     | 93    | 0.1718 | 0.5341   | 0.586         | 0.645    | 0.0730 | 0.72  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2557 | 0.7062   | 0.493         | 0.497    | 0.0586 | 0.15  |      |
| 60–70   | 452   | 0.2386 | 0.6734   | 0.502         | 0.504    | 0.0630 | 0.74  |      |
| 70–80   | 337   | 0.2021 | 0.5960   | 0.569         | 0.593    | 0.0875 | 1.03  |      |
| 80+     | 148   | 0.1257 | 0.4213   | 0.625         | 0.730    | 0.1299 | 1.25  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 802   | 0.2113 | 0.6109   | 0.645         | 0.671    | 0.0277 | 1.11  |          |
| away favourite | 618   | 0.2405 | 0.6776   | 0.376         | 0.385    | 0.0500 | 0.24  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2249 | 0.6419   | 0.525         | 0.541    | 0.0401 | 0.91  |      |
| playoffs       | 65    | 0.2051 | 0.5977   | 0.581         | 0.662    | 0.1373 | 1.48  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2343 | 0.6613   | 0.564         | 0.590    | 0.1081 | 0.62  |      |
| no QB change | 1337  | 0.2233 | 0.6386   | 0.526         | 0.544    | 0.0397 | 0.95  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2276 | 0.6462   | 0.523         | 0.552    | 0.0661 | 0.87  |      |
| normal rest | 1333  | 0.2237 | 0.6395   | 0.528         | 0.546    | 0.0420 | 0.93  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2319 | 0.6589   | 0.510         | 0.594    | 0.1938 | 0.98  |      |
| home venue | 1388  | 0.2238 | 0.6395   | 0.528         | 0.545    | 0.0378 | 0.93  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2292 | 0.6552   | 0.508         | 0.518    | 0.0653 | 0.77  |      |
| 2022    | 282   | 0.2275 | 0.6455   | 0.510         | 0.567    | 0.0581 | 0.94  |      |
| 2023    | 285   | 0.2337 | 0.6607   | 0.537         | 0.565    | 0.0672 | 0.75  |      |
| 2024    | 285   | 0.2085 | 0.6057   | 0.545         | 0.547    | 0.0600 | 1.31  |      |
| 2025    | 284   | 0.2211 | 0.6324   | 0.538         | 0.535    | 0.0575 | 0.98  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2344 | 0.6617   | 0.524         | 0.511    | 0.0584 | 0.92  |      |
| mid (wk 7–12)  | 430   | 0.2219 | 0.6360   | 0.526         | 0.560    | 0.0655 | 0.97  |      |
| late (wk 13+)  | 461   | 0.2182 | 0.6275   | 0.526         | 0.553    | 0.0351 | 0.87  |      |
| playoffs       | 65    | 0.2051 | 0.5977   | 0.581         | 0.662    | 0.1373 | 1.48  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### v_adjustments — kickoff − 24 h (backtest)

Version `Task 004 (Elo + home + QB)`, reference. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.73, 1.08] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2248         | [0.2166, 0.2328]                 |
| Log loss (0 forecasts clipped)                                  | 0.6411         | [0.6231, 0.6592]                 |
| Accuracy (secondary)                                            | 63.5%          |                                  |
| AUC                                                             | 0.681          | [0.654, 0.710]                   |
| ECE, 10 fixed bins                                              | 0.0245         | [0.0211, 0.0555]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.2098         |                                  |
| ECE, 10 equal-count bins                                        | 0.0332         | [0.0301, 0.0676]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1244         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.894          | [0.733, 1.083]; [0.733, 1.054]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.049          | [-0.066, 0.169]; [-0.063, 0.161] |
| Spiegelhalter z (p)                                             | 1.04 (p 0.296) |                                  |
| Mean distance from ½ (sharpness)                                | 0.140          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2248      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0019      | 0.0242     | 0.2478      | 0.0008              | 0.0015                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.063      | -0.051         | 0.0133 [0.0085, 0.0180]    | 0.0309 [0.0202, 0.0415]    |
| base rate (prior seasons)       | 1420  | 0.093       | 0.069          | -0.0231 [-0.0312, -0.0153] | -0.0479 [-0.0660, -0.0302] |

![reliability, fixed bins](v-adjustments-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](v-adjustments-kickoff-24-h-reliability-quantile.svg) ![rolling](v-adjustments-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 1     | 0.090         | 0.000    | [0.000, 0.793] | under 10 games |
| 0.10–0.20      | 30    | 0.157         | 0.367    | [0.219, 0.545] |                |
| 0.20–0.30      | 93    | 0.258         | 0.366    | [0.275, 0.467] |                |
| 0.30–0.40      | 177   | 0.358         | 0.345    | [0.279, 0.417] |                |
| 0.40–0.50      | 267   | 0.449         | 0.431    | [0.373, 0.491] |                |
| 0.50–0.60      | 327   | 0.549         | 0.535    | [0.481, 0.589] |                |
| 0.60–0.70      | 263   | 0.649         | 0.662    | [0.602, 0.716] |                |
| 0.70–0.80      | 185   | 0.743         | 0.757    | [0.690, 0.813] |                |
| 0.80–0.90      | 70    | 0.841         | 0.843    | [0.740, 0.910] |                |
| 0.90–1.00      | 7     | 0.912         | 1.000    | [0.646, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.32      | 142   | 0.242         | 0.366    | [0.291, 0.448] |      |
| 0.32–0.39      | 142   | 0.360         | 0.331    | [0.259, 0.412] |      |
| 0.39–0.44      | 142   | 0.421         | 0.423    | [0.344, 0.505] |      |
| 0.45–0.50      | 142   | 0.471         | 0.437    | [0.358, 0.519] |      |
| 0.50–0.54      | 142   | 0.521         | 0.465    | [0.385, 0.547] |      |
| 0.54–0.59      | 142   | 0.564         | 0.556    | [0.474, 0.635] |      |
| 0.59–0.63      | 142   | 0.610         | 0.662    | [0.581, 0.735] |      |
| 0.63–0.69      | 142   | 0.664         | 0.669    | [0.588, 0.741] |      |
| 0.69–0.75      | 142   | 0.722         | 0.732    | [0.654, 0.798] |      |
| 0.75–0.92      | 142   | 0.813         | 0.824    | [0.753, 0.878] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 594   | 0.2458 | 0.6847   | 0.504         | 0.488    | 0.0162 | 1.17  |      |
| 60–70   | 440   | 0.2253 | 0.6430   | 0.532         | 0.534    | 0.0127 | 1.05  |      |
| 70–80   | 278   | 0.2030 | 0.5958   | 0.581         | 0.626    | 0.0450 | 0.80  |      |
| 80+     | 108   | 0.1636 | 0.5110   | 0.649         | 0.713    | 0.0661 | 0.70  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2596 | 0.7142   | 0.503         | 0.497    | 0.0707 | -0.04 |      |
| 60–70   | 452   | 0.2380 | 0.6722   | 0.513         | 0.504    | 0.0696 | 0.75  |      |
| 70–80   | 337   | 0.2022 | 0.5962   | 0.582         | 0.593    | 0.0840 | 1.00  |      |
| 80+     | 148   | 0.1227 | 0.4105   | 0.639         | 0.730    | 0.1062 | 1.25  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 852   | 0.2141 | 0.6166   | 0.649         | 0.651    | 0.0131 | 1.16  |          |
| away favourite | 568   | 0.2409 | 0.6779   | 0.373         | 0.389    | 0.0416 | 0.27  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2255 | 0.6426   | 0.537         | 0.541    | 0.0284 | 0.88  |      |
| playoffs       | 65    | 0.2116 | 0.6119   | 0.588         | 0.662    | 0.0878 | 1.10  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 83    | 0.2253 | 0.6428   | 0.569         | 0.590    | 0.0872 | 0.76  |      |
| no QB change | 1337  | 0.2248 | 0.6410   | 0.537         | 0.544    | 0.0238 | 0.90  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2295 | 0.6500   | 0.534         | 0.552    | 0.0774 | 0.80  |      |
| normal rest | 1333  | 0.2245 | 0.6406   | 0.539         | 0.546    | 0.0262 | 0.90  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2473 | 0.6881   | 0.460         | 0.594    | 0.2323 | 0.94  |      |
| home venue | 1388  | 0.2243 | 0.6401   | 0.541         | 0.545    | 0.0301 | 0.90  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2327 | 0.6600   | 0.559         | 0.518    | 0.0750 | 0.76  |      |
| 2022    | 282   | 0.2294 | 0.6500   | 0.484         | 0.567    | 0.0836 | 0.98  |      |
| 2023    | 285   | 0.2335 | 0.6603   | 0.553         | 0.565    | 0.0491 | 0.73  |      |
| 2024    | 285   | 0.2091 | 0.6066   | 0.553         | 0.547    | 0.0596 | 1.28  |      |
| 2025    | 284   | 0.2195 | 0.6289   | 0.544         | 0.535    | 0.0335 | 0.98  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2367 | 0.6661   | 0.534         | 0.511    | 0.0519 | 0.85  |      |
| mid (wk 7–12)  | 430   | 0.2209 | 0.6337   | 0.537         | 0.560    | 0.0495 | 0.96  |      |
| late (wk 13+)  | 461   | 0.2184 | 0.6271   | 0.539         | 0.553    | 0.0207 | 0.85  |      |
| playoffs       | 65    | 0.2116 | 0.6119   | 0.588         | 0.662    | 0.0878 | 1.10  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### sportsbook consensus — kickoff − 24 h (backtest)

Version `task-001:median:proportional`, market. Seasons 2025; 284 games. **Verdict: well calibrated** (slope 95% interval [0.73, 1.36] on 284 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2118         | [0.1930, 0.2299]                 |
| Log loss (0 forecasts clipped)                                  | 0.6097         | [0.5681, 0.6510]                 |
| Accuracy (secondary)                                            | 66.2%          |                                  |
| AUC                                                             | 0.719          | [0.663, 0.777]                   |
| ECE, 10 fixed bins                                              | 0.0472         | [0.0408, 0.1145]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1019         |                                  |
| ECE, 10 equal-count bins                                        | 0.0339         | [0.0474, 0.1240]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0822         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.018          | [0.731, 1.363]; [0.692, 1.344]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.030         | [-0.295, 0.230]; [-0.287, 0.228] |
| Spiegelhalter z (p)                                             | 0.02 (p 0.981) |                                  |
| Mean distance from ½ (sharpness)                                | 0.166          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                          | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 261 of 284 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.1930      | 0.2300     | 0.2488      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                     | 0.0029      | 0.0396     | 0.2488      | 0.0007              | 0.0010                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 284   | -0.004      | -0.004         | 0.0009 [-0.0011, 0.0030]   | 0.0027 [-0.0019, 0.0076]   |
| base rate (prior seasons)       | 284   | 0.150       | 0.118          | -0.0373 [-0.0559, -0.0187] | -0.0815 [-0.1233, -0.0399] |

![reliability, fixed bins](sportsbook-consensus-kickoff-24-h-reliability-fixed.svg) ![reliability, equal-count bins](sportsbook-consensus-kickoff-24-h-reliability-quantile.svg) ![rolling](sportsbook-consensus-kickoff-24-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 9     | 0.167         | 0.222    | [0.063, 0.547] | under 10 games |
| 0.20–0.30      | 28    | 0.251         | 0.214    | [0.102, 0.395] |                |
| 0.30–0.40      | 35    | 0.352         | 0.400    | [0.256, 0.564] |                |
| 0.40–0.50      | 48    | 0.446         | 0.417    | [0.288, 0.557] |                |
| 0.50–0.60      | 45    | 0.552         | 0.578    | [0.433, 0.710] |                |
| 0.60–0.70      | 48    | 0.641         | 0.563    | [0.423, 0.693] |                |
| 0.70–0.80      | 46    | 0.746         | 0.717    | [0.575, 0.827] |                |
| 0.80–0.90      | 25    | 0.858         | 0.960    | [0.805, 0.993] |                |
| 0.90–1.00      | 0     | —             | —        | —              | empty          |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.13–0.27      | 28    | 0.214         | 0.214    | [0.102, 0.395] |      |
| 0.27–0.35      | 28    | 0.315         | 0.286    | [0.153, 0.471] |      |
| 0.36–0.42      | 29    | 0.393         | 0.448    | [0.284, 0.625] |      |
| 0.42–0.48      | 28    | 0.452         | 0.429    | [0.265, 0.609] |      |
| 0.48–0.55      | 29    | 0.519         | 0.517    | [0.344, 0.686] |      |
| 0.55–0.61      | 28    | 0.578         | 0.536    | [0.358, 0.705] |      |
| 0.61–0.66      | 28    | 0.627         | 0.607    | [0.424, 0.764] |      |
| 0.66–0.73      | 29    | 0.695         | 0.690    | [0.508, 0.827] |      |
| 0.73–0.78      | 28    | 0.756         | 0.679    | [0.493, 0.821] |      |
| 0.78–0.90      | 29    | 0.849         | 0.931    | [0.780, 0.981] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 93    | 0.2415 | 0.6760   | 0.497         | 0.495    | 0.0273 | 1.73  |      |
| 60–70   | 83    | 0.2483 | 0.6906   | 0.519         | 0.494    | 0.0660 | 0.54  |      |
| 70–80   | 74    | 0.1935 | 0.5768   | 0.559         | 0.527    | 0.0316 | 0.98  |      |
| 80+     | 34    | 0.0811 | 0.3025   | 0.675         | 0.765    | 0.0896 | 1.32  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 95    | 0.2421 | 0.6774   | 0.498         | 0.495    | 0.0607 | 1.46  |      |
| 60–70   | 84    | 0.2526 | 0.6998   | 0.516         | 0.488    | 0.0858 | 0.44  |      |
| 70–80   | 66    | 0.1962 | 0.5843   | 0.555         | 0.545    | 0.0417 | 0.92  |      |
| 80+     | 39    | 0.0764 | 0.2938   | 0.675         | 0.718    | 0.0876 | 1.49  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| home favourite | 163   | 0.2069 | 0.5975   | 0.680         | 0.675    | 0.0570 | 1.10  |                  |
| away favourite | 120   | 0.2181 | 0.6256   | 0.352         | 0.350    | 0.0385 | 1.02  |                  |
| even           | 1     | 0.2500 | 0.6931   | 0.500         | 0.000    | 0.5000 | —     | small (under 30) |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| regular season | 271   | 0.2132 | 0.6126   | 0.543         | 0.539    | 0.0540 | 0.98  |                  |
| playoffs       | 13    | 0.1816 | 0.5491   | 0.489         | 0.462    | 0.1573 | —     | small (under 30) |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| QB change    | 18    | 0.1831 | 0.5406   | 0.560         | 0.500    | 0.2551 | —     | small (under 30) |
| no QB change | 266   | 0.2137 | 0.6144   | 0.540         | 0.538    | 0.0331 | 1.00  |                  |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| short rest  | 19    | 0.2823 | 0.7578   | 0.504         | 0.579    | 0.2874 | —     | small (under 30) |
| normal rest | 265   | 0.2067 | 0.5991   | 0.544         | 0.532    | 0.0459 | 1.14  |                  |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| neutral    | 8     | 0.1738 | 0.5316   | 0.433         | 0.500    | 0.1487 | —     | small (under 30) |
| home venue | 276   | 0.2129 | 0.6120   | 0.544         | 0.536    | 0.0481 | 1.00  |                  |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2025    | 284   | 0.2118 | 0.6097   | 0.541         | 0.535    | 0.0472 | 1.02  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| early (wk 1–6) | 92    | 0.2156 | 0.6195   | 0.544         | 0.565    | 0.0664 | 1.05  |                  |
| mid (wk 7–12)  | 85    | 0.1957 | 0.5772   | 0.540         | 0.541    | 0.0755 | 1.23  |                  |
| late (wk 13+)  | 94    | 0.2268 | 0.6379   | 0.546         | 0.511    | 0.1491 | 0.78  |                  |
| playoffs       | 13    | 0.1816 | 0.5491   | 0.489         | 0.462    | 0.1573 | —     | small (under 30) |

Rolling check: 3 windows of 100 games; no drift alert (0 windows breached).

### margin-rating — kickoff − 1 h (backtest)

Version `1.0.0`, independent. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.74, 1.11] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2259         | [0.2175, 0.2338]                 |
| Log loss (0 forecasts clipped)                                  | 0.6434         | [0.6248, 0.6610]                 |
| Accuracy (secondary)                                            | 63.2%          |                                  |
| AUC                                                             | 0.678          | [0.650, 0.707]                   |
| ECE, 10 fixed bins                                              | 0.0295         | [0.0227, 0.0594]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.2178         |                                  |
| ECE, 10 equal-count bins                                        | 0.0391         | [0.0261, 0.0658]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0912         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.914          | [0.744, 1.105]; [0.747, 1.082]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.022         | [-0.144, 0.102]; [-0.137, 0.094] |
| Spiegelhalter z (p)                                             | 1.10 (p 0.270) |                                  |
| Mean distance from ½ (sharpness)                                | 0.138          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2259      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0024      | 0.0226     | 0.2478      | 0.0008              | 0.0025                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.068      | -0.054         | 0.0144 [0.0094, 0.0194]    | 0.0331 [0.0224, 0.0438]    |
| base rate (prior seasons)       | 1420  | 0.089       | 0.066          | -0.0220 [-0.0299, -0.0142] | -0.0456 [-0.0631, -0.0283] |

![reliability, fixed bins](margin-rating-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](margin-rating-kickoff-1-h-reliability-quantile.svg) ![rolling](margin-rating-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 2     | 0.094         | 0.500    | [0.095, 0.905] | under 10 games |
| 0.10–0.20      | 18    | 0.171         | 0.389    | [0.203, 0.614] |                |
| 0.20–0.30      | 68    | 0.254         | 0.397    | [0.289, 0.516] |                |
| 0.30–0.40      | 161   | 0.357         | 0.317    | [0.250, 0.392] |                |
| 0.40–0.50      | 270   | 0.453         | 0.419    | [0.361, 0.478] |                |
| 0.50–0.60      | 318   | 0.551         | 0.528    | [0.473, 0.583] |                |
| 0.60–0.70      | 295   | 0.648         | 0.637    | [0.581, 0.690] |                |
| 0.70–0.80      | 208   | 0.745         | 0.740    | [0.677, 0.795] |                |
| 0.80–0.90      | 78    | 0.834         | 0.833    | [0.735, 0.900] |                |
| 0.90–1.00      | 2     | 0.908         | 1.000    | [0.342, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.35      | 142   | 0.268         | 0.359    | [0.285, 0.441] |      |
| 0.35–0.42      | 142   | 0.383         | 0.324    | [0.252, 0.405] |      |
| 0.42–0.47      | 142   | 0.444         | 0.380    | [0.305, 0.462] |      |
| 0.47–0.52      | 142   | 0.492         | 0.514    | [0.433, 0.595] |      |
| 0.52–0.56      | 142   | 0.539         | 0.507    | [0.426, 0.588] |      |
| 0.56–0.60      | 142   | 0.582         | 0.549    | [0.467, 0.629] |      |
| 0.60–0.65      | 142   | 0.627         | 0.592    | [0.509, 0.669] |      |
| 0.65–0.70      | 142   | 0.676         | 0.690    | [0.610, 0.760] |      |
| 0.70–0.76      | 142   | 0.729         | 0.754    | [0.677, 0.817] |      |
| 0.77–0.91      | 142   | 0.813         | 0.796    | [0.722, 0.854] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 588   | 0.2455 | 0.6841   | 0.506         | 0.478    | 0.0281 | 1.28  |      |
| 60–70   | 456   | 0.2243 | 0.6406   | 0.545         | 0.524    | 0.0213 | 1.15  |      |
| 70–80   | 276   | 0.2092 | 0.6102   | 0.624         | 0.656    | 0.0384 | 0.67  |      |
| 80+     | 100   | 0.1644 | 0.5086   | 0.702         | 0.750    | 0.0499 | 0.66  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2575 | 0.7098   | 0.524         | 0.497    | 0.0720 | 0.14  |      |
| 60–70   | 452   | 0.2376 | 0.6695   | 0.530         | 0.504    | 0.0494 | 0.82  |      |
| 70–80   | 337   | 0.2068 | 0.6056   | 0.598         | 0.593    | 0.0887 | 0.98  |      |
| 80+     | 148   | 0.1306 | 0.4333   | 0.639         | 0.730    | 0.1377 | 1.25  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 901   | 0.2188 | 0.6266   | 0.653         | 0.640    | 0.0127 | 1.12  |          |
| away favourite | 519   | 0.2383 | 0.6725   | 0.386         | 0.383    | 0.0586 | 0.30  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2262 | 0.6440   | 0.553         | 0.541    | 0.0352 | 0.91  |      |
| playoffs       | 65    | 0.2200 | 0.6304   | 0.602         | 0.662    | 0.1338 | 0.76  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2253 | 0.6431   | 0.570         | 0.574    | 0.0630 | 0.88  |      |
| no QB change | 1084  | 0.2261 | 0.6435   | 0.551         | 0.538    | 0.0321 | 0.92  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2254 | 0.6382   | 0.562         | 0.552    | 0.0793 | 0.94  |      |
| normal rest | 1333  | 0.2259 | 0.6437   | 0.555         | 0.546    | 0.0302 | 0.91  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2328 | 0.6585   | 0.501         | 0.594    | 0.1981 | 0.94  |      |
| home venue | 1388  | 0.2258 | 0.6430   | 0.557         | 0.545    | 0.0335 | 0.92  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2285 | 0.6505   | 0.517         | 0.518    | 0.0493 | 0.79  |      |
| 2022    | 282   | 0.2281 | 0.6476   | 0.561         | 0.567    | 0.0343 | 0.87  |      |
| 2023    | 285   | 0.2287 | 0.6494   | 0.571         | 0.565    | 0.0310 | 0.92  |      |
| 2024    | 285   | 0.2188 | 0.6282   | 0.565         | 0.547    | 0.0654 | 1.12  |      |
| 2025    | 284   | 0.2254 | 0.6412   | 0.563         | 0.535    | 0.0549 | 0.94  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2333 | 0.6593   | 0.549         | 0.511    | 0.0616 | 0.85  |      |
| mid (wk 7–12)  | 430   | 0.2249 | 0.6424   | 0.553         | 0.560    | 0.0280 | 0.89  |      |
| late (wk 13+)  | 461   | 0.2202 | 0.6302   | 0.556         | 0.553    | 0.0410 | 0.98  |      |
| playoffs       | 65    | 0.2200 | 0.6304   | 0.602         | 0.662    | 0.1338 | 0.76  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### efficiency — kickoff − 1 h (backtest)

Version `1.0.0`, independent. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.72, 1.08] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2276         | [0.2196, 0.2355]                 |
| Log loss (0 forecasts clipped)                                  | 0.6465         | [0.6285, 0.6638]                 |
| Accuracy (secondary)                                            | 62.9%          |                                  |
| AUC                                                             | 0.669          | [0.642, 0.699]                   |
| ECE, 10 fixed bins                                              | 0.0260         | [0.0205, 0.0569]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.2309         |                                  |
| ECE, 10 equal-count bins                                        | 0.0359         | [0.0305, 0.0703]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1109         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.889          | [0.722, 1.085]; [0.720, 1.058]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.005          | [-0.116, 0.129]; [-0.109, 0.118] |
| Spiegelhalter z (p)                                             | 1.31 (p 0.189) |                                  |
| Mean distance from ½ (sharpness)                                | 0.134          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2276      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0019      | 0.0224     | 0.2478      | 0.0008              | 0.0005                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.076      | -0.059         | 0.0161 [0.0114, 0.0208]    | 0.0362 [0.0260, 0.0466]    |
| base rate (prior seasons)       | 1420  | 0.082       | 0.062          | -0.0203 [-0.0282, -0.0128] | -0.0425 [-0.0603, -0.0259] |

![reliability, fixed bins](efficiency-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](efficiency-kickoff-1-h-reliability-quantile.svg) ![rolling](efficiency-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 25    | 0.169         | 0.400    | [0.234, 0.593] |                |
| 0.20–0.30      | 67    | 0.255         | 0.358    | [0.254, 0.478] |                |
| 0.30–0.40      | 154   | 0.357         | 0.357    | [0.286, 0.435] |                |
| 0.40–0.50      | 283   | 0.453         | 0.413    | [0.358, 0.472] |                |
| 0.50–0.60      | 339   | 0.550         | 0.528    | [0.475, 0.581] |                |
| 0.60–0.70      | 301   | 0.648         | 0.641    | [0.586, 0.693] |                |
| 0.70–0.80      | 167   | 0.745         | 0.749    | [0.678, 0.808] |                |
| 0.80–0.90      | 82    | 0.835         | 0.866    | [0.776, 0.923] |                |
| 0.90–1.00      | 2     | 0.919         | 1.000    | [0.342, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.10–0.34      | 142   | 0.265         | 0.352    | [0.278, 0.434] |      |
| 0.35–0.42      | 142   | 0.383         | 0.444    | [0.365, 0.526] |      |
| 0.42–0.47      | 142   | 0.442         | 0.331    | [0.259, 0.412] |      |
| 0.47–0.51      | 142   | 0.491         | 0.472    | [0.392, 0.554] |      |
| 0.51–0.55      | 142   | 0.533         | 0.514    | [0.433, 0.595] |      |
| 0.55–0.60      | 142   | 0.574         | 0.535    | [0.453, 0.615] |      |
| 0.60–0.64      | 142   | 0.617         | 0.620    | [0.538, 0.695] |      |
| 0.64–0.69      | 142   | 0.663         | 0.669    | [0.588, 0.741] |      |
| 0.69–0.76      | 142   | 0.720         | 0.725    | [0.647, 0.792] |      |
| 0.76–0.93      | 142   | 0.813         | 0.803    | [0.730, 0.860] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 622   | 0.2476 | 0.6884   | 0.506         | 0.476    | 0.0302 | 0.92  |      |
| 60–70   | 455   | 0.2300 | 0.6526   | 0.550         | 0.545    | 0.0048 | 0.95  |      |
| 70–80   | 234   | 0.2049 | 0.6014   | 0.605         | 0.637    | 0.0320 | 0.75  |      |
| 80+     | 109   | 0.1526 | 0.4787   | 0.684         | 0.761    | 0.0775 | 0.74  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2586 | 0.7121   | 0.517         | 0.497    | 0.0489 | 0.03  |      |
| 60–70   | 452   | 0.2410 | 0.6771   | 0.525         | 0.504    | 0.0637 | 0.73  |      |
| 70–80   | 337   | 0.2087 | 0.6089   | 0.592         | 0.593    | 0.0706 | 0.97  |      |
| 80+     | 148   | 0.1288 | 0.4248   | 0.638         | 0.730    | 0.1128 | 1.24  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 891   | 0.2190 | 0.6268   | 0.647         | 0.640    | 0.0146 | 1.11  |          |
| away favourite | 529   | 0.2422 | 0.6797   | 0.387         | 0.389    | 0.0452 | 0.20  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2278 | 0.6469   | 0.548         | 0.541    | 0.0293 | 0.90  |      |
| playoffs       | 65    | 0.2252 | 0.6378   | 0.586         | 0.662    | 0.1589 | 0.63  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2309 | 0.6553   | 0.558         | 0.574    | 0.0641 | 0.75  |      |
| no QB change | 1084  | 0.2266 | 0.6438   | 0.548         | 0.538    | 0.0250 | 0.93  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2348 | 0.6591   | 0.550         | 0.552    | 0.0987 | 0.77  |      |
| normal rest | 1333  | 0.2272 | 0.6457   | 0.550         | 0.546    | 0.0273 | 0.90  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2626 | 0.7191   | 0.421         | 0.594    | 0.2537 | 0.85  |      |
| home venue | 1388  | 0.2268 | 0.6448   | 0.553         | 0.545    | 0.0279 | 0.91  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2305 | 0.6525   | 0.555         | 0.518    | 0.0746 | 0.85  |      |
| 2022    | 282   | 0.2195 | 0.6287   | 0.551         | 0.567    | 0.0554 | 1.20  |      |
| 2023    | 285   | 0.2338 | 0.6606   | 0.552         | 0.565    | 0.0432 | 0.72  |      |
| 2024    | 285   | 0.2171 | 0.6236   | 0.551         | 0.547    | 0.0556 | 1.15  |      |
| 2025    | 284   | 0.2372 | 0.6671   | 0.541         | 0.535    | 0.0642 | 0.67  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2354 | 0.6630   | 0.547         | 0.511    | 0.0588 | 1.01  |      |
| mid (wk 7–12)  | 430   | 0.2221 | 0.6355   | 0.549         | 0.560    | 0.0378 | 0.95  |      |
| late (wk 13+)  | 461   | 0.2252 | 0.6414   | 0.549         | 0.553    | 0.0369 | 0.80  |      |
| playoffs       | 65    | 0.2252 | 0.6378   | 0.586         | 0.662    | 0.1589 | 0.63  |      |

Rolling check: 14 windows of 100 games; no drift alert (4 windows breached).

### team-stats-logistic — kickoff − 1 h (backtest)

Version `1.0.0`, independent. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.70, 1.05] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2296         | [0.2217, 0.2371]                 |
| Log loss (0 forecasts clipped)                                  | 0.6509         | [0.6335, 0.6675]                 |
| Accuracy (secondary)                                            | 61.7%          |                                  |
| AUC                                                             | 0.660          | [0.631, 0.688]                   |
| ECE, 10 fixed bins                                              | 0.0331         | [0.0228, 0.0623]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.2504         |                                  |
| ECE, 10 equal-count bins                                        | 0.0456         | [0.0319, 0.0740]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0985         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.862          | [0.698, 1.050]; [0.692, 1.032]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.007          | [-0.113, 0.127]; [-0.106, 0.120] |
| Spiegelhalter z (p)                                             | 1.61 (p 0.107) |                                  |
| Mean distance from ½ (sharpness)                                | 0.134          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2296      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0021      | 0.0195     | 0.2478      | 0.0008              | 0.0016                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.085      | -0.067         | 0.0181 [0.0126, 0.0235]    | 0.0406 [0.0286, 0.0528]    |
| base rate (prior seasons)       | 1420  | 0.074       | 0.055          | -0.0184 [-0.0257, -0.0110] | -0.0381 [-0.0542, -0.0220] |

![reliability, fixed bins](team-stats-logistic-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](team-stats-logistic-kickoff-1-h-reliability-quantile.svg) ![rolling](team-stats-logistic-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 12    | 0.166         | 0.417    | [0.193, 0.680] |                |
| 0.20–0.30      | 71    | 0.264         | 0.380    | [0.276, 0.497] |                |
| 0.30–0.40      | 182   | 0.357         | 0.313    | [0.250, 0.384] |                |
| 0.40–0.50      | 261   | 0.453         | 0.475    | [0.415, 0.536] |                |
| 0.50–0.60      | 342   | 0.550         | 0.523    | [0.470, 0.576] |                |
| 0.60–0.70      | 281   | 0.647         | 0.658    | [0.601, 0.711] |                |
| 0.70–0.80      | 203   | 0.746         | 0.700    | [0.633, 0.758] |                |
| 0.80–0.90      | 66    | 0.832         | 0.833    | [0.726, 0.904] |                |
| 0.90–1.00      | 2     | 0.933         | 1.000    | [0.342, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.12–0.34      | 142   | 0.279         | 0.345    | [0.272, 0.426] |      |
| 0.34–0.41      | 142   | 0.379         | 0.331    | [0.259, 0.412] |      |
| 0.41–0.47      | 142   | 0.437         | 0.479    | [0.398, 0.561] |      |
| 0.47–0.51      | 142   | 0.491         | 0.500    | [0.419, 0.581] |      |
| 0.51–0.55      | 142   | 0.533         | 0.486    | [0.405, 0.567] |      |
| 0.55–0.60      | 142   | 0.574         | 0.570    | [0.488, 0.649] |      |
| 0.60–0.64      | 142   | 0.619         | 0.676    | [0.595, 0.748] |      |
| 0.64–0.70      | 142   | 0.665         | 0.613    | [0.531, 0.689] |      |
| 0.70–0.75      | 142   | 0.725         | 0.627    | [0.545, 0.702] |      |
| 0.75–0.95      | 142   | 0.804         | 0.838    | [0.769, 0.890] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 603   | 0.2494 | 0.6920   | 0.508         | 0.502    | 0.0246 | 0.59  |      |
| 60–70   | 463   | 0.2225 | 0.6371   | 0.533         | 0.523    | 0.0242 | 1.16  |      |
| 70–80   | 274   | 0.2180 | 0.6273   | 0.621         | 0.617    | 0.0645 | 0.68  |      |
| 80+     | 80    | 0.1605 | 0.5020   | 0.735         | 0.775    | 0.0404 | 0.61  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2610 | 0.7174   | 0.521         | 0.497    | 0.0866 | 0.04  |      |
| 60–70   | 452   | 0.2412 | 0.6765   | 0.527         | 0.504    | 0.0352 | 0.71  |      |
| 70–80   | 337   | 0.2090 | 0.6110   | 0.588         | 0.593    | 0.0735 | 1.02  |      |
| 80+     | 148   | 0.1381 | 0.4468   | 0.633         | 0.730    | 0.1248 | 1.37  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 894   | 0.2239 | 0.6378   | 0.647         | 0.630    | 0.0246 | 1.00  |          |
| away favourite | 526   | 0.2392 | 0.6731   | 0.388         | 0.405    | 0.0475 | 0.57  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2301 | 0.6522   | 0.550         | 0.541    | 0.0374 | 0.85  |      |
| playoffs       | 65    | 0.2179 | 0.6252   | 0.572         | 0.662    | 0.0896 | 1.09  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2325 | 0.6577   | 0.556         | 0.574    | 0.0631 | 0.72  |      |
| no QB change | 1084  | 0.2287 | 0.6488   | 0.549         | 0.538    | 0.0275 | 0.91  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2343 | 0.6574   | 0.563         | 0.552    | 0.0902 | 0.82  |      |
| normal rest | 1333  | 0.2293 | 0.6505   | 0.550         | 0.546    | 0.0340 | 0.87  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2566 | 0.7096   | 0.424         | 0.594    | 0.2014 | 0.98  |      |
| home venue | 1388  | 0.2289 | 0.6496   | 0.554         | 0.545    | 0.0317 | 0.88  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2405 | 0.6727   | 0.553         | 0.518    | 0.0897 | 0.69  |      |
| 2022    | 282   | 0.2247 | 0.6409   | 0.549         | 0.567    | 0.0423 | 1.03  |      |
| 2023    | 285   | 0.2302 | 0.6513   | 0.553         | 0.565    | 0.0892 | 0.86  |      |
| 2024    | 285   | 0.2214 | 0.6349   | 0.553         | 0.547    | 0.0511 | 1.01  |      |
| 2025    | 284   | 0.2311 | 0.6548   | 0.545         | 0.535    | 0.0460 | 0.79  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2380 | 0.6694   | 0.548         | 0.511    | 0.0707 | 0.73  |      |
| mid (wk 7–12)  | 430   | 0.2311 | 0.6543   | 0.551         | 0.560    | 0.0321 | 0.79  |      |
| late (wk 13+)  | 461   | 0.2213 | 0.6327   | 0.550         | 0.553    | 0.0488 | 1.07  |      |
| playoffs       | 65    | 0.2179 | 0.6252   | 0.572         | 0.662    | 0.0896 | 1.09  |      |

Rolling check: 14 windows of 100 games; no drift alert (3 windows breached).

### elo — kickoff − 1 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.77, 1.13] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2237         | [0.2156, 0.2319]                 |
| Log loss (0 forecasts clipped)                                  | 0.6387         | [0.6207, 0.6568]                 |
| Accuracy (secondary)                                            | 63.6%          |                                  |
| AUC                                                             | 0.686          | [0.658, 0.714]                   |
| ECE, 10 fixed bins                                              | 0.0336         | [0.0238, 0.0635]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1816         |                                  |
| ECE, 10 equal-count bins                                        | 0.0291         | [0.0287, 0.0669]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0806         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.940          | [0.771, 1.133]; [0.774, 1.107]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.014         | [-0.134, 0.110]; [-0.128, 0.101] |
| Spiegelhalter z (p)                                             | 0.71 (p 0.476) |                                  |
| Mean distance from ½ (sharpness)                                | 0.140          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2237      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0020      | 0.0252     | 0.2478      | 0.0008              | 0.0017                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.058      | -0.047         | 0.0122 [0.0077, 0.0171]    | 0.0284 [0.0186, 0.0391]    |
| base rate (prior seasons)       | 1420  | 0.098       | 0.073          | -0.0242 [-0.0321, -0.0164] | -0.0504 [-0.0679, -0.0328] |

![reliability, fixed bins](elo-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](elo-kickoff-1-h-reliability-quantile.svg) ![rolling](elo-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 24    | 0.152         | 0.333    | [0.180, 0.533] |                |
| 0.20–0.30      | 83    | 0.260         | 0.361    | [0.266, 0.469] |                |
| 0.30–0.40      | 146   | 0.361         | 0.336    | [0.264, 0.416] |                |
| 0.40–0.50      | 270   | 0.450         | 0.411    | [0.354, 0.471] |                |
| 0.50–0.60      | 326   | 0.549         | 0.509    | [0.455, 0.563] |                |
| 0.60–0.70      | 285   | 0.649         | 0.667    | [0.610, 0.719] |                |
| 0.70–0.80      | 208   | 0.744         | 0.750    | [0.687, 0.804] |                |
| 0.80–0.90      | 70    | 0.839         | 0.829    | [0.724, 0.899] |                |
| 0.90–1.00      | 8     | 0.910         | 1.000    | [0.676, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.11–0.34      | 142   | 0.257         | 0.338    | [0.265, 0.419] |      |
| 0.34–0.41      | 142   | 0.380         | 0.373    | [0.298, 0.455] |      |
| 0.41–0.46      | 142   | 0.438         | 0.387    | [0.311, 0.469] |      |
| 0.46–0.51      | 142   | 0.489         | 0.430    | [0.351, 0.512] |      |
| 0.51–0.56      | 142   | 0.534         | 0.486    | [0.405, 0.567] |      |
| 0.56–0.60      | 142   | 0.579         | 0.570    | [0.488, 0.649] |      |
| 0.60–0.65      | 142   | 0.624         | 0.627    | [0.545, 0.702] |      |
| 0.65–0.70      | 142   | 0.675         | 0.697    | [0.617, 0.767] |      |
| 0.70–0.76      | 142   | 0.729         | 0.732    | [0.654, 0.798] |      |
| 0.76–0.92      | 142   | 0.816         | 0.824    | [0.753, 0.878] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 596   | 0.2465 | 0.6862   | 0.504         | 0.465    | 0.0394 | 1.09  |      |
| 60–70   | 431   | 0.2227 | 0.6374   | 0.551         | 0.555    | 0.0206 | 1.14  |      |
| 70–80   | 291   | 0.2013 | 0.5919   | 0.606         | 0.639    | 0.0332 | 0.80  |      |
| 80+     | 102   | 0.1589 | 0.4998   | 0.683         | 0.725    | 0.0567 | 0.70  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2574 | 0.7096   | 0.518         | 0.497    | 0.0681 | 0.08  |      |
| 60–70   | 452   | 0.2387 | 0.6734   | 0.528         | 0.504    | 0.0895 | 0.76  |      |
| 70–80   | 337   | 0.2007 | 0.5928   | 0.593         | 0.593    | 0.0842 | 1.04  |      |
| 80+     | 148   | 0.1205 | 0.4054   | 0.644         | 0.730    | 0.1121 | 1.29  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 897   | 0.2152 | 0.6190   | 0.652         | 0.644    | 0.0232 | 1.21  |          |
| away favourite | 523   | 0.2383 | 0.6725   | 0.381         | 0.379    | 0.0516 | 0.26  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2245 | 0.6405   | 0.549         | 0.541    | 0.0376 | 0.92  |      |
| playoffs       | 65    | 0.2067 | 0.6009   | 0.609         | 0.662    | 0.1200 | 1.33  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2243 | 0.6421   | 0.563         | 0.574    | 0.0506 | 0.86  |      |
| no QB change | 1084  | 0.2236 | 0.6376   | 0.549         | 0.538    | 0.0326 | 0.96  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2281 | 0.6470   | 0.546         | 0.552    | 0.0854 | 0.86  |      |
| normal rest | 1333  | 0.2234 | 0.6381   | 0.552         | 0.546    | 0.0345 | 0.95  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2241 | 0.6413   | 0.531         | 0.594    | 0.1731 | 1.27  |      |
| home venue | 1388  | 0.2237 | 0.6386   | 0.553         | 0.545    | 0.0346 | 0.94  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2320 | 0.6588   | 0.558         | 0.518    | 0.0713 | 0.77  |      |
| 2022    | 282   | 0.2237 | 0.6366   | 0.551         | 0.567    | 0.0382 | 0.97  |      |
| 2023    | 285   | 0.2330 | 0.6593   | 0.553         | 0.565    | 0.0549 | 0.75  |      |
| 2024    | 285   | 0.2087 | 0.6059   | 0.553         | 0.547    | 0.0651 | 1.31  |      |
| 2025    | 284   | 0.2213 | 0.6327   | 0.546         | 0.535    | 0.0452 | 0.98  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2355 | 0.6637   | 0.549         | 0.511    | 0.0543 | 0.94  |      |
| mid (wk 7–12)  | 430   | 0.2207 | 0.6329   | 0.550         | 0.560    | 0.0413 | 0.98  |      |
| late (wk 13+)  | 461   | 0.2171 | 0.6241   | 0.549         | 0.553    | 0.0411 | 0.88  |      |
| playoffs       | 65    | 0.2067 | 0.6009   | 0.609         | 0.662    | 0.1200 | 1.33  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### qb — kickoff − 1 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.83, 1.18] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2209         | [0.2127, 0.2289]                 |
| Log loss (0 forecasts clipped)                                  | 0.6320         | [0.6139, 0.6495]                 |
| Accuracy (secondary)                                            | 64.4%          |                                  |
| AUC                                                             | 0.695          | [0.667, 0.722]                   |
| ECE, 10 fixed bins                                              | 0.0287         | [0.0211, 0.0588]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1350         |                                  |
| ECE, 10 equal-count bins                                        | 0.0302         | [0.0274, 0.0664]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0862         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.994          | [0.830, 1.184]; [0.828, 1.161]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.022         | [-0.140, 0.101]; [-0.137, 0.093] |
| Spiegelhalter z (p)                                             | 0.15 (p 0.878) |                                  |
| Mean distance from ½ (sharpness)                                | 0.141          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2209      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0015      | 0.0270     | 0.2478      | 0.0008              | 0.0021                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.045      | -0.036         | 0.0094 [0.0051, 0.0137]    | 0.0217 [0.0122, 0.0312]    |
| base rate (prior seasons)       | 1420  | 0.109       | 0.083          | -0.0270 [-0.0346, -0.0194] | -0.0571 [-0.0740, -0.0403] |

![reliability, fixed bins](qb-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](qb-kickoff-1-h-reliability-quantile.svg) ![rolling](qb-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 24    | 0.157         | 0.292    | [0.149, 0.492] |                |
| 0.20–0.30      | 91    | 0.259         | 0.341    | [0.252, 0.443] |                |
| 0.30–0.40      | 142   | 0.359         | 0.338    | [0.265, 0.419] |                |
| 0.40–0.50      | 276   | 0.451         | 0.402    | [0.346, 0.461] |                |
| 0.50–0.60      | 314   | 0.549         | 0.525    | [0.470, 0.580] |                |
| 0.60–0.70      | 278   | 0.649         | 0.662    | [0.604, 0.715] |                |
| 0.70–0.80      | 213   | 0.743         | 0.742    | [0.679, 0.796] |                |
| 0.80–0.90      | 77    | 0.843         | 0.870    | [0.777, 0.928] |                |
| 0.90–1.00      | 5     | 0.916         | 1.000    | [0.566, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.11–0.33      | 142   | 0.253         | 0.317    | [0.246, 0.397] |      |
| 0.33–0.41      | 142   | 0.376         | 0.366    | [0.291, 0.448] |      |
| 0.41–0.46      | 142   | 0.437         | 0.394    | [0.318, 0.477] |      |
| 0.46–0.51      | 142   | 0.488         | 0.401    | [0.324, 0.484] |      |
| 0.51–0.55      | 142   | 0.532         | 0.507    | [0.426, 0.588] |      |
| 0.55–0.60      | 142   | 0.577         | 0.577    | [0.495, 0.656] |      |
| 0.60–0.65      | 142   | 0.626         | 0.620    | [0.538, 0.695] |      |
| 0.65–0.70      | 142   | 0.678         | 0.697    | [0.617, 0.767] |      |
| 0.70–0.76      | 142   | 0.731         | 0.725    | [0.647, 0.792] |      |
| 0.76–0.93      | 142   | 0.817         | 0.859    | [0.792, 0.907] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 590   | 0.2453 | 0.6837   | 0.503         | 0.468    | 0.0354 | 1.29  |      |
| 60–70   | 420   | 0.2226 | 0.6372   | 0.551         | 0.552    | 0.0156 | 1.14  |      |
| 70–80   | 304   | 0.2019 | 0.5931   | 0.598         | 0.622    | 0.0251 | 0.83  |      |
| 80+     | 106   | 0.1332 | 0.4346   | 0.691         | 0.745    | 0.0540 | 0.85  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2566 | 0.7073   | 0.516         | 0.497    | 0.0570 | 0.10  |      |
| 60–70   | 452   | 0.2365 | 0.6679   | 0.528         | 0.504    | 0.0693 | 0.84  |      |
| 70–80   | 337   | 0.1944 | 0.5787   | 0.591         | 0.593    | 0.0664 | 1.11  |      |
| 80+     | 148   | 0.1173 | 0.3972   | 0.649         | 0.730    | 0.0955 | 1.27  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 887   | 0.2122 | 0.6116   | 0.654         | 0.653    | 0.0152 | 1.26  |          |
| away favourite | 533   | 0.2355 | 0.6658   | 0.381         | 0.370    | 0.0512 | 0.32  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2219 | 0.6341   | 0.549         | 0.541    | 0.0360 | 0.97  |      |
| playoffs       | 65    | 0.2007 | 0.5876   | 0.609         | 0.662    | 0.1632 | 1.60  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2167 | 0.6236   | 0.562         | 0.574    | 0.0638 | 1.05  |      |
| no QB change | 1084  | 0.2222 | 0.6345   | 0.548         | 0.538    | 0.0282 | 0.98  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2238 | 0.6382   | 0.539         | 0.552    | 0.0706 | 0.93  |      |
| normal rest | 1333  | 0.2207 | 0.6315   | 0.552         | 0.546    | 0.0304 | 1.00  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2225 | 0.6381   | 0.530         | 0.594    | 0.1534 | 1.32  |      |
| home venue | 1388  | 0.2209 | 0.6318   | 0.552         | 0.545    | 0.0300 | 0.99  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2304 | 0.6546   | 0.558         | 0.518    | 0.0732 | 0.79  |      |
| 2022    | 282   | 0.2221 | 0.6327   | 0.550         | 0.567    | 0.0465 | 1.01  |      |
| 2023    | 285   | 0.2310 | 0.6543   | 0.553         | 0.565    | 0.0635 | 0.80  |      |
| 2024    | 285   | 0.2042 | 0.5955   | 0.554         | 0.547    | 0.0813 | 1.44  |      |
| 2025    | 284   | 0.2170 | 0.6228   | 0.542         | 0.535    | 0.0280 | 1.03  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2330 | 0.6583   | 0.548         | 0.511    | 0.0559 | 1.00  |      |
| mid (wk 7–12)  | 430   | 0.2195 | 0.6300   | 0.550         | 0.560    | 0.0429 | 0.98  |      |
| late (wk 13+)  | 461   | 0.2130 | 0.6135   | 0.549         | 0.553    | 0.0208 | 0.96  |      |
| playoffs       | 65    | 0.2007 | 0.5876   | 0.609         | 0.662    | 0.1632 | 1.60  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### injury — kickoff − 1 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.77, 1.12] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2236         | [0.2153, 0.2319]                 |
| Log loss (0 forecasts clipped)                                  | 0.6378         | [0.6198, 0.6558]                 |
| Accuracy (secondary)                                            | 64.1%          |                                  |
| AUC                                                             | 0.685          | [0.657, 0.714]                   |
| ECE, 10 fixed bins                                              | 0.0295         | [0.0233, 0.0597]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1171         |                                  |
| ECE, 10 equal-count bins                                        | 0.0440         | [0.0334, 0.0715]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1062         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.926          | [0.766, 1.115]; [0.763, 1.089]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.009         | [-0.129, 0.112]; [-0.124, 0.105] |
| Spiegelhalter z (p)                                             | 0.94 (p 0.349) |                                  |
| Mean distance from ½ (sharpness)                                | 0.142          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2236      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0019      | 0.0258     | 0.2478      | 0.0008              | 0.0011                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.057      | -0.045         | 0.0121 [0.0075, 0.0168]    | 0.0275 [0.0175, 0.0385]    |
| base rate (prior seasons)       | 1420  | 0.098       | 0.074          | -0.0244 [-0.0323, -0.0167] | -0.0512 [-0.0687, -0.0338] |

![reliability, fixed bins](injury-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](injury-kickoff-1-h-reliability-quantile.svg) ![rolling](injury-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 3     | 0.090         | 0.333    | [0.061, 0.792] | under 10 games |
| 0.10–0.20      | 27    | 0.156         | 0.259    | [0.132, 0.447] |                |
| 0.20–0.30      | 74    | 0.261         | 0.378    | [0.276, 0.492] |                |
| 0.30–0.40      | 159   | 0.358         | 0.358    | [0.288, 0.436] |                |
| 0.40–0.50      | 277   | 0.451         | 0.397    | [0.341, 0.456] |                |
| 0.50–0.60      | 301   | 0.551         | 0.542    | [0.485, 0.597] |                |
| 0.60–0.70      | 290   | 0.649         | 0.624    | [0.567, 0.678] |                |
| 0.70–0.80      | 204   | 0.746         | 0.755    | [0.692, 0.809] |                |
| 0.80–0.90      | 73    | 0.835         | 0.863    | [0.766, 0.924] |                |
| 0.90–1.00      | 12    | 0.913         | 1.000    | [0.758, 1.000] |                |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.33      | 142   | 0.253         | 0.359    | [0.285, 0.441] |      |
| 0.34–0.41      | 142   | 0.375         | 0.359    | [0.285, 0.441] |      |
| 0.41–0.46      | 142   | 0.435         | 0.394    | [0.318, 0.477] |      |
| 0.46–0.51      | 142   | 0.484         | 0.430    | [0.351, 0.512] |      |
| 0.51–0.56      | 142   | 0.533         | 0.458    | [0.378, 0.540] |      |
| 0.56–0.60      | 142   | 0.582         | 0.627    | [0.545, 0.702] |      |
| 0.60–0.65      | 142   | 0.626         | 0.592    | [0.509, 0.669] |      |
| 0.65–0.70      | 142   | 0.677         | 0.655    | [0.574, 0.728] |      |
| 0.70–0.77      | 142   | 0.732         | 0.775    | [0.699, 0.836] |      |
| 0.77–0.93      | 142   | 0.821         | 0.817    | [0.745, 0.872] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 578   | 0.2443 | 0.6817   | 0.503         | 0.472    | 0.0303 | 1.39  |      |
| 60–70   | 449   | 0.2331 | 0.6591   | 0.546         | 0.530    | 0.0160 | 0.90  |      |
| 70–80   | 278   | 0.2026 | 0.5958   | 0.617         | 0.655    | 0.0378 | 0.75  |      |
| 80+     | 115   | 0.1327 | 0.4358   | 0.664         | 0.722    | 0.0576 | 0.87  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2591 | 0.7133   | 0.518         | 0.497    | 0.0724 | 0.02  |      |
| 60–70   | 452   | 0.2378 | 0.6707   | 0.526         | 0.504    | 0.0737 | 0.79  |      |
| 70–80   | 337   | 0.1997 | 0.5908   | 0.593         | 0.593    | 0.0648 | 1.04  |      |
| 80+     | 148   | 0.1187 | 0.3980   | 0.645         | 0.730    | 0.0916 | 1.28  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 880   | 0.2145 | 0.6169   | 0.657         | 0.651    | 0.0168 | 1.15  |          |
| away favourite | 540   | 0.2383 | 0.6719   | 0.381         | 0.376    | 0.0501 | 0.25  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2244 | 0.6396   | 0.549         | 0.541    | 0.0322 | 0.91  |      |
| playoffs       | 65    | 0.2063 | 0.6004   | 0.614         | 0.662    | 0.1322 | 1.37  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2218 | 0.6359   | 0.564         | 0.574    | 0.0384 | 0.91  |      |
| no QB change | 1084  | 0.2241 | 0.6384   | 0.548         | 0.538    | 0.0371 | 0.93  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2314 | 0.6565   | 0.546         | 0.552    | 0.0751 | 0.75  |      |
| normal rest | 1333  | 0.2231 | 0.6366   | 0.552         | 0.546    | 0.0329 | 0.94  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2203 | 0.6321   | 0.525         | 0.594    | 0.1387 | 1.54  |      |
| home venue | 1388  | 0.2236 | 0.6379   | 0.552         | 0.545    | 0.0327 | 0.92  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2319 | 0.6579   | 0.558         | 0.518    | 0.0876 | 0.78  |      |
| 2022    | 282   | 0.2227 | 0.6341   | 0.550         | 0.567    | 0.0392 | 0.97  |      |
| 2023    | 285   | 0.2342 | 0.6624   | 0.550         | 0.565    | 0.0540 | 0.69  |      |
| 2024    | 285   | 0.2071 | 0.6027   | 0.554         | 0.547    | 0.0599 | 1.31  |      |
| 2025    | 284   | 0.2219 | 0.6320   | 0.547         | 0.535    | 0.0509 | 0.95  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2358 | 0.6643   | 0.546         | 0.511    | 0.0602 | 0.91  |      |
| mid (wk 7–12)  | 430   | 0.2208 | 0.6326   | 0.550         | 0.560    | 0.0415 | 0.96  |      |
| late (wk 13+)  | 461   | 0.2163 | 0.6213   | 0.550         | 0.553    | 0.0493 | 0.88  |      |
| playoffs       | 65    | 0.2063 | 0.6004   | 0.614         | 0.662    | 0.1322 | 1.37  |      |

Rolling check: 14 windows of 100 games; no drift alert (2 windows breached).

### rest — kickoff − 1 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.77, 1.13] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2237         | [0.2155, 0.2320]                 |
| Log loss (0 forecasts clipped)                                  | 0.6385         | [0.6204, 0.6569]                 |
| Accuracy (secondary)                                            | 63.8%          |                                  |
| AUC                                                             | 0.685          | [0.658, 0.714]                   |
| ECE, 10 fixed bins                                              | 0.0268         | [0.0214, 0.0583]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.1786         |                                  |
| ECE, 10 equal-count bins                                        | 0.0302         | [0.0280, 0.0651]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1098         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.933          | [0.768, 1.128]; [0.768, 1.098]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.001         | [-0.121, 0.122]; [-0.115, 0.113] |
| Spiegelhalter z (p)                                             | 0.75 (p 0.454) |                                  |
| Mean distance from ½ (sharpness)                                | 0.140          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2237      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0017      | 0.0245     | 0.2478      | 0.0008              | 0.0021                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.058      | -0.046         | 0.0122 [0.0076, 0.0171]    | 0.0283 [0.0183, 0.0392]    |
| base rate (prior seasons)       | 1420  | 0.098       | 0.073          | -0.0242 [-0.0323, -0.0165] | -0.0505 [-0.0687, -0.0327] |

![reliability, fixed bins](rest-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](rest-kickoff-1-h-reliability-quantile.svg) ![rolling](rest-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 27    | 0.155         | 0.333    | [0.186, 0.522] |                |
| 0.20–0.30      | 78    | 0.257         | 0.359    | [0.261, 0.470] |                |
| 0.30–0.40      | 151   | 0.359         | 0.351    | [0.279, 0.430] |                |
| 0.40–0.50      | 286   | 0.449         | 0.406    | [0.350, 0.463] |                |
| 0.50–0.60      | 309   | 0.548         | 0.528    | [0.472, 0.582] |                |
| 0.60–0.70      | 286   | 0.647         | 0.650    | [0.593, 0.703] |                |
| 0.70–0.80      | 197   | 0.743         | 0.756    | [0.692, 0.811] |                |
| 0.80–0.90      | 78    | 0.836         | 0.821    | [0.721, 0.890] |                |
| 0.90–1.00      | 8     | 0.913         | 1.000    | [0.676, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.11–0.34      | 142   | 0.255         | 0.338    | [0.265, 0.419] |      |
| 0.34–0.41      | 142   | 0.377         | 0.401    | [0.324, 0.484] |      |
| 0.41–0.46      | 142   | 0.434         | 0.324    | [0.252, 0.405] |      |
| 0.46–0.51      | 142   | 0.483         | 0.479    | [0.398, 0.561] |      |
| 0.51–0.55      | 142   | 0.530         | 0.507    | [0.426, 0.588] |      |
| 0.55–0.60      | 142   | 0.574         | 0.549    | [0.467, 0.629] |      |
| 0.60–0.64      | 142   | 0.623         | 0.627    | [0.545, 0.702] |      |
| 0.64–0.70      | 142   | 0.671         | 0.683    | [0.603, 0.754] |      |
| 0.70–0.76      | 142   | 0.729         | 0.725    | [0.647, 0.792] |      |
| 0.76–0.92      | 142   | 0.817         | 0.831    | [0.761, 0.884] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 595   | 0.2449 | 0.6828   | 0.500         | 0.469    | 0.0315 | 1.31  |      |
| 60–70   | 437   | 0.2267 | 0.6457   | 0.548         | 0.547    | 0.0048 | 1.04  |      |
| 70–80   | 275   | 0.1982 | 0.5850   | 0.605         | 0.644    | 0.0382 | 0.83  |      |
| 80+     | 113   | 0.1628 | 0.5079   | 0.679         | 0.717    | 0.0596 | 0.70  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2579 | 0.7105   | 0.514         | 0.497    | 0.0728 | 0.06  |      |
| 60–70   | 452   | 0.2382 | 0.6725   | 0.524         | 0.504    | 0.0694 | 0.77  |      |
| 70–80   | 337   | 0.2006 | 0.5923   | 0.592         | 0.593    | 0.0882 | 1.04  |      |
| 80+     | 148   | 0.1205 | 0.4050   | 0.645         | 0.730    | 0.1092 | 1.28  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 878   | 0.2149 | 0.6181   | 0.653         | 0.649    | 0.0133 | 1.15  |          |
| away favourite | 542   | 0.2379 | 0.6717   | 0.382         | 0.380    | 0.0487 | 0.30  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2245 | 0.6402   | 0.547         | 0.541    | 0.0295 | 0.92  |      |
| playoffs       | 65    | 0.2081 | 0.6038   | 0.609         | 0.662    | 0.1114 | 1.17  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2250 | 0.6438   | 0.562         | 0.574    | 0.0506 | 0.85  |      |
| no QB change | 1084  | 0.2233 | 0.6369   | 0.546         | 0.538    | 0.0289 | 0.96  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2279 | 0.6465   | 0.548         | 0.552    | 0.0587 | 0.87  |      |
| normal rest | 1333  | 0.2235 | 0.6380   | 0.550         | 0.546    | 0.0301 | 0.94  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2241 | 0.6413   | 0.531         | 0.594    | 0.1731 | 1.27  |      |
| home venue | 1388  | 0.2237 | 0.6385   | 0.550         | 0.545    | 0.0294 | 0.93  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2313 | 0.6572   | 0.555         | 0.518    | 0.0643 | 0.78  |      |
| 2022    | 282   | 0.2230 | 0.6351   | 0.550         | 0.567    | 0.0342 | 0.98  |      |
| 2023    | 285   | 0.2330 | 0.6590   | 0.551         | 0.565    | 0.0692 | 0.75  |      |
| 2024    | 285   | 0.2105 | 0.6095   | 0.550         | 0.547    | 0.0522 | 1.24  |      |
| 2025    | 284   | 0.2208 | 0.6320   | 0.541         | 0.535    | 0.0519 | 0.97  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2348 | 0.6622   | 0.546         | 0.511    | 0.0606 | 0.95  |      |
| mid (wk 7–12)  | 430   | 0.2208 | 0.6329   | 0.546         | 0.560    | 0.0476 | 0.97  |      |
| late (wk 13+)  | 461   | 0.2175 | 0.6249   | 0.547         | 0.553    | 0.0499 | 0.87  |      |
| playoffs       | 65    | 0.2081 | 0.6038   | 0.609         | 0.662    | 0.1114 | 1.17  |      |

Rolling check: 14 windows of 100 games; no drift alert (2 windows breached).

### home — kickoff − 1 h (backtest)

Version `1.0.0`, specialist. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.76, 1.13] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2240         | [0.2160, 0.2319]                 |
| Log loss (0 forecasts clipped)                                  | 0.6399         | [0.6222, 0.6575]                 |
| Accuracy (secondary)                                            | 64.6%          |                                  |
| AUC                                                             | 0.686          | [0.658, 0.715]                   |
| ECE, 10 fixed bins                                              | 0.0374         | [0.0282, 0.0674]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.1228         |                                  |
| ECE, 10 equal-count bins                                        | 0.0398         | [0.0349, 0.0712]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1309         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.931          | [0.762, 1.127]; [0.765, 1.096]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.090          | [-0.024, 0.211]; [-0.021, 0.201] |
| Spiegelhalter z (p)                                             | 0.41 (p 0.679) |                                  |
| Mean distance from ½ (sharpness)                                | 0.136          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2240      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0031      | 0.0270     | 0.2478      | 0.0008              | 0.0009                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.059      | -0.049         | 0.0125 [0.0077, 0.0176]    | 0.0296 [0.0190, 0.0408]    |
| base rate (prior seasons)       | 1420  | 0.097       | 0.071          | -0.0240 [-0.0320, -0.0160] | -0.0491 [-0.0669, -0.0311] |

![reliability, fixed bins](home-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](home-kickoff-1-h-reliability-quantile.svg) ![rolling](home-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 3     | 0.093         | 0.667    | [0.208, 0.939] | under 10 games |
| 0.10–0.20      | 32    | 0.161         | 0.281    | [0.156, 0.454] |                |
| 0.20–0.30      | 95    | 0.256         | 0.379    | [0.288, 0.479] |                |
| 0.30–0.40      | 190   | 0.358         | 0.363    | [0.298, 0.434] |                |
| 0.40–0.50      | 298   | 0.452         | 0.409    | [0.355, 0.466] |                |
| 0.50–0.60      | 318   | 0.551         | 0.563    | [0.508, 0.616] |                |
| 0.60–0.70      | 257   | 0.649         | 0.673    | [0.614, 0.728] |                |
| 0.70–0.80      | 169   | 0.744         | 0.811    | [0.745, 0.863] |                |
| 0.80–0.90      | 52    | 0.839         | 0.827    | [0.703, 0.906] |                |
| 0.90–1.00      | 6     | 0.904         | 1.000    | [0.610, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.31      | 142   | 0.235         | 0.366    | [0.291, 0.448] |      |
| 0.32–0.39      | 142   | 0.353         | 0.345    | [0.272, 0.426] |      |
| 0.39–0.44      | 142   | 0.412         | 0.366    | [0.291, 0.448] |      |
| 0.44–0.49      | 142   | 0.462         | 0.465    | [0.385, 0.547] |      |
| 0.49–0.53      | 142   | 0.508         | 0.465    | [0.385, 0.547] |      |
| 0.53–0.58      | 142   | 0.554         | 0.549    | [0.467, 0.629] |      |
| 0.58–0.62      | 142   | 0.596         | 0.620    | [0.538, 0.695] |      |
| 0.62–0.68      | 142   | 0.650         | 0.718    | [0.639, 0.786] |      |
| 0.68–0.74      | 142   | 0.708         | 0.775    | [0.699, 0.836] |      |
| 0.74–0.91      | 142   | 0.800         | 0.796    | [0.722, 0.854] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 616   | 0.2441 | 0.6813   | 0.503         | 0.489    | 0.0266 | 1.41  |      |
| 60–70   | 447   | 0.2254 | 0.6432   | 0.526         | 0.541    | 0.0158 | 1.04  |      |
| 70–80   | 264   | 0.1930 | 0.5749   | 0.569         | 0.655    | 0.0867 | 0.88  |      |
| 80+     | 93    | 0.1718 | 0.5341   | 0.586         | 0.645    | 0.0730 | 0.72  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2557 | 0.7062   | 0.493         | 0.497    | 0.0586 | 0.15  |      |
| 60–70   | 452   | 0.2386 | 0.6734   | 0.502         | 0.504    | 0.0630 | 0.74  |      |
| 70–80   | 337   | 0.2021 | 0.5960   | 0.569         | 0.593    | 0.0875 | 1.03  |      |
| 80+     | 148   | 0.1257 | 0.4213   | 0.625         | 0.730    | 0.1299 | 1.25  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 802   | 0.2113 | 0.6109   | 0.645         | 0.671    | 0.0277 | 1.11  |          |
| away favourite | 618   | 0.2405 | 0.6776   | 0.376         | 0.385    | 0.0500 | 0.24  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2249 | 0.6419   | 0.525         | 0.541    | 0.0401 | 0.91  |      |
| playoffs       | 65    | 0.2051 | 0.5977   | 0.581         | 0.662    | 0.1373 | 1.48  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2252 | 0.6446   | 0.539         | 0.574    | 0.0543 | 0.86  |      |
| no QB change | 1084  | 0.2236 | 0.6385   | 0.524         | 0.538    | 0.0378 | 0.95  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2276 | 0.6462   | 0.523         | 0.552    | 0.0661 | 0.87  |      |
| normal rest | 1333  | 0.2237 | 0.6395   | 0.528         | 0.546    | 0.0420 | 0.93  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2319 | 0.6589   | 0.510         | 0.594    | 0.1938 | 0.98  |      |
| home venue | 1388  | 0.2238 | 0.6395   | 0.528         | 0.545    | 0.0378 | 0.93  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2292 | 0.6552   | 0.508         | 0.518    | 0.0653 | 0.77  |      |
| 2022    | 282   | 0.2275 | 0.6455   | 0.510         | 0.567    | 0.0581 | 0.94  |      |
| 2023    | 285   | 0.2337 | 0.6607   | 0.537         | 0.565    | 0.0672 | 0.75  |      |
| 2024    | 285   | 0.2085 | 0.6057   | 0.545         | 0.547    | 0.0600 | 1.31  |      |
| 2025    | 284   | 0.2211 | 0.6324   | 0.538         | 0.535    | 0.0575 | 0.98  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2344 | 0.6617   | 0.524         | 0.511    | 0.0584 | 0.92  |      |
| mid (wk 7–12)  | 430   | 0.2219 | 0.6360   | 0.526         | 0.560    | 0.0655 | 0.97  |      |
| late (wk 13+)  | 461   | 0.2182 | 0.6275   | 0.526         | 0.553    | 0.0351 | 0.87  |      |
| playoffs       | 65    | 0.2051 | 0.5977   | 0.581         | 0.662    | 0.1373 | 1.48  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### v_adjustments — kickoff − 1 h (backtest)

Version `Task 004 (Elo + home + QB)`, reference. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.76, 1.10] on 1420 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2229         | [0.2147, 0.2310]                 |
| Log loss (0 forecasts clipped)                                  | 0.6365         | [0.6180, 0.6544]                 |
| Accuracy (secondary)                                            | 64.5%          |                                  |
| AUC                                                             | 0.687          | [0.659, 0.715]                   |
| ECE, 10 fixed bins                                              | 0.0258         | [0.0220, 0.0580]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.1537         |                                  |
| ECE, 10 equal-count bins                                        | 0.0328         | [0.0283, 0.0649]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1076         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 0.922          | [0.765, 1.098]; [0.762, 1.082]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.047          | [-0.067, 0.169]; [-0.065, 0.159] |
| Spiegelhalter z (p)                                             | 0.77 (p 0.440) |                                  |
| Mean distance from ½ (sharpness)                                | 0.142          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                            | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 1420 of 1420 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2229      | 0.2478     | 0.2478      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                       | 0.0018      | 0.0268     | 0.2478      | 0.0008              | 0.0007                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 1420  | -0.054      | -0.043         | 0.0114 [0.0068, 0.0160]    | 0.0263 [0.0163, 0.0364]    |
| base rate (prior seasons)       | 1420  | 0.101       | 0.076          | -0.0250 [-0.0331, -0.0172] | -0.0525 [-0.0705, -0.0350] |

![reliability, fixed bins](v-adjustments-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](v-adjustments-kickoff-1-h-reliability-quantile.svg) ![rolling](v-adjustments-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 1     | 0.091         | 0.000    | [0.000, 0.793] | under 10 games |
| 0.10–0.20      | 32    | 0.159         | 0.313    | [0.180, 0.486] |                |
| 0.20–0.30      | 105   | 0.260         | 0.362    | [0.276, 0.457] |                |
| 0.30–0.40      | 162   | 0.358         | 0.358    | [0.288, 0.434] |                |
| 0.40–0.50      | 284   | 0.450         | 0.408    | [0.353, 0.466] |                |
| 0.50–0.60      | 309   | 0.549         | 0.547    | [0.491, 0.602] |                |
| 0.60–0.70      | 247   | 0.650         | 0.660    | [0.599, 0.716] |                |
| 0.70–0.80      | 201   | 0.741         | 0.756    | [0.692, 0.810] |                |
| 0.80–0.90      | 73    | 0.845         | 0.877    | [0.782, 0.934] |                |
| 0.90–1.00      | 6     | 0.916         | 1.000    | [0.610, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.30      | 142   | 0.237         | 0.345    | [0.272, 0.426] |      |
| 0.30–0.39      | 142   | 0.355         | 0.352    | [0.278, 0.434] |      |
| 0.39–0.44      | 142   | 0.419         | 0.423    | [0.344, 0.505] |      |
| 0.44–0.49      | 142   | 0.469         | 0.423    | [0.344, 0.505] |      |
| 0.49–0.54      | 142   | 0.517         | 0.479    | [0.398, 0.561] |      |
| 0.54–0.59      | 142   | 0.563         | 0.528    | [0.446, 0.608] |      |
| 0.59–0.64      | 142   | 0.611         | 0.634    | [0.552, 0.709] |      |
| 0.64–0.70      | 142   | 0.670         | 0.704    | [0.625, 0.773] |      |
| 0.70–0.76      | 142   | 0.725         | 0.754    | [0.677, 0.817] |      |
| 0.76–0.93      | 142   | 0.816         | 0.824    | [0.753, 0.878] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 593   | 0.2462 | 0.6856   | 0.502         | 0.481    | 0.0209 | 1.08  |      |
| 60–70   | 409   | 0.2255 | 0.6431   | 0.534         | 0.540    | 0.0063 | 1.05  |      |
| 70–80   | 306   | 0.2048 | 0.6005   | 0.576         | 0.621    | 0.0450 | 0.79  |      |
| 80+     | 112   | 0.1399 | 0.4511   | 0.646         | 0.714    | 0.0701 | 0.84  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2586 | 0.7117   | 0.501         | 0.497    | 0.0641 | -0.00 |      |
| 60–70   | 452   | 0.2374 | 0.6700   | 0.512         | 0.504    | 0.0658 | 0.77  |      |
| 70–80   | 337   | 0.1979 | 0.5865   | 0.580         | 0.593    | 0.0659 | 1.03  |      |
| 80+     | 148   | 0.1195 | 0.4027   | 0.645         | 0.730    | 0.1014 | 1.23  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 836   | 0.2114 | 0.6102   | 0.653         | 0.663    | 0.0110 | 1.14  |          |
| away favourite | 584   | 0.2394 | 0.6742   | 0.374         | 0.380    | 0.0469 | 0.26  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2238 | 0.6383   | 0.536         | 0.541    | 0.0295 | 0.91  |      |
| playoffs       | 65    | 0.2060 | 0.5992   | 0.592         | 0.662    | 0.1152 | 1.30  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.2180 | 0.6264   | 0.548         | 0.574    | 0.0575 | 0.98  |      |
| no QB change | 1084  | 0.2245 | 0.6396   | 0.535         | 0.538    | 0.0240 | 0.90  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2253 | 0.6409   | 0.528         | 0.552    | 0.0662 | 0.88  |      |
| normal rest | 1333  | 0.2228 | 0.6362   | 0.539         | 0.546    | 0.0290 | 0.93  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2424 | 0.6776   | 0.464         | 0.594    | 0.1961 | 1.10  |      |
| home venue | 1388  | 0.2225 | 0.6356   | 0.540         | 0.545    | 0.0303 | 0.93  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2312 | 0.6565   | 0.560         | 0.518    | 0.0820 | 0.77  |      |
| 2022    | 282   | 0.2289 | 0.6489   | 0.482         | 0.567    | 0.0859 | 0.98  |      |
| 2023    | 285   | 0.2310 | 0.6542   | 0.554         | 0.565    | 0.0441 | 0.79  |      |
| 2024    | 285   | 0.2064 | 0.5999   | 0.554         | 0.547    | 0.0736 | 1.35  |      |
| 2025    | 284   | 0.2172 | 0.6233   | 0.541         | 0.535    | 0.0346 | 1.00  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2348 | 0.6622   | 0.533         | 0.511    | 0.0595 | 0.88  |      |
| mid (wk 7–12)  | 430   | 0.2209 | 0.6336   | 0.537         | 0.560    | 0.0508 | 0.93  |      |
| late (wk 13+)  | 461   | 0.2153 | 0.6186   | 0.538         | 0.553    | 0.0275 | 0.90  |      |
| playoffs       | 65    | 0.2060 | 0.5992   | 0.592         | 0.662    | 0.1152 | 1.30  |      |

Rolling check: 14 windows of 100 games; no drift alert (1 windows breached).

### sportsbook consensus — kickoff − 1 h (backtest)

Version `task-001:median:proportional`, market. Seasons 2025; 284 games. **Verdict: well calibrated** (slope 95% interval [0.73, 1.35] on 284 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2116         | [0.1929, 0.2304]                 |
| Log loss (0 forecasts clipped)                                  | 0.6089         | [0.5670, 0.6512]                 |
| Accuracy (secondary)                                            | 66.9%          |                                  |
| AUC                                                             | 0.721          | [0.664, 0.779]                   |
| ECE, 10 fixed bins                                              | 0.0484         | [0.0385, 0.1135]                 |
| MCE, 10 fixed bins of 10+ games (1 smaller bins left out)       | 0.0736         |                                  |
| ECE, 10 equal-count bins                                        | 0.0434         | [0.0485, 0.1212]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0872         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.008          | [0.733, 1.349]; [0.687, 1.330]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.043         | [-0.307, 0.220]; [-0.302, 0.215] |
| Spiegelhalter z (p)                                             | 0.12 (p 0.902) |                                  |
| Mean distance from ½ (sharpness)                                | 0.168          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                          | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 272 of 284 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.2028      | 0.2400     | 0.2488      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                     | 0.0025      | 0.0404     | 0.2488      | 0.0008              | 0.0000                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 284   | -0.003      | -0.003         | 0.0007 [-0.0003, 0.0017]   | 0.0019 [-0.0004, 0.0042]   |
| base rate (prior seasons)       | 284   | 0.150       | 0.119          | -0.0374 [-0.0563, -0.0190] | -0.0824 [-0.1244, -0.0410] |

![reliability, fixed bins](sportsbook-consensus-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](sportsbook-consensus-kickoff-1-h-reliability-quantile.svg) ![rolling](sportsbook-consensus-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 8     | 0.166         | 0.125    | [0.022, 0.471] | under 10 games |
| 0.20–0.30      | 27    | 0.248         | 0.222    | [0.106, 0.408] |                |
| 0.30–0.40      | 38    | 0.351         | 0.395    | [0.256, 0.553] |                |
| 0.40–0.50      | 47    | 0.447         | 0.404    | [0.276, 0.547] |                |
| 0.50–0.60      | 42    | 0.552         | 0.595    | [0.445, 0.730] |                |
| 0.60–0.70      | 50    | 0.640         | 0.580    | [0.442, 0.706] |                |
| 0.70–0.80      | 43    | 0.747         | 0.698    | [0.549, 0.814] |                |
| 0.80–0.90      | 29    | 0.857         | 0.931    | [0.780, 0.981] |                |
| 0.90–1.00      | 0     | —             | —        | —              | empty          |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.13–0.27      | 28    | 0.215         | 0.214    | [0.102, 0.395] |      |
| 0.27–0.36      | 28    | 0.320         | 0.357    | [0.207, 0.542] |      |
| 0.36–0.42      | 29    | 0.391         | 0.379    | [0.227, 0.560] |      |
| 0.42–0.48      | 28    | 0.451         | 0.464    | [0.295, 0.642] |      |
| 0.48–0.56      | 29    | 0.520         | 0.448    | [0.284, 0.625] |      |
| 0.56–0.61      | 28    | 0.585         | 0.571    | [0.391, 0.735] |      |
| 0.61–0.66      | 28    | 0.630         | 0.679    | [0.493, 0.821] |      |
| 0.66–0.73      | 29    | 0.696         | 0.621    | [0.440, 0.773] |      |
| 0.73–0.80      | 28    | 0.766         | 0.679    | [0.493, 0.821] |      |
| 0.80–0.90      | 29    | 0.857         | 0.931    | [0.780, 0.981] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 89    | 0.2439 | 0.6808   | 0.496         | 0.494    | 0.0430 | 1.37  |      |
| 60–70   | 88    | 0.2443 | 0.6822   | 0.516         | 0.500    | 0.0532 | 0.63  |      |
| 70–80   | 70    | 0.2017 | 0.5953   | 0.554         | 0.514    | 0.0399 | 0.90  |      |
| 80+     | 37    | 0.0753 | 0.2872   | 0.708         | 0.757    | 0.0665 | 1.40  |      |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 95    | 0.2406 | 0.6741   | 0.499         | 0.495    | 0.0545 | 1.69  |      |
| 60–70   | 84    | 0.2542 | 0.7029   | 0.519         | 0.488    | 0.0886 | 0.41  |      |
| 70–80   | 66    | 0.1974 | 0.5870   | 0.560         | 0.545    | 0.0145 | 0.90  |      |
| 80+     | 39    | 0.0737 | 0.2844   | 0.682         | 0.718    | 0.0738 | 1.49  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| home favourite | 163   | 0.2066 | 0.5963   | 0.685         | 0.681    | 0.0588 | 1.00  |                  |
| away favourite | 120   | 0.2182 | 0.6253   | 0.353         | 0.342    | 0.0389 | 0.92  |                  |
| even           | 1     | 0.2500 | 0.6931   | 0.500         | 0.000    | 0.5000 | —     | small (under 30) |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| regular season | 271   | 0.2130 | 0.6116   | 0.547         | 0.539    | 0.0542 | 0.97  |                  |
| playoffs       | 13    | 0.1833 | 0.5525   | 0.489         | 0.462    | 0.1604 | —     | small (under 30) |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 66    | 0.2003 | 0.5804   | 0.577         | 0.561    | 0.0955 | 1.09  |      |
| no QB change | 218   | 0.2151 | 0.6175   | 0.534         | 0.528    | 0.0421 | 0.98  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| short rest  | 19    | 0.2884 | 0.7734   | 0.505         | 0.579    | 0.3641 | —     | small (under 30) |
| normal rest | 265   | 0.2061 | 0.5971   | 0.547         | 0.532    | 0.0435 | 1.14  |                  |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| neutral    | 8     | 0.1771 | 0.5387   | 0.430         | 0.500    | 0.2513 | —     | small (under 30) |
| home venue | 276   | 0.2126 | 0.6109   | 0.547         | 0.536    | 0.0522 | 0.99  |                  |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2025    | 284   | 0.2116 | 0.6089   | 0.544         | 0.535    | 0.0484 | 1.01  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| early (wk 1–6) | 92    | 0.2170 | 0.6227   | 0.547         | 0.565    | 0.0640 | 0.99  |                  |
| mid (wk 7–12)  | 85    | 0.1935 | 0.5720   | 0.543         | 0.541    | 0.0921 | 1.27  |                  |
| late (wk 13+)  | 94    | 0.2266 | 0.6365   | 0.551         | 0.511    | 0.1613 | 0.78  |                  |
| playoffs       | 13    | 0.1833 | 0.5525   | 0.489         | 0.462    | 0.1604 | —     | small (under 30) |

Rolling check: 3 windows of 100 games; no drift alert (0 windows breached).

### closing line (nflverse, no vig) — closing (backtest)

Version `nflverse games.csv`, market. Seasons 2021, 2022, 2023, 2024, 2025; 1420 games. **Verdict: well calibrated** (slope 95% interval [0.91, 1.22] on 1420 games).

| Metric                                                          | Value           | 95% interval                     |
| --------------------------------------------------------------- | --------------- | -------------------------------- |
| Brier score                                                     | 0.2115          | [0.2028, 0.2199]                 |
| Log loss (0 forecasts clipped)                                  | 0.6103          | [0.5913, 0.6294]                 |
| Accuracy (secondary)                                            | 66.3%           |                                  |
| AUC                                                             | 0.722           | [0.696, 0.749]                   |
| ECE, 10 fixed bins                                              | 0.0171          | [0.0174, 0.0499]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.0725          |                                  |
| ECE, 10 equal-count bins                                        | 0.0264          | [0.0254, 0.0607]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.0704          |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.059           | [0.912, 1.223]; [0.905, 1.213]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.032          | [-0.150, 0.091]; [-0.149, 0.084] |
| Spiegelhalter z (p)                                             | -0.57 (p 0.570) |                                  |
| Mean distance from ½ (sharpness)                                | 0.161           |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                   | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| -------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact) | 0.0819      | 0.1182     | 0.2478      | 0.0000              | -0.0000               |
| 10 fixed bins              | 0.0006      | 0.0355     | 0.2478      | 0.0008              | 0.0022                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 0     | —           | —              | —                          | —                          |
| base rate (prior seasons)       | 1420  | 0.147       | 0.114          | -0.0364 [-0.0447, -0.0282] | -0.0788 [-0.0968, -0.0606] |

![reliability, fixed bins](closing-line-nflverse-no-vig-closing-reliability-fixed.svg) ![reliability, equal-count bins](closing-line-nflverse-no-vig-closing-reliability-quantile.svg) ![rolling](closing-line-nflverse-no-vig-closing-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 1     | 0.088         | 0.000    | [0.000, 0.793] | under 10 games |
| 0.10–0.20      | 38    | 0.164         | 0.237    | [0.130, 0.392] |                |
| 0.20–0.30      | 100   | 0.252         | 0.230    | [0.158, 0.322] |                |
| 0.30–0.40      | 191   | 0.352         | 0.340    | [0.277, 0.410] |                |
| 0.40–0.50      | 222   | 0.445         | 0.432    | [0.369, 0.498] |                |
| 0.50–0.60      | 261   | 0.559         | 0.552    | [0.491, 0.611] |                |
| 0.60–0.70      | 261   | 0.645         | 0.625    | [0.564, 0.681] |                |
| 0.70–0.80      | 237   | 0.750         | 0.747    | [0.688, 0.798] |                |
| 0.80–0.90      | 101   | 0.847         | 0.901    | [0.827, 0.945] |                |
| 0.90–1.00      | 8     | 0.912         | 1.000    | [0.676, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.09–0.30      | 142   | 0.228         | 0.225    | [0.164, 0.301] |      |
| 0.30–0.38      | 142   | 0.341         | 0.345    | [0.272, 0.426] |      |
| 0.38–0.44      | 142   | 0.408         | 0.338    | [0.265, 0.419] |      |
| 0.44–0.51      | 142   | 0.471         | 0.493    | [0.412, 0.574] |      |
| 0.51–0.57      | 142   | 0.546         | 0.528    | [0.446, 0.608] |      |
| 0.57–0.61      | 142   | 0.591         | 0.592    | [0.509, 0.669] |      |
| 0.61–0.66      | 142   | 0.635         | 0.655    | [0.574, 0.728] |      |
| 0.66–0.73      | 142   | 0.695         | 0.662    | [0.581, 0.735] |      |
| 0.73–0.79      | 142   | 0.756         | 0.725    | [0.647, 0.792] |      |
| 0.79–0.93      | 142   | 0.838         | 0.901    | [0.841, 0.940] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 483   | 0.2436 | 0.6802   | 0.507         | 0.497    | 0.0097 | 1.33  |      |
| 60–70   | 452   | 0.2304 | 0.6535   | 0.522         | 0.504    | 0.0172 | 0.95  |      |
| 70–80   | 337   | 0.1849 | 0.5561   | 0.602         | 0.593    | 0.0084 | 1.05  |      |
| 80+     | 148   | 0.1096 | 0.3734   | 0.670         | 0.730    | 0.0606 | 1.05  |      |

By favourite band (market):

| Segment | Games | Brier | Log loss | Mean forecast | Observed | ECE | Slope | Note     |
| ------- | ----- | ----- | -------- | ------------- | -------- | --- | ----- | -------- |
| 50–60   | 0     | —     | —        | —             | —        | —   | —     | no games |
| 60–70   | 0     | —     | —        | —             | —        | —   | —     | no games |
| 70–80   | 0     | —     | —        | —             | —        | —   | —     | no games |
| 80+     | 0     | —     | —        | —             | —        | —   | —     | no games |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| home favourite | 863   | 0.2057 | 0.5959   | 0.675         | 0.674    | 0.0145 | 1.23  |                  |
| away favourite | 552   | 0.2202 | 0.6320   | 0.358         | 0.350    | 0.0185 | 0.88  |                  |
| even           | 5     | 0.2500 | 0.6931   | 0.500         | 0.200    | 0.3000 | —     | small (under 30) |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| regular season | 1355  | 0.2117 | 0.6109   | 0.548         | 0.541    | 0.0208 | 1.06  |      |
| playoffs       | 65    | 0.2063 | 0.5979   | 0.611         | 0.662    | 0.1110 | 1.03  |      |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 336   | 0.1996 | 0.5816   | 0.561         | 0.574    | 0.0393 | 1.20  |      |
| no QB change | 1084  | 0.2152 | 0.6192   | 0.548         | 0.538    | 0.0216 | 1.01  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| short rest  | 87    | 0.2164 | 0.6208   | 0.537         | 0.552    | 0.1504 | 0.91  |      |
| normal rest | 1333  | 0.2112 | 0.6096   | 0.552         | 0.546    | 0.0223 | 1.07  |      |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| neutral    | 32    | 0.2267 | 0.6455   | 0.485         | 0.594    | 0.1585 | 1.20  |      |
| home venue | 1388  | 0.2111 | 0.6095   | 0.553         | 0.545    | 0.0200 | 1.06  |      |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2021    | 284   | 0.2177 | 0.6232   | 0.553         | 0.518    | 0.0934 | 0.91  |      |
| 2022    | 282   | 0.2093 | 0.6050   | 0.556         | 0.567    | 0.0483 | 1.17  |      |
| 2023    | 285   | 0.2186 | 0.6270   | 0.555         | 0.565    | 0.0426 | 0.94  |      |
| 2024    | 285   | 0.2010 | 0.5892   | 0.548         | 0.547    | 0.0612 | 1.37  |      |
| 2025    | 284   | 0.2109 | 0.6070   | 0.543         | 0.535    | 0.0465 | 1.01  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| early (wk 1–6) | 464   | 0.2232 | 0.6363   | 0.546         | 0.511    | 0.0568 | 1.03  |      |
| mid (wk 7–12)  | 430   | 0.2142 | 0.6169   | 0.549         | 0.560    | 0.0348 | 0.96  |      |
| late (wk 13+)  | 461   | 0.1979 | 0.5797   | 0.550         | 0.553    | 0.0544 | 1.16  |      |
| playoffs       | 65    | 0.2063 | 0.5979   | 0.611         | 0.662    | 0.1110 | 1.03  |      |

Rolling check: 14 windows of 100 games; no drift alert (2 windows breached).

### v_current — kickoff − 1 h (backtest)

Version `{"marginBpsPerPoint":0,"formGapBps":2000,"calibrator":null}`, estimator version (Task 003). Seasons 2025; 284 games. **Verdict: underconfident** (slope 95% interval [1.09, 2.20] on 284 games).

| Metric                                                          | Value           | 95% interval                     |
| --------------------------------------------------------------- | --------------- | -------------------------------- |
| Brier score                                                     | 0.2223          | [0.2099, 0.2347]                 |
| Log loss (0 forecasts clipped)                                  | 0.6349          | [0.6088, 0.6607]                 |
| Accuracy (secondary)                                            | 63.7%           |                                  |
| AUC                                                             | 0.696           | [0.633, 0.756]                   |
| ECE, 10 fixed bins                                              | 0.0457          | [0.0337, 0.1094]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.1281          |                                  |
| ECE, 10 equal-count bins                                        | 0.0743          | [0.0639, 0.1435]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1884          |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.601           | [1.087, 2.202]; [1.027, 2.176]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.010          | [-0.269, 0.246]; [-0.263, 0.243] |
| Spiegelhalter z (p)                                             | -2.06 (p 0.040) |                                  |
| Mean distance from ½ (sharpness)                                | 0.095           |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                          | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 187 of 284 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.1431      | 0.1695     | 0.2488      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                     | 0.0037      | 0.0281     | 0.2488      | 0.0007              | 0.0028                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 284   | -0.054      | -0.046         | 0.0114 [-0.0025, 0.0257]   | 0.0279 [-0.0025, 0.0599]   |
| base rate (prior seasons)       | 284   | 0.107       | 0.081          | -0.0267 [-0.0385, -0.0141] | -0.0563 [-0.0813, -0.0300] |

![reliability, fixed bins](v-current-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](v-current-kickoff-1-h-reliability-quantile.svg) ![rolling](v-current-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 0     | —             | —        | —              | empty          |
| 0.20–0.30      | 8     | 0.263         | 0.125    | [0.022, 0.471] | under 10 games |
| 0.30–0.40      | 33    | 0.363         | 0.273    | [0.151, 0.442] |                |
| 0.40–0.50      | 61    | 0.443         | 0.426    | [0.310, 0.551] |                |
| 0.50–0.60      | 105   | 0.538         | 0.581    | [0.485, 0.671] |                |
| 0.60–0.70      | 53    | 0.638         | 0.642    | [0.507, 0.757] |                |
| 0.70–0.80      | 22    | 0.736         | 0.864    | [0.667, 0.953] |                |
| 0.80–0.90      | 2     | 0.830         | 1.000    | [0.342, 1.000] | under 10 games |
| 0.90–1.00      | 0     | —             | —        | —              | empty          |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.20–0.38      | 28    | 0.321         | 0.321    | [0.179, 0.507] |      |
| 0.38–0.42      | 28    | 0.403         | 0.214    | [0.102, 0.395] |      |
| 0.42–0.46      | 29    | 0.437         | 0.414    | [0.255, 0.593] |      |
| 0.46–0.52      | 28    | 0.491         | 0.500    | [0.326, 0.674] |      |
| 0.52–0.53      | 29    | 0.525         | 0.552    | [0.375, 0.716] |      |
| 0.53–0.53      | 28    | 0.525         | 0.536    | [0.358, 0.705] |      |
| 0.53–0.58      | 28    | 0.557         | 0.714    | [0.529, 0.847] |      |
| 0.59–0.62      | 29    | 0.605         | 0.655    | [0.473, 0.801] |      |
| 0.62–0.68      | 28    | 0.650         | 0.536    | [0.358, 0.705] |      |
| 0.68–0.85      | 29    | 0.734         | 0.897    | [0.736, 0.964] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| 50–60   | 166   | 0.2423 | 0.6776   | 0.503         | 0.524    | 0.0336 | 1.93  |                  |
| 60–70   | 85    | 0.2230 | 0.6381   | 0.535         | 0.506    | 0.0334 | 1.29  |                  |
| 70–80   | 30    | 0.1291 | 0.4334   | 0.613         | 0.667    | 0.1341 | 2.04  |                  |
| 80+     | 3     | 0.0330 | 0.1992   | 0.620         | 0.667    | 0.1803 | —     | small (under 30) |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 95    | 0.2392 | 0.6714   | 0.498         | 0.495    | 0.0315 | 1.74  |      |
| 60–70   | 84    | 0.2523 | 0.6987   | 0.521         | 0.488    | 0.1134 | 0.40  |      |
| 70–80   | 66    | 0.2146 | 0.6184   | 0.526         | 0.545    | 0.0759 | 1.41  |      |
| 80+     | 39    | 0.1297 | 0.4365   | 0.600         | 0.718    | 0.2454 | 3.65  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| home favourite | 180   | 0.2222 | 0.6342   | 0.595         | 0.639    | 0.0438 | 1.56  |                  |
| away favourite | 102   | 0.2220 | 0.6351   | 0.403         | 0.353    | 0.0500 | 1.93  |                  |
| even           | 2     | 0.2500 | 0.6931   | 0.500         | 0.500    | 0.0000 | —     | small (under 30) |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| regular season | 271   | 0.2227 | 0.6356   | 0.525         | 0.539    | 0.0484 | 1.53  |                  |
| playoffs       | 13    | 0.2146 | 0.6216   | 0.534         | 0.462    | 0.2133 | —     | small (under 30) |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 66    | 0.2324 | 0.6552   | 0.556         | 0.561    | 0.0581 | 1.07  |      |
| no QB change | 218   | 0.2193 | 0.6288   | 0.516         | 0.528    | 0.0617 | 1.80  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| short rest  | 19    | 0.2483 | 0.6879   | 0.536         | 0.579    | 0.0776 | —     | small (under 30) |
| normal rest | 265   | 0.2205 | 0.6311   | 0.525         | 0.532    | 0.0540 | 1.72  |                  |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| neutral    | 8     | 0.2012 | 0.5926   | 0.519         | 0.500    | 0.1787 | —     | small (under 30) |
| home venue | 276   | 0.2229 | 0.6362   | 0.526         | 0.536    | 0.0430 | 1.56  |                  |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2025    | 284   | 0.2223 | 0.6349   | 0.525         | 0.535    | 0.0457 | 1.60  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| early (wk 1–6) | 92    | 0.2459 | 0.6849   | 0.520         | 0.565    | 0.0659 | 0.62  |                  |
| mid (wk 7–12)  | 85    | 0.2104 | 0.6109   | 0.521         | 0.541    | 0.0896 | 2.01  |                  |
| late (wk 13+)  | 94    | 0.2111 | 0.6095   | 0.533         | 0.511    | 0.1060 | 1.71  |                  |
| playoffs       | 13    | 0.2146 | 0.6216   | 0.534         | 0.462    | 0.2133 | —     | small (under 30) |

Rolling check: 3 windows of 100 games; no drift alert (1 windows breached).

### v_fix_structural — kickoff − 1 h (backtest)

Version `{"marginBpsPerPoint":200,"formGapBps":1000,"calibrator":null}`, estimator version (Task 003). Seasons 2025; 284 games. **Verdict: well calibrated** (slope 95% interval [0.74, 1.52] on 284 games).

| Metric                                                          | Value           | 95% interval                     |
| --------------------------------------------------------------- | --------------- | -------------------------------- |
| Brier score                                                     | 0.2191          | [0.2033, 0.2355]                 |
| Log loss (0 forecasts clipped)                                  | 0.6254          | [0.5901, 0.6609]                 |
| Accuracy (secondary)                                            | 65.1%           |                                  |
| AUC                                                             | 0.694           | [0.631, 0.755]                   |
| ECE, 10 fixed bins                                              | 0.0816          | [0.0525, 0.1403]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.2359          |                                  |
| ECE, 10 equal-count bins                                        | 0.0664          | [0.0594, 0.1438]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1109          |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.085           | [0.740, 1.517]; [0.695, 1.476]   |
| Calibration intercept (bootstrap; Fisher)                       | 0.058           | [-0.201, 0.313]; [-0.192, 0.307] |
| Spiegelhalter z (p)                                             | -0.39 (p 0.697) |                                  |
| Mean distance from ½ (sharpness)                                | 0.129           |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                          | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 258 of 284 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.1958      | 0.2255     | 0.2488      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                     | 0.0091      | 0.0360     | 0.2488      | 0.0008              | 0.0036                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 284   | -0.039      | -0.030         | 0.0082 [-0.0041, 0.0208]   | 0.0184 [-0.0091, 0.0460]   |
| base rate (prior seasons)       | 284   | 0.120       | 0.095          | -0.0300 [-0.0460, -0.0129] | -0.0659 [-0.1008, -0.0290] |

![reliability, fixed bins](v-fix-structural-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](v-fix-structural-kickoff-1-h-reliability-quantile.svg) ![rolling](v-fix-structural-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 8     | 0.164         | 0.000    | [0.000, 0.324] | under 10 games |
| 0.20–0.30      | 22    | 0.264         | 0.500    | [0.307, 0.693] |                |
| 0.30–0.40      | 37    | 0.362         | 0.297    | [0.175, 0.458] |                |
| 0.40–0.50      | 49    | 0.453         | 0.388    | [0.264, 0.528] |                |
| 0.50–0.60      | 90    | 0.542         | 0.611    | [0.508, 0.705] |                |
| 0.60–0.70      | 36    | 0.646         | 0.611    | [0.449, 0.752] |                |
| 0.70–0.80      | 21    | 0.739         | 0.667    | [0.454, 0.828] |                |
| 0.80–0.90      | 19    | 0.843         | 0.947    | [0.754, 0.991] |                |
| 0.90–1.00      | 2     | 0.919         | 1.000    | [0.342, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.11–0.29      | 28    | 0.233         | 0.321    | [0.179, 0.507] |      |
| 0.29–0.38      | 28    | 0.345         | 0.286    | [0.153, 0.471] |      |
| 0.38–0.44      | 29    | 0.410         | 0.310    | [0.173, 0.492] |      |
| 0.44–0.49      | 28    | 0.468         | 0.464    | [0.295, 0.642] |      |
| 0.49–0.53      | 29    | 0.511         | 0.621    | [0.440, 0.773] |      |
| 0.53–0.55      | 28    | 0.532         | 0.643    | [0.458, 0.793] |      |
| 0.55–0.59      | 28    | 0.565         | 0.571    | [0.391, 0.735] |      |
| 0.59–0.65      | 29    | 0.614         | 0.517    | [0.344, 0.686] |      |
| 0.66–0.75      | 28    | 0.698         | 0.786    | [0.605, 0.898] |      |
| 0.75–0.94      | 29    | 0.828         | 0.828    | [0.655, 0.924] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| 50–60   | 139   | 0.2404 | 0.6738   | 0.511         | 0.532    | 0.0677 | 2.32  |                  |
| 60–70   | 73    | 0.2183 | 0.6275   | 0.502         | 0.452    | 0.0498 | 1.31  |                  |
| 70–80   | 43    | 0.2675 | 0.7372   | 0.496         | 0.581    | 0.1558 | 0.33  |                  |
| 80+     | 29    | 0.0474 | 0.2223   | 0.661         | 0.690    | 0.1189 | —     | small (under 30) |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 95    | 0.2381 | 0.6693   | 0.480         | 0.495    | 0.0662 | 1.52  |      |
| 60–70   | 84    | 0.2606 | 0.7187   | 0.510         | 0.488    | 0.1141 | 0.16  |      |
| 70–80   | 66    | 0.2082 | 0.6025   | 0.529         | 0.545    | 0.1177 | 1.00  |      |
| 80+     | 39    | 0.1017 | 0.3560   | 0.633         | 0.718    | 0.1835 | 2.03  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| home favourite | 166   | 0.2150 | 0.6151   | 0.629         | 0.663    | 0.0670 | 0.99  |                  |
| away favourite | 116   | 0.2243 | 0.6389   | 0.368         | 0.353    | 0.1040 | 0.78  |                  |
| even           | 2     | 0.2500 | 0.6931   | 0.500         | 0.500    | 0.0000 | —     | small (under 30) |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| regular season | 271   | 0.2211 | 0.6294   | 0.522         | 0.539    | 0.0831 | 1.02  |                  |
| playoffs       | 13    | 0.1769 | 0.5421   | 0.520         | 0.462    | 0.2473 | —     | small (under 30) |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 66    | 0.2378 | 0.6658   | 0.563         | 0.561    | 0.1049 | 0.64  |      |
| no QB change | 218   | 0.2134 | 0.6131   | 0.509         | 0.528    | 0.0778 | 1.27  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| short rest  | 19    | 0.2708 | 0.7354   | 0.534         | 0.579    | 0.2742 | —     | small (under 30) |
| normal rest | 265   | 0.2154 | 0.6175   | 0.521         | 0.532    | 0.0825 | 1.19  |                  |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| neutral    | 8     | 0.1795 | 0.5410   | 0.498         | 0.500    | 0.1787 | —     | small (under 30) |
| home venue | 276   | 0.2202 | 0.6278   | 0.522         | 0.536    | 0.0852 | 1.05  |                  |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2025    | 284   | 0.2191 | 0.6254   | 0.521         | 0.535    | 0.0816 | 1.09  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| early (wk 1–6) | 92    | 0.2450 | 0.6827   | 0.516         | 0.565    | 0.0793 | 0.61  |                  |
| mid (wk 7–12)  | 85    | 0.2001 | 0.5860   | 0.517         | 0.541    | 0.1271 | 1.44  |                  |
| late (wk 13+)  | 94    | 0.2167 | 0.6164   | 0.531         | 0.511    | 0.1717 | 0.94  |                  |
| playoffs       | 13    | 0.1769 | 0.5421   | 0.520         | 0.462    | 0.2473 | —     | small (under 30) |

Rolling check: 3 windows of 100 games; no drift alert (1 windows breached).

### v_fix_structural_platt — kickoff − 1 h (backtest)

Version `{"marginBpsPerPoint":200,"formGapBps":1000,"calibrator":"platt"}`, estimator version (Task 003). Seasons 2025; 284 games. **Verdict: well calibrated** (slope 95% interval [0.86, 1.77] on 284 games).

| Metric                                                          | Value           | 95% interval                     |
| --------------------------------------------------------------- | --------------- | -------------------------------- |
| Brier score                                                     | 0.2199          | [0.2053, 0.2346]                 |
| Log loss (0 forecasts clipped)                                  | 0.6276          | [0.5954, 0.6597]                 |
| Accuracy (secondary)                                            | 66.2%           |                                  |
| AUC                                                             | 0.694           | [0.631, 0.755]                   |
| ECE, 10 fixed bins                                              | 0.0667          | [0.0443, 0.1289]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.1533          |                                  |
| ECE, 10 equal-count bins                                        | 0.0718          | [0.0623, 0.1428]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1467          |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.264           | [0.862, 1.766]; [0.809, 1.718]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.119          | [-0.392, 0.146]; [-0.382, 0.143] |
| Spiegelhalter z (p)                                             | -0.84 (p 0.399) |                                  |
| Mean distance from ½ (sharpness)                                | 0.122           |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                          | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 258 of 284 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.1966      | 0.2255     | 0.2488      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                     | 0.0061      | 0.0356     | 0.2488      | 0.0007              | 0.0000                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 284   | -0.043      | -0.034         | 0.0090 [-0.0029, 0.0214]   | 0.0206 [-0.0060, 0.0480]   |
| base rate (prior seasons)       | 284   | 0.117       | 0.092          | -0.0292 [-0.0431, -0.0148] | -0.0637 [-0.0944, -0.0330] |

![reliability, fixed bins](v-fix-structural-platt-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](v-fix-structural-platt-kickoff-1-h-reliability-quantile.svg) ![rolling](v-fix-structural-platt-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 2     | 0.180         | 0.000    | [0.000, 0.658] | under 10 games |
| 0.20–0.30      | 10    | 0.253         | 0.100    | [0.018, 0.404] |                |
| 0.30–0.40      | 30    | 0.352         | 0.367    | [0.219, 0.545] |                |
| 0.40–0.50      | 52    | 0.452         | 0.327    | [0.215, 0.462] |                |
| 0.50–0.60      | 98    | 0.553         | 0.602    | [0.503, 0.693] |                |
| 0.60–0.70      | 49    | 0.644         | 0.592    | [0.452, 0.718] |                |
| 0.70–0.80      | 24    | 0.741         | 0.708    | [0.508, 0.851] |                |
| 0.80–0.90      | 18    | 0.837         | 0.944    | [0.742, 0.990] |                |
| 0.90–1.00      | 1     | 0.922         | 1.000    | [0.207, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.16–0.35      | 28    | 0.292         | 0.321    | [0.179, 0.507] |      |
| 0.35–0.43      | 28    | 0.398         | 0.286    | [0.153, 0.471] |      |
| 0.43–0.48      | 29    | 0.457         | 0.310    | [0.173, 0.492] |      |
| 0.48–0.53      | 28    | 0.507         | 0.464    | [0.295, 0.642] |      |
| 0.53–0.56      | 29    | 0.544         | 0.621    | [0.440, 0.773] |      |
| 0.56–0.57      | 28    | 0.562         | 0.643    | [0.458, 0.793] |      |
| 0.58–0.61      | 28    | 0.590         | 0.571    | [0.391, 0.735] |      |
| 0.61–0.66      | 29    | 0.632         | 0.517    | [0.344, 0.686] |      |
| 0.67–0.74      | 28    | 0.703         | 0.786    | [0.605, 0.898] |      |
| 0.75–0.92      | 29    | 0.817         | 0.828    | [0.655, 0.924] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| 50–60   | 150   | 0.2405 | 0.6741   | 0.518         | 0.507    | 0.0752 | 2.19  |                  |
| 60–70   | 79    | 0.2416 | 0.6766   | 0.533         | 0.506    | 0.0379 | 0.70  |                  |
| 70–80   | 34    | 0.1792 | 0.5433   | 0.597         | 0.529    | 0.0678 | 1.44  |                  |
| 80+     | 21    | 0.0570 | 0.2472   | 0.779         | 0.857    | 0.1125 | —     | small (under 30) |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 95    | 0.2394 | 0.6718   | 0.517         | 0.495    | 0.0700 | 1.77  |      |
| 60–70   | 84    | 0.2599 | 0.7161   | 0.542         | 0.488    | 0.1302 | 0.18  |      |
| 70–80   | 66    | 0.2083 | 0.6035   | 0.555         | 0.545    | 0.0634 | 1.16  |      |
| 80+     | 39    | 0.1057 | 0.3699   | 0.646         | 0.718    | 0.1935 | 2.36  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 190   | 0.2181 | 0.6229   | 0.629         | 0.647    | 0.0531 | 1.14  |          |
| away favourite | 94    | 0.2234 | 0.6370   | 0.393         | 0.309    | 0.0942 | 0.36  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| regular season | 271   | 0.2213 | 0.6303   | 0.551         | 0.539    | 0.0741 | 1.19  |                  |
| playoffs       | 13    | 0.1904 | 0.5700   | 0.551         | 0.462    | 0.2979 | —     | small (under 30) |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 66    | 0.2368 | 0.6630   | 0.588         | 0.561    | 0.0813 | 0.74  |      |
| no QB change | 218   | 0.2148 | 0.6169   | 0.540         | 0.528    | 0.0779 | 1.48  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| short rest  | 19    | 0.2627 | 0.7167   | 0.563         | 0.579    | 0.1784 | —     | small (under 30) |
| normal rest | 265   | 0.2168 | 0.6212   | 0.550         | 0.532    | 0.0696 | 1.38  |                  |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| neutral    | 8     | 0.1868 | 0.5586   | 0.531         | 0.500    | 0.1491 | —     | small (under 30) |
| home venue | 276   | 0.2208 | 0.6296   | 0.552         | 0.536    | 0.0681 | 1.23  |                  |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2025    | 284   | 0.2199 | 0.6276   | 0.551         | 0.535    | 0.0667 | 1.26  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| early (wk 1–6) | 92    | 0.2418 | 0.6757   | 0.547         | 0.565    | 0.0603 | 0.71  |                  |
| mid (wk 7–12)  | 85    | 0.2025 | 0.5917   | 0.547         | 0.541    | 0.1309 | 1.68  |                  |
| late (wk 13+)  | 94    | 0.2182 | 0.6209   | 0.559         | 0.511    | 0.1295 | 1.09  |                  |
| playoffs       | 13    | 0.1904 | 0.5700   | 0.551         | 0.462    | 0.2979 | —     | small (under 30) |

Rolling check: 3 windows of 100 games; no drift alert (0 windows breached).

### v_fix_structural_beta — kickoff − 1 h (backtest)

Version `{"marginBpsPerPoint":200,"formGapBps":1000,"calibrator":"beta"}`, estimator version (Task 003). Seasons 2025; 284 games. **Verdict: well calibrated** (slope 95% interval [0.83, 1.77] on 284 games).

| Metric                                                          | Value           | 95% interval                     |
| --------------------------------------------------------------- | --------------- | -------------------------------- |
| Brier score                                                     | 0.2200          | [0.2056, 0.2347]                 |
| Log loss (0 forecasts clipped)                                  | 0.6271          | [0.5951, 0.6599]                 |
| Accuracy (secondary)                                            | 66.5%           |                                  |
| AUC                                                             | 0.694           | [0.631, 0.755]                   |
| ECE, 10 fixed bins                                              | 0.0746          | [0.0443, 0.1341]                 |
| MCE, 10 fixed bins of 10+ games (2 smaller bins left out)       | 0.1159          |                                  |
| ECE, 10 equal-count bins                                        | 0.0700          | [0.0611, 0.1428]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.1368          |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.239           | [0.834, 1.771]; [0.779, 1.700]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.109          | [-0.373, 0.151]; [-0.367, 0.148] |
| Spiegelhalter z (p)                                             | -0.81 (p 0.418) |                                  |
| Mean distance from ½ (sharpness)                                | 0.116           |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                                                                                                                                          | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact; 258 of 284 values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row) | 0.1967      | 0.2255     | 0.2488      | 0.0000              | 0.0000                |
| 10 fixed bins                                                                                                                                     | 0.0068      | 0.0341     | 0.2488      | 0.0008              | 0.0022                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 284   | -0.043      | -0.033         | 0.0091 [-0.0027, 0.0218]   | 0.0201 [-0.0069, 0.0492]   |
| base rate (prior seasons)       | 284   | 0.117       | 0.093          | -0.0290 [-0.0428, -0.0150] | -0.0641 [-0.0949, -0.0331] |

![reliability, fixed bins](v-fix-structural-beta-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](v-fix-structural-beta-kickoff-1-h-reliability-quantile.svg) ![rolling](v-fix-structural-beta-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 0     | —             | —        | —              | empty          |
| 0.20–0.30      | 3     | 0.282         | 0.000    | [0.000, 0.561] | under 10 games |
| 0.30–0.40      | 37    | 0.355         | 0.324    | [0.196, 0.485] |                |
| 0.40–0.50      | 63    | 0.449         | 0.333    | [0.229, 0.456] |                |
| 0.50–0.60      | 100   | 0.546         | 0.620    | [0.522, 0.709] |                |
| 0.60–0.70      | 36    | 0.646         | 0.583    | [0.422, 0.729] |                |
| 0.70–0.80      | 22    | 0.744         | 0.682    | [0.473, 0.836] |                |
| 0.80–0.90      | 17    | 0.855         | 0.882    | [0.657, 0.967] |                |
| 0.90–1.00      | 6     | 0.928         | 1.000    | [0.610, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.27–0.37      | 28    | 0.335         | 0.321    | [0.179, 0.507] |      |
| 0.37–0.43      | 28    | 0.402         | 0.286    | [0.153, 0.471] |      |
| 0.43–0.47      | 29    | 0.447         | 0.310    | [0.173, 0.492] |      |
| 0.47–0.51      | 28    | 0.491         | 0.464    | [0.295, 0.642] |      |
| 0.51–0.54      | 29    | 0.526         | 0.621    | [0.440, 0.773] |      |
| 0.54–0.56      | 28    | 0.545         | 0.643    | [0.458, 0.793] |      |
| 0.56–0.59      | 28    | 0.574         | 0.571    | [0.391, 0.735] |      |
| 0.60–0.66      | 29    | 0.622         | 0.517    | [0.344, 0.686] |      |
| 0.67–0.76      | 28    | 0.710         | 0.786    | [0.605, 0.898] |      |
| 0.77–0.97      | 29    | 0.856         | 0.828    | [0.655, 0.924] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| 50–60   | 163   | 0.2392 | 0.6714   | 0.509         | 0.509    | 0.0900 | 2.40  |                  |
| 60–70   | 73    | 0.2280 | 0.6475   | 0.499         | 0.452    | 0.0468 | 1.02  |                  |
| 70–80   | 25    | 0.2043 | 0.6004   | 0.688         | 0.600    | 0.0882 | —     | small (under 30) |
| 80+     | 23    | 0.0758 | 0.2777   | 0.874         | 0.913    | 0.0388 | —     | small (under 30) |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 95    | 0.2394 | 0.6719   | 0.505         | 0.495    | 0.0782 | 1.91  |      |
| 60–70   | 84    | 0.2592 | 0.7160   | 0.536         | 0.488    | 0.1183 | 0.16  |      |
| 70–80   | 66    | 0.2098 | 0.6071   | 0.566         | 0.545    | 0.0538 | 1.18  |      |
| 80+     | 39    | 0.1056 | 0.3607   | 0.675         | 0.718    | 0.1886 | 2.36  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| home favourite | 181   | 0.2168 | 0.6179   | 0.632         | 0.657    | 0.0656 | 0.90  |          |
| away favourite | 103   | 0.2257 | 0.6434   | 0.411         | 0.320    | 0.0903 | 0.61  |          |
| even           | 0     | —      | —        | —             | —        | —      | —     | no games |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| regular season | 271   | 0.2215 | 0.6301   | 0.552         | 0.539    | 0.0766 | 1.16  |                  |
| playoffs       | 13    | 0.1885 | 0.5664   | 0.543         | 0.462    | 0.2299 | —     | small (under 30) |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 66    | 0.2353 | 0.6591   | 0.589         | 0.561    | 0.0986 | 0.71  |      |
| no QB change | 218   | 0.2154 | 0.6175   | 0.540         | 0.528    | 0.0905 | 1.51  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| short rest  | 19    | 0.2601 | 0.7099   | 0.564         | 0.579    | 0.1688 | —     | small (under 30) |
| normal rest | 265   | 0.2171 | 0.6212   | 0.551         | 0.532    | 0.0872 | 1.36  |                  |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| neutral    | 8     | 0.1890 | 0.5617   | 0.529         | 0.500    | 0.0956 | —     | small (under 30) |
| home venue | 276   | 0.2209 | 0.6290   | 0.552         | 0.536    | 0.0758 | 1.20  |                  |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2025    | 284   | 0.2200 | 0.6271   | 0.552         | 0.535    | 0.0746 | 1.24  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| early (wk 1–6) | 92    | 0.2413 | 0.6743   | 0.539         | 0.565    | 0.0706 | 0.75  |                  |
| mid (wk 7–12)  | 85    | 0.2026 | 0.5906   | 0.550         | 0.541    | 0.1354 | 1.69  |                  |
| late (wk 13+)  | 94    | 0.2192 | 0.6225   | 0.566         | 0.511    | 0.1369 | 1.04  |                  |
| playoffs       | 13    | 0.1885 | 0.5664   | 0.543         | 0.462    | 0.2299 | —     | small (under 30) |

Rolling check: 3 windows of 100 games; no drift alert (0 windows breached).

### v_fix_structural_isotonic — kickoff − 1 h (backtest)

Version `{"marginBpsPerPoint":200,"formGapBps":1000,"calibrator":"isotonic"}`, estimator version (Task 003). Seasons 2025; 284 games. **Verdict: well calibrated** (slope 95% interval [0.66, 1.45] on 284 games).

| Metric                                                          | Value          | 95% interval                     |
| --------------------------------------------------------------- | -------------- | -------------------------------- |
| Brier score                                                     | 0.2210         | [0.2041, 0.2371]                 |
| Log loss (0 forecasts clipped)                                  | 0.6271         | [0.5896, 0.6633]                 |
| Accuracy (secondary)                                            | 64.8%          |                                  |
| AUC                                                             | 0.703          | [0.641, 0.760]                   |
| ECE, 10 fixed bins                                              | 0.0781         | [0.0446, 0.1385]                 |
| MCE, 10 fixed bins of 10+ games (3 smaller bins left out)       | 0.1285         |                                  |
| ECE, 10 equal-count bins                                        | 0.0930         | [0.0706, 0.1583]                 |
| MCE, 10 equal-count bins of 10+ games (0 smaller bins left out) | 0.2256         |                                  |
| Calibration slope (bootstrap; Fisher)                           | 1.012          | [0.659, 1.454]; [0.610, 1.413]   |
| Calibration intercept (bootstrap; Fisher)                       | -0.051         | [-0.306, 0.214]; [-0.304, 0.203] |
| Spiegelhalter z (p)                                             | 0.11 (p 0.914) |                                  |
| Mean distance from ½ (sharpness)                                | 0.129          |                                  |

Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):

| Grouping                   | Reliability | Resolution | Uncertainty | Within-bin variance | Within-bin covariance |
| -------------------------- | ----------- | ---------- | ----------- | ------------------- | --------------------- |
| distinct forecasts (exact) | 0.0171      | 0.0449     | 0.2488      | 0.0000              | 0.0000                |
| 10 fixed bins              | 0.0084      | 0.0340     | 0.2488      | 0.0002              | 0.0022                |

Skill on the same games (negative Δ: this forecaster better):

| Reference                       | Games | Brier skill | Log-loss skill | Δ Brier [95%]              | Δ log loss [95%]           |
| ------------------------------- | ----- | ----------- | -------------- | -------------------------- | -------------------------- |
| closing line (nflverse, no vig) | 284   | -0.048      | -0.033         | 0.0101 [-0.0029, 0.0241]   | 0.0201 [-0.0096, 0.0512]   |
| base rate (prior seasons)       | 284   | 0.113       | 0.093          | -0.0280 [-0.0442, -0.0121] | -0.0642 [-0.1007, -0.0287] |

![reliability, fixed bins](v-fix-structural-isotonic-kickoff-1-h-reliability-fixed.svg) ![reliability, equal-count bins](v-fix-structural-isotonic-kickoff-1-h-reliability-quantile.svg) ![rolling](v-fix-structural-isotonic-kickoff-1-h-rolling.svg)

Reliability, 10 fixed bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note           |
| -------------- | ----- | ------------- | -------- | -------------- | -------------- |
| 0.00–0.10      | 0     | —             | —        | —              | empty          |
| 0.10–0.20      | 8     | 0.154         | 0.000    | [0.000, 0.324] | under 10 games |
| 0.20–0.30      | 4     | 0.250         | 0.250    | [0.046, 0.699] | under 10 games |
| 0.30–0.40      | 0     | —             | —        | —              | empty          |
| 0.40–0.50      | 117   | 0.432         | 0.402    | [0.317, 0.492] |                |
| 0.50–0.60      | 62    | 0.517         | 0.645    | [0.521, 0.753] |                |
| 0.60–0.70      | 0     | —             | —        | —              | empty          |
| 0.70–0.80      | 67    | 0.715         | 0.597    | [0.477, 0.706] |                |
| 0.80–0.90      | 20    | 0.821         | 0.900    | [0.699, 0.972] |                |
| 0.90–1.00      | 6     | 1.000         | 1.000    | [0.610, 1.000] | under 10 games |

Reliability, 10 equal-count bins:

| Forecast range | Games | Mean forecast | Observed | Wilson 95%     | Note |
| -------------- | ----- | ------------- | -------- | -------------- | ---- |
| 0.15–0.42      | 28    | 0.320         | 0.321    | [0.179, 0.507] |      |
| 0.42–0.42      | 28    | 0.420         | 0.286    | [0.153, 0.471] |      |
| 0.42–0.42      | 29    | 0.420         | 0.310    | [0.173, 0.492] |      |
| 0.42–0.47      | 28    | 0.442         | 0.464    | [0.295, 0.642] |      |
| 0.47–0.52      | 29    | 0.489         | 0.552    | [0.375, 0.716] |      |
| 0.52–0.52      | 28    | 0.517         | 0.607    | [0.424, 0.764] |      |
| 0.52–0.70      | 28    | 0.564         | 0.714    | [0.529, 0.847] |      |
| 0.70–0.72      | 29    | 0.708         | 0.483    | [0.314, 0.656] |      |
| 0.72–0.72      | 28    | 0.723         | 0.679    | [0.493, 0.821] |      |
| 0.72–1.00      | 29    | 0.848         | 0.931    | [0.780, 0.981] |      |

By favourite band (forecast):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note     |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | -------- |
| 50–60   | 179   | 0.2402 | 0.6735   | 0.461         | 0.486    | 0.0641 | 3.26  |          |
| 60–70   | 0     | —      | —        | —             | —        | —      | —     | no games |
| 70–80   | 71    | 0.2486 | 0.6929   | 0.689         | 0.577    | 0.1112 | 0.87  |          |
| 80+     | 34    | 0.0622 | 0.2451   | 0.695         | 0.706    | 0.0830 | —     |          |

By favourite band (market):

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 50–60   | 95    | 0.2441 | 0.6820   | 0.484         | 0.495    | 0.0835 | 0.94  |      |
| 60–70   | 84    | 0.2668 | 0.7314   | 0.546         | 0.488    | 0.1128 | 0.08  |      |
| 70–80   | 66    | 0.2029 | 0.5889   | 0.564         | 0.545    | 0.0528 | 1.16  |      |
| 80+     | 39    | 0.0968 | 0.3330   | 0.667         | 0.718    | 0.1245 | 2.33  |      |

By favourite side (forecast):

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| home favourite | 154   | 0.2195 | 0.6213   | 0.661         | 0.669    | 0.1101 | 0.47  |                  |
| away favourite | 129   | 0.2226 | 0.6334   | 0.409         | 0.372    | 0.0367 | 2.81  |                  |
| even           | 1     | 0.2500 | 0.6931   | 0.500         | 1.000    | 0.5000 | —     | small (under 30) |

By season type:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| regular season | 271   | 0.2227 | 0.6301   | 0.546         | 0.539    | 0.0703 | 0.96  |                  |
| playoffs       | 13    | 0.1869 | 0.5629   | 0.555         | 0.462    | 0.3091 | —     | small (under 30) |

By QB change:

| Segment      | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------------ | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| QB change    | 66    | 0.2354 | 0.6571   | 0.584         | 0.561    | 0.0608 | 0.53  |      |
| no QB change | 218   | 0.2167 | 0.6180   | 0.535         | 0.528    | 0.0907 | 1.16  |      |

By short rest:

| Segment     | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ----------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| short rest  | 19    | 0.2649 | 0.7250   | 0.547         | 0.579    | 0.1972 | —     | small (under 30) |
| normal rest | 265   | 0.2179 | 0.6200   | 0.546         | 0.532    | 0.0925 | 1.09  |                  |

By neutral site:

| Segment    | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| ---------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| neutral    | 8     | 0.2030 | 0.5915   | 0.506         | 0.500    | 0.2924 | —     | small (under 30) |
| home venue | 276   | 0.2215 | 0.6281   | 0.547         | 0.536    | 0.0719 | 0.99  |                  |

By season:

| Segment | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note |
| ------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---- |
| 2025    | 284   | 0.2210 | 0.6271   | 0.546         | 0.535    | 0.0781 | 1.01  |      |

By stage:

| Segment        | Games | Brier  | Log loss | Mean forecast | Observed | ECE    | Slope | Note             |
| -------------- | ----- | ------ | -------- | ------------- | -------- | ------ | ----- | ---------------- |
| early (wk 1–6) | 92    | 0.2458 | 0.6839   | 0.533         | 0.565    | 0.0820 | 0.54  |                  |
| mid (wk 7–12)  | 85    | 0.2007 | 0.5847   | 0.539         | 0.541    | 0.0760 | 1.50  |                  |
| late (wk 13+)  | 94    | 0.2199 | 0.6185   | 0.563         | 0.511    | 0.1222 | 0.81  |                  |
| playoffs       | 13    | 0.1869 | 0.5629   | 0.555         | 0.462    | 0.3091 | —     | small (under 30) |

Rolling check: 3 windows of 100 games; no drift alert (1 windows breached).
