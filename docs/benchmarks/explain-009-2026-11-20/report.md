# Task 009 — disagreement explanations, evaluation (explain-009-2026-11-20)

Explanation version `exp-0ee74758cc06`, synthesis versions `syn-d7f22b1bb39d` (kickoff − 24 h), `syn-d59e79ed6c19` (kickoff − 1 h). Seed 20261120, 2000 bootstrap resamples, cells under 30 games marked too few to judge. Snapshots: Odds API consensus (median, proportional no-vig): 285 of 285 games, 18581 snapshots.

## The answer

- **Attribution sums:** the worst |Σ factor differences + residual − gap| over every model and case is 8.9e-16 log-odds; the worst model reconstruction residual is 2.2e-15.
- **Faithfulness:** 0 of 855 summaries (2025 cases) have a sentence or value that does not trace to the structured output.
- **Track record:** 28212 out-of-sample labelled disagreements; 5475 (model, game) pairs were left out as in-sample (Task 003 versions whose weights were selected on those seasons).
- **Advice on 2025 cases:** defer to the market 854, wait for more information 1.

## Attribution checks

| Model                     | Gaps | Max sum error | Max reconstruction residual |
| ------------------------- | ---- | ------------- | --------------------------- |
| elo                       | 3133 | 5.6e-16       | 8.9e-16                     |
| qb                        | 3133 | 5.6e-16       | 1.3e-15                     |
| injury                    | 3133 | 5.0e-16       | 1.8e-15                     |
| rest                      | 3133 | 6.7e-16       | 1.3e-15                     |
| home                      | 3133 | 6.7e-16       | 1.8e-15                     |
| v_adjustments             | 3133 | 5.6e-16       | 1.8e-15                     |
| margin-rating             | 3133 | 8.9e-16       | 1.3e-15                     |
| efficiency                | 3133 | 4.4e-16       | 1.1e-15                     |
| team-stats-logistic       | 3133 | 5.6e-16       | 2.2e-15                     |
| v_current                 | 3133 | 6.7e-16       | 4.4e-16                     |
| v_fix_structural          | 3133 | 5.6e-16       | 6.7e-16                     |
| v_fix_structural_platt    | 3133 | 5.6e-16       | 6.7e-16                     |
| v_fix_structural_beta     | 3133 | 5.6e-16       | 6.7e-16                     |
| v_fix_structural_isotonic | 3133 | 8.9e-16       | 8.9e-16                     |

## Labels per case set

| Case set                                           | (model, game) pairs | material | structural | valuation difference | input difference | unexplained | information timing |
| -------------------------------------------------- | ------------------- | -------- | ---------- | -------------------- | ---------------- | ----------- | ------------------ |
| A: closing line, 2021–2024                         | 31892               | 21451    | 16615      | 1179                 | 6231             | 1920        | 0                  |
| B: decision-time consensus, 2025                   | 7980                | 4990     | 3830       | 280                  | 1453             | 388         | 0                  |
| C: kickoff − 24 h forecasts at kickoff − 1 h, 2025 | 3990                | 2513     | 2004       | 141                  | 596              | 194         | 301                |

## Track record (out-of-sample)

Every category over all dominant sources:

| Decision                                 | Category             | Dominant source | n    | Model − market log loss [95% CI] | CLV toward the model [95% CI] (n) | Judgement                     |
| ---------------------------------------- | -------------------- | --------------- | ---- | -------------------------------- | --------------------------------- | ----------------------------- |
| kickoff − 1 h                            | input difference     | any             | 3367 | 0.0787 [0.0683, 0.0898]          | 0.0026 [0.0001, 0.0051] (772)     | model lost to the market      |
| kickoff − 1 h                            | structural           | any             | 7917 | 0.0488 [0.0429, 0.0547]          | 0.0001 [-0.0014, 0.0016] (1673)   | model lost to the market      |
| kickoff − 1 h                            | unexplained          | any             | 1029 | 0.0398 [0.0282, 0.0511]          | -0.0047 [-0.0100, 0.0007] (204)   | model lost to the market      |
| kickoff − 1 h                            | valuation difference | any             | 623  | 0.0277 [0.0060, 0.0557]          | -0.0037 [-0.0087, 0.0018] (145)   | model lost to the market      |
| kickoff − 24 h                           | input difference     | any             | 2189 | 0.0815 [0.0690, 0.0938]          | -0.0071 [-0.0128, -0.0014] (501)  | model lost to the market      |
| kickoff − 24 h                           | structural           | any             | 8655 | 0.0528 [0.0470, 0.0587]          | 0.0064 [0.0014, 0.0118] (1842)    | model lost to the market      |
| kickoff − 24 h                           | unexplained          | any             | 861  | 0.0132 [0.0012, 0.0246]          | -0.0217 [-0.0369, -0.0057] (159)  | model lost to the market      |
| kickoff − 24 h                           | valuation difference | any             | 618  | 0.0363 [0.0129, 0.0634]          | -0.0066 [-0.0216, 0.0093] (131)   | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | information timing   | any             | 276  | 0.0504 [0.0091, 0.0948]          | -0.0041 [-0.0088, 0.0008] (276)   | market likely better informed |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | any             | 515  | 0.0878 [0.0641, 0.1122]          | -0.0031 [-0.0066, 0.0002] (515)   | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | structural           | any             | 1839 | 0.0431 [0.0299, 0.0559]          | -0.0004 [-0.0018, 0.0010] (1839)  | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | unexplained          | any             | 183  | 0.0141 [-0.0098, 0.0371]         | -0.0049 [-0.0095, 0.0004] (183)   | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | valuation difference | any             | 140  | 0.0061 [-0.0230, 0.0382]         | -0.0045 [-0.0096, 0.0001] (140)   | no clear difference           |

