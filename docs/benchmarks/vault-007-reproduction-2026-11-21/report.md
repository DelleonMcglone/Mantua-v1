# Task 007 — the historical vault, evaluated once (2006–2009) (run vault-007-reproduction-2026-11-21)

Pre-registered plan evaluation-plan-007 (docs/evaluation-plan-007.md). Vault opened 2026-11-21T00:13:51.052Z. Every candidate fitted on 2001–2005 only and frozen (docs/vault/frozen.json); the market is the nflverse closing line, no vig; market + model blends fitted on 2021–2025 walk-forward forecasts. Seed 20261116, 2000 bootstrap resamples.

## Verdicts (regular season; one Benjamini–Hochberg family of 84 tests)

| Candidate                 | Decision       | Games tested | Model coefficient beyond market [95%] | p / q         | Combination gain, log loss [95%] | p / q         | Combination gain, Brier [95%] | Model − market, log loss [95%] | p / q (two-sided) | Verdict                     |
| ------------------------- | -------------- | ------------ | ------------------------------------- | ------------- | -------------------------------- | ------------- | ----------------------------- | ------------------------------ | ----------------- | --------------------------- |
| margin-rating             | kickoff − 24 h | 890          | 0.054 [-0.348, 0.456]                 | 0.396 / 0.710 | 0.0016 [-0.0011, 0.0042]         | 0.877 / 0.921 | 0.0007 [-0.0005, 0.0018]      | 0.0172 [0.0033, 0.0316]        | 0.016 / 0.050     | **market is more reliable** |
| efficiency                | kickoff − 24 h | 890          | 0.120 [-0.287, 0.528]                 | 0.281 / 0.710 | 0.0034 [-0.0007, 0.0076]         | 0.939 / 0.940 | 0.0015 [-0.0002, 0.0033]      | 0.0175 [0.0028, 0.0312]        | 0.015 / 0.050     | **market is more reliable** |
| team-stats-logistic       | kickoff − 24 h | 890          | 0.142 [-0.211, 0.494]                 | 0.215 / 0.603 | 0.0019 [-0.0008, 0.0047]         | 0.911 / 0.934 | 0.0008 [-0.0003, 0.0019]      | 0.0234 [0.0065, 0.0400]        | 0.005 / 0.035     | **market is more reliable** |
| elo                       | kickoff − 24 h | 890          | 0.017 [-0.379, 0.412]                 | 0.467 / 0.710 | 0.0007 [-0.0015, 0.0028]         | 0.746 / 0.829 | 0.0003 [-0.0006, 0.0012]      | 0.0175 [0.0042, 0.0305]        | 0.010 / 0.040     | **market is more reliable** |
| qb                        | kickoff − 24 h | 890          | 0.016 [-0.379, 0.412]                 | 0.468 / 0.710 | 0.0007 [-0.0014, 0.0026]         | 0.746 / 0.829 | 0.0003 [-0.0006, 0.0011]      | 0.0175 [0.0043, 0.0305]        | 0.009 / 0.040     | **market is more reliable** |
| injury                    | kickoff − 24 h | 890          | 0.017 [-0.379, 0.412]                 | 0.467 / 0.710 | 0.0006 [-0.0013, 0.0025]         | 0.741 / 0.829 | 0.0003 [-0.0005, 0.0011]      | 0.0175 [0.0042, 0.0305]        | 0.010 / 0.040     | **market is more reliable** |
| rest                      | kickoff − 24 h | 890          | 0.059 [-0.333, 0.452]                 | 0.384 / 0.710 | 0.0007 [-0.0014, 0.0025]         | 0.743 / 0.829 | 0.0003 [-0.0006, 0.0010]      | 0.0174 [0.0041, 0.0307]        | 0.011 / 0.041     | **market is more reliable** |
| home                      | kickoff − 24 h | 890          | 0.016 [-0.379, 0.411]                 | 0.469 / 0.710 | 0.0003 [-0.0017, 0.0022]         | 0.624 / 0.829 | 0.0001 [-0.0007, 0.0009]      | 0.0176 [0.0044, 0.0306]        | 0.009 / 0.040     | **market is more reliable** |
| v_adjustments             | kickoff − 24 h | 890          | 0.013 [-0.379, 0.406]                 | 0.473 / 0.710 | 0.0009 [-0.0017, 0.0034]         | 0.750 / 0.829 | 0.0004 [-0.0007, 0.0014]      | 0.0179 [0.0048, 0.0310]        | 0.008 / 0.040     | **market is more reliable** |
| v_current                 | kickoff − 24 h | 890          | 0.039 [-0.395, 0.473]                 | 0.430 / 0.710 | 0.0001 [-0.0005, 0.0008]         | 0.675 / 0.829 | 0.0001 [-0.0002, 0.0003]      | 0.0387 [0.0183, 0.0569]        | 0.000 / 0.004     | **market is more reliable** |
| v_fix_structural          | kickoff − 24 h | 890          | 0.028 [-0.270, 0.325]                 | 0.428 / 0.710 | 0.0010 [-0.0014, 0.0035]         | 0.798 / 0.860 | 0.0006 [-0.0004, 0.0016]      | 0.0315 [0.0126, 0.0505]        | 0.001 / 0.012     | **market is more reliable** |
| v_fix_structural_platt    | kickoff − 24 h | 890          | 0.028 [-0.271, 0.326]                 | 0.428 / 0.710 | 0.0003 [-0.0024, 0.0029]         | 0.590 / 0.829 | 0.0001 [-0.0010, 0.0012]      | 0.0271 [0.0109, 0.0437]        | 0.001 / 0.012     | **market is more reliable** |
| v_fix_structural_beta     | kickoff − 24 h | 890          | 0.031 [-0.266, 0.327]                 | 0.420 / 0.710 | 0.0011 [-0.0028, 0.0047]         | 0.706 / 0.829 | 0.0004 [-0.0011, 0.0019]      | 0.0272 [0.0109, 0.0439]        | 0.001 / 0.012     | **market is more reliable** |
| v_fix_structural_isotonic | kickoff − 24 h | 890          | -0.018 [-0.126, 0.090]                | 0.627 / 0.829 | -0.0003 [-0.0020, 0.0013]        | 0.375 / 0.710 | -0.0001 [-0.0006, 0.0005]     | 0.0699 [0.0339, 0.1153]        | 0.001 / 0.012     | **market is more reliable** |
| margin-rating             | kickoff − 1 h  | 890          | 0.057 [-0.343, 0.457]                 | 0.390 / 0.710 | 0.0013 [-0.0011, 0.0037]         | 0.856 / 0.910 | 0.0005 [-0.0005, 0.0016]      | 0.0172 [0.0032, 0.0316]        | 0.017 / 0.050     | **market is more reliable** |
| efficiency                | kickoff − 1 h  | 890          | 0.123 [-0.283, 0.530]                 | 0.276 / 0.710 | 0.0034 [-0.0007, 0.0076]         | 0.940 / 0.940 | 0.0015 [-0.0001, 0.0033]      | 0.0175 [0.0028, 0.0311]        | 0.015 / 0.050     | **market is more reliable** |
| team-stats-logistic       | kickoff − 1 h  | 890          | 0.142 [-0.211, 0.494]                 | 0.215 / 0.603 | 0.0019 [-0.0008, 0.0047]         | 0.911 / 0.934 | 0.0008 [-0.0003, 0.0019]      | 0.0234 [0.0065, 0.0400]        | 0.005 / 0.035     | **market is more reliable** |
| elo                       | kickoff − 1 h  | 890          | 0.017 [-0.379, 0.412]                 | 0.467 / 0.710 | 0.0007 [-0.0015, 0.0028]         | 0.746 / 0.829 | 0.0003 [-0.0006, 0.0012]      | 0.0175 [0.0042, 0.0305]        | 0.010 / 0.040     | **market is more reliable** |
| qb                        | kickoff − 1 h  | 890          | 0.045 [-0.363, 0.453]                 | 0.414 / 0.710 | 0.0005 [-0.0010, 0.0020]         | 0.747 / 0.829 | 0.0002 [-0.0004, 0.0009]      | 0.0154 [0.0036, 0.0279]        | 0.016 / 0.050     | **market is more reliable** |
| injury                    | kickoff − 1 h  | 890          | 0.017 [-0.379, 0.412]                 | 0.467 / 0.710 | 0.0005 [-0.0012, 0.0020]         | 0.715 / 0.829 | 0.0002 [-0.0005, 0.0008]      | 0.0175 [0.0042, 0.0305]        | 0.010 / 0.040     | **market is more reliable** |
| rest                      | kickoff − 1 h  | 890          | 0.059 [-0.333, 0.452]                 | 0.384 / 0.710 | 0.0007 [-0.0014, 0.0025]         | 0.743 / 0.829 | 0.0003 [-0.0006, 0.0010]      | 0.0174 [0.0041, 0.0307]        | 0.011 / 0.041     | **market is more reliable** |
| home                      | kickoff − 1 h  | 890          | 0.016 [-0.379, 0.411]                 | 0.469 / 0.710 | 0.0003 [-0.0017, 0.0022]         | 0.624 / 0.829 | 0.0001 [-0.0007, 0.0009]      | 0.0176 [0.0044, 0.0306]        | 0.009 / 0.040     | **market is more reliable** |
| v_adjustments             | kickoff − 1 h  | 890          | 0.040 [-0.357, 0.437]                 | 0.422 / 0.710 | 0.0008 [-0.0015, 0.0029]         | 0.750 / 0.829 | 0.0003 [-0.0006, 0.0012]      | 0.0157 [0.0039, 0.0285]        | 0.015 / 0.050     | **market is more reliable** |
| v_current                 | kickoff − 1 h  | 890          | 0.039 [-0.395, 0.473]                 | 0.430 / 0.710 | 0.0001 [-0.0005, 0.0008]         | 0.675 / 0.829 | 0.0001 [-0.0002, 0.0003]      | 0.0387 [0.0183, 0.0569]        | 0.000 / 0.004     | **market is more reliable** |
| v_fix_structural          | kickoff − 1 h  | 890          | 0.028 [-0.270, 0.325]                 | 0.428 / 0.710 | 0.0010 [-0.0014, 0.0035]         | 0.798 / 0.860 | 0.0006 [-0.0004, 0.0016]      | 0.0315 [0.0126, 0.0505]        | 0.001 / 0.012     | **market is more reliable** |
| v_fix_structural_platt    | kickoff − 1 h  | 890          | 0.028 [-0.271, 0.326]                 | 0.428 / 0.710 | 0.0003 [-0.0024, 0.0029]         | 0.590 / 0.829 | 0.0001 [-0.0010, 0.0012]      | 0.0271 [0.0109, 0.0437]        | 0.001 / 0.012     | **market is more reliable** |
| v_fix_structural_beta     | kickoff − 1 h  | 890          | 0.031 [-0.266, 0.327]                 | 0.420 / 0.710 | 0.0011 [-0.0028, 0.0047]         | 0.706 / 0.829 | 0.0004 [-0.0011, 0.0019]      | 0.0272 [0.0109, 0.0439]        | 0.001 / 0.012     | **market is more reliable** |
| v_fix_structural_isotonic | kickoff − 1 h  | 890          | -0.018 [-0.126, 0.090]                | 0.627 / 0.829 | -0.0003 [-0.0020, 0.0013]        | 0.375 / 0.710 | -0.0001 [-0.0006, 0.0005]     | 0.0699 [0.0339, 0.1153]        | 0.001 / 0.012     | **market is more reliable** |

