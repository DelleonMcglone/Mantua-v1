# Task 009 — disagreement explanations, evaluation (explain-009-2026-11-20)

Explanation version `exp-95e8a3e911e1`, synthesis versions `syn-d7f22b1bb39d` (kickoff − 24 h), `syn-d59e79ed6c19` (kickoff − 1 h). Seed 20261120, 2000 bootstrap resamples, cells under 30 games marked too few to judge. Snapshots: Odds API consensus (median, proportional no-vig): 285 of 285 games, 18581 snapshots.

## The answer

- **Attribution sums:** the worst |Σ factor differences + residual − gap| over every model and case is 1.8e-15 log-odds; the worst model reconstruction residual is 2.2e-15.
- **Faithfulness:** 1269 of 855 summaries (2025 cases) have a sentence or value that does not trace to the structured output.
- **Track record:** 24327 out-of-sample labelled disagreements; 5475 (model, game) pairs were left out as in-sample (Task 003 versions whose weights were selected on those seasons).
- **Advice on 2025 cases:** defer to the market 854, wait for more information 1.

## Attribution checks

| Model                     | Gaps | Max sum error | Max reconstruction residual |
| ------------------------- | ---- | ------------- | --------------------------- |
| elo                       | 3133 | 7.8e-16       | 8.9e-16                     |
| qb                        | 3133 | 7.8e-16       | 1.3e-15                     |
| injury                    | 3133 | 6.7e-16       | 1.8e-15                     |
| rest                      | 3133 | 7.8e-16       | 1.3e-15                     |
| home                      | 3133 | 6.7e-16       | 1.8e-15                     |
| v_adjustments             | 3133 | 5.6e-16       | 1.8e-15                     |
| margin-rating             | 3133 | 6.7e-16       | 1.3e-15                     |
| efficiency                | 3133 | 5.6e-16       | 1.1e-15                     |
| team-stats-logistic       | 3133 | 6.7e-16       | 2.2e-15                     |
| v_current                 | 3133 | 6.7e-16       | 4.4e-16                     |
| v_fix_structural          | 3133 | 6.7e-16       | 6.7e-16                     |
| v_fix_structural_platt    | 3133 | 6.7e-16       | 6.7e-16                     |
| v_fix_structural_beta     | 3133 | 6.7e-16       | 6.7e-16                     |
| v_fix_structural_isotonic | 3133 | 1.8e-15       | 8.9e-16                     |

## Labels per case set

| Case set                                           | (model, game) pairs | material | unexplained | structural | valuation difference | input difference | information timing |
| -------------------------------------------------- | ------------------- | -------- | ----------- | ---------- | -------------------- | ---------------- | ------------------ |
| A: closing line, 2021–2024                         | 31892               | 21451    | 19102       | 1537       | 640                  | 565              | 0                  |
| B: decision-time consensus, 2025                   | 7980                | 4990     | 3960        | 698        | 253                  | 292              | 0                  |
| C: kickoff − 24 h forecasts at kickoff − 1 h, 2025 | 3990                | 2513     | 2027        | 344        | 127                  | 133              | 301                |

## Track record (out-of-sample)

Every category over all dominant sources:

| Decision                                 | Category             | Dominant source | n    | Model − market log loss [95% CI] | CLV toward the model [95% CI] (n) | Judgement                     |
| ---------------------------------------- | -------------------- | --------------- | ---- | -------------------------------- | --------------------------------- | ----------------------------- |
| kickoff − 1 h                            | input difference     | any             | 386  | 0.1120 [0.0889, 0.1354]          | 0.0004 [-0.0046, 0.0056] (162)    | model lost to the market      |
| kickoff − 1 h                            | structural           | any             | 652  | 0.0809 [0.0629, 0.1009]          | 0.0015 [-0.0020, 0.0048] (279)    | model lost to the market      |
| kickoff − 1 h                            | unexplained          | any             | 9329 | 0.0451 [0.0396, 0.0504]          | -0.0008 [-0.0023, 0.0008] (1836)  | model lost to the market      |
| kickoff − 1 h                            | valuation difference | any             | 370  | 0.0252 [-0.0109, 0.0716]         | 0.0000 [-0.0057, 0.0058] (122)    | no clear difference           |
| kickoff − 24 h                           | input difference     | any             | 390  | 0.0876 [0.0561, 0.1201]          | 0.0019 [-0.0154, 0.0185] (122)    | model lost to the market      |
| kickoff − 24 h                           | structural           | any             | 652  | 0.0779 [0.0583, 0.0984]          | 0.0017 [-0.0079, 0.0109] (268)    | model lost to the market      |
| kickoff − 24 h                           | unexplained          | any             | 9467 | 0.0473 [0.0419, 0.0526]          | 0.0042 [-0.0009, 0.0095] (1855)   | model lost to the market      |
| kickoff − 24 h                           | valuation difference | any             | 393  | 0.0370 [0.0030, 0.0799]          | -0.0105 [-0.0235, 0.0026] (129)   | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | information timing   | any             | 276  | 0.0504 [0.0091, 0.0948]          | -0.0041 [-0.0088, 0.0008] (276)   | market likely better informed |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | any             | 130  | 0.1418 [0.1021, 0.1770]          | -0.0026 [-0.0083, 0.0027] (130)   | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | structural           | any             | 271  | 0.0580 [0.0260, 0.0889]          | 0.0020 [-0.0014, 0.0057] (271)    | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | unexplained          | any             | 1885 | 0.0414 [0.0296, 0.0538]          | -0.0011 [-0.0026, 0.0003] (1885)  | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | valuation difference | any             | 126  | -0.0129 [-0.0561, 0.0306]        | -0.0004 [-0.0061, 0.0053] (126)   | no clear difference           |

