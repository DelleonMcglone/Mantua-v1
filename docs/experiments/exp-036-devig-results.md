# EXP-036: de-vig method comparison, results

**Pre-registration:** `docs/experiments/exp-036-devig-preregistration.md`, on `main` at `cab6f0e5` (2026-12-19 00:53:27Z, #507).
**Run:** 2026-12-19 00:53:39Z, after the registration (`lib/gate/prereg.ts` check: pass). Commit `1d977670` (study harness merged with that `main`). The local copy of the production odds tables was read inside one READ ONLY transaction.
**Artifact:** `docs/experiments/exp-036-artifacts/exp-036-result.json` (config, seed 20261218, 2,000 resamples, every count below).

## Verdict

**Inconclusive on all four tests. Proportional stays; nothing changes in production.** The differences between methods are about 10⁻⁴ in log loss. The smallest difference this sample could detect is about 3–6 × 10⁻³, roughly 20–50 times larger. This is the result the pre-registration predicted.

## Data

|                                              | t24     | t1      |
| -------------------------------------------- | ------- | ------- |
| Games in 2025 (REG + POST)                   | 285     | 285     |
| Ties excluded                                | 1       | 1       |
| No snapshot / stale snapshot (> 3 h)         | 0 / 0   | 0 / 0   |
| Book quotes dropped (bad price or no margin) | 6       | 8       |
| **Games scored**                             | **284** | **284** |
| Book-game pairs (book level)                 | 8,100   | 8,150   |
| Week clusters                                | 22      | 22      |

305,588 stored moneyline rows from 31 books.

**Count correction:** the pre-registration said "2 games" are ties. There is one 2025 tie (`2025_04_GB_DAL`). The second tie in the table is a 2026 game, outside this season. The rule (exclude ties) is unchanged; only the expected count was wrong.

**Implementation note:** prices were read from `no_vig_probabilities.raw_home_price`/`raw_away_price`. These are the same `raw_odds_snapshots` prices, already turned around at ingest (`odds/rows.ts`) so that "home" is the schedule's home team. Every stored 2025 raw row has its counterpart there (305,588 each). Each de-vig method was recomputed from these prices; the stored `home_prob` was not used.

## Confirmatory family (week-clustered bootstrap, Holm, α = 0.05)

d = mean log loss(method) − log loss(proportional). Negative means the method is better.

| ID  | Comparison                    | d         | 95% interval         | p    | p (Holm) | Smallest detectable | Verdict      |
| --- | ----------------------------- | --------- | -------------------- | ---- | -------- | ------------------- | ------------ |
| H1  | additive vs proportional, t1  | −0.000171 | [−0.00240, +0.00228] | 0.82 | 1.00     | 0.0033              | inconclusive |
| H2  | additive vs proportional, t24 | −0.000043 | [−0.00228, +0.00249] | 0.89 | 1.00     | 0.0033              | inconclusive |
| H3  | power vs proportional, t1     | +0.000110 | [−0.00364, +0.00418] | 0.97 | 1.00     | 0.0055              | inconclusive |
| H4  | power vs proportional, t24    | −0.000094 | [−0.00386, +0.00410] | 0.88 | 1.00     | 0.0056              | inconclusive |

**Shin check (pre-registered):** the largest gap between the Shin and additive consensus over all scored games is 3.3 × 10⁻¹⁶, which is floating-point rounding. Shin is additive on two-way markets, as expected, so it adds nothing for NFL moneylines.

## Descriptive (not tested)

| Time | Method          | Log loss | Brier   | Calibration intercept | Slope | Mean (y − p): p < 0.3 | 0.3–0.7      | p > 0.7     |
| ---- | --------------- | -------- | ------- | --------------------- | ----- | --------------------- | ------------ | ----------- |
| t24  | proportional    | 0.60969  | 0.21178 | −0.030                | 1.018 | −0.015 (37)           | −0.013 (176) | +0.018 (71) |
| t24  | additive / Shin | 0.60965  | 0.21191 | −0.030                | 0.960 | +0.016 (38)           | −0.012 (172) | −0.010 (74) |
| t24  | power           | 0.60960  | 0.21199 | −0.032                | 0.929 | +0.024 (41)           | −0.015 (168) | −0.014 (75) |
| t1   | proportional    | 0.60890  | 0.21164 | −0.043                | 1.008 | −0.029 (35)           | −0.009 (177) | +0.000 (72) |
| t1   | additive / Shin | 0.60873  | 0.21177 | −0.045                | 0.953 | −0.013 (38)           | −0.010 (174) | −0.012 (72) |
| t1   | power           | 0.60901  | 0.21201 | −0.046                | 0.920 | −0.006 (38)           | −0.010 (171) | −0.021 (75) |

Counts in brackets are games per band. Book level (each book's own price, 8,100–8,150 pairs, still 22 week clusters) gives the same picture: every interval spans zero and every p is above 0.8.

**What the description suggests, without testing it.** Proportional's calibration slope is closest to 1 (1.01–1.02). Additive and power push favourites further from 50%, and their slopes fall below 1 (0.92–0.96), meaning slightly overconfident. Their small log-loss edge comes with a slightly worse Brier score in every row. None of this is evidence; it gives no reason to prefer either method over proportional.

## What it means

1. **No reason to change the production consensus.** The decision rule required a win at both t1 and t24 after Holm; nothing came close.
2. **This question cannot be settled with NFL outcomes.** The methods differ by about 10⁻⁴ per game, and the standard error is about 10⁻³ with 22 week clusters. Reaching 80% power for a 10⁻⁴ difference would take about 1,000 times as many clusters, which is centuries of NFL seasons. Adding 2020–2024 would multiply the clusters by about 6 and cannot change the conclusion. **A wider rerun is not recommended.**
3. **The `shin` package (open-source audit candidate) is not needed.** Mantua's own Shin implementation agrees with additive to machine precision on two-way markets, which is the only market type it would apply to here. If a test fixture is still wanted, Mantua's existing tests already cover the two-way identity.
4. The question matters more for **three-way soccer markets**, where Shin and additive differ. That belongs with the soccer work (EXP-035) and needs multi-book soccer odds, which Mantua does not have (OD-3).

## Deviations from the pre-registration

- Expected tie count 2, actual 1 (see Data). No other deviation: data, times, exclusions, metric, statistic, seed, resamples, family and correction are as registered.
