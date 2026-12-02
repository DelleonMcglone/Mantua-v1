# Task 002 — Market consensus as the forecasting benchmark (Stage 1, P0)

Owner brief, 2026-11-16: "Establish market consensus as the forecasting
benchmark." Builds on Task 001's feed and `getConsensus(game_id, as_of)`.
Branch `002-market-consensus-benchmark`; decision D-153.

## Task description

One forecaster interface for every model Mantua has or will have; the
market consensus wrapped as a forecaster behind it (closing, opening, or a
fixed decision time before kickoff); the current NFL estimator and the Elo
candidate wrapped as adapters with no model change; and a harness that
scores any forecaster against the market on the same games at the same
decision time, with skill scores, calibration, seeded bootstrap intervals,
a paired test, segment diagnostics, an out-of-sample declaration the
harness enforces, a Markdown report with charts, and a versioned JSON run
artifact. The question it answers: does model X carry information beyond
market prices, and where.

### What already existed (reused, not rebuilt)

| Need                                   | Where it lives                                                                                |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Consensus rows with `as_of`            | Task 001 tables and `lib/odds/as-of.ts` selectors                                             |
| Current estimator, results-only replay | `analyzeSide` (`lib/agent/sports-intelligence.ts`), `factsAt` (`lib/forecast/reconstruct.ts`) |
| Elo candidate                          | `runElo`, `regressToMean` (`lib/forecast/elo.ts`)                                             |
| Brier, log loss with ε = 1e-6 clipping | `scoreSet` (`lib/forecast/scoring.ts`)                                                        |
| Schedule and results for any season    | nflverse `games.csv` via `lib/odds/schedule.ts`                                               |

### Delivered (`server/src/lib/benchmark/`)

- `forecaster.ts` — the interface: `predict(gameId, asOf) → {pHomeWin, asOf, source, metadata} | null`.
- `market-forecaster.ts` — `MarketConsensusForecaster`, variants `closing`,
  `opening`, `offset(hoursBefore)`, over the Task 001 consensus rows.
- `model-adapters.ts` — `LegacyEstimatorForecaster` (the deployed weights,
  results-only facts from finals known at the decision time) and
  `EloForecaster` (walk-forward: ratings carried through the training
  seasons, regressed between seasons, updated only with finals known at
  the decision time). Known = kickoff + 3.5 h ≤ decision time.
- `harness.ts` — matched-time comparison on the intersection of games;
  no-look-ahead enforced (`forecast.asOf ≤ decision time`, the closing
  variant only when explicitly requested); duplicate forecasts collapsed;
  ties excluded and counted.
- `metrics.ts`, `calibration.ts`, `significance.ts`, `segments.ts`,
  `oos.ts` — the numbers (below), each tested on hand-computed examples.
- `report.ts`, `charts.ts`, `run-artifact.ts` — Markdown + SVG reliability
  and sharpness charts; JSON artifact with run id, model and data version,
  seasons, config, every metric.
- `npm run benchmark:market -w @mantua/server -- test=2025 train=2020-2024 [decision=1h|closing]`.

### Rules fixed here (D-153)

