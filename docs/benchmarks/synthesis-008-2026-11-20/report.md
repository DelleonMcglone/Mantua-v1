# Task 008 — synthesis engine evaluation (synthesis-008-2026-11-20)

Gate report: `docs/benchmarks/vault-007-2026-11-19/run.json`. Out-of-sample forecasts: Task 007's development set (walk-forward from 2016, forecasting 2021–2025). Nested walk-forward folds 2023, 2024, 2025; methods chosen on 2023–2024 only; 2025 never used for any choice. Decision-time market: Odds API consensus (median, proportional no-vig) at the decision time, 285 of 285 2025 games at kickoff − 1 h and 285 at − 24 h; 18581 consensus rows read. Seed 20261119, 2000 bootstrap resamples for intervals, 200 weight refits per fold.

## The answer

- **kickoff − 24 h**: no eligible model, so the synthesis is the market consensus. Shadow mode: recommended (calibration slope interval includes 1; not worse than the market on log loss). The rule is met only because the synthesis is the market: shadow mode would record the market under the engine's version and adds nothing yet. Production version `syn-d7f22b1bb39d`.
  Diagnostic, not evidence: with the nine walk-forward candidates admitted (gate off), shrunk stacking's log loss minus the market's on 2025 (held out, never used for a choice) is -0.0022 [-0.0065, 0.0019].
- **kickoff − 1 h**: no eligible model, so the synthesis is the market consensus. Shadow mode: recommended (calibration slope interval includes 1; not worse than the market on log loss). The rule is met only because the synthesis is the market: shadow mode would record the market under the engine's version and adds nothing yet. Production version `syn-d59e79ed6c19`.
  Diagnostic, not evidence: with the nine walk-forward candidates admitted (gate off), shrunk stacking's log loss minus the market's on 2025 (held out, never used for a choice) is -0.0024 [-0.0064, 0.0016].

## kickoff − 24 h

### Inclusion gate

**No candidate is eligible** at kickoff − 24 h: the synthesis is the market consensus.

| Candidate                 | Excluded because                                                                |
| ------------------------- | ------------------------------------------------------------------------------- |
| efficiency                | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| elo                       | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| home                      | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| injury                    | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| margin-rating             | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| qb                        | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| rest                      | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| team-stats-logistic       | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| v_adjustments             | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| v_current                 | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural          | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural_beta     | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural_isotonic | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural_platt    | 007 verdict at kickoff − 24 h: "market is more reliable" (vault-007-2026-11-19) |

### Method comparison

Admitted for the study (gate off, diagnostic only): efficiency, elo, home, injury, margin-rating, qb, rest, team-stats-logistic, v_adjustments. The five Task 003 versions are left out: their weights were selected on 2020–2022 or 2026, so they have no out-of-sample record to fit on.

| Method                 | Log loss, 2023–2024 folds | Paired Δ vs winner [95% CI] |            |
| ---------------------- | ------------------------- | --------------------------- | ---------- |
| market only            | 0.6081                    | winner                      | **chosen** |
| equal weights          | 0.6166                    | 0.0085 [0.0011, 0.0160]     |            |
| shrunk stacking        | 0.6084                    | 0.0003 [-0.0043, 0.0048]    |            |
| unregularized stacking | 0.6141                    | 0.0060 [-0.0017, 0.0139]    |            |

Winner by mean: market only. Chosen under the pre-registered rule: **market only**.

Fold weights (largest four by size):

| Test season | Method                 | Fitted on              | λ   | Weights                                                                                   |
| ----------- | ---------------------- | ---------------------- | --- | ----------------------------------------------------------------------------------------- |
| 2023        | unregularized stacking | 2021, 2022             | 0   | rest 1.248, v_adjustments -0.724, home 0.697, efficiency 0.419                            |
| 2023        | shrunk stacking        | 2021, 2022             | 10  | v_adjustments -0.128, team-stats-logistic -0.082, elo -0.076, home 0.075                  |
| 2024        | unregularized stacking | 2021, 2022, 2023       | 0   | rest 1.107, qb -0.682, v_adjustments -0.532, home 0.469                                   |
| 2024        | shrunk stacking        | 2021, 2022, 2023       | 10  | v_adjustments -0.166, elo -0.095, rest 0.074, home 0.069                                  |
| 2025        | unregularized stacking | 2021, 2022, 2023, 2024 | 0   | elo 0.961, v_adjustments -0.908, home 0.763, qb 0.577                                     |
| 2025        | shrunk stacking        | 2021, 2022, 2023, 2024 | 30  | v_adjustments -0.063, margin-rating -0.053, efficiency -0.049, team-stats-logistic -0.048 |

Weight swings between consecutive folds (|Δ| ≥ 0.25 or a sign flip):

