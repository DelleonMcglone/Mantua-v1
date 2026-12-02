# Task 007 power analysis (2026-11-19T02:30:16.861Z)

Development data only: walk-forward forecasts 2021–2025, closing line as the market. The vault was not read. 136 games remain in 2026 (regular season plus 13 playoff games).

## Per-game spread, every candidate

| Candidate                 | Decision       | Games | Model − market log loss (mean) | σ      | Combination gain 2024–25 (mean) | σ      |
| ------------------------- | -------------- | ----- | ------------------------------ | ------ | ------------------------------- | ------ |
| margin-rating             | kickoff − 24 h | 1420  | 0.0337                         | 0.2057 | -0.0005                         | 0.0509 |
| efficiency                | kickoff − 24 h | 1420  | 0.0364                         | 0.2048 | -0.0028                         | 0.0654 |
| team-stats-logistic       | kickoff − 24 h | 1420  | 0.0406                         | 0.2317 | 0.0000                          | 0.0589 |
| elo                       | kickoff − 24 h | 1420  | 0.0284                         | 0.1998 | 0.0052                          | 0.0788 |
| qb                        | kickoff − 24 h | 1420  | 0.0264                         | 0.1946 | 0.0071                          | 0.0853 |
| injury                    | kickoff − 24 h | 1420  | 0.0284                         | 0.2023 | 0.0050                          | 0.0743 |
| rest                      | kickoff − 24 h | 1420  | 0.0283                         | 0.2030 | 0.0034                          | 0.0652 |
| home                      | kickoff − 24 h | 1420  | 0.0296                         | 0.2095 | 0.0048                          | 0.0742 |
| v_adjustments             | kickoff − 24 h | 1420  | 0.0309                         | 0.2048 | 0.0057                          | 0.0849 |
| v_current                 | kickoff − 24 h | 1420  | 0.0443                         | 0.2627 | 0.0117                          | 0.0886 |
| v_fix_structural          | kickoff − 24 h | 1420  | 0.0394                         | 0.2405 | 0.0172                          | 0.1259 |
| v_fix_structural_platt    | kickoff − 24 h | 1420  | 0.0409                         | 0.2462 | 0.0172                          | 0.1259 |
| v_fix_structural_beta     | kickoff − 24 h | 1420  | 0.0460                         | 0.2540 | 0.0171                          | 0.1394 |
| v_fix_structural_isotonic | kickoff − 24 h | 1420  | 0.0645                         | 0.5533 | 0.0033                          | 0.0538 |
| margin-rating             | kickoff − 1 h  | 1420  | 0.0331                         | 0.2064 | -0.0004                         | 0.0459 |
| efficiency                | kickoff − 1 h  | 1420  | 0.0362                         | 0.2043 | -0.0027                         | 0.0658 |
| team-stats-logistic       | kickoff − 1 h  | 1420  | 0.0406                         | 0.2317 | 0.0000                          | 0.0589 |
| elo                       | kickoff − 1 h  | 1420  | 0.0284                         | 0.1998 | 0.0052                          | 0.0788 |
| qb                        | kickoff − 1 h  | 1420  | 0.0217                         | 0.1805 | 0.0071                          | 0.0757 |
| injury                    | kickoff − 1 h  | 1420  | 0.0275                         | 0.2036 | 0.0054                          | 0.0718 |
| rest                      | kickoff − 1 h  | 1420  | 0.0283                         | 0.2030 | 0.0034                          | 0.0652 |
| home                      | kickoff − 1 h  | 1420  | 0.0296                         | 0.2095 | 0.0048                          | 0.0742 |
| v_adjustments             | kickoff − 1 h  | 1420  | 0.0263                         | 0.1930 | 0.0058                          | 0.0754 |
| v_current                 | kickoff − 1 h  | 1420  | 0.0443                         | 0.2627 | 0.0117                          | 0.0886 |
| v_fix_structural          | kickoff − 1 h  | 1420  | 0.0394                         | 0.2405 | 0.0172                          | 0.1259 |
| v_fix_structural_platt    | kickoff − 1 h  | 1420  | 0.0409                         | 0.2462 | 0.0172                          | 0.1259 |
| v_fix_structural_beta     | kickoff − 1 h  | 1420  | 0.0460                         | 0.2540 | 0.0171                          | 0.1394 |
| v_fix_structural_isotonic | kickoff − 1 h  | 1420  | 0.0645                         | 0.5533 | 0.0033                          | 0.0538 |

## Combination gain (the verdict's information test)

**Log-loss gain from adding the model to the market** (σ per game 0.0748, one-sided, 80% power)

| True improvement δ | Games needed, α 0.05 | Games needed, α 0.05 / 84 |
| ------------------ | -------------------- | ------------------------- |
| 0.0010             | 34610                | 93313                     |
| 0.0020             | 8653                 | 23329                     |
| 0.0030             | 3846                 | 10369                     |
| 0.0050             | 1385                 | 3733                      |

| Games                                                     | Smallest detectable δ, α 0.05 | … α 0.05 / 84 |
| --------------------------------------------------------- | ----------------------------- | ------------- |
| vault, regular season with a closing line (approx.) (889) | 0.0062                        | 0.0102        |
| prospective, rest of 2026 incl. playoffs (136)            | 0.0160                        | 0.0262        |
| one full season (285)                                     | 0.0110                        | 0.0181        |
| three full seasons (855)                                  | 0.0064                        | 0.0104        |

## Model against the market (the "market is more reliable" test)

**Model log loss minus market log loss** (σ per game 0.2079, two-sided, 80% power)

