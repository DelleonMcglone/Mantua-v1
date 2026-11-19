# Task 007 rehearsal — vault pipeline on 2014–2015 (not the vault) (run rehearsal-007-2026-11-19)

rehearsal: fitted 2011–2013, forecasting 2014–2015 (closing lines present). Same code, rules and family as the vault run. These seasons were input-only before Task 007 and are not part of the vault; the numbers here are a pipeline check, not evidence.

## Verdicts (regular season; one Benjamini–Hochberg family of 84 tests)

| Candidate                 | Decision       | Games tested | Model coefficient beyond market [95%] | p / q         | Combination gain, log loss [95%] | p / q         | Combination gain, Brier [95%] | Model − market, log loss [95%] | p / q (two-sided) | Verdict                       |
| ------------------------- | -------------- | ------------ | ------------------------------------- | ------------- | -------------------------------- | ------------- | ----------------------------- | ------------------------------ | ----------------- | ----------------------------- |
| margin-rating             | kickoff − 24 h | 511          | 0.174 [-0.264, 0.613]                 | 0.218 / 0.591 | 0.0026 [-0.0017, 0.0067]         | 0.878 / 0.995 | 0.0012 [-0.0006, 0.0029]      | 0.0124 [-0.0032, 0.0295]       | 0.156 / 0.469     | **no measurable information** |
| efficiency                | kickoff − 24 h | 511          | 0.137 [-0.278, 0.551]                 | 0.259 / 0.591 | 0.0052 [-0.0012, 0.0121]         | 0.927 / 0.995 | 0.0023 [-0.0005, 0.0054]      | 0.0187 [-0.0014, 0.0388]       | 0.074 / 0.241     | **no measurable information** |
| team-stats-logistic       | kickoff − 24 h | 511          | -0.021 [-0.369, 0.328]                | 0.546 / 0.933 | 0.0009 [-0.0036, 0.0056]         | 0.646 / 0.995 | 0.0003 [-0.0017, 0.0024]      | 0.0355 [0.0124, 0.0586]        | 0.003 / 0.121     | **no measurable information** |
| elo                       | kickoff − 24 h | 511          | 0.466 [0.015, 0.916]                  | 0.021 / 0.150 | 0.0042 [0.0005, 0.0075]          | 0.987 / 0.995 | 0.0020 [0.0003, 0.0034]       | 0.0024 [-0.0156, 0.0203]       | 0.787 / 0.995     | **no measurable information** |
| qb                        | kickoff − 24 h | 511          | 0.374 [-0.075, 0.823]                 | 0.051 / 0.194 | 0.0032 [-0.0005, 0.0067]         | 0.965 / 0.995 | 0.0015 [-0.0000, 0.0029]      | 0.0056 [-0.0115, 0.0229]       | 0.529 / 0.933     | **no measurable information** |
| injury                    | kickoff − 24 h | 511          | 0.544 [0.090, 0.998]                  | 0.009 / 0.135 | 0.0042 [0.0012, 0.0072]          | 0.995 / 0.995 | 0.0020 [0.0007, 0.0032]       | -0.0004 [-0.0161, 0.0156]      | 0.964 / 0.995     | **no measurable information** |
| rest                      | kickoff − 24 h | 511          | 0.471 [0.020, 0.923]                  | 0.020 / 0.150 | 0.0035 [0.0003, 0.0064]          | 0.985 / 0.995 | 0.0017 [0.0003, 0.0029]       | 0.0022 [-0.0159, 0.0201]       | 0.803 / 0.995     | **no measurable information** |
| home                      | kickoff − 24 h | 511          | 0.376 [-0.040, 0.793]                 | 0.038 / 0.178 | 0.0033 [-0.0003, 0.0069]         | 0.966 / 0.995 | 0.0015 [-0.0001, 0.0030]      | 0.0056 [-0.0118, 0.0244]       | 0.555 / 0.933     | **no measurable information** |
| v_adjustments             | kickoff − 24 h | 511          | 0.369 [-0.075, 0.813]                 | 0.052 / 0.194 | 0.0042 [-0.0007, 0.0086]         | 0.963 / 0.995 | 0.0019 [-0.0003, 0.0038]      | 0.0060 [-0.0106, 0.0239]       | 0.501 / 0.933     | **no measurable information** |
| v_current                 | kickoff − 24 h | 511          | 0.184 [-0.372, 0.740]                 | 0.258 / 0.591 | 0.0003 [-0.0005, 0.0012]         | 0.784 / 0.995 | 0.0002 [-0.0002, 0.0005]      | 0.0286 [0.0068, 0.0507]        | 0.015 / 0.150     | **no measurable information** |
| v_fix_structural          | kickoff − 24 h | 511          | 0.129 [-0.272, 0.530]                 | 0.264 / 0.591 | 0.0017 [-0.0013, 0.0049]         | 0.852 / 0.995 | 0.0008 [-0.0004, 0.0022]      | 0.0231 [0.0005, 0.0457]        | 0.043 / 0.179     | **no measurable information** |
| v_fix_structural_platt    | kickoff − 24 h | 511          | 0.131 [-0.276, 0.538]                 | 0.264 / 0.591 | 0.0011 [-0.0025, 0.0049]         | 0.717 / 0.995 | 0.0005 [-0.0010, 0.0021]      | 0.0221 [0.0018, 0.0433]        | 0.037 / 0.178     | **no measurable information** |
| v_fix_structural_beta     | kickoff − 24 h | 511          | 0.115 [-0.276, 0.507]                 | 0.282 / 0.591 | 0.0021 [-0.0028, 0.0074]         | 0.781 / 0.995 | 0.0010 [-0.0012, 0.0033]      | 0.0234 [0.0028, 0.0440]        | 0.029 / 0.176     | **no measurable information** |
| v_fix_structural_isotonic | kickoff − 24 h | 511          | -0.027 [-0.120, 0.066]                | 0.715 / 0.995 | -0.0006 [-0.0049, 0.0026]        | 0.378 / 0.739 | -0.0001 [-0.0017, 0.0011]     | 0.1357 [0.0513, 0.2495]        | 0.007 / 0.135     | **no measurable information** |
| margin-rating             | kickoff − 1 h  | 511          | 0.162 [-0.277, 0.602]                 | 0.234 / 0.591 | 0.0021 [-0.0019, 0.0057]         | 0.851 / 0.995 | 0.0010 [-0.0006, 0.0026]      | 0.0129 [-0.0027, 0.0296]       | 0.141 / 0.440     | **no measurable information** |
| efficiency                | kickoff − 1 h  | 511          | 0.130 [-0.284, 0.543]                 | 0.269 / 0.591 | 0.0051 [-0.0014, 0.0120]         | 0.923 / 0.995 | 0.0022 [-0.0005, 0.0054]      | 0.0190 [-0.0014, 0.0392]       | 0.070 / 0.234     | **no measurable information** |
| team-stats-logistic       | kickoff − 1 h  | 511          | -0.021 [-0.369, 0.328]                | 0.546 / 0.933 | 0.0009 [-0.0036, 0.0056]         | 0.646 / 0.995 | 0.0003 [-0.0017, 0.0024]      | 0.0355 [0.0124, 0.0586]        | 0.003 / 0.121     | **no measurable information** |
| elo                       | kickoff − 1 h  | 511          | 0.466 [0.015, 0.916]                  | 0.021 / 0.150 | 0.0042 [0.0005, 0.0075]          | 0.987 / 0.995 | 0.0020 [0.0003, 0.0034]       | 0.0024 [-0.0156, 0.0203]       | 0.787 / 0.995     | **no measurable information** |
| qb                        | kickoff − 1 h  | 511          | 0.363 [-0.078, 0.803]                 | 0.053 / 0.194 | 0.0023 [-0.0006, 0.0048]         | 0.952 / 0.995 | 0.0011 [-0.0001, 0.0022]      | 0.0060 [-0.0111, 0.0236]       | 0.504 / 0.933     | **no measurable information** |
| injury                    | kickoff − 1 h  | 511          | 0.517 [0.084, 0.950]                  | 0.010 / 0.135 | 0.0036 [0.0008, 0.0061]          | 0.994 / 0.995 | 0.0017 [0.0006, 0.0028]       | 0.0006 [-0.0169, 0.0187]       | 0.943 / 0.995     | **no measurable information** |
| rest                      | kickoff − 1 h  | 511          | 0.471 [0.020, 0.923]                  | 0.020 / 0.150 | 0.0035 [0.0003, 0.0064]          | 0.985 / 0.995 | 0.0017 [0.0003, 0.0029]       | 0.0022 [-0.0159, 0.0201]       | 0.803 / 0.995     | **no measurable information** |
| home                      | kickoff − 1 h  | 511          | 0.376 [-0.040, 0.793]                 | 0.038 / 0.178 | 0.0033 [-0.0003, 0.0069]         | 0.966 / 0.995 | 0.0015 [-0.0001, 0.0030]      | 0.0056 [-0.0118, 0.0244]       | 0.555 / 0.933     | **no measurable information** |
| v_adjustments             | kickoff − 1 h  | 511          | 0.306 [-0.097, 0.710]                 | 0.068 / 0.234 | 0.0035 [-0.0009, 0.0078]         | 0.949 / 0.995 | 0.0016 [-0.0002, 0.0034]      | 0.0092 [-0.0099, 0.0274]       | 0.342 / 0.701     | **no measurable information** |
| v_current                 | kickoff − 1 h  | 511          | 0.184 [-0.372, 0.740]                 | 0.258 / 0.591 | 0.0003 [-0.0005, 0.0012]         | 0.784 / 0.995 | 0.0002 [-0.0002, 0.0005]      | 0.0286 [0.0068, 0.0507]        | 0.015 / 0.150     | **no measurable information** |
| v_fix_structural          | kickoff − 1 h  | 511          | 0.129 [-0.272, 0.530]                 | 0.264 / 0.591 | 0.0017 [-0.0013, 0.0049]         | 0.852 / 0.995 | 0.0008 [-0.0004, 0.0022]      | 0.0231 [0.0005, 0.0457]        | 0.043 / 0.179     | **no measurable information** |
| v_fix_structural_platt    | kickoff − 1 h  | 511          | 0.131 [-0.276, 0.538]                 | 0.264 / 0.591 | 0.0011 [-0.0025, 0.0049]         | 0.717 / 0.995 | 0.0005 [-0.0010, 0.0021]      | 0.0221 [0.0018, 0.0433]        | 0.037 / 0.178     | **no measurable information** |
| v_fix_structural_beta     | kickoff − 1 h  | 511          | 0.115 [-0.276, 0.507]                 | 0.282 / 0.591 | 0.0021 [-0.0028, 0.0074]         | 0.781 / 0.995 | 0.0010 [-0.0012, 0.0033]      | 0.0234 [0.0028, 0.0440]        | 0.029 / 0.176     | **no measurable information** |
| v_fix_structural_isotonic | kickoff − 1 h  | 511          | -0.027 [-0.120, 0.066]                | 0.715 / 0.995 | -0.0006 [-0.0049, 0.0026]        | 0.378 / 0.739 | -0.0001 [-0.0017, 0.0011]     | 0.1357 [0.0513, 0.2495]        | 0.007 / 0.135     | **no measurable information** |