## Coverage and calibration

| Candidate                 | Decision       | Scored games | Forecast | With market | Brier  | Log loss | ECE    | Slope [95%]       | Calibration verdict |
| ------------------------- | -------------- | ------------ | -------- | ----------- | ------ | -------- | ------ | ----------------- | ------------------- |
| margin-rating             | kickoff − 24 h | 1067         | 1067     | 932         | 0.2191 | 0.6274   | 0.0252 | 1.04 [0.84, 1.25] | well calibrated     |
| efficiency                | kickoff − 24 h | 1067         | 1067     | 932         | 0.2185 | 0.6263   | 0.0466 | 1.12 [0.91, 1.36] | well calibrated     |
| team-stats-logistic       | kickoff − 24 h | 1067         | 1067     | 932         | 0.2193 | 0.6292   | 0.0267 | 1.06 [0.85, 1.29] | well calibrated     |
| elo                       | kickoff − 24 h | 1067         | 1067     | 932         | 0.2191 | 0.6271   | 0.0544 | 1.01 [0.83, 1.23] | well calibrated     |
| qb                        | kickoff − 24 h | 1067         | 1067     | 932         | 0.2191 | 0.6271   | 0.0544 | 1.01 [0.83, 1.23] | well calibrated     |
| injury                    | kickoff − 24 h | 1067         | 1067     | 932         | 0.2191 | 0.6271   | 0.0544 | 1.01 [0.83, 1.23] | well calibrated     |
| rest                      | kickoff − 24 h | 1067         | 1067     | 932         | 0.2191 | 0.6271   | 0.0597 | 1.02 [0.84, 1.23] | well calibrated     |
| home                      | kickoff − 24 h | 1067         | 1067     | 932         | 0.2191 | 0.6272   | 0.0544 | 1.01 [0.83, 1.23] | well calibrated     |
| v_adjustments             | kickoff − 24 h | 1067         | 1067     | 932         | 0.2192 | 0.6274   | 0.0540 | 1.01 [0.82, 1.23] | well calibrated     |
| v_current                 | kickoff − 24 h | 1067         | 1067     | 932         | 0.2282 | 0.6476   | 0.0453 | 1.27 [1.01, 1.58] | underconfident      |
| v_fix_structural          | kickoff − 24 h | 1067         | 1067     | 932         | 0.2249 | 0.6409   | 0.0482 | 0.84 [0.67, 1.04] | well calibrated     |
| v_fix_structural_platt    | kickoff − 24 h | 1067         | 1067     | 932         | 0.2234 | 0.6375   | 0.0320 | 0.85 [0.67, 1.05] | well calibrated     |
| v_fix_structural_beta     | kickoff − 24 h | 1067         | 1067     | 932         | 0.2233 | 0.6375   | 0.0353 | 0.85 [0.67, 1.05] | well calibrated     |
| v_fix_structural_isotonic | kickoff − 24 h | 1067         | 1067     | 932         | 0.2305 | 0.6754   | 0.0856 | 0.49 [0.25, 0.74] | overconfident       |
| margin-rating             | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2189 | 0.6268   | 0.0296 | 1.04 [0.84, 1.26] | well calibrated     |
| efficiency                | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2185 | 0.6262   | 0.0467 | 1.12 [0.91, 1.36] | well calibrated     |
| team-stats-logistic       | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2193 | 0.6292   | 0.0267 | 1.06 [0.85, 1.29] | well calibrated     |
| elo                       | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2191 | 0.6271   | 0.0544 | 1.01 [0.83, 1.23] | well calibrated     |
| qb                        | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2181 | 0.6249   | 0.0370 | 1.01 [0.83, 1.22] | well calibrated     |
| injury                    | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2191 | 0.6271   | 0.0544 | 1.01 [0.83, 1.23] | well calibrated     |
| rest                      | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2191 | 0.6271   | 0.0597 | 1.02 [0.84, 1.23] | well calibrated     |
| home                      | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2191 | 0.6272   | 0.0544 | 1.01 [0.83, 1.23] | well calibrated     |
| v_adjustments             | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2182 | 0.6250   | 0.0358 | 0.99 [0.81, 1.19] | well calibrated     |
| v_current                 | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2282 | 0.6476   | 0.0453 | 1.27 [1.01, 1.58] | underconfident      |
| v_fix_structural          | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2249 | 0.6409   | 0.0482 | 0.84 [0.67, 1.04] | well calibrated     |
| v_fix_structural_platt    | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2234 | 0.6375   | 0.0320 | 0.85 [0.67, 1.05] | well calibrated     |
| v_fix_structural_beta     | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2233 | 0.6375   | 0.0353 | 0.85 [0.67, 1.05] | well calibrated     |
| v_fix_structural_isotonic | kickoff − 1 h  | 1067         | 1067     | 932         | 0.2305 | 0.6754   | 0.0856 | 0.49 [0.25, 0.74] | overconfident       |

