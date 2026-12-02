# Task 009 — disagreement explanations, evaluation (explain-009-2026-11-20)

Explanation version `exp-991bfffc2de7`, synthesis versions `syn-d7f22b1bb39d` (kickoff − 24 h), `syn-d59e79ed6c19` (kickoff − 1 h). Seed 20261120, 2000 bootstrap resamples, cells under 30 games marked too few to judge. Snapshots: Odds API consensus (median, proportional no-vig): 285 of 285 games, 18581 snapshots.

## The answer

- **Attribution sums:** the worst |Σ factor differences + residual − gap| over every model and case is 1.8e-15 log-odds; the worst model reconstruction residual is 2.2e-15.
- **Faithfulness:** 0 of 855 summaries (2025 cases) have a sentence or value that does not trace to the structured output.
- **Track record:** 23843 out-of-sample labelled disagreements; 5475 (model, game) pairs were left out as in-sample (Task 003 versions whose weights were selected on those seasons).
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

| Case set                                           | (model, game) pairs | material | structural | unexplained | valuation difference | input difference | information timing |
| -------------------------------------------------- | ------------------- | -------- | ---------- | ----------- | -------------------- | ---------------- | ------------------ |
| A: closing line, 2021–2024                         | 31892               | 21451    | 12647      | 5876        | 1888                 | 1254             | 0                  |
| B: decision-time consensus, 2025                   | 7980                | 4990     | 3412       | 864         | 372                  | 346              | 0                  |
| C: kickoff − 24 h forecasts at kickoff − 1 h, 2025 | 3990                | 2513     | 1784       | 414         | 195                  | 134              | 301                |

## Track record (out-of-sample)

Every category over all dominant sources:

| Decision                                 | Category             | Dominant source | n    | Model − market log loss [95% CI] | CLV toward the model [95% CI] (n) | Judgement                     |
| ---------------------------------------- | -------------------- | --------------- | ---- | -------------------------------- | --------------------------------- | ----------------------------- |
| kickoff − 1 h                            | input difference     | any             | 518  | 0.0975 [0.0738, 0.1193]          | 0.0037 [-0.0007, 0.0087] (180)    | model lost to the market      |
| kickoff − 1 h                            | structural           | any             | 6035 | 0.0514 [0.0441, 0.0588]          | -0.0007 [-0.0023, 0.0009] (1495)  | model lost to the market      |
| kickoff − 1 h                            | unexplained          | any             | 3044 | 0.0414 [0.0337, 0.0486]          | 0.0005 [-0.0030, 0.0041] (437)    | model lost to the market      |
| kickoff − 1 h                            | valuation difference | any             | 947  | 0.0207 [0.0040, 0.0402]          | -0.0057 [-0.0101, -0.0013] (181)  | model lost to the market      |
| kickoff − 24 h                           | input difference     | any             | 379  | 0.0919 [0.0563, 0.1252]          | -0.0262 [-0.0397, -0.0122] (82)   | model lost to the market      |
| kickoff − 24 h                           | structural           | any             | 6686 | 0.0552 [0.0479, 0.0622]          | 0.0083 [0.0026, 0.0141] (1610)    | model lost to the market      |
| kickoff − 24 h                           | unexplained          | any             | 2673 | 0.0397 [0.0331, 0.0470]          | -0.0083 [-0.0157, 0.0001] (393)   | model lost to the market      |
| kickoff − 24 h                           | valuation difference | any             | 975  | 0.0197 [0.0031, 0.0382]          | -0.0129 [-0.0255, 0.0001] (189)   | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | information timing   | any             | 276  | 0.0504 [0.0091, 0.0948]          | -0.0041 [-0.0088, 0.0008] (276)   | market likely better informed |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | any             | 94   | 0.1946 [0.1542, 0.2348]          | -0.0017 [-0.0102, 0.0066] (94)    | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | structural           | any             | 1624 | 0.0485 [0.0348, 0.0634]          | -0.0003 [-0.0018, 0.0012] (1624)  | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | unexplained          | any             | 398  | 0.0079 [-0.0068, 0.0229]         | -0.0024 [-0.0058, 0.0011] (398)   | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | valuation difference | any             | 194  | 0.0035 [-0.0237, 0.0316]         | -0.0034 [-0.0077, 0.0005] (194)   | no clear difference           |

Every cell with at least 30 games (19 smaller cells are marked too few to judge and omitted here; all are in run.json):

