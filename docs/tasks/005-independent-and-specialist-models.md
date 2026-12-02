# Task 005 — Independent forecasting models and specialist models (Stage 1, P0)

Owner brief, 2026-11-17; models approved the same day ("Approve as
proposed"). Branch `005-independent-and-specialist-models`, stacked on
`004-core-model-adjustments` (PR #237). Decision D-157. Nothing here
combines or weights models; that is the synthesis task.

## Task description

Build models whose errors differ from the main model's and from each
other's, package each Task 004 adjustment as a standalone specialist,
and measure for every one of them its accuracy and how much information
it adds beyond the market — the number the synthesis task will weight by.

### Independent models (no market input, no shared inputs between them)

| Model                 | Method                                                                                                                                                                                                   | Inputs            | Configurations (chosen on training seasons)                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------- |
| `margin-rating`       | Ridge regression of final margins on team ratings plus a home edge, all teams fitted at once at the decision time, recency-weighted, last season as the prior; margin → probability by a fitted logistic | final scores      | half-life 6 / 12 / ∞ weeks × last-season weight 0.3 / 0.6 × λ 2 / 8 |
| `efficiency`          | Opponent-adjusted EPA per play, offence and defence (Task 085's adjustment reused), last season's adjusted net as the prior; ridge logistic                                                              | play-by-play EPA  | phantom prior plays 150 / 300 / 600                                 |
| `team-stats-logistic` | Regularised logistic regression on box-score rates: yards per play gained and allowed, giveaways, takeaways, sack rates allowed and generated, penalty yards; each blended with last season              | weekly team stats | last-season weight 2 / 4 / 8 games                                  |

Gradient-boosted trees were not built (owner-approved recommendation): each
training window holds about 2,500 games, and no well-maintained JavaScript
boosting library is in the stack.

### Specialists (Task 004's feature rows and fits, shared — nothing copied)

| Specialist | Output                                                        | Baseline               | Silent ("nothing to say") when                                     |
| ---------- | ------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------ |
| `elo`      | probability: walk-forward Elo difference + constant home edge | — (it is the baseline) | never                                                              |
| `qb`       | log-odds adjustment + adjusted probability                    | `elo`                  | the expected starter's value equals the starters behind the rating |
| `injury`   | the same                                                      | `elo`                  | no starter-level non-QB player is expected to miss                 |
| `rest`     | the same                                                      | `elo`                  | equal rest, no bye or short week, neutral site (no travel term)    |
| `home`     | the same                                                      | `elo`                  | a home stadium before 2020 (after 2020 the era term always speaks) |

Each adjustment is fitted with the Elo baseline as a fixed offset and no
intercept, so a silent game's adjustment is exactly 0.

### Method

- **Walk-forward.** Every model predicts each season 2018–2025 from a fit on
  2016 to the season before; configuration and ridge penalty are chosen on
  an inner split of the training seasons (`fit-select.ts`). Seasons are
  never shuffled; a fold that would train on its test season throws.
- **Decision times.** Kickoff − 24 h (after the final injury report) and
  kickoff − 1 h (after inactives), as in Task 004; every input is filtered
  to its as_of (game results and play-by-play by kickoff + 3.5 h and game
  id, not date).
- **Information beyond the market** (`info-test.ts`). For each test season
  2021–2025: outcome on the market's log-odds (A) and on the market's
  log-odds plus the model's signal (B), both fitted on 2018 to the season
  before, where the model's own forecasts are walk-forward; per-game
  log-loss B − A pooled with a seeded bootstrap interval; the signal's
  coefficient from the latest fold with a Fisher-information interval.
  Specialists are tested on the games where they spoke, with their
  adjustment as the signal. Verdict from the log-loss interval: below 0
  "adds information", above 0 "harmful", else "no measurable value".
- **Market proxy** (owner-approved). The nflverse closing moneyline,
  de-vigged, for every season; it is the line at kickoff, later than both
  decision times, so it is the hardest market to beat. Confirmation on
  2025 against the Task 001 consensus at the decision time.
- **Diversity** (`diversity.ts`). Residual (p − y) correlation across every
  model and the market; and, because residuals share the outcome's noise,
  the correlation of each model's disagreement with the market (its
  log-odds minus the closing line's). Disagreement correlation ≥ 0.9 is
  flagged as redundant.
- **Registry** (`registry.ts`): name, version, kind, method, inputs,
  training, configuration; `usesMarket` is false for all, enforced by
  test. Fitted configurations per fold are in each run's `run.json`.

## Results (run `models-2026-11-17-18581`, seed 20261116)

Full report and `run.json` (registry, every fold's configuration and
penalty, every number): `docs/benchmarks/models-2026-11-17-18581/`.

### The headline

**No model adds measurable information beyond the closing line, at either
decision time.** Every independent model, every specialist and
v_adjustments has a log-loss change, when added to the market, whose
interval includes 0. The models are calibrated and genuinely diverse —
their disagreements with the market correlate 0.50–0.79 — but where they
disagree, the market is right as often as they are.

### Ranking — inactives time (kickoff − 1 h), walk-forward 2021–2025

| Model               | Kind        | Games       | Brier  | Slope [95%]       | Δ Brier vs closing [95%] | Coefficient beyond market [95%] | Δ log loss, + market vs market [95%] | Verdict             |
| ------------------- | ----------- | ----------- | ------ | ----------------- | ------------------------ | ------------------------------- | ------------------------------------ | ------------------- |
| qb                  | specialist  | 821 (spoke) | 0.2209 | 0.99 [0.81, 1.18] | +0.0094 [0.0051, 0.0137] | −0.129 [−0.691, 0.434]          | +0.0019 [−0.0003, 0.0041]            | no measurable value |
| v_adjustments       | reference   | 1,420       | 0.2229 | 0.92 [0.75, 1.11] | +0.0114 [0.0068, 0.0160] | −0.186 [−0.432, 0.059]          | −0.0003 [−0.0024, 0.0019]            | no measurable value |
| injury              | specialist  | 1,281       | 0.2236 | 0.93 [0.74, 1.12] | +0.0121 [0.0075, 0.0168] | +0.154 [−0.602, 0.910]          | −0.0000 [−0.0005, 0.0004]            | no measurable value |
| elo                 | specialist  | 1,420       | 0.2237 | 0.94 [0.76, 1.13] | +0.0122 [0.0077, 0.0171] | −0.129 [−0.380, 0.122]          | +0.0000 [−0.0014, 0.0015]            | no measurable value |
| rest                | specialist  | 1,388       | 0.2237 | 0.93 [0.76, 1.13] | +0.0122 [0.0076, 0.0171] | +0.411 [−0.487, 1.309]          | +0.0001 [−0.0012, 0.0015]            | no measurable value |
| home                | specialist  | 1,420       | 0.2240 | 0.93 [0.74, 1.13] | +0.0125 [0.0077, 0.0176] | +0.018 [−1.001, 1.036]          | +0.0002 [−0.0001, 0.0004]            | no measurable value |
| margin-rating       | independent | 1,420       | 0.2259 | 0.91 [0.73, 1.11] | +0.0144 [0.0094, 0.0194] | −0.113 [−0.352, 0.125]          | −0.0003 [−0.0012, 0.0005]            | no measurable value |
| efficiency          | independent | 1,420       | 0.2276 | 0.89 [0.71, 1.09] | +0.0161 [0.0114, 0.0208] | −0.096 [−0.345, 0.153]          | −0.0003 [−0.0011, 0.0005]            | no measurable value |
| team-stats-logistic | independent | 1,420       | 0.2296 | 0.86 [0.69, 1.05] | +0.0181 [0.0126, 0.0235] | −0.085 [−0.301, 0.132]          | −0.0002 [−0.0009, 0.0006]            | no measurable value |

(Sorted by Brier. Every model is worse than the closing line alone, with
intervals excluding 0; the QB specialist's Brier is on its 821 speaking
games and is not comparable with the others'.) Report time gives the same
verdicts; its numbers are in the full report.

### What each result says

- **Independent models.** Margin rating (0.2259), efficiency (0.2276) and
  team-stats logistic (0.2296) are each calibrated (slope intervals include
  1. and each worse than the closing line by 0.014–0.018 Brier. Their
     coefficients beyond the market are small and negative (−0.08 to −0.11)
     with intervals through 0: once the market is known, their own view adds
     nothing. Efficiency is the one weak exception — against the **2025
     consensus** at the decision time it improves log loss by 0.0027
     [0.0006, 0.0047] (and 0.0026 at report time) — but the pooled
     five-season test against the closing line says no, and one of eighteen
     confirmation tests crossing zero is about what chance gives. A lead for
     the synthesis task to watch, not a finding.
- **Specialists.** The Elo baseline is the best single forecaster here
  (0.2237); every adjustment's information beyond the market is nil. The
  **QB specialist at report time** is the one with a coefficient interval
  that excludes 0 — and it is **negative** (−1.158 [−2.202, −0.114]) while
  its log-loss change is +0.0038 [−0.0005, 0.0085]: the closing line
  already moves on QB news, more than our report-time adjustment does,
  and adding ours on top over-corrects. It is the clearest sign that the
  market prices quarterback availability fully by kickoff.
- **Calibration.** Pooled slopes 0.86–0.99, all intervals include 1; no
  recalibration needed (each model's link is itself fitted on training
  seasons). On 2025 alone, efficiency (0.67 [0.37, 1.03]) and team stats
  (0.79 [0.48, 1.20]) lean over-confident. Every model, the market's 2025
  favourites aside, under-rates 80+ favourites on 2025 (−0.11 to −0.19).

### Diversity

Residual correlations are 0.97–1.00 for every pair, the market included —
the outcome's noise dominates, as expected. The informative matrix is the
disagreement with the closing line (inactives time):

|                     | margin | efficiency | team stats | elo  | v_adjustments |
| ------------------- | ------ | ---------- | ---------- | ---- | ------------- |
| margin-rating       | 1.00   | 0.76       | 0.69       | 0.79 | 0.68          |
| efficiency          | 0.76   | 1.00       | 0.76       | 0.72 | 0.61          |
| team-stats-logistic | 0.69   | 0.76       | 1.00       | 0.59 | 0.50          |
| elo                 | 0.79   | 0.72       | 0.59       | 1.00 | 0.89          |
| v_adjustments       | 0.68   | 0.61       | 0.50       | 0.89 | 1.00          |

**Redundant pairs (≥ 0.9):** Elo and v*adjustments at report time (0.94);
at the inactives time they sit just below (0.89). Every other pair is
genuinely different — the independent models disagree with the market in
different directions, which is what a synthesis needs; they simply do not
yet disagree \_correctly*.

### For the synthesis task

1. Weighted by information beyond the closing line, every model earns a
   weight of zero today; the synthesis should start from the market.
2. The diversity is real (disagreement correlations 0.50–0.79), so a
   combination is not pointless — but no single input carries signal the
   synthesis can lean on.
3. The two leads worth tracking: efficiency against the earlier (T − 1 h)
   consensus on 2025, and the QB specialist's negative coefficient against
   the close. Both need a second consensus season (the 2024 backfill).
4. The market used here is the closing line; a market from the decision
   time itself (more Odds API seasons) is the fairer test for a model that
   trades before kickoff.

## Success criteria

- [x] 3 independent models and 5 specialists implemented, versioned,
      registered, all through the Task 002 forecaster interface.
- [x] No model uses market prices as an input (registry test; the closing
      line enters only the information test as the market itself).
- [x] Every model has an out-of-sample report with intervals, an
      information-beyond-market result and a verdict.
- [x] Error correlation matrix and ranking table produced.
- [x] No look-ahead leakage, proven by tests; no logic duplicated with
      v_adjustments.

## Failure conditions

- Market odds as a model input — none; the registry test forbids it.
- Random cross-validation or tuning on test seasons — walk-forward only;
  tests prove a test season's outcomes cannot change its own predictions.
- Copying adjustment logic — specialists import Task 004's feature
  builder, Elo grid and ridge fitter.
- Weighting or combining models — none.
- Calling a model useful without an out-of-sample interval — verdicts come
  only from the information test's interval.
- A paid data source — none; play-by-play and team stats are free
  (nflverse).

## Edge cases

- Early season: every model carries last season as a prior (margin weight,
  efficiency prior net, team-stats blend, Elo carry).
- Roster turnover: not modelled beyond the QB specialist; noted.
- Missing play-by-play or team stats for a season: no row, no forecast.
- Ties: excluded from scoring, counted. Neutral sites and games abroad: no
  home edge in the margin and efficiency models; the home specialist
  speaks to them.
- Specialists with few speaking games: flagged small (< 30).
- Probabilities near 0 or 1: log-odds clipped at 10⁻⁴ in the information
  test; log loss at 10⁻⁶.

## Checklist

- [x] Recommendation approved; task doc; branch
- [x] Shared walk-forward fitter (tests first)
- [x] Margin rating, efficiency, team-stats logistic (tests first, incl. no look-ahead)
- [x] Five specialists (tests first: bounds, log-odds math, silence)
- [x] Information test, diversity, registry, verdicts (tests first)
- [x] Run, report, ranking, matrices, architecture notes, D-157