## Playoffs (described only)

| Candidate                 | Decision       | Playoff games with market | Model − market, log loss [95%] | Model − market, Brier [95%] |
| ------------------------- | -------------- | ------------------------- | ------------------------------ | --------------------------- |
| margin-rating             | kickoff − 24 h | 42                        | -0.0040 [-0.0836, 0.0759]      | 0.0006 [-0.0336, 0.0366]    |
| efficiency                | kickoff − 24 h | 42                        | 0.0552 [-0.0329, 0.1478]       | 0.0218 [-0.0142, 0.0594]    |
| team-stats-logistic       | kickoff − 24 h | 42                        | 0.0757 [-0.0240, 0.1766]       | 0.0325 [-0.0101, 0.0764]    |
| elo                       | kickoff − 24 h | 42                        | 0.0085 [-0.0583, 0.0713]       | 0.0057 [-0.0217, 0.0327]    |
| qb                        | kickoff − 24 h | 42                        | 0.0084 [-0.0585, 0.0712]       | 0.0056 [-0.0219, 0.0327]    |
| injury                    | kickoff − 24 h | 42                        | 0.0085 [-0.0583, 0.0713]       | 0.0057 [-0.0217, 0.0327]    |
| rest                      | kickoff − 24 h | 42                        | 0.0096 [-0.0482, 0.0671]       | 0.0059 [-0.0182, 0.0310]    |
| home                      | kickoff − 24 h | 42                        | 0.0186 [-0.0509, 0.0856]       | 0.0098 [-0.0188, 0.0380]    |
| v_adjustments             | kickoff − 24 h | 42                        | 0.0398 [-0.0357, 0.1179]       | 0.0179 [-0.0132, 0.0505]    |
| v_current                 | kickoff − 24 h | 42                        | 0.0109 [-0.0919, 0.1078]       | 0.0081 [-0.0363, 0.0495]    |
| v_fix_structural          | kickoff − 24 h | 42                        | 0.0081 [-0.0728, 0.0832]       | 0.0062 [-0.0276, 0.0390]    |
| v_fix_structural_platt    | kickoff − 24 h | 42                        | 0.0182 [-0.0500, 0.0878]       | 0.0102 [-0.0188, 0.0408]    |
| v_fix_structural_beta     | kickoff − 24 h | 42                        | 0.0184 [-0.0496, 0.0873]       | 0.0102 [-0.0189, 0.0407]    |
| v_fix_structural_isotonic | kickoff − 24 h | 42                        | 0.0070 [-0.0684, 0.0797]       | 0.0055 [-0.0262, 0.0389]    |
| margin-rating             | kickoff − 1 h  | 42                        | -0.0032 [-0.0828, 0.0770]      | 0.0010 [-0.0331, 0.0368]    |
| efficiency                | kickoff − 1 h  | 42                        | 0.0549 [-0.0333, 0.1473]       | 0.0218 [-0.0141, 0.0592]    |
| team-stats-logistic       | kickoff − 1 h  | 42                        | 0.0757 [-0.0240, 0.1766]       | 0.0325 [-0.0101, 0.0764]    |
| elo                       | kickoff − 1 h  | 42                        | 0.0085 [-0.0583, 0.0713]       | 0.0057 [-0.0217, 0.0327]    |
| qb                        | kickoff − 1 h  | 42                        | 0.0168 [-0.0440, 0.0748]       | 0.0094 [-0.0171, 0.0353]    |
| injury                    | kickoff − 1 h  | 42                        | 0.0085 [-0.0583, 0.0713]       | 0.0057 [-0.0217, 0.0327]    |
| rest                      | kickoff − 1 h  | 42                        | 0.0096 [-0.0482, 0.0671]       | 0.0059 [-0.0182, 0.0310]    |
| home                      | kickoff − 1 h  | 42                        | 0.0186 [-0.0509, 0.0856]       | 0.0098 [-0.0188, 0.0380]    |
| v_adjustments             | kickoff − 1 h  | 42                        | 0.0469 [-0.0220, 0.1190]       | 0.0212 [-0.0069, 0.0509]    |
| v_current                 | kickoff − 1 h  | 42                        | 0.0109 [-0.0919, 0.1078]       | 0.0081 [-0.0363, 0.0495]    |
| v_fix_structural          | kickoff − 1 h  | 42                        | 0.0081 [-0.0728, 0.0832]       | 0.0062 [-0.0276, 0.0390]    |
| v_fix_structural_platt    | kickoff − 1 h  | 42                        | 0.0182 [-0.0500, 0.0878]       | 0.0102 [-0.0188, 0.0408]    |
| v_fix_structural_beta     | kickoff − 1 h  | 42                        | 0.0184 [-0.0496, 0.0873]       | 0.0102 [-0.0189, 0.0407]    |
| v_fix_structural_isotonic | kickoff − 1 h  | 42                        | 0.0070 [-0.0684, 0.0797]       | 0.0055 [-0.0262, 0.0389]    |

## Where each candidate adds information, and where the market is more reliable