## Coverage and calibration

| Candidate                 | Decision       | Scored games | Forecast | With market | Brier  | Log loss | ECE    | Slope [95%]       | Calibration verdict |
| ------------------------- | -------------- | ------------ | -------- | ----------- | ------ | -------- | ------ | ----------------- | ------------------- |
| margin-rating             | kickoff − 24 h | 533          | 533      | 533         | 0.2245 | 0.6397   | 0.0489 | 0.82 [0.60, 1.06] | well calibrated     |
| efficiency                | kickoff − 24 h | 533          | 533      | 533         | 0.2264 | 0.6459   | 0.0520 | 0.88 [0.61, 1.21] | well calibrated     |
| team-stats-logistic       | kickoff − 24 h | 533          | 533      | 533         | 0.2348 | 0.6628   | 0.0606 | 0.68 [0.44, 0.95] | overconfident       |
| elo                       | kickoff − 24 h | 533          | 533      | 533         | 0.2194 | 0.6296   | 0.0361 | 0.93 [0.69, 1.19] | well calibrated     |
| qb                        | kickoff − 24 h | 533          | 533      | 533         | 0.2207 | 0.6328   | 0.0461 | 0.89 [0.65, 1.15] | well calibrated     |
| injury                    | kickoff − 24 h | 533          | 533      | 533         | 0.2184 | 0.6269   | 0.0358 | 0.95 [0.70, 1.21] | well calibrated     |
| rest                      | kickoff − 24 h | 533          | 533      | 533         | 0.2193 | 0.6294   | 0.0385 | 0.93 [0.69, 1.19] | well calibrated     |
| home                      | kickoff − 24 h | 533          | 533      | 533         | 0.2207 | 0.6329   | 0.0379 | 0.87 [0.64, 1.12] | well calibrated     |
| v_adjustments             | kickoff − 24 h | 533          | 533      | 533         | 0.2208 | 0.6333   | 0.0532 | 0.88 [0.64, 1.13] | well calibrated     |
| v_current                 | kickoff − 24 h | 533          | 533      | 533         | 0.2318 | 0.6559   | 0.0349 | 1.17 [0.76, 1.59] | well calibrated     |
| v_fix_structural          | kickoff − 24 h | 533          | 533      | 533         | 0.2289 | 0.6503   | 0.0428 | 0.82 [0.54, 1.10] | well calibrated     |
| v_fix_structural_platt    | kickoff − 24 h | 533          | 533      | 533         | 0.2283 | 0.6493   | 0.0464 | 0.83 [0.55, 1.11] | well calibrated     |
| v_fix_structural_beta     | kickoff − 24 h | 533          | 533      | 533         | 0.2288 | 0.6507   | 0.0431 | 0.80 [0.54, 1.08] | well calibrated     |
| v_fix_structural_isotonic | kickoff − 24 h | 533          | 533      | 533         | 0.2354 | 0.7629   | 0.0626 | 0.16 [0.05, 0.49] | overconfident       |
| margin-rating             | kickoff − 1 h  | 533          | 533      | 533         | 0.2247 | 0.6401   | 0.0501 | 0.82 [0.59, 1.06] | well calibrated     |
| efficiency                | kickoff − 1 h  | 533          | 533      | 533         | 0.2266 | 0.6463   | 0.0505 | 0.87 [0.60, 1.21] | well calibrated     |
| team-stats-logistic       | kickoff − 1 h  | 533          | 533      | 533         | 0.2348 | 0.6628   | 0.0606 | 0.68 [0.44, 0.95] | overconfident       |
| elo                       | kickoff − 1 h  | 533          | 533      | 533         | 0.2194 | 0.6296   | 0.0361 | 0.93 [0.69, 1.19] | well calibrated     |
| qb                        | kickoff − 1 h  | 533          | 533      | 533         | 0.2208 | 0.6333   | 0.0479 | 0.87 [0.62, 1.11] | well calibrated     |
| injury                    | kickoff − 1 h  | 533          | 533      | 533         | 0.2187 | 0.6279   | 0.0374 | 0.94 [0.69, 1.18] | well calibrated     |
| rest                      | kickoff − 1 h  | 533          | 533      | 533         | 0.2193 | 0.6294   | 0.0385 | 0.93 [0.69, 1.19] | well calibrated     |
| home                      | kickoff − 1 h  | 533          | 533      | 533         | 0.2207 | 0.6329   | 0.0379 | 0.87 [0.64, 1.12] | well calibrated     |
| v_adjustments             | kickoff − 1 h  | 533          | 533      | 533         | 0.2222 | 0.6365   | 0.0572 | 0.81 [0.59, 1.04] | well calibrated     |
| v_current                 | kickoff − 1 h  | 533          | 533      | 533         | 0.2318 | 0.6559   | 0.0349 | 1.17 [0.76, 1.59] | well calibrated     |
| v_fix_structural          | kickoff − 1 h  | 533          | 533      | 533         | 0.2289 | 0.6503   | 0.0428 | 0.82 [0.54, 1.10] | well calibrated     |
| v_fix_structural_platt    | kickoff − 1 h  | 533          | 533      | 533         | 0.2283 | 0.6493   | 0.0464 | 0.83 [0.55, 1.11] | well calibrated     |
| v_fix_structural_beta     | kickoff − 1 h  | 533          | 533      | 533         | 0.2288 | 0.6507   | 0.0431 | 0.80 [0.54, 1.08] | well calibrated     |
| v_fix_structural_isotonic | kickoff − 1 h  | 533          | 533      | 533         | 0.2354 | 0.7629   | 0.0626 | 0.16 [0.05, 0.49] | overconfident       |

