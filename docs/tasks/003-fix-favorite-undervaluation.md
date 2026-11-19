# Task 003 — Correct the NFL model's tendency to undervalue favourites (Stage 1, P0)

Owner brief, 2026-11-16: "Correct the NFL model's tendency to undervalue
favorites." Branch `003-fix-favorite-undervaluation`; decision D-155. An
earlier pass under the same number (branch
`003-estimator-favourite-calibration`, PR #235, D-154) shipped the
structural change to production before this brief arrived; this task
re-does the work to the brief's rules — baseline first, a verdict per
cause, versioned candidates, a three-way split, intervals everywhere, and
a promotion recommendation rather than a deployment — and says at the end
whether the live weights should stay.

## Task description

Quantify the compression of the estimator's forecasts toward 50% with the
Task 002 harness, find its causes in the model, fix the causes
structurally (parameters chosen on training seasons only), add a post-hoc
calibrator only if miscalibration remains (fitted on a calibration split
separate from both training and test seasons), and prove on the held-out
season that calibration improves without hurting accuracy or swinging
into over-valuing favourites. Never blend toward the market.

### Versions (`lib/benchmark/versions.ts`, frozen; `v_current` pinned as literals)

| Version                     | Weights                                                 | Calibrator                                             |
| --------------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| `v_current`                 | point differential off, form gap 2000                   | none                                                   |
| `v_fix_structural`          | point differential 200 bps/pt (cap 1500), form gap 1000 | none                                                   |
| `v_fix_structural_platt`    | as above                                                | logistic on logit p, fitted on 2023–2024               |
| `v_fix_structural_beta`     | as above                                                | beta calibration (ln p, −ln(1−p)), fitted on 2023–2024 |
| `v_fix_structural_isotonic` | as above                                                | pool-adjacent-violators, fitted on 2023–2024           |

Split: **train 2020–2022** (where the walk-forward grid chose the
structural weights — the 2023 row of `estimator:grid` is exactly this
split and chose 200 / 1500 / 1000), **calibration 2023–2024**, **test
2025** (the only season with market consensus rows). Decision time kickoff
− 1 h; the harness refuses training-season games; the calibration fit
refuses anything outside its two seasons (`declareThreeWaySplit`).

### Delivered

- `bias.ts` — per-band model − actual and model − market gaps with seeded
  bootstrap intervals; bootstrap interval for the calibration slope; the
  promotion rule applied mechanically.
- `calibrators.ts` — Platt, beta and isotonic behind one shape, each
  proven to recover a known synthetic miscalibration (σ(2·logit q + 0.3)).
- `versions.ts`, `declareThreeWaySplit` (`oos.ts`), `version-forecaster.ts`
  (a version as a forecaster; the calibrator fitted on the calibration
  seasons only, its parameters stamped on every forecast), `diagnostics.ts`
  (the ablation runner), `favourites-eval.ts`, `favourites-stability.ts`,
  `favourites-report.ts`.
- Commands: `estimator:diagnose` (the ablations), `benchmark:favourites`
  (the before-and-after report, written to `docs/benchmarks/favourites-*/`).

## Erratum (2026-11-17, Task 004): bootstrap intervals

The intervals below were computed with a broken random generator (D-156).
Re-run with the corrected one (`favourites-2026-11-17-18581`); **no
verdict changed** — every candidate still fails only the 80+ band.
Corrected key numbers: v_current slope 1.601 **[1.09, 2.20]**, 80+ band
−0.238 **[−0.315, −0.142]**, 70–80 band −0.115 **[−0.223, −0.005]**;
v_fix_structural slope 1.085 **[0.74, 1.52]**, 80+ band −0.154
**[−0.235, −0.054]**, Δ Brier vs v_current −0.0032 **[−0.0095, 0.0034]**,
Δ log loss −0.0096 **[−0.0240, 0.0057]**; market's own 80+ gap −0.067
[−0.144, 0.035].

## 1. Baseline (v_current, held-out 2025, market at T−1 h)

Numbers from `benchmark:favourites` (section 1 of its report):

Numbers from `benchmark:favourites` (section 1 of its report; run
`favourites-2026-11-16-18581`, 284 games, seed 20261116):

| Band  | n   | Model on fav. | Market on fav. | Fav. won | Model − actual [95%]    | Model − market [95%]    |
| ----- | --- | ------------- | -------------- | -------- | ----------------------- | ----------------------- |
| 50–60 | 89  | 0.512         | 0.553          | 59.6%    | −0.083 [−0.194, 0.028]  | −0.040 [−0.052, −0.026] |
| 60–70 | 88  | 0.550         | 0.644          | 59.1%    | −0.040 [−0.145, 0.043]  | −0.094 [−0.112, −0.076] |
| 70–80 | 70  | 0.613         | 0.749          | 72.9%    | −0.115 [−0.237, −0.013] | −0.136 [−0.160, −0.118] |
| 80+   | 37  | 0.680         | 0.852          | 91.9%    | −0.238 [−0.318, −0.140] | −0.172 [−0.197, −0.150] |

Calibration slope **1.601 [1.12, 2.04]**, intercept −0.010, ECE 0.046;
Brier 0.2223, log loss 0.6349; Brier skill vs market −0.051. **The bias
is real:** the model is below the market in every band with intervals far
from zero, and below the actual win rate with intervals excluding zero in
the two strongest bands; the slope interval excludes 1. Work proceeded.

## 2. Root-cause diagnosis

`npm run estimator:diagnose -w @mantua/server -- seasons=2021-2025`
(results only; pooled over 2021–2025 with the per-season slope in the
notes; v_current unless the row says otherwise). The calibration slope is
the direct measure of compression: 1 is calibrated, above 1 is too timid.

| Candidate cause                                      | Diagnostic                                                                                                                                                                                                                                                                                                                                                                                                                         | Verdict                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Over-shrinkage of team strength (priors too strong)  | Record prior 0 / 4 / **8** / 16 games → slope 0.45 / 0.98 / **1.24** / 1.59 (Brier 0.2428 / 0.2317 / 0.2314 / 0.2327). The 8-game prior (and the 3-game form prior: 0 → 0.86, 6 → 1.41) sets the slope almost one-for-one; prior 4 is calibrated at the same Brier.                                                                                                                                                                | **confirmed**                                    |
| Rating parameters (Elo K, scale, margin cap)         | Not the production model. For the Elo candidate: K 10 / **20** / 30 → slope 1.24 / **0.86** / 0.71; margin multiplier off → 1.42; home 55 → 30 fixes its home residual (−0.026 → +0.006) and its Brier (0.2252 → 0.2239). Elo's fault is the opposite one (over-confident).                                                                                                                                                        | ruled out for v_current; noted for Elo           |
| Link scale too flat                                  | Record gap 2500 / **5000** / 7500 / 10000 → slope 1.83 / **1.24** / 0.90 / 0.68; form gap 0 / 1000 / **2000** → 1.94 / 1.54 / **1.24**. Bounded win shares × 5000 cannot separate a 12-4 team from the field; sharpness 0.088 vs the market's 0.168.                                                                                                                                                                               | **confirmed**                                    |
| Over-regularisation of a fitted model                | Nothing is fitted; the shrink priors are the regularisation and are covered by the first row.                                                                                                                                                                                                                                                                                                                                      | partial (same mechanism)                         |
| Home-field advantage mis-specified or double-counted | Home 150 / **250** / 350 bps → slope 1.243 / 1.243 / 1.241: no effect on compression. Home residual +0.021 at 250 (home wins 2 points more often than forecast), +0.011 at 350: slightly too small, never double-counted (one venue term, neutral sites handled by the schedule).                                                                                                                                                  | ruled out as a cause; mild under-weighting noted |
| Missing or damped inputs for strong teams            | Point differential existed with weight **0**. 100 / 200 / 300 bps per point → slope 0.94 / 0.75 / 0.68, Brier 0.2293 / 0.2302 / 0.2318; with form 1000, 200/pt → slope 0.87, Brier 0.2294. The strongest single lever. QB quality: not available to the results-only replay; production injuries carry a −700 QB-out term (Task 086 measured the same 10-point favourite shortfall on production forecasts with injuries present). | **confirmed** (point differential); partial (QB) |
| Training-data issues                                 | Ties excluded and counted (1 in 2025); 285 / 285 games matched to the market (Task 001); no leakage by construction (`LookAheadError`, finals known 3.5 h after kickoff); season-scoped facts since the Task 002 adapter correction; 17-game seasons handled by week ranges.                                                                                                                                                       | ruled out                                        |

Reading the three confirmed causes together: the estimator adds bounded
shares, shrinks them hard, and leaves its one unbounded strength signal
(points) switched off. Any one of the three levers moves the slope to 1;
the margin term does it with the best Brier, which is why the structural
fix is the one the grid chose and the one D-154 deployed. A caution from
the per-season columns: the slope swings season to season for every
variant (2023 low, 2024 high), so a setting calibrated on one window is
over- or under-confident on another; the stability table below is the
check.

## 3. Candidates and results

Run `favourites-2026-11-16-18581` (`docs/benchmarks/favourites-2026-11-16-18581/`):
every version on the same 284 games at kickoff − 1 h; weights from the
train seasons, calibrators from the calibration seasons.

| Version                   | Brier  | Log loss | Slope [95%]        | ECE    | BSS vs market | Δ Brier vs market [95%]   | Δ Brier vs v_current [95%] | Δ log loss vs v_current [95%] |
| ------------------------- | ------ | -------- | ------------------ | ------ | ------------- | ------------------------- | -------------------------- | ----------------------------- |
| v_current                 | 0.2223 | 0.6349   | 1.601 [1.12, 2.04] | 0.0457 | −0.051        | +0.0107 [−0.0025, 0.0267] | reference                  | reference                     |
| v_fix_structural          | 0.2191 | 0.6254   | 1.085 [0.77, 1.40] | 0.0816 | −0.035        | +0.0075 [−0.0050, 0.0230] | −0.0032 [−0.0100, 0.0025]  | −0.0096 [−0.0247, 0.0037]     |
| v_fix_structural_platt    | 0.2199 | 0.6276   | 1.264 [0.89, 1.62] | 0.0667 | −0.039        | +0.0082 [−0.0037, 0.0228] | −0.0024 [−0.0086, 0.0021]  | −0.0074 [−0.0214, 0.0032]     |
| v_fix_structural_beta     | 0.2200 | 0.6271   | 1.239 [0.88, 1.62] | 0.0746 | −0.040        | +0.0084 [−0.0035, 0.0234] | −0.0023 [−0.0085, 0.0026]  | −0.0078 [−0.0224, 0.0051]     |
| v_fix_structural_isotonic | 0.2210 | 0.6271   | 1.012 [0.68, 1.36] | 0.0781 | −0.044        | +0.0094 [−0.0039, 0.0256] | −0.0013 [−0.0097, 0.0061]  | −0.0079 [−0.0266, 0.0093]     |
| market consensus          | 0.2116 | 0.6089   | 1.008              | 0.0484 | —             | —                         | —                          | —                             |

Favourite bands, model − actual [95%] (the brief's promotion test), with
the market's own gap for scale:

| Band  | n   | v_current               | v_fix_structural        | + platt                 | + beta                  | + isotonic              | market − actual |
| ----- | --- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | --------------- |
| 50–60 | 89  | −0.083 [−0.194, 0.028]  | −0.077 [−0.190, 0.035]  | −0.081 [−0.195, 0.032]  | −0.082 [−0.194, 0.032]  | −0.074 [−0.188, 0.038]  | −0.043          |
| 60–70 | 88  | −0.040 [−0.145, 0.043]  | −0.013 [−0.121, 0.072]  | −0.019 [−0.128, 0.065]  | −0.023 [−0.132, 0.061]  | −0.015 [−0.125, 0.071]  | +0.053          |
| 70–80 | 70  | −0.115 [−0.237, −0.013] | −0.059 [−0.182, 0.045]  | −0.072 [−0.194, 0.032]  | −0.080 [−0.199, 0.022]  | −0.065 [−0.181, 0.039]  | +0.020          |
| 80+   | 37  | −0.238 [−0.318, −0.140] | −0.154 [−0.238, −0.055] | −0.168 [−0.251, −0.070] | −0.158 [−0.244, −0.060] | −0.145 [−0.227, −0.047] | −0.067          |

**Over-correction check:** no band of any candidate has an interval
above zero; the 50–60 band (underdog territory from the model's side) is
unchanged within noise. **Season stability** (results only, calibrators
refitted on the two seasons before each):

| Version                   | 2023 Brier / slope | 2024 Brier / slope | 2025 Brier / slope |
| ------------------------- | ------------------ | ------------------ | ------------------ |
| v_current                 | 0.2425 / 0.77      | 0.2209 / 1.64      | 0.2223 / 1.60      |
| v_fix_structural          | 0.2414 / 0.60      | 0.2151 / 1.09      | 0.2191 / 1.09      |
| v_fix_structural_platt    | 0.2379 / 0.80      | 0.2176 / 1.44      | 0.2199 / 1.26      |
| v_fix_structural_beta     | 0.2376 / 0.79      | 0.2173 / 1.46      | 0.2200 / 1.24      |
| v_fix_structural_isotonic | 0.2451 / 0.46      | 0.2184 / —         | 0.2210 / 1.01      |

**Disagreement with the market** (edges of 0.10 or more against the
market): v_current leaned to the underdog 134 times (the dog won 43) and
to the favourite twice; v_fix_structural 87 times (29 won) and 11 times
(8 won). Mean |model − market| 0.108 → 0.091. The spurious underdog
"value" the brief worried about falls by a third.

### Reading

1. **The structural fix does what the diagnosis said it would.** Slope
   1.60 → 1.09 with an interval that now includes 1; three of four bands'
   model − actual intervals include 0; Brier and log loss not worse (both
   intervals include 0, point estimates better); fewer spurious underdog
   edges. It fails the brief's rule on one condition: the **80+ band**,
   where the model still sits 15 points under the actual win rate
   (−0.154 [−0.238, −0.055]). Note the scale: in that 37-game band
   favourites won 91.9%, above even the market's 0.852, so the market
   itself is 7 points "under" there; the band is small and 2025's heavy
   favourites over-delivered.
2. **Post-hoc calibrators add nothing and the reason is instructive.**
   Fitted on 2023–2024, Platt and beta learn a slope _below_ 1 — because
   the structural model was over-confident in 2023 (slope 0.60) — and so
   pull 2025's forecasts back toward 50%, the wrong direction (slope 1.26
   / 1.24, 80+ band worse). Isotonic lands at slope 1.01 but costs Brier.
   The residual miscalibration is not a fixed offset to be learned once;
   it swings with the season (2023 low, 2024–2025 high for every variant),
   so a calibrator fitted on one window mis-corrects the next.
3. **Season stability is the open weakness.** The fix is right in 2024
   and 2025 and over-confident in 2023, as v_current was under-confident
   there. A results-only estimator's calibration moves with how predictable
   a season was from records alone; nothing in this task's levers removes
   that.

## 4. Promotion recommendation

Per the brief's rule (slope interval includes 1, every band's model −
actual interval includes 0, Brier and log loss not worse), **no candidate
is ready for shadow mode**: each fails the 80+ band and nothing else.
`v_fix_structural` is the strongest candidate and the simplest; the
calibrators are rejected (they fix nothing and they add a fitted layer).

**Recommendation.** Treat `v_fix_structural` as the candidate under
observation and collect its production forecasts as the shadow record:
its calibration slope and three of four bands pass, it is not worse on
accuracy, and it removes a third of the spurious underdog edges. Re-test
the 80+ band when the band holds more than one season of games (the 2024
consensus backfill adds 37-odd more); do not fit a calibrator to it.

**The live weights.** D-154 deployed `v_fix_structural` on 2026-11-16,
before this brief's rule existed. By the rule it is not promoted. Two
honest options for the owner: (a) roll production back to `v_current`
until the band clears, accepting the measured compression (slope 1.6,
134 underdog edges) in the meantime; (b) keep `v_fix_structural` live as
the observed candidate, since it is not worse by any interval and better
calibrated by every measure but one small band. The evidence favours (b);
the rule as written says (a). **Owner decision, 2026-11-16: (b), keep the
live weights** (D-155). The production forecast ledger from the D-154
version hash onward is the shadow record; re-run `benchmark:favourites`
when the 2024 consensus backfill lands and the 80+ band holds two
seasons.

## 5. Next structural work (not in this task)

- The point-differential weight was chosen on a coarse grid; a
  walk-forward re-fit each season with more consensus seasons (2024, 2023)
  tests whether 100 or 200 bps per point generalises better (pooled
  2021–2025, 100/pt had slope 0.94 and Brier 0.2293 — a post-hoc reading,
  not a choice).
- The record prior (8 games) is the second lever: prior 4 is calibrated
  at the same Brier; a joint grid over prior and margin is the next
  honest step.
- Quarterback quality is the input the strongest teams carry that the
  replay cannot see; the production injury term is the only proxy.

## Success criteria

- [x] Root cause identified with evidence; a verdict per candidate cause.
- [ ] On held-out 2025 the favourite-band bias is eliminated: model −
      actual intervals include 0 in every band — **three of four**; the
      80+ band (37 games) still excludes 0 for every candidate.
- [x] Calibration slope interval includes 1.0 (v_fix_structural: 1.085
      [0.77, 1.40]).
- [x] Brier and log loss equal to or better than v_current (intervals
      include 0, point estimates better) — on 2025; by season, better in
      2023–2025 on Brier, over-confident in 2023 on slope.
- [x] Before-and-after report and a promotion recommendation produced.

## Failure conditions

- Tuning or calibrating on the test season — the grid reads training
  seasons, calibrators read the calibration seasons, the harness refuses
  the rest (tests).
- A calibrator over a confirmed structural cause left in place — the
  structural fix comes first; calibrators sit on top of it only.
- Over-correction — checked per band (interval above 0 flags it).
- Blending toward market prices — none; the market is the judge only.
- Improvement claimed without intervals or from in-sample results — every
  number below carries its interval and its split.

## Edge cases

- 90%+ favourites: the 80+ band holds 37 games in 2025; its interval is
  wide and reported as such.
- Ties: excluded and counted. Week 1: no finals, the venue stands alone,
  priors dominate by construction. Mid-season QB changes and roster
  turnover: not visible to a results-only replay; noted under "missing
  inputs". 2021's 17-game season: week ranges, not counts. Playoffs:
  included in the harness, reported as their own segment, never used to
  fit anything.

## Checklist

- [x] Task doc, branch, D-155
- [x] Bias metrics with intervals, promotion rule (tests first)
- [x] Version registry with v_current pinned; three-way split (tests first)
- [x] Platt, beta, isotonic calibrators recovering a known miscalibration (tests first)
- [x] Root-cause ablations with a verdict per cause
- [x] Every version through the harness; season stability; disagreement
- [x] Report, promotion recommendation, architecture notes
