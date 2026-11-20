# Task 009 — Multi-model comparison: explain why models disagree (Stage 1, P0)

Owner brief, 2026-11-20. Branch `009-multi-model-disagreement`, stacked on
`008-synthesis-engine-weighting` (PR #244).

## Description

For any game and decision time, show the market, every model and the 008
synthesis side by side, and explain why each model's probability differs
from the market's:

- break each model's log-odds gap into contributions from a shared
  factor vocabulary;
- classify each material disagreement by its likely source;
- attach that kind's out-of-sample track record;
- write a short summary built only from those numbers.

This is the explanation layer. It never recommends a trade.

## Pre-registered rules (written before any result was computed)

### Factor vocabulary

Every model input maps to exactly one factor:

- **team strength**;
- **QB availability**;
- **injuries (non-QB)**;
- **rest and travel**;
- **home field**;
- **recent form**;
- **efficiency**;
- **other**.

"Other" is documented per input. It covers a model's own intercept beyond
home field, calibration maps and box-score rates that are neither form
nor efficiency. The mapping table is in `docs/architecture.md`.

### Attribution

The gap is `g = logit p_model − logit p_market`.

**Model side.** Each model's log-odds is written exactly as a sum of
terms (coefficient × input), each mapped to a factor. Additive and
logistic models are exact.

- **Calibrators.** A post-hoc calibrator (platt, beta, isotonic) adds one
  term: `logit p_calibrated − logit p_raw`, factor "other: calibration".
- **Margin link.** A model whose margin is turned into a probability
  through a fitted link applies the link's slope to every margin term.
- No SHAP library is needed. If a model is not additive, its
  non-additive part is reported as residual and named.

**Market side.** The market has no visible terms. Its price is decomposed
with a market-implied factor model:

- a ridge linear regression of the market's log-odds on the shared
  inputs;
- fitted walk-forward on seasons before the game's season only;
- with the closing line as the target historically, as in Tasks 007–008.

The market's contribution for factor f is `m_f`, and its unexplained
remainder is `ε = logit p_market − Σ m_f`.

**Gap contributions.** `d_f = c_f(model) − m_f`, plus the residual
`r = −ε + (model non-additive part)`. By construction
`Σ d_f + r = g` exactly, and this is tested on every model and test game
(tolerance 1e−9). The residual is always shown.

### Thresholds

- **Material disagreement.** `|g| ≥ 0.20` log-odds (about 5 probability
  points near even).
- **Dominant source.** Among the factors and the residual, the one with
  the largest `|d|`. It is dominant only if its share
  `|d| / (Σ|d_f| + |r|)` is at least 40%.

### Classification

A material disagreement gets every label whose rule fires. Each label
records its evidence.

1. **Information timing.**
   - **Rule.** The market's log-odds moved at least 0.10 between the
     model's forecast time and as_of, in the direction that widens the
     gap.
   - **Evidence.** The move, its endpoints, and the largest move up and
     down inside the window (the market can move both ways).
2. **Input difference.**
   - **Rule (a), missing input.** The dominant factor is one the model
     has no input for, and the market-implied contribution for it is at
     least 0.10.
   - **Rule (b), unconfirmed input.** At kickoff − 24 h the game has an
     input that is not yet settled (see below), and that factor's `|d|`
     is at least 0.10.
3. **Valuation difference.** The dominant factor is not team strength.
   The model has an input for it, and the game's input value for it is
   nonzero, so both sides see the same input and weigh it differently.
4. **Structural.** The dominant factor is team strength.
5. **Unexplained.** The residual is the dominant source, or no source
   reaches the 40% share.

### Track record (out-of-sample only)

- **Data.** Task 007's development forecasts, walk-forward 2021–2025 at
  both decision times. The vault is never used, and the guard refuses it.
- **Loss difference.** Per (category, dominant factor, decision time),
  model log loss minus market log loss. Each cell gets a seeded bootstrap
  95% interval (2,000 resamples).
- **Closing line value.** The market's move from the decision time to
  the close, signed toward the model. Measured on 2025, the only season
  with decision-time snapshots.
- **Too few games.** Cells with fewer than 30 games are marked "too few
  to judge".
- **Information timing.** It defaults to "market likely better informed"
  unless its loss-difference interval lies wholly below 0.

### The summary's closing advice

- **"Investigate further"** only when the 008 evidence flag is true and
  the disagreement's track record is not worse than the market's.
- **"Wait for more information"** when an input-difference label for an
  unconfirmed input fires at kickoff − 24 h.
- **"Defer to the market"** otherwise.

The summary never recommends a trade.

### Versioning

- **Explanation version.** `exp-<hash of lib/explain sources>`, recorded
  together with the 008 synthesis version.
- **Seeds and configuration.** Fixed and saved with each run.

## Success criteria

- [ ] For any game and decision time, the comparison shows the market,
      every model and the synthesis.
- [ ] Every model's gap is broken into factor contributions that sum to
      the gap, using one shared vocabulary.
- [ ] Material disagreements are classified with evidence, and the
      hand-checked accuracy is reported.
- [ ] Each classification carries an out-of-sample track record with
      intervals.
- [ ] Plain-language summaries are fully traceable to the structured
      data, proven by tests.
- [ ] A weekly slate view works for the current season.

## Failure conditions

- Attributions that don't sum to the gap, or a hidden residual.
- Explanations citing reasons not in the data, or summaries that
  recommend trades.
- Track records computed with in-sample or vault data.
- Ignoring later market moves (information timing) when explaining a gap.

## Edge cases

- **A model has no forecast for a game.** It is listed as "no forecast"
  and left out of the spread and side counts.
- **Every model agrees with the market.** No material disagreement, and
  the summary says so in one sentence.
- **Several overlapping causes.** Every firing label is kept, with its
  evidence.
- **Large non-additive effects.** They go in the residual, named. For
  the isotonic calibrator they are the calibration term.
- **The market moves both ways after a forecast.** Both the net move and
  the largest moves up and down are reported. Timing uses the net move.
- **A postponed game.** A kickoff moved more than 15 minutes after the
  forecast excludes the game, and it is counted.
- **Tiny categories.** "Too few to judge" below 30 games.
- **No market at as_of.** The models are still compared with each other,
  with no gaps and no classification.

## Checklist

- [ ] Task doc with pre-registered rules (this file)
- [ ] Failing tests first: attribution sums, vocabulary mapping, each
      classification rule, timing detection from snapshots, track record
      (out-of-sample only), summary faithfulness
- [ ] Attribution for every model type; market-implied factor model
- [ ] `compare()` and the weekly slate
- [ ] Classifier with evidence; track record; structured explanation and
      summary
- [ ] Validation: sums on every test game; 20-game hand check;
      faithfulness tests
- [ ] Architecture notes, decision, report
