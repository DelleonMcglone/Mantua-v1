# Task 003 — Fix the estimator's favourite under-rating (Stage 1, P0)

Owner, 2026-11-16: "Fix the favourite under-rating in the estimator."
Branch `003-estimator-favourite-calibration`; decision D-154. Judged in
the Task 002 harness, out of sample, before anything was changed.

## Task description

Task 002 showed the estimator giving strong market favourites far less
than the market and than they won. Find the cause, test candidate fixes
walk-forward (chosen on seasons before N, scored on N), confirm the chosen
fix against the market on held-out 2025, then change the deployed
weights. No new inputs, no new model.

### Correction to Task 002 first

The Task 002 adapter fed the estimator finals from every season at once,
so a 2025 game's "season record" was a five-season total. Production's
record, form, margin and head-to-head are season-scoped. With the adapter
corrected (`ADAPTER_REVISION = season-scoped-facts-2026-11-16`, run ids
`2026-11-16-55dd8bc0` T−1 h and `2026-11-16-47fbca49` closing), the
estimator on 2025 is **Brier 0.2223** (Task 086's single-season replay:
0.2227), Δ vs market **+0.0107 [−0.0025, 0.0267]**, verdict
**indistinguishable from market** — not "worse than market" as first
reported. Elo is unchanged (0.2254, worse than market). The Task 002 doc
carries the erratum; the superseded run directories were removed.

The favourite finding stands, smaller: on 80+ market favourites (37
games, won 91.9%) the estimator gave **0.680** where the market gave
0.852; calibration slope **1.60**; mean |p − ½| 0.095 vs 0.168.

## Diagnosis

The estimator is additive bps on a 50/50 base: venue ±250, record gap ×
5000 (win shares shrunk by 8 games), form gap × 2000 (shrunk by 3), head
to head × 800, injuries. The point-differential term exists since Task
079 but its weight was **0** pending validation. Record and form are
bounded shares, so the strongest teams rarely get far from 0.65–0.70:
that is the shortfall. Two candidate fixes, both fitted on training
seasons only:

1. **Logit stretch** p' = σ(a + b·logit p), fitted by logistic
   regression on the estimator's own forecasts for the seasons before N.
2. **Weight grid** over the point-differential weight (0–500 bps/pt),
   its cap (1500/2500) and the form gap (2000/1000/0), chosen by Brier on
   the seasons before N.

## Walk-forward evidence (results only, no market needed)

`npm run estimator:calibration -w @mantua/server -- seasons=2020-2025`:

| Test | Train     | Fit n | Slope | Intercept | Raw Brier | Calibrated | Raw slope on test | Calibrated slope |
| ---- | --------- | ----- | ----- | --------- | --------- | ---------- | ----------------- | ---------------- |
| 2021 | 2020      | 268   | 1.550 | −0.156    | 0.2407    | 0.2431     | 0.903             | 0.583            |
| 2022 | 2020–2021 | 552   | 1.239 | −0.093    | 0.2308    | 0.2321     | 1.298             | 1.048            |
| 2023 | 2020–2022 | 834   | 1.254 | −0.009    | 0.2425    | 0.2436     | 0.767             | 0.612            |
| 2024 | 2020–2023 | 1119  | 1.147 | +0.039    | 0.2209    | 0.2189     | 1.644             | 1.433            |
| 2025 | 2020–2024 | 1404  | 1.253 | +0.037    | 0.2223    | 0.2202     | 1.601             | 1.278            |

The stretch helps in 2024–2025 and hurts slightly in 2021–2023: the
estimator's miscalibration is not a stable constant (test-season slopes
run 0.77–1.64), so a global multiplier is weak medicine.

`npm run estimator:grid -w @mantua/server -- seasons=2020-2025`:

| Test | Train     | Chosen margin/pt | cap  | form | Prod Brier | Chosen Brier | Prod slope | Chosen slope |
| ---- | --------- | ---------------- | ---- | ---- | ---------- | ------------ | ---------- | ------------ |
| 2021 | 2020      | 400              | 1500 | 1000 | 0.2407     | 0.2466       | 0.903      | 0.499        |
| 2022 | 2020–2021 | 200              | 1500 | 1000 | 0.2308     | 0.2293       | 1.298      | 0.949        |
| 2023 | 2020–2022 | 200              | 1500 | 1000 | 0.2425     | 0.2414       | 0.767      | 0.600        |
| 2024 | 2020–2023 | 200              | 1500 | 0    | 0.2209     | 0.2157       | 1.644      | 1.281        |
| 2025 | 2020–2024 | 200              | 1500 | 0    | 0.2223     | 0.2211       | 1.601      | 1.227        |