| Candidate                 | Decision       | Segment                 | Value           | Games | Combination gain (q) | Model − market (q) | Reading                  |
| ------------------------- | -------------- | ----------------------- | --------------- | ----- | -------------------- | ------------------ | ------------------------ |
| margin-rating             | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0023 (0.922)       | 0.0087 (0.894)     | —                        |
| margin-rating             | kickoff − 24 h | favourite band (market) | 60–70           | 283   | 0.0022 (0.922)       | 0.0146 (0.674)     | —                        |
| margin-rating             | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0014 (0.922)       | 0.0212 (0.533)     | —                        |
| margin-rating             | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0000 (0.890)      | 0.0274 (0.285)     | —                        |
| margin-rating             | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0015 (0.928)       | 0.0177 (0.102)     | —                        |
| margin-rating             | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0016 (0.936)       | 0.0172 (0.108)     | —                        |
| margin-rating             | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0015 (0.928)       | 0.0174 (0.112)     | —                        |
| margin-rating             | kickoff − 24 h | short rest              | short rest      | 30    | 0.0040 (0.922)       | 0.0133 (0.922)     | —                        |
| margin-rating             | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0013 (0.922)       | 0.0273 (0.286)     | —                        |
| margin-rating             | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | 0.0039 (0.967)       | 0.0088 (0.902)     | —                        |
| margin-rating             | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | -0.0003 (0.852)      | 0.0180 (0.253)     | —                        |
| efficiency                | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0034 (0.922)       | 0.0093 (0.852)     | —                        |
| efficiency                | kickoff − 24 h | favourite band (market) | 60–70           | 283   | 0.0074 (0.967)       | 0.0061 (0.922)     | —                        |
| efficiency                | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0037 (0.922)       | 0.0177 (0.674)     | —                        |
| efficiency                | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0039 (0.515)      | 0.0469 (0.039)     | **market more reliable** |
| efficiency                | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0035 (0.967)       | 0.0173 (0.108)     | —                        |
| efficiency                | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0034 (0.966)       | 0.0175 (0.106)     | —                        |
| efficiency                | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0033 (0.962)       | 0.0178 (0.108)     | —                        |
| efficiency                | kickoff − 24 h | short rest              | short rest      | 30    | 0.0055 (0.922)       | 0.0105 (0.922)     | —                        |
| efficiency                | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0046 (0.922)       | 0.0256 (0.355)     | —                        |
| efficiency                | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | 0.0025 (0.922)       | 0.0184 (0.457)     | —                        |
| efficiency                | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0033 (0.928)       | 0.0113 (0.658)     | —                        |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0034 (0.936)       | 0.0110 (0.890)     | —                        |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 60–70           | 283   | 0.0015 (0.922)       | 0.0193 (0.535)     | —                        |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0022 (0.922)       | 0.0207 (0.647)     | —                        |
| team-stats-logistic       | kickoff − 24 h | favourite band (market) | 80+             | 169   | 0.0001 (0.905)       | 0.0498 (0.083)     | —                        |
| team-stats-logistic       | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0019 (0.959)       | 0.0236 (0.074)     | —                        |
| team-stats-logistic       | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0019 (0.957)       | 0.0234 (0.074)     | —                        |
| team-stats-logistic       | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0019 (0.954)       | 0.0235 (0.080)     | —                        |
| team-stats-logistic       | kickoff − 24 h | short rest              | short rest      | 30    | 0.0032 (0.922)       | 0.0208 (0.922)     | —                        |
| team-stats-logistic       | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0038 (0.936)       | 0.0204 (0.620)     | —                        |
| team-stats-logistic       | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | 0.0007 (0.922)       | 0.0284 (0.253)     | —                        |
| team-stats-logistic       | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0016 (0.922)       | 0.0211 (0.313)     | —                        |
| elo                       | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0022 (0.922)       | 0.0058 (0.922)     | —                        |
| elo                       | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0004 (0.851)      | 0.0213 (0.286)     | —                        |
| elo                       | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0014 (0.922)       | 0.0168 (0.674)     | —                        |
| elo                       | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0002 (0.866)      | 0.0268 (0.240)     | —                        |
| elo                       | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0007 (0.922)       | 0.0177 (0.082)     | —                        |
| elo                       | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0007 (0.922)       | 0.0175 (0.082)     | —                        |
| elo                       | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0006 (0.922)       | 0.0178 (0.082)     | —                        |
| elo                       | kickoff − 24 h | short rest              | short rest      | 30    | 0.0031 (0.922)       | 0.0073 (0.922)     | —                        |
| elo                       | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0014 (0.922)       | 0.0205 (0.427)     | —                        |
| elo                       | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0003 (0.852)      | 0.0229 (0.285)     | —                        |
| elo                       | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0011 (0.922)       | 0.0107 (0.639)     | —                        |
| qb                        | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0021 (0.922)       | 0.0058 (0.922)     | —                        |
| qb                        | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0004 (0.851)      | 0.0213 (0.286)     | —                        |
| qb                        | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0014 (0.922)       | 0.0169 (0.674)     | —                        |
| qb                        | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0002 (0.862)      | 0.0268 (0.240)     | —                        |
| qb                        | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0007 (0.922)       | 0.0177 (0.082)     | —                        |
| qb                        | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0007 (0.922)       | 0.0175 (0.082)     | —                        |
| qb                        | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0006 (0.922)       | 0.0178 (0.082)     | —                        |
| qb                        | kickoff − 24 h | short rest              | short rest      | 30    | 0.0029 (0.922)       | 0.0074 (0.922)     | —                        |
| qb                        | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0014 (0.922)       | 0.0205 (0.427)     | —                        |
| qb                        | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0003 (0.852)      | 0.0229 (0.285)     | —                        |
| qb                        | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0011 (0.922)       | 0.0107 (0.639)     | —                        |
| injury                    | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0020 (0.922)       | 0.0058 (0.922)     | —                        |
| injury                    | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0004 (0.851)      | 0.0213 (0.286)     | —                        |
| injury                    | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0013 (0.922)       | 0.0168 (0.674)     | —                        |
| injury                    | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0002 (0.858)      | 0.0268 (0.240)     | —                        |
| injury                    | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0006 (0.922)       | 0.0177 (0.082)     | —                        |
| injury                    | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0006 (0.922)       | 0.0175 (0.082)     | —                        |
| injury                    | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0006 (0.922)       | 0.0178 (0.082)     | —                        |
| injury                    | kickoff − 24 h | short rest              | short rest      | 30    | 0.0027 (0.922)       | 0.0073 (0.922)     | —                        |
| injury                    | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0013 (0.922)       | 0.0205 (0.427)     | —                        |
| injury                    | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0003 (0.852)      | 0.0229 (0.285)     | —                        |
| injury                    | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0010 (0.922)       | 0.0107 (0.639)     | —                        |
| rest                      | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0009 (0.922)       | 0.0111 (0.802)     | —                        |
| rest                      | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0004 (0.844)      | 0.0223 (0.285)     | —                        |
| rest                      | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0021 (0.928)       | 0.0120 (0.852)     | —                        |
| rest                      | kickoff − 24 h | favourite band (market) | 80+             | 169   | 0.0002 (0.919)       | 0.0246 (0.286)     | —                        |
| rest                      | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0007 (0.922)       | 0.0174 (0.084)     | —                        |
| rest                      | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0007 (0.922)       | 0.0174 (0.083)     | —                        |
| rest                      | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0006 (0.922)       | 0.0179 (0.083)     | —                        |
| rest                      | kickoff − 24 h | short rest              | short rest      | 30    | 0.0035 (0.922)       | 0.0035 (0.955)     | —                        |
| rest                      | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0016 (0.922)       | 0.0194 (0.505)     | —                        |
| rest                      | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0007 (0.789)      | 0.0247 (0.240)     | —                        |
| rest                      | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0012 (0.922)       | 0.0097 (0.706)     | —                        |
| home                      | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0008 (0.922)       | 0.0062 (0.922)     | —                        |
| home                      | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0012 (0.674)      | 0.0210 (0.301)     | —                        |
| home                      | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0020 (0.926)       | 0.0168 (0.674)     | —                        |
| home                      | kickoff − 24 h | favourite band (market) | 80+             | 169   | 0.0001 (0.909)       | 0.0274 (0.237)     | —                        |
| home                      | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0004 (0.922)       | 0.0178 (0.082)     | —                        |
| home                      | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0003 (0.922)       | 0.0176 (0.082)     | —                        |
| home                      | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0002 (0.922)       | 0.0180 (0.082)     | —                        |
| home                      | kickoff − 24 h | short rest              | short rest      | 30    | 0.0033 (0.922)       | 0.0073 (0.922)     | —                        |
| home                      | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0017 (0.922)       | 0.0205 (0.427)     | —                        |
| home                      | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0012 (0.674)      | 0.0232 (0.285)     | —                        |
| home                      | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0007 (0.922)       | 0.0107 (0.639)     | —                        |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0018 (0.922)       | 0.0069 (0.922)     | —                        |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0005 (0.852)      | 0.0203 (0.338)     | —                        |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0025 (0.925)       | 0.0171 (0.674)     | —                        |
| v_adjustments             | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0001 (0.890)      | 0.0288 (0.209)     | —                        |
| v_adjustments             | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0009 (0.922)       | 0.0181 (0.082)     | —                        |
| v_adjustments             | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0009 (0.922)       | 0.0179 (0.082)     | —                        |
| v_adjustments             | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0008 (0.922)       | 0.0182 (0.082)     | —                        |
| v_adjustments             | kickoff − 24 h | short rest              | short rest      | 30    | 0.0042 (0.922)       | 0.0074 (0.922)     | —                        |
| v_adjustments             | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0022 (0.922)       | 0.0205 (0.427)     | —                        |
| v_adjustments             | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0007 (0.811)      | 0.0237 (0.277)     | —                        |
| v_adjustments             | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0015 (0.922)       | 0.0109 (0.639)     | —                        |
| v_current                 | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0011 (0.965)       | -0.0102 (0.852)    | —                        |
| v_current                 | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0001 (0.852)      | 0.0195 (0.598)     | —                        |
| v_current                 | kickoff − 24 h | favourite band (market) | 70–80           | 223   | -0.0003 (0.736)      | 0.0574 (0.086)     | —                        |
| v_current                 | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0001 (0.852)      | 0.1085 (0.012)     | **market more reliable** |
| v_current                 | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0001 (0.922)       | 0.0398 (0.012)     | **market more reliable** |
| v_current                 | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0001 (0.922)       | 0.0387 (0.012)     | **market more reliable** |
| v_current                 | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0001 (0.922)       | 0.0383 (0.012)     | **market more reliable** |
| v_current                 | kickoff − 24 h | short rest              | short rest      | 30    | 0.0011 (0.922)       | 0.0518 (0.764)     | —                        |
| v_current                 | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0002 (0.922)       | 0.0615 (0.056)     | —                        |
| v_current                 | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0000 (0.870)      | 0.0265 (0.373)     | —                        |
| v_current                 | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0003 (0.922)       | 0.0342 (0.130)     | —                        |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0051 (0.982)       | -0.0065 (0.922)    | —                        |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 60–70           | 283   | 0.0012 (0.922)       | 0.0252 (0.427)     | —                        |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 70–80           | 223   | -0.0011 (0.736)      | 0.0579 (0.081)     | —                        |
| v_fix_structural          | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0015 (0.681)      | 0.0558 (0.055)     | —                        |
| v_fix_structural          | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0009 (0.922)       | 0.0328 (0.030)     | **market more reliable** |
| v_fix_structural          | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0010 (0.922)       | 0.0315 (0.030)     | **market more reliable** |
| v_fix_structural          | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0008 (0.922)       | 0.0326 (0.030)     | **market more reliable** |
| v_fix_structural          | kickoff − 24 h | short rest              | short rest      | 30    | 0.0065 (0.959)       | 0.0019 (0.973)     | —                        |
| v_fix_structural          | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0011 (0.922)       | 0.0537 (0.082)     | —                        |
| v_fix_structural          | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | 0.0007 (0.922)       | 0.0270 (0.362)     | —                        |
| v_fix_structural          | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0013 (0.922)       | 0.0206 (0.362)     | —                        |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0023 (0.922)       | 0.0038 (0.922)     | —                        |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0012 (0.736)      | 0.0309 (0.235)     | —                        |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0009 (0.922)       | 0.0326 (0.278)     | —                        |
| v_fix_structural_platt    | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0005 (0.852)      | 0.0430 (0.115)     | —                        |
| v_fix_structural_platt    | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0004 (0.922)       | 0.0275 (0.030)     | **market more reliable** |
| v_fix_structural_platt    | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0003 (0.922)       | 0.0271 (0.030)     | **market more reliable** |
| v_fix_structural_platt    | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0000 (0.902)       | 0.0284 (0.030)     | **market more reliable** |
| v_fix_structural_platt    | kickoff − 24 h | short rest              | short rest      | 30    | 0.0085 (0.967)       | -0.0122 (0.922)    | —                        |
| v_fix_structural_platt    | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0025 (0.922)       | 0.0413 (0.182)     | —                        |
| v_fix_structural_platt    | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0016 (0.674)      | 0.0288 (0.240)     | —                        |
| v_fix_structural_platt    | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0005 (0.922)       | 0.0159 (0.443)     | —                        |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0039 (0.928)       | 0.0031 (0.926)     | —                        |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 60–70           | 283   | -0.0010 (0.825)      | 0.0309 (0.235)     | —                        |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 70–80           | 223   | 0.0021 (0.922)       | 0.0319 (0.285)     | —                        |
| v_fix_structural_beta     | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0005 (0.862)      | 0.0452 (0.113)     | —                        |
| v_fix_structural_beta     | kickoff − 24 h | QB change               | no QB change    | 882   | 0.0011 (0.922)       | 0.0276 (0.030)     | **market more reliable** |
| v_fix_structural_beta     | kickoff − 24 h | injury load             | normal injuries | 890   | 0.0011 (0.922)       | 0.0272 (0.030)     | **market more reliable** |
| v_fix_structural_beta     | kickoff − 24 h | short rest              | normal rest     | 860   | 0.0007 (0.922)       | 0.0285 (0.030)     | **market more reliable** |
| v_fix_structural_beta     | kickoff − 24 h | short rest              | short rest      | 30    | 0.0118 (0.967)       | -0.0114 (0.922)    | —                        |
| v_fix_structural_beta     | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0040 (0.922)       | 0.0416 (0.182)     | —                        |
| v_fix_structural_beta     | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0015 (0.758)      | 0.0291 (0.240)     | —                        |
| v_fix_structural_beta     | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | 0.0013 (0.922)       | 0.0158 (0.457)     | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 50–60           | 215   | 0.0004 (0.922)       | 0.0215 (0.698)     | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 60–70           | 283   | 0.0001 (0.910)       | 0.0549 (0.056)     | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 70–80           | 223   | -0.0002 (0.788)      | 0.0549 (0.082)     | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | favourite band (market) | 80+             | 169   | -0.0017 (0.736)      | 0.1761 (0.286)     | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | QB change               | no QB change    | 882   | -0.0003 (0.801)      | 0.0708 (0.030)     | **market more reliable** |
| v_fix_structural_isotonic | kickoff − 24 h | injury load             | normal injuries | 890   | -0.0003 (0.801)      | 0.0699 (0.030)     | **market more reliable** |
| v_fix_structural_isotonic | kickoff − 24 h | short rest              | normal rest     | 860   | -0.0004 (0.736)      | 0.0725 (0.030)     | **market more reliable** |
| v_fix_structural_isotonic | kickoff − 24 h | short rest              | short rest      | 30    | 0.0034 (0.959)       | -0.0051 (0.954)    | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | stage                   | early (wk 1–6)  | 234   | 0.0006 (0.922)       | 0.0509 (0.115)     | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | stage                   | late (wk 13+)   | 308   | -0.0007 (0.761)      | 0.0949 (0.136)     | —                        |
| v_fix_structural_isotonic | kickoff − 24 h | stage                   | mid (wk 7–12)   | 348   | -0.0005 (0.792)      | 0.0605 (0.330)     | —                        |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0021 (0.922)       | 0.0079 (0.922)     | —                        |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | 0.0017 (0.922)       | 0.0148 (0.674)     | —                        |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0010 (0.922)       | 0.0216 (0.514)     | —                        |
| margin-rating             | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0000 (0.890)      | 0.0272 (0.285)     | —                        |
| margin-rating             | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0045 (0.286)      | 0.0652 (0.030)     | **market more reliable** |
| margin-rating             | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0027 (0.984)       | 0.0053 (0.870)     | —                        |
| margin-rating             | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0013 (0.928)       | 0.0172 (0.109)     | —                        |
| margin-rating             | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0012 (0.925)       | 0.0173 (0.113)     | —                        |
| margin-rating             | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0035 (0.922)       | 0.0136 (0.922)     | —                        |
| margin-rating             | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0010 (0.922)       | 0.0275 (0.285)     | —                        |
| margin-rating             | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | 0.0033 (0.966)       | 0.0091 (0.890)     | —                        |
| margin-rating             | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | -0.0003 (0.852)      | 0.0175 (0.279)     | —                        |
| efficiency                | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0036 (0.922)       | 0.0089 (0.870)     | —                        |
| efficiency                | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | 0.0073 (0.967)       | 0.0064 (0.922)     | —                        |
| efficiency                | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0038 (0.922)       | 0.0176 (0.674)     | —                        |
| efficiency                | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0039 (0.510)      | 0.0470 (0.039)     | **market more reliable** |
| efficiency                | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0054 (0.505)      | 0.0639 (0.030)     | **market more reliable** |
| efficiency                | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0056 (0.994)       | 0.0060 (0.851)     | —                        |
| efficiency                | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0034 (0.966)       | 0.0175 (0.107)     | —                        |
| efficiency                | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0033 (0.962)       | 0.0178 (0.108)     | —                        |
| efficiency                | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0056 (0.922)       | 0.0103 (0.922)     | —                        |
| efficiency                | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0046 (0.922)       | 0.0259 (0.349)     | —                        |
| efficiency                | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | 0.0025 (0.922)       | 0.0184 (0.457)     | —                        |
| efficiency                | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0033 (0.928)       | 0.0111 (0.674)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0034 (0.936)       | 0.0110 (0.890)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | 0.0015 (0.922)       | 0.0193 (0.535)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0022 (0.922)       | 0.0207 (0.647)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | favourite band (market) | 80+             | 169   | 0.0001 (0.905)       | 0.0498 (0.083)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0061 (0.169)      | 0.0806 (0.012)     | **market more reliable** |
| team-stats-logistic       | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0039 (0.994)       | 0.0093 (0.730)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0019 (0.957)       | 0.0234 (0.074)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0019 (0.954)       | 0.0235 (0.080)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0032 (0.922)       | 0.0208 (0.922)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0038 (0.936)       | 0.0204 (0.620)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | 0.0007 (0.922)       | 0.0284 (0.253)     | —                        |
| team-stats-logistic       | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0016 (0.922)       | 0.0211 (0.313)     | —                        |
| elo                       | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0022 (0.922)       | 0.0058 (0.922)     | —                        |
| elo                       | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0004 (0.851)      | 0.0213 (0.286)     | —                        |
| elo                       | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0014 (0.922)       | 0.0168 (0.674)     | —                        |
| elo                       | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0002 (0.866)      | 0.0268 (0.240)     | —                        |
| elo                       | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0006 (0.850)      | 0.0469 (0.117)     | —                        |
| elo                       | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0011 (0.922)       | 0.0102 (0.427)     | —                        |
| elo                       | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0007 (0.922)       | 0.0175 (0.082)     | —                        |
| elo                       | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0006 (0.922)       | 0.0178 (0.082)     | —                        |
| elo                       | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0031 (0.922)       | 0.0073 (0.922)     | —                        |
| elo                       | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0014 (0.922)       | 0.0205 (0.427)     | —                        |
| elo                       | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0003 (0.852)      | 0.0229 (0.285)     | —                        |
| elo                       | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0011 (0.922)       | 0.0107 (0.639)     | —                        |
| qb                        | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0024 (0.959)       | -0.0011 (0.959)    | —                        |
| qb                        | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0008 (0.698)      | 0.0220 (0.240)     | —                        |
| qb                        | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0013 (0.922)       | 0.0143 (0.761)     | —                        |
| qb                        | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0006 (0.773)      | 0.0269 (0.190)     | —                        |
| qb                        | kickoff − 1 h  | QB change               | QB change       | 177   | 0.0016 (0.922)       | 0.0235 (0.536)     | —                        |
| qb                        | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0003 (0.922)       | 0.0134 (0.228)     | —                        |
| qb                        | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0005 (0.922)       | 0.0154 (0.108)     | —                        |
| qb                        | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0004 (0.922)       | 0.0158 (0.108)     | —                        |
| qb                        | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0029 (0.922)       | 0.0036 (0.954)     | —                        |
| qb                        | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0000 (0.902)       | 0.0266 (0.237)     | —                        |
| qb                        | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | 0.0004 (0.922)       | 0.0139 (0.620)     | —                        |
| qb                        | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0010 (0.922)       | 0.0092 (0.736)     | —                        |
| injury                    | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0015 (0.922)       | 0.0058 (0.922)     | —                        |
| injury                    | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0004 (0.836)      | 0.0213 (0.286)     | —                        |
| injury                    | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0010 (0.922)       | 0.0168 (0.674)     | —                        |
| injury                    | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0002 (0.852)      | 0.0268 (0.240)     | —                        |
| injury                    | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0006 (0.804)      | 0.0469 (0.117)     | —                        |
| injury                    | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0007 (0.922)       | 0.0102 (0.427)     | —                        |
| injury                    | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0005 (0.922)       | 0.0175 (0.082)     | —                        |
| injury                    | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0004 (0.922)       | 0.0178 (0.082)     | —                        |
| injury                    | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0022 (0.922)       | 0.0073 (0.922)     | —                        |
| injury                    | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0010 (0.922)       | 0.0205 (0.427)     | —                        |
| injury                    | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0003 (0.851)      | 0.0229 (0.285)     | —                        |
| injury                    | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0008 (0.922)       | 0.0107 (0.639)     | —                        |
| rest                      | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0009 (0.922)       | 0.0111 (0.802)     | —                        |
| rest                      | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0004 (0.844)      | 0.0223 (0.285)     | —                        |
| rest                      | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0021 (0.928)       | 0.0120 (0.852)     | —                        |
| rest                      | kickoff − 1 h  | favourite band (market) | 80+             | 169   | 0.0002 (0.919)       | 0.0246 (0.286)     | —                        |
| rest                      | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0002 (0.866)      | 0.0460 (0.140)     | —                        |
| rest                      | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0009 (0.922)       | 0.0103 (0.426)     | —                        |
| rest                      | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0007 (0.922)       | 0.0174 (0.083)     | —                        |
| rest                      | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0006 (0.922)       | 0.0179 (0.083)     | —                        |
| rest                      | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0035 (0.922)       | 0.0035 (0.955)     | —                        |
| rest                      | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0016 (0.922)       | 0.0194 (0.505)     | —                        |
| rest                      | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0007 (0.789)      | 0.0247 (0.240)     | —                        |
| rest                      | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0012 (0.922)       | 0.0097 (0.706)     | —                        |
| home                      | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0008 (0.922)       | 0.0062 (0.922)     | —                        |
| home                      | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0012 (0.674)      | 0.0210 (0.301)     | —                        |
| home                      | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0020 (0.926)       | 0.0168 (0.674)     | —                        |
| home                      | kickoff − 1 h  | favourite band (market) | 80+             | 169   | 0.0001 (0.909)       | 0.0274 (0.237)     | —                        |
| home                      | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0007 (0.826)      | 0.0475 (0.115)     | —                        |
| home                      | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0006 (0.922)       | 0.0102 (0.427)     | —                        |
| home                      | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0003 (0.922)       | 0.0176 (0.082)     | —                        |
| home                      | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0002 (0.922)       | 0.0180 (0.082)     | —                        |
| home                      | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0033 (0.922)       | 0.0073 (0.922)     | —                        |
| home                      | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0017 (0.922)       | 0.0205 (0.427)     | —                        |
| home                      | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0012 (0.674)      | 0.0232 (0.285)     | —                        |
| home                      | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0007 (0.922)       | 0.0107 (0.639)     | —                        |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0028 (0.936)       | -0.0005 (0.977)    | —                        |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0011 (0.711)      | 0.0211 (0.275)     | —                        |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0024 (0.928)       | 0.0151 (0.736)     | —                        |
| v_adjustments             | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0007 (0.811)      | 0.0278 (0.164)     | —                        |
| v_adjustments             | kickoff − 1 h  | QB change               | QB change       | 177   | 0.0022 (0.922)       | 0.0247 (0.499)     | —                        |
| v_adjustments             | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0004 (0.922)       | 0.0134 (0.231)     | —                        |
| v_adjustments             | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0008 (0.922)       | 0.0157 (0.107)     | —                        |
| v_adjustments             | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0006 (0.922)       | 0.0161 (0.106)     | —                        |
| v_adjustments             | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0046 (0.922)       | 0.0029 (0.959)     | —                        |
| v_adjustments             | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0004 (0.922)       | 0.0262 (0.238)     | —                        |
| v_adjustments             | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | 0.0001 (0.910)       | 0.0151 (0.545)     | —                        |
| v_adjustments             | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0016 (0.922)       | 0.0090 (0.742)     | —                        |
| v_current                 | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0011 (0.965)       | -0.0102 (0.852)    | —                        |
| v_current                 | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0001 (0.852)      | 0.0195 (0.598)     | —                        |
| v_current                 | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | -0.0003 (0.736)      | 0.0574 (0.086)     | —                        |
| v_current                 | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0001 (0.852)      | 0.1085 (0.012)     | **market more reliable** |
| v_current                 | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0001 (0.852)      | 0.0703 (0.056)     | —                        |
| v_current                 | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0002 (0.922)       | 0.0309 (0.069)     | —                        |
| v_current                 | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0001 (0.922)       | 0.0387 (0.012)     | **market more reliable** |
| v_current                 | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0001 (0.922)       | 0.0383 (0.012)     | **market more reliable** |
| v_current                 | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0011 (0.922)       | 0.0518 (0.764)     | —                        |
| v_current                 | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0002 (0.922)       | 0.0615 (0.056)     | —                        |
| v_current                 | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0000 (0.870)      | 0.0265 (0.373)     | —                        |
| v_current                 | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0003 (0.922)       | 0.0342 (0.130)     | —                        |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0051 (0.982)       | -0.0065 (0.922)    | —                        |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | 0.0012 (0.922)       | 0.0252 (0.427)     | —                        |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | -0.0011 (0.736)      | 0.0579 (0.081)     | —                        |
| v_fix_structural          | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0015 (0.681)      | 0.0558 (0.055)     | —                        |
| v_fix_structural          | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0006 (0.850)      | 0.0692 (0.080)     | —                        |
| v_fix_structural          | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0014 (0.928)       | 0.0222 (0.141)     | —                        |
| v_fix_structural          | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0010 (0.922)       | 0.0315 (0.030)     | **market more reliable** |
| v_fix_structural          | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0008 (0.922)       | 0.0326 (0.030)     | **market more reliable** |
| v_fix_structural          | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0065 (0.959)       | 0.0019 (0.973)     | —                        |
| v_fix_structural          | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0011 (0.922)       | 0.0537 (0.082)     | —                        |
| v_fix_structural          | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | 0.0007 (0.922)       | 0.0270 (0.362)     | —                        |
| v_fix_structural          | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0013 (0.922)       | 0.0206 (0.362)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0023 (0.922)       | 0.0038 (0.922)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0012 (0.736)      | 0.0309 (0.235)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0009 (0.922)       | 0.0326 (0.278)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0005 (0.852)      | 0.0430 (0.115)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | QB change               | QB change       | 177   | -0.0005 (0.852)      | 0.0618 (0.082)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0005 (0.922)       | 0.0184 (0.190)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0003 (0.922)       | 0.0271 (0.030)     | **market more reliable** |
| v_fix_structural_platt    | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0000 (0.902)       | 0.0284 (0.030)     | **market more reliable** |
| v_fix_structural_platt    | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0085 (0.967)       | -0.0122 (0.922)    | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0025 (0.922)       | 0.0413 (0.182)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0016 (0.674)      | 0.0288 (0.240)     | —                        |
| v_fix_structural_platt    | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0005 (0.922)       | 0.0159 (0.443)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0039 (0.928)       | 0.0031 (0.926)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | -0.0010 (0.825)      | 0.0309 (0.235)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | 0.0021 (0.922)       | 0.0319 (0.285)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0005 (0.862)      | 0.0452 (0.113)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | QB change               | QB change       | 177   | 0.0002 (0.910)       | 0.0607 (0.082)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | QB change               | no QB change    | 713   | 0.0013 (0.922)       | 0.0189 (0.183)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | injury load             | normal injuries | 890   | 0.0011 (0.922)       | 0.0272 (0.030)     | **market more reliable** |
| v_fix_structural_beta     | kickoff − 1 h  | short rest              | normal rest     | 860   | 0.0007 (0.922)       | 0.0285 (0.030)     | **market more reliable** |
| v_fix_structural_beta     | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0118 (0.967)       | -0.0114 (0.922)    | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0040 (0.922)       | 0.0416 (0.182)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0015 (0.758)      | 0.0291 (0.240)     | —                        |
| v_fix_structural_beta     | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | 0.0013 (0.922)       | 0.0158 (0.457)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 50–60           | 215   | 0.0004 (0.922)       | 0.0215 (0.698)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 60–70           | 283   | 0.0001 (0.910)       | 0.0549 (0.056)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 70–80           | 223   | -0.0002 (0.788)      | 0.0549 (0.082)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | favourite band (market) | 80+             | 169   | -0.0017 (0.736)      | 0.1761 (0.286)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | QB change               | QB change       | 177   | 0.0008 (0.922)       | 0.0855 (0.033)     | **market more reliable** |
| v_fix_structural_isotonic | kickoff − 1 h  | QB change               | no QB change    | 713   | -0.0005 (0.698)      | 0.0660 (0.082)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | injury load             | normal injuries | 890   | -0.0003 (0.801)      | 0.0699 (0.030)     | **market more reliable** |
| v_fix_structural_isotonic | kickoff − 1 h  | short rest              | normal rest     | 860   | -0.0004 (0.736)      | 0.0725 (0.030)     | **market more reliable** |
| v_fix_structural_isotonic | kickoff − 1 h  | short rest              | short rest      | 30    | 0.0034 (0.959)       | -0.0051 (0.954)    | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | stage                   | early (wk 1–6)  | 234   | 0.0006 (0.922)       | 0.0509 (0.115)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | stage                   | late (wk 13+)   | 308   | -0.0007 (0.761)      | 0.0949 (0.136)     | —                        |
| v_fix_structural_isotonic | kickoff − 1 h  | stage                   | mid (wk 7–12)   | 348   | -0.0005 (0.792)      | 0.0605 (0.330)     | —                        |