## Playoffs (described only)

| Candidate                 | Decision       | Playoff games with market | Model − market, log loss [95%] | Model − market, Brier [95%] |
| ------------------------- | -------------- | ------------------------- | ------------------------------ | --------------------------- |
| margin-rating             | kickoff − 24 h | 22                        | 0.0724 [-0.0177, 0.1617]       | 0.0347 [-0.0073, 0.0761]    |
| efficiency                | kickoff − 24 h | 22                        | 0.1233 [-0.0160, 0.2793]       | 0.0449 [-0.0059, 0.0935]    |
| team-stats-logistic       | kickoff − 24 h | 22                        | 0.0977 [-0.0164, 0.2258]       | 0.0351 [-0.0063, 0.0815]    |
| elo                       | kickoff − 24 h | 22                        | 0.0651 [-0.0279, 0.1440]       | 0.0315 [-0.0094, 0.0677]    |
| qb                        | kickoff − 24 h | 22                        | 0.0509 [-0.0382, 0.1387]       | 0.0247 [-0.0174, 0.0646]    |
| injury                    | kickoff − 24 h | 22                        | 0.0551 [-0.0364, 0.1365]       | 0.0269 [-0.0143, 0.0642]    |
| rest                      | kickoff − 24 h | 22                        | 0.0627 [-0.0273, 0.1398]       | 0.0304 [-0.0097, 0.0658]    |
| home                      | kickoff − 24 h | 22                        | 0.1006 [-0.0379, 0.2396]       | 0.0382 [-0.0128, 0.0851]    |
| v_adjustments             | kickoff − 24 h | 22                        | 0.0491 [-0.0360, 0.1288]       | 0.0239 [-0.0131, 0.0602]    |
| v_current                 | kickoff − 24 h | 22                        | 0.1121 [-0.0084, 0.2126]       | 0.0529 [0.0021, 0.0984]     |
| v_fix_structural          | kickoff − 24 h | 22                        | 0.0855 [-0.0278, 0.1785]       | 0.0404 [-0.0074, 0.0832]    |
| v_fix_structural_platt    | kickoff − 24 h | 22                        | 0.0544 [-0.0336, 0.1369]       | 0.0267 [-0.0109, 0.0650]    |
| v_fix_structural_beta     | kickoff − 24 h | 22                        | 0.0554 [-0.0298, 0.1371]       | 0.0270 [-0.0118, 0.0648]    |
| v_fix_structural_isotonic | kickoff − 24 h | 22                        | 0.0473 [-0.0400, 0.1334]       | 0.0229 [-0.0155, 0.0629]    |
| margin-rating             | kickoff − 1 h  | 22                        | 0.0711 [-0.0188, 0.1595]       | 0.0340 [-0.0079, 0.0753]    |
| efficiency                | kickoff − 1 h  | 22                        | 0.1235 [-0.0161, 0.2795]       | 0.0449 [-0.0058, 0.0936]    |
| team-stats-logistic       | kickoff − 1 h  | 22                        | 0.0977 [-0.0164, 0.2258]       | 0.0351 [-0.0063, 0.0815]    |
| elo                       | kickoff − 1 h  | 22                        | 0.0651 [-0.0279, 0.1440]       | 0.0315 [-0.0094, 0.0677]    |
| qb                        | kickoff − 1 h  | 22                        | 0.0368 [-0.0516, 0.1222]       | 0.0182 [-0.0218, 0.0572]    |
| injury                    | kickoff − 1 h  | 22                        | 0.0459 [-0.0490, 0.1360]       | 0.0227 [-0.0207, 0.0654]    |
| rest                      | kickoff − 1 h  | 22                        | 0.0627 [-0.0273, 0.1398]       | 0.0304 [-0.0097, 0.0658]    |
| home                      | kickoff − 1 h  | 22                        | 0.1006 [-0.0379, 0.2396]       | 0.0382 [-0.0128, 0.0851]    |
| v_adjustments             | kickoff − 1 h  | 22                        | 0.0552 [-0.0606, 0.1505]       | 0.0235 [-0.0240, 0.0638]    |
| v_current                 | kickoff − 1 h  | 22                        | 0.1121 [-0.0084, 0.2126]       | 0.0529 [0.0021, 0.0984]     |
| v_fix_structural          | kickoff − 1 h  | 22                        | 0.0855 [-0.0278, 0.1785]       | 0.0404 [-0.0074, 0.0832]    |
| v_fix_structural_platt    | kickoff − 1 h  | 22                        | 0.0544 [-0.0336, 0.1369]       | 0.0267 [-0.0109, 0.0650]    |
| v_fix_structural_beta     | kickoff − 1 h  | 22                        | 0.0554 [-0.0298, 0.1371]       | 0.0270 [-0.0118, 0.0648]    |
| v_fix_structural_isotonic | kickoff − 1 h  | 22                        | 0.0473 [-0.0400, 0.1334]       | 0.0229 [-0.0155, 0.0629]    |