| Decision                                 | Category             | Dominant source | n    | Model − market log loss [95% CI] | CLV toward the model [95% CI] (n) | Judgement                     |
| ---------------------------------------- | -------------------- | --------------- | ---- | -------------------------------- | --------------------------------- | ----------------------------- |
| kickoff − 1 h                            | input difference     | QB availability | 354  | 0.0884 [0.0600, 0.1160]          | 0.0053 [-0.0000, 0.0108] (121)    | model lost to the market      |
| kickoff − 1 h                            | input difference     | team rating     | 128  | 0.1490 [0.0996, 0.1936]          | -0.0049 [-0.0106, 0.0009] (45)    | model lost to the market      |
| kickoff − 1 h                            | structural           | team rating     | 6035 | 0.0514 [0.0441, 0.0588]          | -0.0007 [-0.0023, 0.0009] (1495)  | model lost to the market      |
| kickoff − 1 h                            | unexplained          | residual        | 3044 | 0.0414 [0.0337, 0.0486]          | 0.0005 [-0.0030, 0.0041] (437)    | model lost to the market      |
| kickoff − 1 h                            | valuation difference | other           | 511  | 0.0270 [-0.0005, 0.0613]         | -0.0070 [-0.0124, -0.0019] (155)  | no clear difference           |
| kickoff − 1 h                            | valuation difference | home field      | 423  | 0.0143 [-0.0018, 0.0321]         | 0.0048 [-0.0016, 0.0115] (19)     | no clear difference           |
| kickoff − 24 h                           | input difference     | team rating     | 241  | 0.1313 [0.0852, 0.1792]          | -0.0294 [-0.0453, -0.0145] (49)   | model lost to the market      |
| kickoff − 24 h                           | input difference     | residual        | 55   | -0.0482 [-0.1045, 0.0088]        | -0.0107 [-0.0107, -0.0107] (1)    | no clear difference           |
| kickoff − 24 h                           | input difference     | QB availability | 37   | 0.1887 [0.1396, 0.2343]          | -0.0280 [-0.0713, 0.0174] (15)    | model lost to the market      |
| kickoff − 24 h                           | structural           | team rating     | 6686 | 0.0552 [0.0479, 0.0622]          | 0.0083 [0.0026, 0.0141] (1610)    | model lost to the market      |
| kickoff − 24 h                           | unexplained          | residual        | 2673 | 0.0397 [0.0331, 0.0470]          | -0.0083 [-0.0157, 0.0001] (393)   | model lost to the market      |
| kickoff − 24 h                           | valuation difference | other           | 521  | 0.0207 [-0.0058, 0.0528]         | -0.0173 [-0.0321, -0.0032] (166)  | no clear difference           |
| kickoff − 24 h                           | valuation difference | home field      | 446  | 0.0173 [-0.0000, 0.0341]         | 0.0222 [0.0040, 0.0412] (22)      | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | information timing   | team rating     | 205  | 0.0543 [0.0015, 0.1100]          | -0.0069 [-0.0113, -0.0025] (205)  | market likely better informed |
| kickoff − 24 h forecast at kickoff − 1 h | information timing   | residual        | 42   | 0.0132 [-0.0391, 0.0636]         | 0.0045 [-0.0120, 0.0225] (42)     | market likely better informed |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | team rating     | 60   | 0.2367 [0.1848, 0.2855]          | -0.0066 [-0.0110, -0.0021] (60)   | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | structural           | team rating     | 1624 | 0.0485 [0.0348, 0.0634]          | -0.0003 [-0.0018, 0.0012] (1624)  | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | unexplained          | residual        | 398  | 0.0079 [-0.0068, 0.0229]         | -0.0024 [-0.0058, 0.0011] (398)   | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | valuation difference | other           | 168  | 0.0003 [-0.0309, 0.0304]         | -0.0051 [-0.0100, -0.0008] (168)  | no clear difference           |

## Example summaries

- `2025_01_DAL_PHI`, kickoff − 24 h: Market: 77.9% home win at kickoff − 24 h. Synthesis: 77.9% (version syn-d7f22b1bb39d); the evidence flag is off. Model v_fix_structural_platt is 27.2 points below the market (input difference). Largest source: team rating (80% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 241, loss difference 0.131 [0.085, 0.179]). Model v_current is 25.4 points below the market (input difference). Largest source: team rating (84% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 241, loss difference 0.131 [0.085, 0.179]). Model v_fix_structural is 25.4 points below the market (input difference). Largest source: team rating (84% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 241, loss difference 0.131 [0.085, 0.179]). Defer to the market.

- `2025_01_KC_LAC`, kickoff − 24 h: Market: 40.0% home win at kickoff − 24 h. Synthesis: 40.0% (version syn-d7f22b1bb39d); the evidence flag is off. Model team-stats-logistic is 20.7 points above the market (structural). Largest source: team rating (59% of the gap's parts). Track record for structural on team rating, kickoff − 24 h: model lost to the market (n 6686, loss difference 0.055 [0.048, 0.062]). Model v_fix_structural_isotonic is 18.7 points above the market (input difference). Largest source: team rating (50% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 241, loss difference 0.131 [0.085, 0.179]). Model v_fix_structural_beta is 13.0 points above the market (input difference). Largest source: team rating (53% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 241, loss difference 0.131 [0.085, 0.179]). Defer to the market.

- `2025_01_TB_ATL`, kickoff − 24 h: Market: 48.2% home win at kickoff − 24 h. Synthesis: 48.2% (version syn-d7f22b1bb39d); the evidence flag is off. Model v_fix_structural_isotonic is 10.4 points above the market (input difference). Largest source: team rating (57% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 241, loss difference 0.131 [0.085, 0.179]). Model margin-rating is 8.5 points below the market (structural). Largest source: team rating (49% of the gap's parts). Track record for structural on team rating, kickoff − 24 h: model lost to the market (n 6686, loss difference 0.055 [0.048, 0.062]). Defer to the market.

## Hand check

See [hand-check.md](hand-check.md).