Every cell with at least 30 games (18 smaller cells are marked too few to judge and omitted here; all are in run.json):

| Decision                                 | Category             | Dominant source | n    | Model − market log loss [95% CI] | CLV toward the model [95% CI] (n) | Judgement                     |
| ---------------------------------------- | -------------------- | --------------- | ---- | -------------------------------- | --------------------------------- | ----------------------------- |
| kickoff − 1 h                            | input difference     | QB availability | 189  | 0.1196 [0.0853, 0.1534]          | -0.0018 [-0.0102, 0.0073] (55)    | model lost to the market      |
| kickoff − 1 h                            | input difference     | team strength   | 188  | 0.1061 [0.0760, 0.1374]          | 0.0023 [-0.0039, 0.0085] (105)    | model lost to the market      |
| kickoff − 1 h                            | structural           | team strength   | 652  | 0.0809 [0.0629, 0.1009]          | 0.0015 [-0.0020, 0.0048] (279)    | model lost to the market      |
| kickoff − 1 h                            | unexplained          | residual        | 9329 | 0.0451 [0.0396, 0.0504]          | -0.0008 [-0.0023, 0.0008] (1836)  | model lost to the market      |
| kickoff − 1 h                            | valuation difference | other           | 191  | 0.0319 [-0.0256, 0.1175]         | -0.0027 [-0.0116, 0.0046] (62)    | no clear difference           |
| kickoff − 1 h                            | valuation difference | home field      | 94   | 0.0374 [0.0032, 0.0723]          | -0.0125 [-0.0125, -0.0125] (3)    | model lost to the market      |
| kickoff − 1 h                            | valuation difference | efficiency      | 76   | -0.0053 [-0.0667, 0.0590]        | 0.0044 [-0.0035, 0.0135] (51)     | no clear difference           |
| kickoff − 24 h                           | input difference     | team strength   | 198  | 0.1102 [0.0782, 0.1399]          | 0.0147 [-0.0052, 0.0336] (105)    | model lost to the market      |
| kickoff − 24 h                           | input difference     | residual        | 159  | 0.0395 [-0.0255, 0.1063]         | -0.0107 [-0.0107, -0.0107] (2)    | no clear difference           |
| kickoff − 24 h                           | structural           | team strength   | 652  | 0.0779 [0.0583, 0.0984]          | 0.0017 [-0.0079, 0.0109] (268)    | model lost to the market      |
| kickoff − 24 h                           | unexplained          | residual        | 9467 | 0.0473 [0.0419, 0.0526]          | 0.0042 [-0.0009, 0.0095] (1855)   | model lost to the market      |
| kickoff − 24 h                           | valuation difference | other           | 197  | 0.0330 [-0.0246, 0.1175]         | -0.0289 [-0.0461, -0.0118] (70)   | no clear difference           |
| kickoff − 24 h                           | valuation difference | home field      | 110  | 0.0559 [0.0242, 0.0861]          | 0.0519 [-0.0208, 0.1121] (4)      | model lost to the market      |
| kickoff − 24 h                           | valuation difference | efficiency      | 82   | 0.0193 [-0.0378, 0.0798]         | 0.0083 [-0.0108, 0.0267] (55)     | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | information timing   | residual        | 256  | 0.0547 [0.0112, 0.0993]          | -0.0048 [-0.0094, -0.0002] (256)  | market likely better informed |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | team strength   | 105  | 0.1072 [0.0655, 0.1466]          | 0.0025 [-0.0038, 0.0087] (105)    | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | structural           | team strength   | 271  | 0.0580 [0.0260, 0.0889]          | 0.0020 [-0.0014, 0.0057] (271)    | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | unexplained          | residual        | 1885 | 0.0414 [0.0296, 0.0538]          | -0.0011 [-0.0026, 0.0003] (1885)  | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | valuation difference | other           | 68   | -0.0263 [-0.0738, 0.0250]        | -0.0029 [-0.0104, 0.0043] (68)    | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | valuation difference | efficiency      | 51   | 0.0088 [-0.0657, 0.0924]         | 0.0030 [-0.0055, 0.0124] (51)     | no clear difference           |