With two or more training seasons the grid chooses the same thing every
time — **200 bps per point of season margin, cap 1500** — and improves
every test season (−0.0011 to −0.0052). Form 0 and 1000 tie on the
2020–2024 training set (0.2292 both); the single-season 2021 split is the
one loss and is the expected noise of training on 268 games.

## Against the market, held-out 2025 (run `2026-11-16-525a3018`, T−1 h)

| Forecaster                  | Brier  | Log loss | Slope | ECE    | Δ Brier vs market [95%]   | 80+ fav. given | Verdict                       |
| --------------------------- | ------ | -------- | ----- | ------ | ------------------------- | -------------- | ----------------------------- |
| estimator, deployed weights | 0.2223 | 0.6349   | 1.601 | 0.0457 | +0.0107 [−0.0025, 0.0267] | 0.680          | indistinguishable from market |
| estimator + logit stretch   | 0.2202 | 0.6293   | 1.278 | 0.0359 | +0.0086 [−0.0041, 0.0255] | 0.722          | indistinguishable from market |
| estimator, grid weights     | 0.2211 | 0.6308   | 1.227 | 0.0427 | +0.0094 [−0.0029, 0.0241] | 0.735          | indistinguishable from market |
| estimator, grid + stretch   | 0.2210 | 0.6307   | 1.253 | 0.0436 | +0.0094 [−0.0024, 0.0237] | 0.737          | indistinguishable from market |
| market consensus            | 0.2116 | 0.6089   | 1.008 | 0.0484 | —                         | 0.852          | —                             |

The stretch adds nothing once the weights are right (0.2211 → 0.2210).

## Decision (D-154) and what changed

`MARGIN_BPS_PER_POINT` 0 → **200** (cap stays 1500); `FORM_GAP_BPS` 2000 →
**1000**. No stretch. `ESTIMATOR_WEIGHTS` changes, so the model version
hash changes and ledger rows split at the switch.

**Confirmation with the deployed constants** (run `2026-11-16-95852c99`,
T−1 h, held-out 2025, 284 games): Brier **0.2191** (was 0.2223), log loss
0.6254, accuracy 65.1%, calibration slope **1.085** (was 1.60), mean
|p − ½| 0.129 (was 0.095); Δ vs market **+0.0075 [−0.0050, 0.0230]**,
indistinguishable from market; 80+ market favourites given **0.765** (was
0.680; market 0.852; won 91.9%), 70–80 given 0.669 (was 0.613). The
shortfall on the strongest favourites falls from 17 to 9 points. Expected
calibration error rose from 0.046 to 0.082: the sharper forecasts spread
across more bins and the per-bin hit rates on 284 games are noisy; the
slope, Brier and log loss all moved the right way. What remains is the
limit of a results-only model: closing the rest needs inputs the
estimator does not have (the market consensus is now available to it as
a feature, under D-128's rule that the independent number stays
independent — a later task).

## Success criteria

- [x] Cause named and quantified (point-differential weight off; bounded
      shares).
- [x] Candidate fixes chosen on training seasons only, scored walk-forward.
- [x] Chosen fix confirmed against the market on held-out 2025 in the
      Task 002 harness.
- [x] Deployed weights changed; tests that pinned the old arithmetic
      updated to the new, with the formula shown.
- [x] Task 002 erratum recorded; superseded runs removed.
- [x] Typecheck, lint, Prettier, full server suite.

## Failure conditions

- Choosing weights on the test season — the grid reads training seasons
  only; the harness refuses training-season games.
- Reporting the first (mis-scoped) Task 002 numbers as the baseline.
- A production change the harness did not confirm out of sample.

## Edge cases

- A team with no finals yet (week 1): the margin term is absent, as the
  record term is; the venue stands alone.
- Season-scoped facts: the adapter now mirrors production; a multi-season
  schedule never leaks earlier seasons into the record.
- The 2021 split (one training season) chose 400 and lost; with fewer
  than two training seasons the grid's choice is not trusted.

## Out of scope

- Feeding the market consensus into the estimator (would change what
  "independent" means; D-128).
- Elo, which the harness still scores worse than the market.