| Method                 | Folds       | Model         | From   | To     | Flag         |
| ---------------------- | ----------- | ------------- | ------ | ------ | ------------ |
| unregularized stacking | 2023 → 2024 | efficiency    | 0.419  | 0.047  | large change |
| unregularized stacking | 2023 → 2024 | elo           | 0.414  | 0.139  | large change |
| unregularized stacking | 2023 → 2024 | qb            | 0.283  | -0.682 | sign flip    |
| unregularized stacking | 2024 → 2025 | efficiency    | 0.047  | -0.065 | sign flip    |
| unregularized stacking | 2024 → 2025 | elo           | 0.139  | 0.961  | large change |
| unregularized stacking | 2024 → 2025 | home          | 0.469  | 0.763  | large change |
| unregularized stacking | 2024 → 2025 | qb            | -0.682 | 0.577  | sign flip    |
| unregularized stacking | 2024 → 2025 | rest          | 1.107  | 0.221  | large change |
| unregularized stacking | 2024 → 2025 | v_adjustments | -0.532 | -0.908 | large change |
| shrunk stacking        | 2023 → 2024 | efficiency    | 0.046  | -0.025 | sign flip    |

### Held-out comparisons

#### 2025 (held out, never used for a choice)

Market: market (closing line). Best single model (chosen on each fold's training seasons): 2025: qb.

| Forecaster                                       | Games | Brier [95% CI]          | Log loss [95% CI]       | Slope [95% CI]    | ECE [95% CI]            | Δ log loss vs market      | Δ log loss vs best single  |
| ------------------------------------------------ | ----- | ----------------------- | ----------------------- | ----------------- | ----------------------- | ------------------------- | -------------------------- |
| synthesis (gate applied)                         | 284   | 0.2109 [0.1912, 0.2298] | 0.6070 [0.5631, 0.6493] | 1.01 [0.74, 1.36] | 0.0465 [0.0405, 0.1136] | 0.0000 [0.0000, 0.0000]   | -0.0212 [-0.0438, -0.0001] |
| market (closing line)                            | 284   | 0.2109 [0.1912, 0.2298] | 0.6070 [0.5631, 0.6493] | 1.01 [0.74, 1.36] | 0.0465 [0.0405, 0.1136] | 0.0000 [0.0000, 0.0000]   | -0.0212 [-0.0438, -0.0001] |
| recalibrated market (nine admitted, gate off)    | 284   | 0.2111 [0.1905, 0.2312] | 0.6072 [0.5604, 0.6520] | 0.94 [0.69, 1.27] | 0.0488 [0.0401, 0.1163] | 0.0002 [-0.0030, 0.0033]  | -0.0210 [-0.0449, 0.0013]  |
| equal weights (nine admitted, gate off)          | 284   | 0.2148 [0.1967, 0.2327] | 0.6174 [0.5768, 0.6571] | 1.07 [0.75, 1.48] | 0.0369 [0.0370, 0.1078] | 0.0104 [0.0013, 0.0202]   | -0.0108 [-0.0251, 0.0030]  |
| unregularized stacking (nine admitted, gate off) | 284   | 0.2105 [0.1898, 0.2305] | 0.6047 [0.5582, 0.6492] | 0.94 [0.69, 1.25] | 0.0669 [0.0460, 0.1276] | -0.0023 [-0.0092, 0.0050] | -0.0235 [-0.0515, 0.0021]  |
| shrunk stacking (nine admitted, gate off)        | 284   | 0.2103 [0.1900, 0.2300] | 0.6048 [0.5589, 0.6484] | 0.96 [0.71, 1.28] | 0.0315 [0.0363, 0.1046] | -0.0022 [-0.0065, 0.0019] | -0.0234 [-0.0499, 0.0010]  |
| best single model                                | 284   | 0.2191 [0.2012, 0.2377] | 0.6282 [0.5892, 0.6691] | 1.00 [0.66, 1.42] | 0.0311 [0.0357, 0.1064] | 0.0212 [0.0002, 0.0438]   | —                          |

Log loss by market favourite band (games):

| Forecaster                                       | 50–60       | 60–70       | 70–80       | 80+         |
| ------------------------------------------------ | ----------- | ----------- | ----------- | ----------- |
| synthesis (gate applied)                         | 0.6734 (95) | 0.7007 (84) | 0.5833 (66) | 0.2832 (39) |
| market (closing line)                            | 0.6734 (95) | 0.7007 (84) | 0.5833 (66) | 0.2832 (39) |
| recalibrated market (nine admitted, gate off)    | 0.6727 (95) | 0.7042 (84) | 0.5853 (66) | 0.2756 (39) |
| equal weights (nine admitted, gate off)          | 0.6786 (95) | 0.7023 (84) | 0.5946 (66) | 0.3245 (39) |
| unregularized stacking (nine admitted, gate off) | 0.6719 (95) | 0.7069 (84) | 0.5789 (66) | 0.2647 (39) |
| shrunk stacking (nine admitted, gate off)        | 0.6729 (95) | 0.7023 (84) | 0.5801 (66) | 0.2703 (39) |
| best single model                                | 0.6843 (95) | 0.7197 (84) | 0.5955 (66) | 0.3498 (39) |

Evidence flag (shrunk stacking, nine admitted, gate off): 36 of 284 games flagged (12.7%). Hit rate 0.750 [0.611, 0.889]; log loss vs market on flagged games -0.0113 [-0.0262, 0.0045] (negative: the synthesis was better).

#### 2023–2025 pooled (nested folds)

Market: market (closing line). Best single model (chosen on each fold's training seasons): 2023: efficiency; 2024: efficiency; 2025: qb.

| Forecaster                                       | Games | Brier [95% CI]          | Log loss [95% CI]       | Slope [95% CI]    | ECE [95% CI]            | Δ log loss vs market      | Δ log loss vs best single  |
| ------------------------------------------------ | ----- | ----------------------- | ----------------------- | ----------------- | ----------------------- | ------------------------- | -------------------------- |
| synthesis (gate applied)                         | 854   | 0.2102 [0.1995, 0.2204] | 0.6077 [0.5844, 0.6298] | 1.09 [0.91, 1.31] | 0.0250 [0.0218, 0.0655] | 0.0000 [0.0000, 0.0000]   | -0.0306 [-0.0439, -0.0172] |
| market (closing line)                            | 854   | 0.2102 [0.1995, 0.2204] | 0.6077 [0.5844, 0.6298] | 1.09 [0.91, 1.31] | 0.0250 [0.0218, 0.0655] | 0.0000 [0.0000, 0.0000]   | -0.0306 [-0.0439, -0.0172] |
| recalibrated market (nine admitted, gate off)    | 854   | 0.2105 [0.1996, 0.2207] | 0.6082 [0.5844, 0.6308] | 1.05 [0.88, 1.26] | 0.0301 [0.0234, 0.0685] | 0.0005 [-0.0011, 0.0020]  | -0.0301 [-0.0436, -0.0165] |
| equal weights (nine admitted, gate off)          | 854   | 0.2141 [0.2046, 0.2235] | 0.6169 [0.5959, 0.6374] | 1.16 [0.95, 1.40] | 0.0518 [0.0327, 0.0853] | 0.0091 [0.0037, 0.0149]   | -0.0215 [-0.0304, -0.0125] |
| unregularized stacking (nine admitted, gate off) | 854   | 0.2120 [0.2007, 0.2226] | 0.6110 [0.5858, 0.6350] | 0.97 [0.81, 1.16] | 0.0588 [0.0378, 0.0903] | 0.0033 [-0.0026, 0.0090]  | -0.0274 [-0.0448, -0.0110] |
| shrunk stacking (nine admitted, gate off)        | 854   | 0.2100 [0.1989, 0.2207] | 0.6072 [0.5821, 0.6309] | 1.01 [0.85, 1.21] | 0.0315 [0.0254, 0.0684] | -0.0006 [-0.0039, 0.0028] | -0.0312 [-0.0472, -0.0151] |
| best single model                                | 854   | 0.2238 [0.2144, 0.2333] | 0.6384 [0.6176, 0.6593] | 0.97 [0.76, 1.21] | 0.0261 [0.0218, 0.0675] | 0.0306 [0.0172, 0.0440]   | —                          |

Log loss by market favourite band (games):

| Forecaster                                       | 50–60        | 60–70        | 70–80        | 80+         |
| ------------------------------------------------ | ------------ | ------------ | ------------ | ----------- |
| synthesis (gate applied)                         | 0.6748 (310) | 0.6370 (264) | 0.5815 (191) | 0.3436 (89) |
| market (closing line)                            | 0.6748 (310) | 0.6370 (264) | 0.5815 (191) | 0.3436 (89) |
| recalibrated market (nine admitted, gate off)    | 0.6756 (310) | 0.6380 (264) | 0.5830 (191) | 0.3397 (89) |
| equal weights (nine admitted, gate off)          | 0.6837 (310) | 0.6422 (264) | 0.5936 (191) | 0.3588 (89) |
| unregularized stacking (nine admitted, gate off) | 0.6776 (310) | 0.6465 (264) | 0.5806 (191) | 0.3389 (89) |
| shrunk stacking (nine admitted, gate off)        | 0.6739 (310) | 0.6385 (264) | 0.5793 (191) | 0.3418 (89) |
| best single model                                | 0.7049 (310) | 0.6699 (264) | 0.6105 (191) | 0.3727 (89) |

Evidence flag (shrunk stacking, nine admitted, gate off): 45 of 854 games flagged (5.3%). Hit rate 0.689 [0.556, 0.822]; log loss vs market on flagged games -0.0098 [-0.0228, 0.0038] (negative: the synthesis was better).

#### 2025, decision-time market (Odds API consensus)

Market: market (decision-time consensus). Best single model (chosen on each fold's training seasons): 2025: qb.

| Forecaster                                       | Games | Brier [95% CI]          | Log loss [95% CI]       | Slope [95% CI]    | ECE [95% CI]            | Δ log loss vs market      | Δ log loss vs best single  |
| ------------------------------------------------ | ----- | ----------------------- | ----------------------- | ----------------- | ----------------------- | ------------------------- | -------------------------- |
| synthesis (gate applied)                         | 284   | 0.2118 [0.1924, 0.2306] | 0.6097 [0.5668, 0.6515] | 1.02 [0.73, 1.38] | 0.0472 [0.0400, 0.1141] | 0.0000 [0.0000, 0.0000]   | -0.0185 [-0.0401, 0.0016]  |
| market (decision-time consensus)                 | 284   | 0.2118 [0.1924, 0.2306] | 0.6097 [0.5668, 0.6515] | 1.02 [0.73, 1.38] | 0.0472 [0.0400, 0.1141] | 0.0000 [0.0000, 0.0000]   | -0.0185 [-0.0401, 0.0016]  |
| recalibrated market (nine admitted, gate off)    | 284   | 0.2119 [0.1915, 0.2317] | 0.6098 [0.5641, 0.6542] | 0.95 [0.68, 1.29] | 0.0418 [0.0372, 0.1090] | 0.0001 [-0.0030, 0.0032]  | -0.0184 [-0.0412, 0.0034]  |
| equal weights (nine admitted, gate off)          | 284   | 0.2154 [0.1975, 0.2332] | 0.6191 [0.5789, 0.6585] | 1.07 [0.74, 1.49] | 0.0294 [0.0321, 0.1018] | 0.0094 [0.0006, 0.0187]   | -0.0091 [-0.0231, 0.0042]  |
| unregularized stacking (nine admitted, gate off) | 284   | 0.2116 [0.1912, 0.2311] | 0.6081 [0.5625, 0.6525] | 0.95 [0.69, 1.27] | 0.0430 [0.0409, 0.1137] | -0.0016 [-0.0085, 0.0056] | -0.0201 [-0.0468, 0.0047]  |
| shrunk stacking (nine admitted, gate off)        | 284   | 0.2113 [0.1910, 0.2310] | 0.6079 [0.5626, 0.6520] | 0.97 [0.71, 1.30] | 0.0393 [0.0389, 0.1144] | -0.0018 [-0.0060, 0.0023] | -0.0203 [-0.0458, 0.0032]  |
| best single model                                | 284   | 0.2191 [0.2012, 0.2377] | 0.6282 [0.5892, 0.6691] | 1.00 [0.66, 1.42] | 0.0311 [0.0357, 0.1064] | 0.0185 [-0.0014, 0.0402]  | —                          |
| market (closing line)                            | 284   | 0.2109 [0.1912, 0.2298] | 0.6070 [0.5631, 0.6493] | 1.01 [0.74, 1.36] | 0.0465 [0.0405, 0.1136] | -0.0027 [-0.0073, 0.0020] | -0.0212 [-0.0438, -0.0001] |

Log loss by market favourite band (games):

| Forecaster                                       | 50–60       | 60–70       | 70–80       | 80+         |
| ------------------------------------------------ | ----------- | ----------- | ----------- | ----------- |
| synthesis (gate applied)                         | 0.6760 (93) | 0.6906 (83) | 0.5768 (74) | 0.3025 (34) |
| market (decision-time consensus)                 | 0.6760 (93) | 0.6906 (83) | 0.5768 (74) | 0.3025 (34) |
| recalibrated market (nine admitted, gate off)    | 0.6753 (93) | 0.6932 (83) | 0.5774 (74) | 0.2977 (34) |
| equal weights (nine admitted, gate off)          | 0.6815 (93) | 0.6962 (83) | 0.5862 (74) | 0.3319 (34) |
| unregularized stacking (nine admitted, gate off) | 0.6740 (93) | 0.6922 (83) | 0.5758 (74) | 0.2930 (34) |
| shrunk stacking (nine admitted, gate off)        | 0.6754 (93) | 0.6898 (83) | 0.5758 (74) | 0.2932 (34) |
| best single model                                | 0.6848 (93) | 0.7200 (83) | 0.5830 (74) | 0.3475 (34) |
| market (closing line)                            | 0.6793 (93) | 0.6866 (83) | 0.5704 (74) | 0.2946 (34) |

Evidence flag (shrunk stacking, nine admitted, gate off): 43 of 284 games flagged (15.1%). Hit rate 0.744 [0.605, 0.884]; log loss vs market on flagged games -0.0140 [-0.0296, 0.0021] (negative: the synthesis was better).

Under the gate no model is eligible, so the production synthesis equals the market and its evidence flag is never true. The gate-off rows above show what the engine would do if the nine were admitted.

### Shadow-mode rule

| Set                                             | Forecaster               | Calibrated | Not worse than market | Shadow mode     | Reasons                                                                      |
| ----------------------------------------------- | ------------------------ | ---------- | --------------------- | --------------- | ---------------------------------------------------------------------------- |
| 2025 (held out, never used for a choice)        | synthesis (gate applied) | yes        | yes                   | **recommended** | calibration slope interval includes 1; not worse than the market on log loss |
| 2023–2025 pooled (nested folds)                 | synthesis (gate applied) | yes        | yes                   | **recommended** | calibration slope interval includes 1; not worse than the market on log loss |
| 2025, decision-time market (Odds API consensus) | synthesis (gate applied) | yes        | yes                   | **recommended** | calibration slope interval includes 1; not worse than the market on log loss |

## kickoff − 1 h

### Inclusion gate

**No candidate is eligible** at kickoff − 1 h: the synthesis is the market consensus.

| Candidate                 | Excluded because                                                               |
| ------------------------- | ------------------------------------------------------------------------------ |
| efficiency                | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| elo                       | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| home                      | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| injury                    | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| margin-rating             | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| qb                        | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| rest                      | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| team-stats-logistic       | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| v_adjustments             | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| v_current                 | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural          | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural_beta     | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural_isotonic | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |
| v_fix_structural_platt    | 007 verdict at kickoff − 1 h: "market is more reliable" (vault-007-2026-11-19) |

### Method comparison

Admitted for the study (gate off, diagnostic only): efficiency, elo, home, injury, margin-rating, qb, rest, team-stats-logistic, v_adjustments. The five Task 003 versions are left out: their weights were selected on 2020–2022 or 2026, so they have no out-of-sample record to fit on.

| Method                 | Log loss, 2023–2024 folds | Paired Δ vs winner [95% CI] |            |
| ---------------------- | ------------------------- | --------------------------- | ---------- |
| market only            | 0.6081                    | winner                      | **chosen** |
| equal weights          | 0.6153                    | 0.0072 [0.0003, 0.0144]     |            |
| shrunk stacking        | 0.6088                    | 0.0007 [-0.0038, 0.0052]    |            |
| unregularized stacking | 0.6181                    | 0.0100 [-0.0004, 0.0201]    |            |

Winner by mean: market only. Chosen under the pre-registered rule: **market only**.

Fold weights (largest four by size):

| Test season | Method                 | Fitted on              | λ   | Weights                                                                                   |
| ----------- | ---------------------- | ---------------------- | --- | ----------------------------------------------------------------------------------------- |
| 2023        | unregularized stacking | 2021, 2022             | 0   | injury 1.400, rest 1.266, v_adjustments -0.708, home 0.675                                |
| 2023        | shrunk stacking        | 2021, 2022             | 10  | v_adjustments -0.124, team-stats-logistic -0.083, elo -0.079, home 0.075                  |
| 2024        | unregularized stacking | 2021, 2022, 2023       | 0   | rest 1.137, v_adjustments -0.488, home 0.421, qb 0.381                                    |
| 2024        | shrunk stacking        | 2021, 2022, 2023       | 10  | v_adjustments -0.144, elo -0.115, rest 0.074, home 0.065                                  |
| 2025        | unregularized stacking | 2021, 2022, 2023, 2024 | 0   | qb 1.244, elo 0.930, v_adjustments -0.867, home 0.734                                     |
| 2025        | shrunk stacking        | 2021, 2022, 2023, 2024 | 30  | efficiency -0.054, team-stats-logistic -0.052, margin-rating -0.044, v_adjustments -0.042 |

Weight swings between consecutive folds (|Δ| ≥ 0.25 or a sign flip):

| Method                 | Folds       | Model         | From   | To     | Flag         |
| ---------------------- | ----------- | ------------- | ------ | ------ | ------------ |
| unregularized stacking | 2023 → 2024 | efficiency    | 0.453  | 0.027  | large change |
| unregularized stacking | 2023 → 2024 | elo           | 0.373  | 0.076  | large change |
| unregularized stacking | 2023 → 2024 | home          | 0.675  | 0.421  | large change |
| unregularized stacking | 2023 → 2024 | injury        | 1.400  | 0.217  | large change |
| unregularized stacking | 2023 → 2024 | margin-rating | -0.167 | 0.078  | sign flip    |
| unregularized stacking | 2023 → 2024 | qb            | 0.647  | 0.381  | large change |
| unregularized stacking | 2024 → 2025 | efficiency    | 0.027  | -0.070 | sign flip    |
| unregularized stacking | 2024 → 2025 | elo           | 0.076  | 0.930  | large change |
| unregularized stacking | 2024 → 2025 | home          | 0.421  | 0.734  | large change |
| unregularized stacking | 2024 → 2025 | margin-rating | 0.078  | -0.177 | sign flip    |
| unregularized stacking | 2024 → 2025 | qb            | 0.381  | 1.244  | large change |
| unregularized stacking | 2024 → 2025 | rest          | 1.137  | 0.209  | large change |
| unregularized stacking | 2024 → 2025 | v_adjustments | -0.488 | -0.867 | large change |
| shrunk stacking        | 2023 → 2024 | efficiency    | 0.042  | -0.037 | sign flip    |
| shrunk stacking        | 2023 → 2024 | margin-rating | -0.030 | 0.014  | sign flip    |
| shrunk stacking        | 2024 → 2025 | margin-rating | 0.014  | -0.044 | sign flip    |

### Held-out comparisons

#### 2025 (held out, never used for a choice)

Market: market (closing line). Best single model (chosen on each fold's training seasons): 2025: qb.

| Forecaster                                       | Games | Brier [95% CI]          | Log loss [95% CI]       | Slope [95% CI]    | ECE [95% CI]            | Δ log loss vs market      | Δ log loss vs best single |
| ------------------------------------------------ | ----- | ----------------------- | ----------------------- | ----------------- | ----------------------- | ------------------------- | ------------------------- |
| synthesis (gate applied)                         | 284   | 0.2109 [0.1912, 0.2298] | 0.6070 [0.5631, 0.6493] | 1.01 [0.74, 1.36] | 0.0465 [0.0405, 0.1136] | 0.0000 [0.0000, 0.0000]   | -0.0158 [-0.0347, 0.0022] |
| market (closing line)                            | 284   | 0.2109 [0.1912, 0.2298] | 0.6070 [0.5631, 0.6493] | 1.01 [0.74, 1.36] | 0.0465 [0.0405, 0.1136] | 0.0000 [0.0000, 0.0000]   | -0.0158 [-0.0347, 0.0022] |
| recalibrated market (nine admitted, gate off)    | 284   | 0.2111 [0.1905, 0.2312] | 0.6072 [0.5604, 0.6520] | 0.94 [0.69, 1.27] | 0.0488 [0.0401, 0.1163] | 0.0002 [-0.0030, 0.0033]  | -0.0156 [-0.0358, 0.0030] |
| equal weights (nine admitted, gate off)          | 284   | 0.2144 [0.1962, 0.2323] | 0.6163 [0.5759, 0.6560] | 1.07 [0.75, 1.48] | 0.0472 [0.0397, 0.1167] | 0.0093 [0.0010, 0.0183]   | -0.0065 [-0.0191, 0.0055] |
| unregularized stacking (nine admitted, gate off) | 284   | 0.2103 [0.1901, 0.2304] | 0.6033 [0.5580, 0.6484] | 0.94 [0.70, 1.26] | 0.0514 [0.0459, 0.1224] | -0.0037 [-0.0118, 0.0045] | -0.0195 [-0.0423, 0.0027] |
| shrunk stacking (nine admitted, gate off)        | 284   | 0.2103 [0.1899, 0.2301] | 0.6046 [0.5587, 0.6482] | 0.96 [0.71, 1.28] | 0.0375 [0.0390, 0.1107] | -0.0024 [-0.0064, 0.0016] | -0.0182 [-0.0403, 0.0029] |
| best single model                                | 284   | 0.2170 [0.1991, 0.2350] | 0.6228 [0.5835, 0.6628] | 1.03 [0.70, 1.42] | 0.0280 [0.0324, 0.1040] | 0.0158 [-0.0021, 0.0348]  | —                         |

Log loss by market favourite band (games):

| Forecaster                                       | 50–60       | 60–70       | 70–80       | 80+         |
| ------------------------------------------------ | ----------- | ----------- | ----------- | ----------- |
| synthesis (gate applied)                         | 0.6734 (95) | 0.7007 (84) | 0.5833 (66) | 0.2832 (39) |
| market (closing line)                            | 0.6734 (95) | 0.7007 (84) | 0.5833 (66) | 0.2832 (39) |
| recalibrated market (nine admitted, gate off)    | 0.6727 (95) | 0.7042 (84) | 0.5853 (66) | 0.2756 (39) |
| equal weights (nine admitted, gate off)          | 0.6800 (95) | 0.7005 (84) | 0.5919 (66) | 0.3211 (39) |
| unregularized stacking (nine admitted, gate off) | 0.6804 (95) | 0.6983 (84) | 0.5713 (66) | 0.2647 (39) |
| shrunk stacking (nine admitted, gate off)        | 0.6732 (95) | 0.7018 (84) | 0.5797 (66) | 0.2702 (39) |
| best single model                                | 0.6887 (95) | 0.7116 (84) | 0.5857 (66) | 0.3336 (39) |

Evidence flag (shrunk stacking, nine admitted, gate off): 22 of 284 games flagged (7.7%). Hit rate 0.818 [0.636, 0.955]; log loss vs market on flagged games -0.0190 [-0.0342, -0.0011] (negative: the synthesis was better).

#### 2023–2025 pooled (nested folds)

Market: market (closing line). Best single model (chosen on each fold's training seasons): 2023: efficiency; 2024: qb; 2025: qb.

| Forecaster                                       | Games | Brier [95% CI]          | Log loss [95% CI]       | Slope [95% CI]    | ECE [95% CI]            | Δ log loss vs market      | Δ log loss vs best single  |
| ------------------------------------------------ | ----- | ----------------------- | ----------------------- | ----------------- | ----------------------- | ------------------------- | -------------------------- |
| synthesis (gate applied)                         | 854   | 0.2102 [0.1995, 0.2204] | 0.6077 [0.5844, 0.6298] | 1.09 [0.91, 1.31] | 0.0250 [0.0218, 0.0655] | 0.0000 [0.0000, 0.0000]   | -0.0183 [-0.0301, -0.0059] |
| market (closing line)                            | 854   | 0.2102 [0.1995, 0.2204] | 0.6077 [0.5844, 0.6298] | 1.09 [0.91, 1.31] | 0.0250 [0.0218, 0.0655] | 0.0000 [0.0000, 0.0000]   | -0.0183 [-0.0301, -0.0059] |
| recalibrated market (nine admitted, gate off)    | 854   | 0.2105 [0.1996, 0.2207] | 0.6082 [0.5844, 0.6308] | 1.05 [0.88, 1.26] | 0.0301 [0.0234, 0.0685] | 0.0005 [-0.0011, 0.0020]  | -0.0178 [-0.0297, -0.0053] |
| equal weights (nine admitted, gate off)          | 854   | 0.2136 [0.2039, 0.2230] | 0.6156 [0.5947, 0.6361] | 1.17 [0.97, 1.41] | 0.0558 [0.0376, 0.0887] | 0.0079 [0.0027, 0.0133]   | -0.0105 [-0.0185, -0.0020] |
| unregularized stacking (nine admitted, gate off) | 854   | 0.2129 [0.2014, 0.2236] | 0.6132 [0.5874, 0.6375] | 0.93 [0.78, 1.12] | 0.0384 [0.0274, 0.0751] | 0.0054 [-0.0014, 0.0125]  | -0.0129 [-0.0283, 0.0031]  |
| shrunk stacking (nine admitted, gate off)        | 854   | 0.2101 [0.1989, 0.2208] | 0.6074 [0.5825, 0.6312] | 1.01 [0.85, 1.21] | 0.0336 [0.0253, 0.0699] | -0.0003 [-0.0035, 0.0028] | -0.0187 [-0.0330, -0.0040] |
| best single model                                | 854   | 0.2183 [0.2084, 0.2278] | 0.6261 [0.6043, 0.6467] | 1.07 [0.86, 1.31] | 0.0309 [0.0227, 0.0707] | 0.0183 [0.0060, 0.0301]   | —                          |

Log loss by market favourite band (games):

| Forecaster                                       | 50–60        | 60–70        | 70–80        | 80+         |
| ------------------------------------------------ | ------------ | ------------ | ------------ | ----------- |
| synthesis (gate applied)                         | 0.6748 (310) | 0.6370 (264) | 0.5815 (191) | 0.3436 (89) |
| market (closing line)                            | 0.6748 (310) | 0.6370 (264) | 0.5815 (191) | 0.3436 (89) |
| recalibrated market (nine admitted, gate off)    | 0.6756 (310) | 0.6380 (264) | 0.5830 (191) | 0.3397 (89) |
| equal weights (nine admitted, gate off)          | 0.6830 (310) | 0.6412 (264) | 0.5913 (191) | 0.3570 (89) |
| unregularized stacking (nine admitted, gate off) | 0.6817 (310) | 0.6455 (264) | 0.5866 (191) | 0.3357 (89) |
| shrunk stacking (nine admitted, gate off)        | 0.6744 (310) | 0.6381 (264) | 0.5800 (191) | 0.3418 (89) |
| best single model                                | 0.6972 (310) | 0.6574 (264) | 0.5902 (191) | 0.3622 (89) |

Evidence flag (shrunk stacking, nine admitted, gate off): 25 of 854 games flagged (2.9%). Hit rate 0.800 [0.640, 0.920]; log loss vs market on flagged games -0.0197 [-0.0353, -0.0011] (negative: the synthesis was better).

#### 2025, decision-time market (Odds API consensus)

Market: market (decision-time consensus). Best single model (chosen on each fold's training seasons): 2025: qb.

| Forecaster                                       | Games | Brier [95% CI]          | Log loss [95% CI]       | Slope [95% CI]    | ECE [95% CI]            | Δ log loss vs market      | Δ log loss vs best single |
| ------------------------------------------------ | ----- | ----------------------- | ----------------------- | ----------------- | ----------------------- | ------------------------- | ------------------------- |
| synthesis (gate applied)                         | 284   | 0.2116 [0.1921, 0.2308] | 0.6089 [0.5654, 0.6509] | 1.01 [0.73, 1.36] | 0.0484 [0.0380, 0.1127] | 0.0000 [0.0000, 0.0000]   | -0.0139 [-0.0334, 0.0044] |
| market (decision-time consensus)                 | 284   | 0.2116 [0.1921, 0.2308] | 0.6089 [0.5654, 0.6509] | 1.01 [0.73, 1.36] | 0.0484 [0.0380, 0.1127] | 0.0000 [0.0000, 0.0000]   | -0.0139 [-0.0334, 0.0044] |
| recalibrated market (nine admitted, gate off)    | 284   | 0.2118 [0.1912, 0.2318] | 0.6090 [0.5630, 0.6539] | 0.94 [0.68, 1.27] | 0.0543 [0.0406, 0.1169] | 0.0001 [-0.0030, 0.0033]  | -0.0138 [-0.0343, 0.0055] |
| equal weights (nine admitted, gate off)          | 284   | 0.2149 [0.1969, 0.2329] | 0.6174 [0.5773, 0.6574] | 1.07 [0.75, 1.47] | 0.0248 [0.0317, 0.1007] | 0.0085 [-0.0000, 0.0174]  | -0.0054 [-0.0177, 0.0065] |
| unregularized stacking (nine admitted, gate off) | 284   | 0.2110 [0.1908, 0.2309] | 0.6053 [0.5601, 0.6503] | 0.94 [0.69, 1.26] | 0.0468 [0.0447, 0.1186] | -0.0036 [-0.0118, 0.0046] | -0.0175 [-0.0401, 0.0045] |
| shrunk stacking (nine admitted, gate off)        | 284   | 0.2111 [0.1904, 0.2308] | 0.6067 [0.5607, 0.6508] | 0.96 [0.71, 1.29] | 0.0364 [0.0384, 0.1079] | -0.0022 [-0.0063, 0.0018] | -0.0161 [-0.0382, 0.0053] |
| best single model                                | 284   | 0.2170 [0.1991, 0.2350] | 0.6228 [0.5835, 0.6628] | 1.03 [0.70, 1.42] | 0.0280 [0.0324, 0.1040] | 0.0139 [-0.0043, 0.0334]  | —                         |
| market (closing line)                            | 284   | 0.2109 [0.1912, 0.2298] | 0.6070 [0.5631, 0.6493] | 1.01 [0.74, 1.36] | 0.0465 [0.0405, 0.1136] | -0.0019 [-0.0041, 0.0004] | -0.0158 [-0.0347, 0.0022] |

Log loss by market favourite band (games):

| Forecaster                                       | 50–60       | 60–70       | 70–80       | 80+         |
| ------------------------------------------------ | ----------- | ----------- | ----------- | ----------- |
| synthesis (gate applied)                         | 0.6808 (89) | 0.6822 (88) | 0.5953 (70) | 0.2872 (37) |
| market (decision-time consensus)                 | 0.6808 (89) | 0.6822 (88) | 0.5953 (70) | 0.2872 (37) |
| recalibrated market (nine admitted, gate off)    | 0.6805 (89) | 0.6845 (88) | 0.5972 (70) | 0.2800 (37) |
| equal weights (nine admitted, gate off)          | 0.6875 (89) | 0.6833 (88) | 0.6021 (70) | 0.3210 (37) |
| unregularized stacking (nine admitted, gate off) | 0.6863 (89) | 0.6813 (88) | 0.5833 (70) | 0.2712 (37) |
| shrunk stacking (nine admitted, gate off)        | 0.6805 (89) | 0.6827 (88) | 0.5926 (70) | 0.2753 (37) |
| best single model                                | 0.6961 (89) | 0.6940 (88) | 0.5947 (70) | 0.3300 (37) |
| market (closing line)                            | 0.6801 (89) | 0.6813 (88) | 0.5899 (70) | 0.2865 (37) |

Evidence flag (shrunk stacking, nine admitted, gate off): 22 of 284 games flagged (7.7%). Hit rate 0.818 [0.636, 0.955]; log loss vs market on flagged games -0.0205 [-0.0400, 0.0009] (negative: the synthesis was better).

Under the gate no model is eligible, so the production synthesis equals the market and its evidence flag is never true. The gate-off rows above show what the engine would do if the nine were admitted.

### Shadow-mode rule

| Set                                             | Forecaster               | Calibrated | Not worse than market | Shadow mode     | Reasons                                                                      |
| ----------------------------------------------- | ------------------------ | ---------- | --------------------- | --------------- | ---------------------------------------------------------------------------- |
| 2025 (held out, never used for a choice)        | synthesis (gate applied) | yes        | yes                   | **recommended** | calibration slope interval includes 1; not worse than the market on log loss |
| 2023–2025 pooled (nested folds)                 | synthesis (gate applied) | yes        | yes                   | **recommended** | calibration slope interval includes 1; not worse than the market on log loss |
| 2025, decision-time market (Odds API consensus) | synthesis (gate applied) | yes        | yes                   | **recommended** | calibration slope interval includes 1; not worse than the market on log loss |