42 segment cells had fewer than 30 games with a market and were not tested.

## Economic check — illustrative only, never evidence of an edge

Kickoff − 1 h forecasts, flat one-unit stakes at the closing moneyline (vig included), a bet when the expected profit after fees exceeds 3% of the stake.

| Candidate                 | Fee on winnings | Games | Bets | Hit rate | Profit (units) | Return per unit staked [95%] |
| ------------------------- | --------------- | ----- | ---- | -------- | -------------- | ---------------------------- |
| margin-rating             | 0.0%            | 890   | 727  | 34.5%    | 11.8           | 1.6% [-10.5%, 13.3%]         |
| margin-rating             | 2.0%            | 890   | 702  | 33.8%    | -3.9           | -0.6% [-12.0%, 10.7%]        |
| efficiency                | 0.0%            | 890   | 733  | 35.1%    | 25.1           | 3.4% [-8.0%, 15.2%]          |
| efficiency                | 2.0%            | 890   | 702  | 34.9%    | 21.1           | 3.0% [-8.3%, 14.4%]          |
| team-stats-logistic       | 0.0%            | 890   | 731  | 35.4%    | 1.4            | 0.2% [-11.0%, 11.9%]         |
| team-stats-logistic       | 2.0%            | 890   | 704  | 35.1%    | -13.2          | -1.9% [-13.5%, 10.3%]        |
| elo                       | 0.0%            | 890   | 706  | 36.5%    | 26.1           | 3.7% [-7.3%, 15.3%]          |
| elo                       | 2.0%            | 890   | 670  | 36.0%    | 8.5            | 1.3% [-10.5%, 13.1%]         |
| qb                        | 0.0%            | 890   | 707  | 36.4%    | 3.9            | 0.6% [-11.1%, 12.8%]         |
| qb                        | 2.0%            | 890   | 673  | 35.8%    | -5.8           | -0.9% [-12.5%, 10.9%]        |
| injury                    | 0.0%            | 890   | 706  | 36.5%    | 26.1           | 3.7% [-7.3%, 15.3%]          |
| injury                    | 2.0%            | 890   | 670  | 36.0%    | 8.5            | 1.3% [-10.5%, 13.1%]         |
| rest                      | 0.0%            | 890   | 695  | 37.7%    | 20.5           | 3.0% [-8.6%, 15.5%]          |
| rest                      | 2.0%            | 890   | 650  | 37.4%    | 11.4           | 1.8% [-9.5%, 13.3%]          |
| home                      | 0.0%            | 890   | 707  | 36.5%    | 25.1           | 3.5% [-8.5%, 14.9%]          |
| home                      | 2.0%            | 890   | 671  | 35.9%    | 7.5            | 1.1% [-11.0%, 12.7%]         |
| v_adjustments             | 0.0%            | 890   | 702  | 36.8%    | 2.8            | 0.4% [-10.8%, 12.4%]         |
| v_adjustments             | 2.0%            | 890   | 671  | 35.9%    | -11.5          | -1.7% [-12.6%, 9.8%]         |
| v_current                 | 0.0%            | 890   | 808  | 34.2%    | 46.1           | 5.7% [-5.3%, 17.4%]          |
| v_current                 | 2.0%            | 890   | 799  | 34.2%    | 37.6           | 4.7% [-6.5%, 15.7%]          |
| v_fix_structural          | 0.0%            | 890   | 770  | 37.7%    | 0.9            | 0.1% [-9.9%, 11.0%]          |
| v_fix_structural          | 2.0%            | 890   | 748  | 37.6%    | -6.9           | -0.9% [-11.6%, 10.2%]        |
| v_fix_structural_platt    | 0.0%            | 890   | 708  | 37.3%    | -8.2           | -1.2% [-11.9%, 10.1%]        |
| v_fix_structural_platt    | 2.0%            | 890   | 677  | 37.5%    | -6.3           | -0.9% [-11.5%, 10.7%]        |
| v_fix_structural_beta     | 0.0%            | 890   | 708  | 37.6%    | -3.0           | -0.4% [-11.8%, 10.6%]        |
| v_fix_structural_beta     | 2.0%            | 890   | 689  | 37.3%    | -11.5          | -1.7% [-12.8%, 10.0%]        |
| v_fix_structural_isotonic | 0.0%            | 890   | 754  | 41.6%    | -43.5          | -5.8% [-15.5%, 3.9%]         |
| v_fix_structural_isotonic | 2.0%            | 890   | 729  | 41.7%    | -47.2          | -6.5% [-15.8%, 3.2%]         |
