# Task 082 — NFL forecast calibration: Phase 2 (offline candidates)

Owner: "start phase 2" (2026-11-02), after the Phase 1 report in Task 081.
Scope per the brief §9 Phase 2: the log-odds shrinkage candidate behind a
flag that is **off by default**, scored chronologically out of sample
against the market-only and independent-only baselines, with a weight
recommended only on held-out evidence. **The independent forecast, the
trade-fair probability, trading behaviour and every displayed number are
unchanged.**

## 1. What was built

- `lib/forecast/calibration-blend.ts` (pure, tested):
  `logit(p_cal) = logit(p_market) + w · (logit(p_indep) − logit(p_market))`,
  inputs clipped to ε = 1e-4; `blendBps`; `scoreBlend` (Brier, log loss);
  `candidateGrid` — chronological split, every weight in
  {0, 0.1, 0.2, 0.3, 0.5, 1} scored on both halves, recommendation = the
  weight with the best held-out Brier **only if** the test half has ≥ 30
  pairs and that weight beats w = 0 there; otherwise the market.
- **Flag** `CALIBRATED_FORECAST_WEIGHT` (unset = disabled). When set, the
  analysis's `probabilities.calibratedHomeBps` is the blend toward the
  feed's line and `calibrationVersion` is `logit-shrinkage-w<w>`; the
  label says it is display only. `tradeFairHomeBps` stays the independent
  number regardless. The flag is **not set** in production.
- `/api/calibration` gains `calibrationCandidates`: the grid on the
  ledger's own home-perspective pairs (independent vs the feed's line at
  forecast time), chronological half split. Read-only.
- `npm run estimator:reconstruct -- calib=1 train=1-4 test=5-8`: the grid
  on the replay, with nflverse's **closing** line as the market input and
  favourite/underdog segments of the test weeks.

## 2. Results

### Replay (results-only estimator vs nflverse closing line), 2026

Train weeks 1–4 (64 games), test weeks 5–8 (55). Brier, lower is better.

| w               | train  | test       | log loss test | test: home favourites (34) | test: home underdogs (21) |
| --------------- | ------ | ---------- | ------------- | -------------------------- | ------------------------- |
| **0 (market)**  | 0.2294 | **0.2219** | 0.6397        | 0.2466                     | 0.1817                    |
| 0.1             | 0.2285 | 0.2228     | 0.6401        | 0.2467                     | 0.1840                    |
| 0.2             | 0.2279 | 0.2239     | 0.6412        | 0.2469                     | 0.1866                    |
| 0.3             | 0.2278 | 0.2253     | 0.6431        | 0.2473                     | 0.1895                    |
| 0.5             | 0.2287 | 0.2288     | 0.6493        | 0.2488                     | 0.1965                    |
| 1 (independent) | 0.2394 | 0.2434     | 0.6794        | 0.2579                     | 0.2200                    |

Chronological half split (59 / 60): **no candidate beat the market's
held-out Brier (0.2208) on 60 pairs.** On the train weeks w = 0.3 looks
best by 0.0016; on the test weeks the ordering is monotonic toward the
market. That is the signature of a signal that does not generalise: the
independent model's deviations from the close did not carry information
in weeks 5–8 of this season, in the results-only setting.

Caveats that go with the number: the market input is the **closing** line,
which has absorbed late news the forecast could not have, so this flatters
the market side; the estimator here has no injury term; one season,
119 games.

### Ledger (independent vs the feed's line at forecast time)

11 home views as of 2026-11-02 — below the 30-pair floor, so the grid
reports and recommends the market by rule, not by evidence. It will
re-evaluate itself every time the report is read as the ledger grows.

## 3. Recommendation (D-130)

Per the brief: "recommend a weight only if supported by out-of-sample
evidence; otherwise default to market baseline for the calibrated display
while preserving the independent output." No weight is supported. The
calibrated display, **if** the owner turns it on, should use w = 0 (the
market itself, labelled as such); the flag stays unset until the owner
decides. Nothing trades on it either way.

## 4. What would change the answer

- A 1-hour benchmark on the ledger with ≥ 30 settled pairs, which starts
  accumulating this week (Task 081 observations).
- The estimator with its injury term and the Phase 4 ablations (home-field
  prior first), re-run through the same grid.
- A prior season replayed with nflverse closes, to test whether the
  weeks 1–4 train signal was noise.

## 5. Tests

`calibration-blend.test.ts`: w = 0 and w = 1 reproduce their baselines; a
hand-computed w = 0.3; ε clipping; `blendBps` rounding and null; Brier /
log loss on a known pair; the grid's split, ordering, small-sample rule,
and recommendation in both directions. Typecheck and lint clean.