Every cell with at least 30 games (14 smaller cells are marked too few to judge and omitted here; all are in run.json):

| Decision                                 | Category             | Dominant source   | n    | Model − market log loss [95% CI] | CLV toward the model [95% CI] (n) | Judgement                     |
| ---------------------------------------- | -------------------- | ----------------- | ---- | -------------------------------- | --------------------------------- | ----------------------------- |
| kickoff − 1 h                            | input difference     | team rating       | 1890 | 0.0962 [0.0812, 0.1113]          | 0.0056 [0.0023, 0.0092] (395)     | model lost to the market      |
| kickoff − 1 h                            | input difference     | QB availability   | 706  | 0.0558 [0.0368, 0.0745]          | 0.0034 [-0.0006, 0.0074] (187)    | model lost to the market      |
| kickoff − 1 h                            | input difference     | residual          | 527  | 0.0634 [0.0451, 0.0829]          | -0.0044 [-0.0113, 0.0032] (120)   | model lost to the market      |
| kickoff − 1 h                            | input difference     | rest and travel   | 90   | 0.0064 [-0.0193, 0.0326]         | -0.0138 [-0.0235, -0.0056] (19)   | no clear difference           |
| kickoff − 1 h                            | input difference     | injuries (non-QB) | 89   | 0.0219 [-0.0050, 0.0481]         | 0.0014 [-0.0188, 0.0227] (35)     | no clear difference           |
| kickoff − 1 h                            | input difference     | other             | 55   | 0.1196 [-0.0457, 0.3846]         | -0.0067 [-0.0200, 0.0048] (16)    | no clear difference           |
| kickoff − 1 h                            | structural           | team rating       | 7917 | 0.0488 [0.0429, 0.0547]          | 0.0001 [-0.0014, 0.0016] (1673)   | model lost to the market      |
| kickoff − 1 h                            | unexplained          | residual          | 1025 | 0.0397 [0.0286, 0.0519]          | -0.0047 [-0.0100, 0.0007] (204)   | model lost to the market      |
| kickoff − 1 h                            | valuation difference | other             | 340  | 0.0311 [-0.0066, 0.0784]         | -0.0060 [-0.0129, -0.0000] (100)  | no clear difference           |
| kickoff − 1 h                            | valuation difference | home field        | 204  | 0.0256 [-0.0008, 0.0509]         | -0.0010 [-0.0055, 0.0041] (14)    | no clear difference           |
| kickoff − 1 h                            | valuation difference | rest and travel   | 40   | 0.0146 [-0.0312, 0.0566]         | -0.0093 [-0.0272, 0.0080] (9)     | no clear difference           |
| kickoff − 1 h                            | valuation difference | injuries (non-QB) | 39   | 0.0227 [-0.0401, 0.0812]         | 0.0072 [-0.0044, 0.0254] (22)     | no clear difference           |
| kickoff − 24 h                           | input difference     | team rating       | 1530 | 0.1081 [0.0920, 0.1238]          | -0.0080 [-0.0152, -0.0006] (338)  | model lost to the market      |
| kickoff − 24 h                           | input difference     | residual          | 326  | 0.0125 [-0.0088, 0.0329]         | -0.0044 [-0.0182, 0.0100] (54)    | no clear difference           |
| kickoff − 24 h                           | input difference     | QB availability   | 110  | 0.0866 [0.0550, 0.1178]          | -0.0109 [-0.0353, 0.0115] (34)    | model lost to the market      |
| kickoff − 24 h                           | input difference     | rest and travel   | 92   | -0.0249 [-0.0524, 0.0026]        | 0.0198 [-0.0079, 0.0478] (23)     | no clear difference           |
| kickoff − 24 h                           | input difference     | injuries (non-QB) | 86   | 0.0185 [-0.0115, 0.0488]         | -0.0159 [-0.0353, 0.0029] (37)    | no clear difference           |
| kickoff − 24 h                           | input difference     | other             | 36   | -0.0114 [-0.0730, 0.0515]        | -0.0094 [-0.0435, 0.0263] (15)    | no clear difference           |
| kickoff − 24 h                           | structural           | team rating       | 8655 | 0.0528 [0.0470, 0.0587]          | 0.0064 [0.0014, 0.0118] (1842)    | model lost to the market      |
| kickoff − 24 h                           | unexplained          | residual          | 861  | 0.0132 [0.0012, 0.0246]          | -0.0217 [-0.0369, -0.0057] (159)  | model lost to the market      |
| kickoff − 24 h                           | valuation difference | other             | 368  | 0.0325 [-0.0009, 0.0746]         | -0.0051 [-0.0241, 0.0141] (106)   | no clear difference           |
| kickoff − 24 h                           | valuation difference | home field        | 187  | 0.0432 [0.0160, 0.0701]          | 0.0134 [0.0001, 0.0294] (13)      | model lost to the market      |
| kickoff − 24 h                           | valuation difference | rest and travel   | 45   | 0.0181 [-0.0229, 0.0582]         | -0.0362 [-0.0640, -0.0147] (7)    | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | information timing   | team rating       | 223  | 0.0555 [0.0044, 0.1108]          | -0.0074 [-0.0116, -0.0030] (223)  | market likely better informed |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | team rating       | 351  | 0.1238 [0.0920, 0.1576]          | -0.0046 [-0.0080, -0.0010] (351)  | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | residual          | 59   | -0.0405 [-0.0788, -0.0076]       | -0.0085 [-0.0155, -0.0021] (59)   | model beat the market         |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | injuries (non-QB) | 40   | -0.0302 [-0.0753, 0.0157]        | 0.0140 [-0.0110, 0.0375] (40)     | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | input difference     | QB availability   | 31   | 0.1700 [0.1113, 0.2324]          | -0.0061 [-0.0166, 0.0055] (31)    | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | structural           | team rating       | 1839 | 0.0431 [0.0299, 0.0559]          | -0.0004 [-0.0018, 0.0010] (1839)  | model lost to the market      |
| kickoff − 24 h forecast at kickoff − 1 h | unexplained          | residual          | 183  | 0.0141 [-0.0098, 0.0371]         | -0.0049 [-0.0095, 0.0004] (183)   | no clear difference           |
| kickoff − 24 h forecast at kickoff − 1 h | valuation difference | other             | 107  | -0.0008 [-0.0366, 0.0372]        | -0.0034 [-0.0091, 0.0024] (107)   | no clear difference           |