## Where each candidate adds information, and where the market is more reliable

| Candidate                 | Decision       | Segment                 | Value           | Games | Combination gain (q) | Model − market (q) | Reading |
| ------------------------- | -------------- | ----------------------- | --------------- | ----- | -------------------- | ------------------ | ------- |
| margin-rating             | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0035 (1.000)       | 0.0137 (0.959)     | —       |
| margin-rating             | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0037 (1.000)       | 0.0093 (1.000)     | —       |
| margin-rating             | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0008 (1.000)       | 0.0108 (1.000)     | —       |
| margin-rating             | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0009 (1.000)       | 0.0260 (0.867)     | —       |
| margin-rating             | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0031 (1.000)       | 0.0081 (0.928)     | —       |
| margin-rating             | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0041 (0.901)      | 0.0237 (0.901)     | —       |
| margin-rating             | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0048 (1.000)       | 0.0089 (0.940)     | —       |
| margin-rating             | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0028 (1.000)       | 0.0115 (0.901)     | —       |
| margin-rating             | kickoff − 24 h | short rest              | short rest      | 32    | 0.0002 (1.000)       | 0.0270 (1.000)     | —       |
| margin-rating             | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0025 (1.000)       | 0.0223 (0.901)     | —       |
| margin-rating             | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0020 (1.000)       | 0.0142 (0.901)     | —       |
| margin-rating             | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0035 (1.000)       | 0.0003 (1.000)     | —       |
| efficiency                | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0052 (1.000)       | 0.0184 (0.901)     | —       |
| efficiency                | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0057 (1.000)       | 0.0234 (0.901)     | —       |
| efficiency                | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0062 (1.000)       | 0.0039 (1.000)     | —       |
| efficiency                | kickoff − 24 h | favourite band (market) | 80+             | 41    | -0.0011 (1.000)      | 0.0477 (0.867)     | —       |
| efficiency                | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0066 (1.000)       | 0.0127 (0.901)     | —       |
| efficiency                | kickoff − 24 h | injury load             | injury-heavy    | 123   | 0.0003 (1.000)       | 0.0209 (0.975)     | —       |
| efficiency                | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0067 (1.000)       | 0.0179 (0.877)     | —       |
| efficiency                | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0064 (1.000)       | 0.0155 (0.901)     | —       |
| efficiency                | kickoff − 24 h | short rest              | short rest      | 32    | -0.0130 (0.901)      | 0.0654 (0.877)     | —       |
| efficiency                | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0095 (1.000)       | 0.0153 (0.940)     | —       |
| efficiency                | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0045 (1.000)       | 0.0123 (0.973)     | —       |
| efficiency                | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0012 (1.000)       | 0.0282 (0.901)     | —       |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 50–60           | 164   | -0.0001 (1.000)      | 0.0432 (0.867)     | —       |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0015 (1.000)       | 0.0370 (0.877)     | —       |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0014 (1.000)       | 0.0194 (0.928)     | —       |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0006 (1.000)       | 0.0507 (0.867)     | —       |
| team-stats-logistic       | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0017 (1.000)       | 0.0279 (0.867)     | —       |
| team-stats-logistic       | kickoff − 24 h | injury load             | injury-heavy    | 123   | 0.0006 (1.000)       | 0.0171 (1.000)     | —       |
| team-stats-logistic       | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0010 (1.000)       | 0.0413 (0.700)     | —       |
| team-stats-logistic       | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0017 (1.000)       | 0.0317 (0.745)     | —       |
| team-stats-logistic       | kickoff − 24 h | short rest              | short rest      | 32    | -0.0118 (0.867)      | 0.0927 (0.867)     | —       |
| team-stats-logistic       | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0017 (1.000)       | 0.0463 (0.867)     | —       |
| team-stats-logistic       | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0003 (1.000)       | 0.0345 (0.867)     | —       |
| team-stats-logistic       | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0005 (1.000)       | 0.0249 (0.901)     | —       |
| elo                       | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0063 (1.000)       | -0.0059 (1.000)    | —       |
| elo                       | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0063 (1.000)       | -0.0090 (1.000)    | —       |
| elo                       | kickoff − 24 h | favourite band (market) | 70–80           | 133   | -0.0004 (1.000)      | 0.0217 (0.901)     | —       |
| elo                       | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0020 (1.000)       | 0.0209 (0.901)     | —       |
| elo                       | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0043 (1.000)       | -0.0003 (1.000)    | —       |
| elo                       | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0045 (0.901)      | 0.0274 (0.901)     | —       |
| elo                       | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0070 (1.000)       | -0.0056 (1.000)    | —       |
| elo                       | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0047 (1.000)       | -0.0001 (1.000)    | —       |
| elo                       | kickoff − 24 h | short rest              | short rest      | 32    | -0.0023 (0.964)      | 0.0398 (0.928)     | —       |
| elo                       | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0069 (1.000)       | -0.0090 (1.000)    | —       |
| elo                       | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0012 (1.000)       | 0.0201 (0.901)     | —       |
| elo                       | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0042 (1.000)       | -0.0022 (1.000)    | —       |
| qb                        | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0056 (1.000)       | -0.0068 (1.000)    | —       |
| qb                        | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0039 (1.000)       | 0.0024 (1.000)     | —       |
| qb                        | kickoff − 24 h | favourite band (market) | 70–80           | 133   | -0.0001 (1.000)      | 0.0216 (0.901)     | —       |
| qb                        | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0024 (1.000)       | 0.0166 (0.928)     | —       |
| qb                        | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0039 (1.000)       | -0.0008 (1.000)    | —       |
| qb                        | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0045 (0.890)      | 0.0277 (0.889)     | —       |
| qb                        | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0057 (1.000)       | -0.0014 (1.000)    | —       |
| qb                        | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0038 (1.000)       | 0.0027 (1.000)     | —       |
| qb                        | kickoff − 24 h | short rest              | short rest      | 32    | -0.0056 (0.901)      | 0.0484 (0.901)     | —       |
| qb                        | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0051 (1.000)       | -0.0045 (1.000)    | —       |
| qb                        | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0014 (1.000)       | 0.0189 (0.901)     | —       |
| qb                        | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0030 (1.000)       | 0.0037 (1.000)     | —       |
| injury                    | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0070 (1.000)       | -0.0140 (0.928)    | —       |
| injury                    | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0054 (1.000)       | -0.0088 (1.000)    | —       |
| injury                    | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0005 (1.000)       | 0.0174 (0.928)     | —       |
| injury                    | kickoff − 24 h | favourite band (market) | 80+             | 41    | -0.0002 (1.000)      | 0.0318 (0.901)     | —       |
| injury                    | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0042 (1.000)       | -0.0026 (1.000)    | —       |
| injury                    | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0028 (0.901)      | 0.0192 (0.901)     | —       |
| injury                    | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0064 (1.000)       | -0.0066 (1.000)    | —       |
| injury                    | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0045 (1.000)       | -0.0025 (1.000)    | —       |
| injury                    | kickoff − 24 h | short rest              | short rest      | 32    | -0.0010 (1.000)      | 0.0316 (1.000)     | —       |
| injury                    | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0051 (1.000)       | -0.0041 (1.000)    | —       |
| injury                    | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0021 (1.000)       | 0.0113 (0.993)     | —       |
| injury                    | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0052 (1.000)       | -0.0074 (1.000)    | —       |
| rest                      | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0053 (1.000)       | -0.0058 (1.000)    | —       |
| rest                      | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0054 (1.000)       | -0.0096 (1.000)    | —       |
| rest                      | kickoff − 24 h | favourite band (market) | 70–80           | 133   | -0.0004 (1.000)      | 0.0214 (0.901)     | —       |
| rest                      | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0017 (1.000)       | 0.0213 (0.901)     | —       |
| rest                      | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0036 (1.000)       | -0.0005 (1.000)    | —       |
| rest                      | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0041 (0.901)      | 0.0273 (0.901)     | —       |
| rest                      | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0060 (1.000)       | -0.0058 (1.000)    | —       |
| rest                      | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0039 (1.000)       | -0.0003 (1.000)    | —       |
| rest                      | kickoff − 24 h | short rest              | short rest      | 32    | -0.0022 (0.959)      | 0.0393 (0.928)     | —       |
| rest                      | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0060 (1.000)       | -0.0095 (1.000)    | —       |
| rest                      | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0008 (1.000)       | 0.0202 (0.901)     | —       |
| rest                      | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0035 (1.000)       | -0.0023 (1.000)    | —       |
| home                      | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0048 (1.000)       | -0.0020 (1.000)    | —       |
| home                      | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0046 (1.000)       | -0.0019 (1.000)    | —       |
| home                      | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0002 (1.000)       | 0.0201 (0.901)     | —       |
| home                      | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0028 (1.000)       | 0.0209 (0.901)     | —       |
| home                      | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0035 (1.000)       | 0.0031 (1.000)     | —       |
| home                      | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0040 (0.901)      | 0.0297 (0.901)     | —       |
| home                      | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0057 (1.000)       | -0.0020 (1.000)    | —       |
| home                      | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0038 (1.000)       | 0.0033 (1.000)     | —       |
| home                      | kickoff − 24 h | short rest              | short rest      | 32    | -0.0031 (0.928)      | 0.0398 (0.928)     | —       |
| home                      | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0071 (1.000)       | -0.0145 (0.928)    | —       |
| home                      | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0003 (1.000)       | 0.0201 (0.901)     | —       |
| home                      | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0022 (1.000)       | 0.0134 (1.000)     | —       |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0069 (1.000)       | -0.0061 (1.000)    | —       |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0046 (1.000)       | 0.0038 (1.000)     | —       |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0004 (1.000)       | 0.0212 (0.901)     | —       |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0045 (1.000)       | 0.0150 (0.964)     | —       |
| v_adjustments             | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0050 (1.000)       | -0.0004 (1.000)    | —       |
| v_adjustments             | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0058 (0.897)      | 0.0288 (0.889)     | —       |
| v_adjustments             | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0074 (1.000)       | -0.0012 (1.000)    | —       |
| v_adjustments             | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0050 (1.000)       | 0.0031 (1.000)     | —       |
| v_adjustments             | kickoff − 24 h | short rest              | short rest      | 32    | -0.0077 (0.901)      | 0.0495 (0.901)     | —       |
| v_adjustments             | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0070 (1.000)       | -0.0063 (1.000)    | —       |
| v_adjustments             | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0015 (1.000)       | 0.0202 (0.901)     | —       |
| v_adjustments             | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0039 (1.000)       | 0.0059 (1.000)     | —       |
| v_current                 | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0008 (1.000)       | 0.0033 (1.000)     | —       |
| v_current                 | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0002 (1.000)       | 0.0169 (0.940)     | —       |
| v_current                 | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0003 (1.000)       | 0.0407 (0.901)     | —       |
| v_current                 | kickoff − 24 h | favourite band (market) | 80+             | 41    | -0.0005 (0.901)      | 0.1403 (0.700)     | —       |
| v_current                 | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0005 (1.000)       | 0.0230 (0.867)     | —       |
| v_current                 | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0010 (0.901)      | 0.0194 (1.000)     | —       |
| v_current                 | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0008 (1.000)       | 0.0316 (0.867)     | —       |
| v_current                 | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0004 (1.000)       | 0.0268 (0.867)     | —       |
| v_current                 | kickoff − 24 h | short rest              | short rest      | 32    | -0.0010 (0.928)      | 0.0560 (0.906)     | —       |
| v_current                 | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0007 (1.000)       | 0.0375 (0.867)     | —       |
| v_current                 | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | -0.0004 (0.901)      | 0.0393 (0.867)     | —       |
| v_current                 | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0007 (1.000)       | 0.0092 (1.000)     | —       |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0032 (1.000)       | 0.0061 (1.000)     | —       |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0015 (1.000)       | 0.0208 (0.901)     | —       |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0013 (1.000)       | 0.0280 (0.901)     | —       |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 80+             | 41    | -0.0020 (0.928)      | 0.0845 (0.745)     | —       |
| v_fix_structural          | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0022 (1.000)       | 0.0179 (0.877)     | —       |
| v_fix_structural          | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0032 (0.901)      | 0.0324 (0.901)     | —       |
| v_fix_structural          | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0033 (1.000)       | 0.0201 (0.877)     | —       |
| v_fix_structural          | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0020 (1.000)       | 0.0197 (0.867)     | —       |
| v_fix_structural          | kickoff − 24 h | short rest              | short rest      | 32    | -0.0031 (0.940)      | 0.0735 (0.901)     | —       |
| v_fix_structural          | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0022 (1.000)       | 0.0375 (0.867)     | —       |
| v_fix_structural          | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0003 (1.000)       | 0.0219 (0.901)     | —       |
| v_fix_structural          | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0025 (1.000)       | 0.0088 (1.000)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0021 (1.000)       | 0.0166 (0.928)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 60–70           | 173   | -0.0001 (1.000)      | 0.0231 (0.901)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0013 (1.000)       | 0.0169 (1.000)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0015 (1.000)       | 0.0562 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0017 (1.000)       | 0.0160 (0.889)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0052 (0.867)      | 0.0320 (0.889)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0031 (1.000)       | 0.0189 (0.877)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0016 (1.000)       | 0.0189 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | short rest              | short rest      | 32    | -0.0062 (0.901)      | 0.0702 (0.901)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0019 (1.000)       | 0.0343 (0.877)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | -0.0017 (0.901)      | 0.0295 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0029 (1.000)       | 0.0020 (1.000)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0039 (1.000)       | 0.0211 (0.901)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0018 (1.000)       | 0.0215 (0.901)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 70–80           | 133   | 0.0008 (1.000)       | 0.0193 (0.931)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 80+             | 41    | 0.0009 (1.000)       | 0.0544 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | QB change               | no QB change    | 484   | 0.0029 (1.000)       | 0.0175 (0.877)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0084 (0.867)      | 0.0409 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0055 (1.000)       | 0.0179 (0.901)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | short rest              | normal rest     | 479   | 0.0031 (1.000)       | 0.0185 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | short rest              | short rest      | 32    | -0.0121 (0.901)      | 0.0978 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0037 (1.000)       | 0.0335 (0.877)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | -0.0024 (0.901)      | 0.0324 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | 0.0047 (1.000)       | 0.0042 (1.000)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 50–60           | 164   | 0.0012 (1.000)       | 0.0355 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 60–70           | 173   | 0.0021 (1.000)       | 0.0260 (0.928)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 70–80           | 133   | -0.0035 (0.901)      | 0.2531 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 80+             | 41    | -0.0096 (0.901)      | 0.6185 (0.889)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | QB change               | no QB change    | 484   | -0.0007 (0.931)      | 0.1382 (0.745)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | injury load             | injury-heavy    | 123   | -0.0041 (0.901)      | 0.2540 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | injury load             | normal injuries | 388   | 0.0005 (1.000)       | 0.0982 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | short rest              | normal rest     | 479   | -0.0005 (0.959)      | 0.1139 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | short rest              | short rest      | 32    | -0.0026 (1.000)      | 0.4616 (0.901)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | stage                   | early (wk 1–6)  | 181   | 0.0004 (1.000)       | 0.0391 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | stage                   | late (wk 13+)   | 160   | 0.0018 (1.000)       | 0.1341 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 24 h | stage                   | mid (wk 7–12)   | 170   | -0.0038 (0.901)      | 0.2401 (0.867)     | —       |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0030 (1.000)       | 0.0137 (0.959)     | —       |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0030 (1.000)       | 0.0096 (1.000)     | —       |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0003 (1.000)       | 0.0122 (1.000)     | —       |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0009 (1.000)       | 0.0259 (0.867)     | —       |
| margin-rating             | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0000 (1.000)       | 0.0200 (0.940)     | —       |
| margin-rating             | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0027 (1.000)       | 0.0111 (0.901)     | —       |
| margin-rating             | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0014 (1.000)       | 0.0173 (0.901)     | —       |
| margin-rating             | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0026 (1.000)       | 0.0100 (0.940)     | —       |
| margin-rating             | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0023 (1.000)       | 0.0119 (0.901)     | —       |
| margin-rating             | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0001 (1.000)      | 0.0275 (1.000)     | —       |
| margin-rating             | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0018 (1.000)       | 0.0238 (0.901)     | —       |
| margin-rating             | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0017 (1.000)       | 0.0143 (0.901)     | —       |
| margin-rating             | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0030 (1.000)       | -0.0001 (1.000)    | —       |
| efficiency                | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0051 (1.000)       | 0.0189 (0.901)     | —       |
| efficiency                | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0055 (1.000)       | 0.0240 (0.901)     | —       |
| efficiency                | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0063 (1.000)       | 0.0038 (1.000)     | —       |
| efficiency                | kickoff − 1 h  | favourite band (market) | 80+             | 41    | -0.0012 (1.000)      | 0.0479 (0.867)     | —       |
| efficiency                | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0058 (1.000)       | 0.0177 (1.000)     | —       |
| efficiency                | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0049 (1.000)       | 0.0194 (0.867)     | —       |
| efficiency                | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0039 (1.000)       | 0.0236 (0.901)     | —       |
| efficiency                | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0058 (1.000)       | 0.0160 (0.901)     | —       |
| efficiency                | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0063 (1.000)       | 0.0159 (0.901)     | —       |
| efficiency                | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0129 (0.901)      | 0.0653 (0.877)     | —       |
| efficiency                | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0091 (1.000)       | 0.0162 (0.928)     | —       |
| efficiency                | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0045 (1.000)       | 0.0123 (0.973)     | —       |
| efficiency                | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0012 (1.000)       | 0.0284 (0.901)     | —       |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | -0.0001 (1.000)      | 0.0432 (0.867)     | —       |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0015 (1.000)       | 0.0370 (0.877)     | —       |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0014 (1.000)       | 0.0194 (0.928)     | —       |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0006 (1.000)       | 0.0507 (0.867)     | —       |
| team-stats-logistic       | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0005 (1.000)       | 0.0438 (0.901)     | —       |
| team-stats-logistic       | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0010 (1.000)       | 0.0334 (0.745)     | —       |
| team-stats-logistic       | kickoff − 1 h  | injury load             | injury-heavy    | 203   | -0.0003 (1.000)      | 0.0448 (0.867)     | —       |
| team-stats-logistic       | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0016 (1.000)       | 0.0294 (0.867)     | —       |
| team-stats-logistic       | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0017 (1.000)       | 0.0317 (0.745)     | —       |
| team-stats-logistic       | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0118 (0.867)      | 0.0927 (0.867)     | —       |
| team-stats-logistic       | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0017 (1.000)       | 0.0463 (0.867)     | —       |
| team-stats-logistic       | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0003 (1.000)       | 0.0345 (0.867)     | —       |
| team-stats-logistic       | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0005 (1.000)       | 0.0249 (0.901)     | —       |
| elo                       | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0063 (1.000)       | -0.0059 (1.000)    | —       |
| elo                       | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0063 (1.000)       | -0.0090 (1.000)    | —       |
| elo                       | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | -0.0004 (1.000)      | 0.0217 (0.901)     | —       |
| elo                       | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0020 (1.000)       | 0.0209 (0.901)     | —       |
| elo                       | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0036 (1.000)       | 0.0074 (1.000)     | —       |
| elo                       | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0044 (1.000)       | 0.0011 (1.000)     | —       |
| elo                       | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0021 (1.000)       | 0.0117 (0.973)     | —       |
| elo                       | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0056 (1.000)       | -0.0037 (1.000)    | —       |
| elo                       | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0047 (1.000)       | -0.0001 (1.000)    | —       |
| elo                       | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0023 (0.964)      | 0.0398 (0.928)     | —       |
| elo                       | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0069 (1.000)       | -0.0090 (1.000)    | —       |
| elo                       | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0012 (1.000)       | 0.0201 (0.901)     | —       |
| elo                       | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0042 (1.000)       | -0.0022 (1.000)    | —       |
| qb                        | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0054 (1.000)       | -0.0141 (0.928)    | —       |
| qb                        | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0013 (1.000)       | 0.0124 (1.000)     | —       |
| qb                        | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | -0.0004 (1.000)      | 0.0219 (0.901)     | —       |
| qb                        | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0028 (1.000)       | 0.0084 (1.000)     | —       |
| qb                        | kickoff − 1 h  | QB change               | QB change       | 103   | -0.0002 (1.000)      | 0.0305 (0.901)     | —       |
| qb                        | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0029 (1.000)       | -0.0001 (1.000)    | —       |
| qb                        | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0006 (1.000)       | 0.0151 (0.901)     | —       |
| qb                        | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0034 (1.000)       | 0.0000 (1.000)     | —       |
| qb                        | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0028 (1.000)       | 0.0029 (1.000)     | —       |
| qb                        | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0051 (0.901)      | 0.0527 (0.877)     | —       |
| qb                        | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0039 (1.000)       | -0.0028 (1.000)    | —       |
| qb                        | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0013 (1.000)       | 0.0143 (0.928)     | —       |
| qb                        | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0015 (1.000)       | 0.0076 (1.000)     | —       |
| injury                    | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0054 (1.000)       | -0.0108 (1.000)    | —       |
| injury                    | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0056 (1.000)       | -0.0135 (0.940)    | —       |
| injury                    | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | -0.0001 (1.000)      | 0.0232 (0.901)     | —       |
| injury                    | kickoff − 1 h  | favourite band (market) | 80+             | 41    | -0.0003 (1.000)      | 0.0329 (0.889)     | —       |
| injury                    | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0032 (1.000)       | 0.0023 (1.000)     | —       |
| injury                    | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0037 (1.000)       | 0.0002 (1.000)     | —       |
| injury                    | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0018 (1.000)       | 0.0111 (1.000)     | —       |
| injury                    | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0048 (1.000)       | -0.0063 (1.000)    | —       |
| injury                    | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0040 (1.000)       | -0.0022 (1.000)    | —       |
| injury                    | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0022 (0.940)      | 0.0429 (0.928)     | —       |
| injury                    | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0051 (1.000)       | -0.0077 (1.000)    | —       |
| injury                    | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0018 (1.000)       | 0.0145 (0.928)     | —       |
| injury                    | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0036 (1.000)       | -0.0034 (1.000)    | —       |
| rest                      | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0053 (1.000)       | -0.0058 (1.000)    | —       |
| rest                      | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0054 (1.000)       | -0.0096 (1.000)    | —       |
| rest                      | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | -0.0004 (1.000)      | 0.0214 (0.901)     | —       |
| rest                      | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0017 (1.000)       | 0.0213 (0.901)     | —       |
| rest                      | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0031 (1.000)       | 0.0068 (1.000)     | —       |
| rest                      | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0037 (1.000)       | 0.0010 (1.000)     | —       |
| rest                      | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0017 (1.000)       | 0.0116 (0.973)     | —       |
| rest                      | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0048 (1.000)       | -0.0040 (1.000)    | —       |
| rest                      | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0039 (1.000)       | -0.0003 (1.000)    | —       |
| rest                      | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0022 (0.959)      | 0.0393 (0.928)     | —       |
| rest                      | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0060 (1.000)       | -0.0095 (1.000)    | —       |
| rest                      | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0008 (1.000)       | 0.0202 (0.901)     | —       |
| rest                      | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0035 (1.000)       | -0.0023 (1.000)    | —       |
| home                      | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0048 (1.000)       | -0.0020 (1.000)    | —       |
| home                      | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0046 (1.000)       | -0.0019 (1.000)    | —       |
| home                      | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0002 (1.000)       | 0.0201 (0.901)     | —       |
| home                      | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0028 (1.000)       | 0.0209 (0.901)     | —       |
| home                      | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0037 (1.000)       | 0.0053 (1.000)     | —       |
| home                      | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0033 (1.000)       | 0.0057 (1.000)     | —       |
| home                      | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0023 (1.000)       | 0.0115 (1.000)     | —       |
| home                      | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0040 (1.000)       | 0.0017 (1.000)     | —       |
| home                      | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0038 (1.000)       | 0.0033 (1.000)     | —       |
| home                      | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0031 (0.928)      | 0.0398 (0.928)     | —       |
| home                      | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0071 (1.000)       | -0.0145 (0.928)    | —       |
| home                      | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0003 (1.000)       | 0.0201 (0.901)     | —       |
| home                      | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0022 (1.000)       | 0.0134 (1.000)     | —       |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0076 (1.000)       | -0.0118 (1.000)    | —       |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0016 (1.000)       | 0.0202 (0.901)     | —       |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0004 (1.000)       | 0.0218 (0.901)     | —       |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0053 (1.000)       | 0.0062 (1.000)     | —       |
| v_adjustments             | kickoff − 1 h  | QB change               | QB change       | 103   | 0.0011 (1.000)       | 0.0313 (0.901)     | —       |
| v_adjustments             | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0041 (1.000)       | 0.0036 (1.000)     | —       |
| v_adjustments             | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0020 (1.000)       | 0.0162 (0.906)     | —       |
| v_adjustments             | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0045 (1.000)       | 0.0046 (1.000)     | —       |
| v_adjustments             | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0043 (1.000)       | 0.0062 (1.000)     | —       |
| v_adjustments             | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0079 (0.901)      | 0.0543 (0.877)     | —       |
| v_adjustments             | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0073 (1.000)       | -0.0084 (1.000)    | —       |
| v_adjustments             | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0016 (1.000)       | 0.0161 (0.908)     | —       |
| v_adjustments             | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0012 (1.000)       | 0.0215 (0.901)     | —       |
| v_current                 | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0008 (1.000)       | 0.0033 (1.000)     | —       |
| v_current                 | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0002 (1.000)       | 0.0169 (0.940)     | —       |
| v_current                 | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0003 (1.000)       | 0.0407 (0.901)     | —       |
| v_current                 | kickoff − 1 h  | favourite band (market) | 80+             | 41    | -0.0005 (0.901)      | 0.1403 (0.700)     | —       |
| v_current                 | kickoff − 1 h  | QB change               | QB change       | 103   | -0.0009 (0.901)      | 0.0297 (0.901)     | —       |
| v_current                 | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0007 (1.000)       | 0.0284 (0.867)     | —       |
| v_current                 | kickoff − 1 h  | injury load             | injury-heavy    | 203   | -0.0001 (1.000)      | 0.0350 (0.867)     | —       |
| v_current                 | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0006 (1.000)       | 0.0244 (0.877)     | —       |
| v_current                 | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0004 (1.000)       | 0.0268 (0.867)     | —       |
| v_current                 | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0010 (0.928)      | 0.0560 (0.906)     | —       |
| v_current                 | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0007 (1.000)       | 0.0375 (0.867)     | —       |
| v_current                 | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | -0.0004 (0.901)      | 0.0393 (0.867)     | —       |
| v_current                 | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0007 (1.000)       | 0.0092 (1.000)     | —       |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0032 (1.000)       | 0.0061 (1.000)     | —       |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0015 (1.000)       | 0.0208 (0.901)     | —       |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0013 (1.000)       | 0.0280 (0.901)     | —       |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 80+             | 41    | -0.0020 (0.928)      | 0.0845 (0.745)     | —       |
| v_fix_structural          | kickoff − 1 h  | QB change               | QB change       | 103   | -0.0015 (0.928)      | 0.0293 (0.901)     | —       |
| v_fix_structural          | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0025 (1.000)       | 0.0215 (0.867)     | —       |
| v_fix_structural          | kickoff − 1 h  | injury load             | injury-heavy    | 203   | -0.0001 (1.000)      | 0.0301 (0.867)     | —       |
| v_fix_structural          | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0029 (1.000)       | 0.0185 (0.901)     | —       |
| v_fix_structural          | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0020 (1.000)       | 0.0197 (0.867)     | —       |
| v_fix_structural          | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0031 (0.940)      | 0.0735 (0.901)     | —       |
| v_fix_structural          | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0022 (1.000)       | 0.0375 (0.867)     | —       |
| v_fix_structural          | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0003 (1.000)       | 0.0219 (0.901)     | —       |
| v_fix_structural          | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0025 (1.000)       | 0.0088 (1.000)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0021 (1.000)       | 0.0166 (0.928)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | -0.0001 (1.000)      | 0.0231 (0.901)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0013 (1.000)       | 0.0169 (1.000)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0015 (1.000)       | 0.0562 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | QB change               | QB change       | 103   | -0.0021 (0.928)      | 0.0338 (0.901)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0019 (1.000)       | 0.0191 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | injury load             | injury-heavy    | 203   | -0.0014 (0.928)      | 0.0316 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0028 (1.000)       | 0.0158 (0.901)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0016 (1.000)       | 0.0189 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0062 (0.901)      | 0.0702 (0.901)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0019 (1.000)       | 0.0343 (0.877)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | -0.0017 (0.901)      | 0.0295 (0.867)     | —       |
| v_fix_structural_platt    | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0029 (1.000)       | 0.0020 (1.000)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0039 (1.000)       | 0.0211 (0.901)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0018 (1.000)       | 0.0215 (0.901)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | 0.0008 (1.000)       | 0.0193 (0.931)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 80+             | 41    | 0.0009 (1.000)       | 0.0544 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | QB change               | QB change       | 103   | -0.0023 (0.928)      | 0.0344 (0.901)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | QB change               | no QB change    | 408   | 0.0032 (1.000)       | 0.0207 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | injury load             | injury-heavy    | 203   | -0.0015 (0.931)      | 0.0331 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | injury load             | normal injuries | 308   | 0.0045 (1.000)       | 0.0171 (0.901)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | short rest              | normal rest     | 479   | 0.0031 (1.000)       | 0.0185 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0121 (0.901)      | 0.0978 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0037 (1.000)       | 0.0335 (0.877)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | -0.0024 (0.901)      | 0.0324 (0.867)     | —       |
| v_fix_structural_beta     | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | 0.0047 (1.000)       | 0.0042 (1.000)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 50–60           | 164   | 0.0012 (1.000)       | 0.0355 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 60–70           | 173   | 0.0021 (1.000)       | 0.0260 (0.928)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 70–80           | 133   | -0.0035 (0.901)      | 0.2531 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 80+             | 41    | -0.0096 (0.901)      | 0.6185 (0.889)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | QB change               | QB change       | 103   | -0.0027 (0.901)      | 0.1796 (0.901)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | QB change               | no QB change    | 408   | -0.0000 (1.000)      | 0.1246 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | injury load             | injury-heavy    | 203   | 0.0006 (1.000)       | 0.1575 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | injury load             | normal injuries | 308   | -0.0013 (0.901)      | 0.1213 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | short rest              | normal rest     | 479   | -0.0005 (0.959)      | 0.1139 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | short rest              | short rest      | 32    | -0.0026 (1.000)      | 0.4616 (0.901)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | stage                   | early (wk 1–6)  | 181   | 0.0004 (1.000)       | 0.0391 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | stage                   | late (wk 13+)   | 160   | 0.0018 (1.000)       | 0.1341 (0.867)     | —       |
| v_fix_structural_isotonic | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 170   | -0.0038 (0.901)      | 0.2401 (0.867)     | —       |