| True improvement δ | Games needed, α 0.05 | Games needed, α 0.05 / 84 |
| ------------------ | -------------------- | ------------------------- |
| 0.0050             | 13573                | 31610                     |
| 0.0100             | 3394                 | 7903                      |
| 0.0200             | 849                  | 1976                      |
| 0.0300             | 378                  | 879                       |

| Games                                                     | Smallest detectable δ, α 0.05 | … α 0.05 / 84 |
| --------------------------------------------------------- | ----------------------------- | ------------- |
| vault, regular season with a closing line (approx.) (889) | 0.0195                        | 0.0298        |
| prospective, rest of 2026 incl. playoffs (136)            | 0.0500                        | 0.0762        |
| one full season (285)                                     | 0.0345                        | 0.0527        |
| three full seasons (855)                                  | 0.0199                        | 0.0304        |

## Closing line value, 2025 (development season, not a vault result)

| Candidate                 | Decision       | Games | Slope of move on disagreement [95%] | p (one-sided) | Share moving toward the model | Smallest detectable slope on 136 games (α 0.05, 80%) |
| ------------------------- | -------------- | ----- | ----------------------------------- | ------------- | ----------------------------- | ---------------------------------------------------- |
| margin-rating             | kickoff − 24 h | 284   | -0.010 [-0.036, 0.016]              | 0.779         | 0.528                         | 0.047                                                |
| efficiency                | kickoff − 24 h | 284   | -0.006 [-0.029, 0.017]              | 0.697         | 0.500                         | 0.042                                                |
| team-stats-logistic       | kickoff − 24 h | 284   | -0.014 [-0.036, 0.007]              | 0.908         | 0.521                         | 0.039                                                |
| elo                       | kickoff − 24 h | 284   | -0.007 [-0.037, 0.023]              | 0.680         | 0.472                         | 0.054                                                |
| qb                        | kickoff − 24 h | 284   | -0.006 [-0.037, 0.025]              | 0.637         | 0.493                         | 0.057                                                |
| injury                    | kickoff − 24 h | 284   | -0.006 [-0.035, 0.023]              | 0.661         | 0.458                         | 0.053                                                |
| rest                      | kickoff − 24 h | 284   | -0.008 [-0.038, 0.021]              | 0.708         | 0.482                         | 0.054                                                |
| home                      | kickoff − 24 h | 284   | -0.007 [-0.037, 0.022]              | 0.683         | 0.479                         | 0.054                                                |
| v_adjustments             | kickoff − 24 h | 284   | -0.004 [-0.035, 0.027]              | 0.595         | 0.504                         | 0.057                                                |
| v_current                 | kickoff − 24 h | 284   | -0.032 [-0.051, -0.012]             | 0.999         | 0.430                         | 0.036                                                |
| v_fix_structural          | kickoff − 24 h | 284   | -0.009 [-0.032, 0.014]              | 0.769         | 0.472                         | 0.042                                                |
| v_fix_structural_platt    | kickoff − 24 h | 284   | -0.012 [-0.035, 0.011]              | 0.852         | 0.451                         | 0.042                                                |
| v_fix_structural_beta     | kickoff − 24 h | 284   | -0.022 [-0.045, 0.001]              | 0.972         | 0.433                         | 0.042                                                |
| v_fix_structural_isotonic | kickoff − 24 h | 284   | 0.001 [-0.012, 0.014]               | 0.446         | 0.468                         | 0.024                                                |
| margin-rating             | kickoff − 1 h  | 284   | -0.019 [-0.030, -0.007]             | 0.999         | 0.440                         | 0.021                                                |
| efficiency                | kickoff − 1 h  | 284   | -0.014 [-0.024, -0.004]             | 0.996         | 0.437                         | 0.019                                                |
| team-stats-logistic       | kickoff − 1 h  | 284   | -0.018 [-0.027, -0.009]             | 1.000         | 0.430                         | 0.017                                                |
| elo                       | kickoff − 1 h  | 284   | -0.017 [-0.030, -0.004]             | 0.995         | 0.475                         | 0.024                                                |
| qb                        | kickoff − 1 h  | 284   | -0.016 [-0.032, 0.000]              | 0.975         | 0.489                         | 0.029                                                |
| injury                    | kickoff − 1 h  | 284   | -0.015 [-0.027, -0.002]             | 0.990         | 0.461                         | 0.023                                                |
| rest                      | kickoff − 1 h  | 284   | -0.017 [-0.030, -0.004]             | 0.995         | 0.493                         | 0.024                                                |
| home                      | kickoff − 1 h  | 284   | -0.017 [-0.030, -0.004]             | 0.995         | 0.461                         | 0.024                                                |
| v_adjustments             | kickoff − 1 h  | 284   | -0.014 [-0.030, 0.002]              | 0.961         | 0.496                         | 0.029                                                |
| v_current                 | kickoff − 1 h  | 284   | -0.016 [-0.025, -0.008]             | 1.000         | 0.454                         | 0.016                                                |
| v_fix_structural          | kickoff − 1 h  | 284   | -0.006 [-0.016, 0.004]              | 0.874         | 0.518                         | 0.019                                                |
| v_fix_structural_platt    | kickoff − 1 h  | 284   | -0.008 [-0.018, 0.002]              | 0.939         | 0.486                         | 0.019                                                |
| v_fix_structural_beta     | kickoff − 1 h  | 284   | -0.010 [-0.020, -0.001]             | 0.981         | 0.521                         | 0.018                                                |
| v_fix_structural_isotonic | kickoff − 1 h  | 284   | -0.000 [-0.006, 0.006]              | 0.517         | 0.532                         | 0.011                                                |