## Example summaries

- `2025_01_DAL_PHI`, kickoff − 24 h: Market: 77.9% home win at kickoff − 24 h. Synthesis: 77.9% (version syn-d7f22b1bb39d); the evidence flag is off. Model v_fix_structural_platt is 27.2 points below the market (structural). Largest source: team strength (53% of the gap's parts). Track record for structural on team strength, kickoff − 24 h: model lost to the market (n 652, loss difference 0.078 [0.058, 0.098]). Model v_current is 25.4 points below the market (structural). Largest source: team strength (56% of the gap's parts). Track record for structural on team strength, kickoff − 24 h: model lost to the market (n 652, loss difference 0.078 [0.058, 0.098]). Model v_fix_structural is 25.4 points below the market (structural). Largest source: team strength (56% of the gap's parts). Track record for structural on team strength, kickoff − 24 h: model lost to the market (n 652, loss difference 0.078 [0.058, 0.098]). Defer to the market.

- `2025_01_KC_LAC`, kickoff − 24 h: Market: 40.0% home win at kickoff − 24 h. Synthesis: 40.0% (version syn-d7f22b1bb39d); the evidence flag is off. Model team-stats-logistic is 20.7 points above the market (unexplained). Track record for unexplained on residual, kickoff − 24 h: model lost to the market (n 9467, loss difference 0.047 [0.042, 0.053]). Model v_fix_structural_isotonic is 18.7 points above the market (unexplained). Track record for unexplained on residual, kickoff − 24 h: model lost to the market (n 9467, loss difference 0.047 [0.042, 0.053]). Model v_fix_structural_beta is 13.0 points above the market (unexplained). Track record for unexplained on residual, kickoff − 24 h: model lost to the market (n 9467, loss difference 0.047 [0.042, 0.053]). Defer to the market.

- `2025_01_TB_ATL`, kickoff − 24 h: Market: 48.2% home win at kickoff − 24 h. Synthesis: 48.2% (version syn-d7f22b1bb39d); the evidence flag is off. Model v_fix_structural_isotonic is 10.4 points above the market (structural). Largest source: team strength (46% of the gap's parts). Track record for structural on team strength, kickoff − 24 h: model lost to the market (n 652, loss difference 0.078 [0.058, 0.098]). Model margin-rating is 8.5 points below the market (structural). Largest source: team strength (49% of the gap's parts). Track record for structural on team strength, kickoff − 24 h: model lost to the market (n 652, loss difference 0.078 [0.058, 0.098]). Defer to the market.

## Hand check

See [hand-check.md](hand-check.md).

## Unfaithful summaries

- 2025_01_DAL_PHI kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Market: 78.5% home win at kickoff − 24 h forecast at kickoff − 1 h.
- 2025_01_DAL_PHI kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_DAL_PHI kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_DAL_PHI kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_KC_LAC kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Market: 39.3% home win at kickoff − 24 h forecast at kickoff − 1 h.
- 2025_01_KC_LAC kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for unexplained on residual, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 1885, loss difference 0.041 [0.030, 0.054]).
- 2025_01_KC_LAC kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for unexplained on residual, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 1885, loss difference 0.041 [0.030, 0.054]).
- 2025_01_KC_LAC kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for unexplained on residual, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 1885, loss difference 0.041 [0.030, 0.054]).
- 2025_01_TB_ATL kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Market: 50.0% home win at kickoff − 24 h forecast at kickoff − 1 h.
- 2025_01_TB_ATL kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_TB_ATL kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_TB_ATL kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for unexplained on residual, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 1885, loss difference 0.041 [0.030, 0.054]).
- 2025_01_CIN_CLE kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Market: 33.1% home win at kickoff − 24 h forecast at kickoff − 1 h.
- 2025_01_CIN_CLE kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_CIN_CLE kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_CIN_CLE kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for structural on team strength, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 271, loss difference 0.058 [0.026, 0.089]).
- 2025_01_MIA_IND kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Market: 51.3% home win at kickoff − 24 h forecast at kickoff − 1 h.
- 2025_01_MIA_IND kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for unexplained on residual, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 1885, loss difference 0.041 [0.030, 0.054]).
- 2025_01_MIA_IND kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Track record for unexplained on residual, kickoff − 24 h forecast at kickoff − 1 h: model lost to the market (n 1885, loss difference 0.041 [0.030, 0.054]).
- 2025_01_CAR_JAX kickoff − 24 h forecast at kickoff − 1 h: not a template sentence: Market: 65.7% home win at kickoff − 24 h forecast at kickoff − 1 h.