- **Decision time** T = kickoff − 1 h by default (D-128's primary cutoff);
  every forecaster is asked for its view as of T and the market side is
  the consensus available at T. The closing-line comparison is a separate,
  labelled table.
- **Ties** are excluded from every metric and counted; a tie is not a
  binary outcome and scoring it as 0.5 would reward hedged forecasts.
- **Log loss** clips probabilities to [1e-6, 1 − 1e-6] (the ledger's ε).
- **Skill**: Brier skill score = 1 − BS_model / BS_market; log-loss
  difference = LL_model − LL_market (negative is better).
- **Significance**: per-game paired loss differences (model − market);
  mean with a seeded bootstrap 95% interval (2,000 resamples of games,
  LCG seed 20261116); Diebold–Mariano statistic with lag 0, which for
  independent games is the paired t-test on the differences, two-sided
  normal p-value. Verdict from the bootstrap interval only: below zero
  "beats market", above zero "worse than market", else "indistinguishable
  from market". No verdict is printed without the interval.
- **Calibration**: ten equal-width bins; expected calibration error is
  the count-weighted mean absolute gap; slope and intercept from a
  logistic regression of the outcome on logit(p) (Newton's method).
- **Segments**: market-favourite probability 50–60 / 60–70 / 70–80 / 80+;
  early (weeks 1–6) / mid (7–12) / late (13+) / playoffs; home vs away
  favourite; top decile of |model − market|. Segments under **30** games
  are flagged `small`.
- **Out of sample**: the caller declares `train` and `test` seasons; they
  must be disjoint and the harness refuses to score a game from a training
  season. Walk-forward is the Elo adapter's native mode.

## Success criteria

- [x] Market consensus and the current NFL model run through the same
      interface and harness (and the Elo candidate, as the proof that a
      new forecaster needs no harness change).
- [x] First benchmark report on a held-out season (2025 is the only season
      with consensus rows today) with skill scores, intervals and a
      verdict — runs `2026-11-16-05c426e5` (T−1 h) and `2026-11-16-d649a0e4`
      (closing) under `docs/benchmarks/`.
- [x] The favourite-bucket breakdown quantifies how far the current model
      under-rates favourites (below: 21 points short on 80+ favourites).
- [x] Metric functions match hand-computed values in tests; no-look-ahead
      is enforced and tested; the bootstrap is seeded and deterministic.
- [x] A new forecaster is benchmarked by implementing the interface, with
      no harness change (the Elo adapter is the proof).
- [x] Typecheck, lint, Prettier, full server suite.

## Failure conditions

- Comparing at different times or on different game sets without saying
  so — the harness takes one decision time and one intersection, and the
  report names both.
- Reporting in-sample results as out-of-sample — the split is declared
  and enforced.
- A verdict without an interval — the verdict is derived from the interval.
- Leakage of post-decision-time data — asserted per forecast, tested.

## Edge cases

- Missing market or model forecast → the game leaves the intersection and
  is counted under "dropped".
- Probabilities of exactly 0 or 1 → clipped for log loss; Brier unchanged.
- Ties → excluded and counted. Postponed games → the canonical kickoff is
  the one the feed stores; the decision time follows it.
- Small segments → flagged under 30 games, never hidden.
- 17-game seasons from 2021 → week ranges, not week counts, define early /
  mid / late.
- Duplicate forecasts for one game and time → one kept, the duplicate
  counted.

## Implementation checklist

- [x] Task doc, branch, D-153
- [x] Interface, market forecaster, model adapters (tests first)
- [x] Metrics, calibration, sharpness (tests first)
- [x] Harness: intersection, matched time, no-look-ahead, ties (tests first)
- [x] Bootstrap, paired test, verdict (tests first)
- [x] Segments, out-of-sample split (tests first)
- [x] Report, charts, artifact; `benchmark:market`
- [x] First run on 2025; results below
- [x] Architecture notes, lint, typecheck, suite

## Erratum 2 (2026-11-17, Task 004): bootstrap intervals

Every interval in this document was computed with a broken random
generator (a floating-point LCG that cycled; D-156). Re-run with the
corrected generator (`2026-11-17-95852c99` at T − 1 h, `2026-11-17-ad781f4c`
closing), with the live estimator (`v_fix`, D-154 weights): estimator
Δ Brier vs market **+0.0075 [−0.0049, 0.0203]** (T − 1 h) and +0.0080
[−0.0045, 0.0207] (closing), indistinguishable from the market; Elo
+0.0138 [0.0038, 0.0242] and +0.0143 [0.0042, 0.0247], worse than the
market. **No verdict changed.**

## Erratum (2026-11-16, Task 003)

The numbers first recorded below for the legacy estimator were wrong: the
adapter fed it finals from every season at once, so a 2025 game's record
was a five-season total. Production is season-scoped. Corrected runs
(`2026-11-16-55dd8bc0` T−1 h, `2026-11-16-47fbca49` closing) give the
estimator **Brier 0.2223**, Δ vs market **+0.0107 [−0.0025, 0.0267]**,
verdict **indistinguishable from market**; the 80+ favourite shortfall is
0.680 vs 0.852 (17 points, not 21); calibration slope 1.60. Elo is
unchanged. The superseded run directories were removed; the tables below
are the original record and are kept for the Elo numbers and the method.

## First benchmark: 2025, held out (2026-11-16)

`npm run benchmark:market -w @mantua/server -- test=2025 train=2020-2024`
(run `2026-11-16-05c426e5`) and the same with `decision=closing` (run
`2026-11-16-d649a0e4`). Market side: the Task 001 median consensus
(18,581 rows, 694 fetches, latest snapshot 2026-02-08). Intersection: 284
games (one tie excluded; 1,408 training-season games refused). The
estimator's weights were tuned on 2026 weeks 1–4 (Task 079) and the Elo
parameters on 2026 data (Task 085), so 2025 is out of sample for both;
Elo's ratings chain through 2020–2024 and update within 2025 only with
finals known 3.5 h after their kickoff.

| Decision time | Forecaster       | Brier  | Log loss | Accuracy | ECE    | Calib. slope | BSS vs market | Δ Brier [bootstrap 95%]  | DM p   | Verdict           |
| ------------- | ---------------- | ------ | -------- | -------- | ------ | ------------ | ------------- | ------------------------ | ------ | ----------------- |
| T−1 h         | legacy estimator | 0.2340 | 0.6604   | 59.9%    | 0.0314 | 1.144        | −0.106        | +0.0224 [0.0109, 0.0355] | 0.0012 | worse than market |
| T−1 h         | Elo walk-forward | 0.2254 | 0.6423   | 65.1%    | 0.0550 | 0.825        | −0.065        | +0.0138 [0.0033, 0.0247] | 0.0088 | worse than market |
| T−1 h         | market consensus | 0.2116 | 0.6089   | 66.9%    | 0.0484 | 1.008        | —             | —                        | —      | —                 |
| closing       | legacy estimator | 0.2340 | 0.6604   | 59.9%    | 0.0314 | 1.144        | −0.108        | +0.0229 [0.0115, 0.0361] | 0.0009 | worse than market |
| closing       | Elo walk-forward | 0.2254 | 0.6423   | 65.1%    | 0.0550 | 0.825        | −0.068        | +0.0143 [0.0037, 0.0255] | 0.0066 | worse than market |
| closing       | market consensus | 0.2111 | 0.6077   | 65.8%    | 0.0328 | 1.019        | —             | —                        | —      | —                 |

**Verdict.** Both models are worse than the market on 2025, with
intervals that exclude zero and Diebold–Mariano p below 0.01. Neither
carries information beyond the T−1 h consensus on this season: the top
decile of disagreement (28 games, gap ≥ 0.22) resolved for the market's
side 23 times and the estimator's 17; for Elo, 20 to 11.

**Favourites (the question the brief asked).** The estimator gives the
market favourite far less than the market does, and the shortfall grows
with the favourite's strength; Elo does not have this problem:

| Market fav. band | n   | Fav. won | Market on fav. | Estimator on fav. | Elo on fav. | Δ Brier estimator | Δ Brier Elo |
| ---------------- | --- | -------- | -------------- | ----------------- | ----------- | ----------------- | ----------- |
| 50–60            | 89  | 59.6%    | 0.553          | 0.526             | 0.539       | +0.0028           | +0.0081     |
| 60–70            | 88  | 59.1%    | 0.644          | 0.569             | 0.625       | +0.0188           | +0.0162     |
| 70–80            | 70  | 72.9%    | 0.749          | 0.604             | 0.721       | +0.0167           | +0.0141     |
| 80+              | 37  | 91.9%    | 0.852          | 0.638             | 0.803       | +0.0887           | +0.0209     |

On 80+ favourites the estimator says 0.64 where the market says 0.85 and
the favourite won 92%: a 21-point under-rating, and the band where it
loses most to the market (Brier 0.164 vs 0.075). Its calibration slope of
1.14 says the same thing: its probabilities are too timid overall, and
its sharpness (mean |p − ½| 0.09 vs the market's 0.17) shows it rarely
commits. Elo's slope of 0.83 is the opposite fault, mildly overconfident.

**Other segments.** The estimator trails the market in every season stage
(early +0.023, mid +0.027, late +0.013; playoffs +0.054 on 13 games,
flagged small) and whether the favourite is home (+0.021, n 163) or away
(+0.026, n 120). No segment favours it.

**Charts.** `reliability-legacy-estimator.svg`, `sharpness-legacy-estimator.svg`,
and the Elo pair, in each run directory.

## Stretch goal: prediction-market forecaster

Not built. Mantua's venue ledger (`venue_observations`, Task 100) holds
Polymarket quotes from 2026-11-05 only, in production, and the feed's
provider does not return exchange prices (the `us_ex` region is refused
under D-139). Coverage for a historical season is nil; revisit when a
licensed historical source exists.

## Out of scope

- Any change to the estimator, its weights, or trading.
- Fitting new models; the harness evaluates, it does not train (the Elo
  walk-forward only carries ratings forward).