## Example summaries

- `2025_01_DAL_PHI`, kickoff − 24 h: Market: 77.9% home win at kickoff − 24 h. Synthesis: 77.9% (version syn-d7f22b1bb39d); the evidence flag is off. Model v_fix_structural_platt is 27.2 points below the market (input difference). Largest source: team rating (83% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 1530, loss difference 0.108 [0.092, 0.124]). Model v_current is 25.4 points below the market (input difference). Largest source: team rating (89% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 1530, loss difference 0.108 [0.092, 0.124]). Model v_fix_structural is 25.4 points below the market (input difference). Largest source: team rating (89% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 1530, loss difference 0.108 [0.092, 0.124]). Defer to the market.

- `2025_01_KC_LAC`, kickoff − 24 h: Market: 40.0% home win at kickoff − 24 h. Synthesis: 40.0% (version syn-d7f22b1bb39d); the evidence flag is off. Model team-stats-logistic is 20.7 points above the market (structural). Largest source: team rating (58% of the gap's parts). Track record for structural on team rating, kickoff − 24 h: model lost to the market (n 8655, loss difference 0.053 [0.047, 0.059]). Model v_fix_structural_isotonic is 18.7 points above the market (input difference). Largest source: team rating (50% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 1530, loss difference 0.108 [0.092, 0.124]). Model v_fix_structural_beta is 13.0 points above the market (input difference). Largest source: team rating (72% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 1530, loss difference 0.108 [0.092, 0.124]). Defer to the market.

- `2025_01_TB_ATL`, kickoff − 24 h: Market: 48.2% home win at kickoff − 24 h. Synthesis: 48.2% (version syn-d7f22b1bb39d); the evidence flag is off. Model v_fix_structural_isotonic is 10.4 points above the market (input difference). Largest source: team rating (45% of the gap's parts). Track record for input difference on team rating, kickoff − 24 h: model lost to the market (n 1530, loss difference 0.108 [0.092, 0.124]). Model margin-rating is 8.5 points below the market (structural). Largest source: team rating (64% of the gap's parts). Track record for structural on team rating, kickoff − 24 h: model lost to the market (n 8655, loss difference 0.053 [0.047, 0.059]). Defer to the market.

## Hand check

See [hand-check.md](hand-check.md).
