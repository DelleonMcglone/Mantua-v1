# Task 007 power study, games grouped by week (2026-12-16T21:05:36.027Z)

Development data only, as in `power-007-2026-11-19`: walk-forward forecasts 2021–2025 against the closing line; closing line value on 2025 with the Odds API consensus. The vault was not read. The cluster is the NFL season-week (mean 12.8 games). Design effect = cluster-robust variance ÷ independent variance (Liang–Zeger; for closing line value, the squared ratio of week-resampled to game-resampled interval widths).

**This computes; it decides nothing.** The registered targets (D-163 C-4) are the owner's.

## Targets

| Test                                     | Registered | Median design effect | Largest | Independent n (this run) | Clustered n | Weeks needed |
| ---------------------------------------- | ---------- | -------------------- | ------- | ------------------------ | ----------- | ------------ |
| Outcome tests (combination gain 0.005)   | 1385       | 1.067                | 1.261   | 1376                     | 1469        | 115          |
| Market more reliable (log-loss gap 0.02) | 849        | 1.008                | 1.201   | 849                      | 856         | 67           |
| Closing line value (slope 0.03)          | 300        | 0.800                | 1.404   | —                        | 300         | 24           |

## Design effect per candidate

| Candidate                 | Decision       | Games | Weeks | Paired loss deff | Gain games | Gain deff |
| ------------------------- | -------------- | ----- | ----- | ---------------- | ---------- | --------- |
| margin-rating             | kickoff − 24 h | 1420  | 110   | 0.984            | 569        | 0.953     |
| efficiency                | kickoff − 24 h | 1420  | 110   | 1.074            | 569        | 1.258     |
| team-stats-logistic       | kickoff − 24 h | 1420  | 110   | 0.799            | 569        | 1.187     |
| elo                       | kickoff − 24 h | 1420  | 110   | 0.968            | 569        | 0.884     |
| qb                        | kickoff − 24 h | 1420  | 110   | 0.981            | 569        | 0.917     |
| injury                    | kickoff − 24 h | 1420  | 110   | 0.943            | 569        | 0.925     |
| rest                      | kickoff − 24 h | 1420  | 110   | 0.953            | 569        | 0.774     |
| home                      | kickoff − 24 h | 1420  | 110   | 0.966            | 569        | 0.850     |
| v_adjustments             | kickoff − 24 h | 1420  | 110   | 1.014            | 569        | 0.860     |
| v_current                 | kickoff − 24 h | 1420  | 110   | 1.000            | 569        | 1.202     |
| v_fix_structural          | kickoff − 24 h | 1420  | 110   | 1.133            | 569        | 1.208     |
| v_fix_structural_platt    | kickoff − 24 h | 1420  | 110   | 1.113            | 569        | 1.208     |
| v_fix_structural_beta     | kickoff − 24 h | 1420  | 110   | 1.137            | 569        | 1.067     |
| v_fix_structural_isotonic | kickoff − 24 h | 1420  | 110   | 1.201            | 569        | 1.157     |
| margin-rating             | kickoff − 1 h  | 1420  | 110   | 1.020            | 569        | 0.984     |
| efficiency                | kickoff − 1 h  | 1420  | 110   | 1.076            | 569        | 1.261     |
| team-stats-logistic       | kickoff − 1 h  | 1420  | 110   | 0.799            | 569        | 1.187     |
| elo                       | kickoff − 1 h  | 1420  | 110   | 0.968            | 569        | 0.884     |
| qb                        | kickoff − 1 h  | 1420  | 110   | 1.111            | 569        | 1.203     |
| injury                    | kickoff − 1 h  | 1420  | 110   | 1.002            | 569        | 1.054     |
| rest                      | kickoff − 1 h  | 1420  | 110   | 0.953            | 569        | 0.774     |
| home                      | kickoff − 1 h  | 1420  | 110   | 0.966            | 569        | 0.850     |
| v_adjustments             | kickoff − 1 h  | 1420  | 110   | 1.125            | 569        | 1.050     |
| v_current                 | kickoff − 1 h  | 1420  | 110   | 1.000            | 569        | 1.202     |
| v_fix_structural          | kickoff − 1 h  | 1420  | 110   | 1.133            | 569        | 1.208     |
| v_fix_structural_platt    | kickoff − 1 h  | 1420  | 110   | 1.113            | 569        | 1.208     |
| v_fix_structural_beta     | kickoff − 1 h  | 1420  | 110   | 1.137            | 569        | 1.067     |
| v_fix_structural_isotonic | kickoff − 1 h  | 1420  | 110   | 1.201            | 569        | 1.157     |

## Closing line value, 2025

| Candidate                 | Decision       | Games | Weeks | Slope deff |
| ------------------------- | -------------- | ----- | ----- | ---------- |
| margin-rating             | kickoff − 24 h | 284   | 22    | 1.404      |
| efficiency                | kickoff − 24 h | 284   | 22    | 0.988      |
| team-stats-logistic       | kickoff − 24 h | 284   | 22    | 1.018      |
| elo                       | kickoff − 24 h | 284   | 22    | 0.807      |
| qb                        | kickoff − 24 h | 284   | 22    | 0.715      |
| injury                    | kickoff − 24 h | 284   | 22    | 0.793      |
| rest                      | kickoff − 24 h | 284   | 22    | 0.708      |
| home                      | kickoff − 24 h | 284   | 22    | 0.758      |
| v_adjustments             | kickoff − 24 h | 284   | 22    | 0.699      |
| v_current                 | kickoff − 24 h | 284   | 22    | 1.086      |
| v_fix_structural          | kickoff − 24 h | 284   | 22    | 0.493      |
| v_fix_structural_platt    | kickoff − 24 h | 284   | 22    | 0.493      |
| v_fix_structural_beta     | kickoff − 24 h | 284   | 22    | 1.031      |
| v_fix_structural_isotonic | kickoff − 24 h | 284   | 22    | 0.817      |
| margin-rating             | kickoff − 1 h  | 284   | 22    | 0.724      |
| efficiency                | kickoff − 1 h  | 284   | 22    | 0.774      |
| team-stats-logistic       | kickoff − 1 h  | 284   | 22    | 0.822      |
| elo                       | kickoff − 1 h  | 284   | 22    | 0.779      |
| qb                        | kickoff − 1 h  | 284   | 22    | 0.686      |
| injury                    | kickoff − 1 h  | 284   | 22    | 0.868      |
| rest                      | kickoff − 1 h  | 284   | 22    | 0.673      |
| home                      | kickoff − 1 h  | 284   | 22    | 0.768      |
| v_adjustments             | kickoff − 1 h  | 284   | 22    | 0.725      |
| v_current                 | kickoff − 1 h  | 284   | 22    | 1.065      |
| v_fix_structural          | kickoff − 1 h  | 284   | 22    | 0.997      |
| v_fix_structural_platt    | kickoff − 1 h  | 284   | 22    | 0.973      |
| v_fix_structural_beta     | kickoff − 1 h  | 284   | 22    | 1.063      |
| v_fix_structural_isotonic | kickoff − 1 h  | 284   | 22    | 0.958      |