42 segment cells had fewer than 30 games with a market and were not tested.

## Economic check — illustrative only, never evidence of an edge

Kickoff − 1 h forecasts, flat one-unit stakes at the closing moneyline (vig included), a bet when the expected profit after fees exceeds 3% of the stake.

| Candidate                 | Fee on winnings | Games | Bets | Hit rate | Profit (units) | Return per unit staked [95%] |
| ------------------------- | --------------- | ----- | ---- | -------- | -------------- | ---------------------------- |
| margin-rating             | 0.0%            | 511   | 393  | 46.1%    | -5.1           | -1.3% [-12.5%, 11.1%]        |
| margin-rating             | 2.0%            | 511   | 380  | 45.8%    | -10.1          | -2.7% [-13.5%, 9.3%]         |
| efficiency                | 0.0%            | 511   | 389  | 40.4%    | 4.1            | 1.0% [-13.6%, 16.1%]         |
| efficiency                | 2.0%            | 511   | 370  | 40.0%    | -3.8           | -1.0% [-13.6%, 13.6%]        |
| team-stats-logistic       | 0.0%            | 511   | 401  | 42.6%    | -10.5          | -2.6% [-15.0%, 9.5%]         |
| team-stats-logistic       | 2.0%            | 511   | 384  | 43.0%    | -6.8           | -1.8% [-14.7%, 12.9%]        |
| elo                       | 0.0%            | 511   | 387  | 49.6%    | 27.7           | 7.2% [-5.1%, 19.9%]          |
| elo                       | 2.0%            | 511   | 370  | 49.7%    | 25.0           | 6.8% [-5.3%, 19.5%]          |
| qb                        | 0.0%            | 511   | 387  | 49.9%    | 17.4           | 4.5% [-6.2%, 16.7%]          |
| qb                        | 2.0%            | 511   | 364  | 50.3%    | 19.8           | 5.5% [-6.3%, 18.2%]          |
| injury                    | 0.0%            | 511   | 390  | 50.5%    | 33.4           | 8.6% [-3.3%, 20.6%]          |
| injury                    | 2.0%            | 511   | 372  | 49.5%    | 21.1           | 5.7% [-5.4%, 18.8%]          |
| rest                      | 0.0%            | 511   | 389  | 49.9%    | 28.8           | 7.4% [-3.4%, 18.8%]          |
| rest                      | 2.0%            | 511   | 368  | 49.7%    | 25.7           | 7.0% [-5.3%, 19.4%]          |
| home                      | 0.0%            | 511   | 388  | 49.7%    | 28.0           | 7.2% [-4.8%, 20.4%]          |
| home                      | 2.0%            | 511   | 371  | 49.9%    | 25.3           | 6.8% [-5.5%, 20.0%]          |
| v_adjustments             | 0.0%            | 511   | 401  | 50.1%    | 8.7            | 2.2% [-8.8%, 13.5%]          |
| v_adjustments             | 2.0%            | 511   | 376  | 51.9%    | 19.7           | 5.3% [-6.7%, 17.6%]          |
| v_current                 | 0.0%            | 511   | 439  | 37.1%    | 17.6           | 4.0% [-9.5%, 18.7%]          |
| v_current                 | 2.0%            | 511   | 429  | 37.1%    | 14.1           | 3.3% [-10.1%, 16.6%]         |
| v_fix_structural          | 0.0%            | 511   | 410  | 42.7%    | 19.3           | 4.7% [-7.9%, 18.2%]          |
| v_fix_structural          | 2.0%            | 511   | 397  | 42.6%    | 11.7           | 3.0% [-9.1%, 15.7%]          |
| v_fix_structural_platt    | 0.0%            | 511   | 392  | 42.1%    | -14.3          | -3.7% [-17.1%, 8.5%]         |
| v_fix_structural_platt    | 2.0%            | 511   | 379  | 42.2%    | -13.6          | -3.6% [-16.2%, 9.7%]         |
| v_fix_structural_beta     | 0.0%            | 511   | 387  | 44.2%    | 1.7            | 0.5% [-12.2%, 13.7%]         |
| v_fix_structural_beta     | 2.0%            | 511   | 367  | 43.1%    | -9.2           | -2.5% [-14.5%, 9.3%]         |
| v_fix_structural_isotonic | 0.0%            | 511   | 412  | 45.9%    | -0.5           | -0.1% [-11.5%, 11.7%]        |
| v_fix_structural_isotonic | 2.0%            | 511   | 397  | 46.6%    | 3.4            | 0.9% [-11.3%, 13.0%]         |
