# Task 008 — Weight models by out-of-sample performance in the synthesis engine (Stage 1, P0)

Owner brief, 2026-11-19. Branch `008-synthesis-engine-weighting`, from
`main` after Task 007 (PR #241).

**Status: done.** No candidate passes the gate, so the production
synthesis is the market consensus at both decision times
(`syn-d7f22b1bb39d`, `syn-d59e79ed6c19`). It is recorded live as model
`synthesis`. Decision D-160. Report:
`docs/benchmarks/synthesis-008-2026-11-20/report.md`.

## Description

The synthesis engine turns the market consensus and the model signals
into one probability per game and decision time. It also answers one
question honestly: is there enough evidence to disagree with the market
on this game?

The market is the baseline. A model gets weight only if it passed the
Task 007 gate ("adds information beyond market"), and only as much as its
out-of-sample record supports. Task 007 found that none of the 14
candidates passes. So the engine's production output is the market
consensus, and the report says so. Everything below still has to work,
because the gate is re-read at every refit.

## Pre-registered rules (written before any result was computed)

These rules are fixed here, before the first comparison was run. Results
are not allowed to change them.

1. **Combination form.** Anchored on the market:
   `logit p = logit p_market + Σ w_i · t_i`. This is the brief's form with
   `a = 0` and `b = 1` held fixed.
   - The term `t_i` is `logit p_i − logit p_market` for independent
     models, the Elo baseline and the estimator versions.
   - For the four adjusting specialists (qb, injury, rest, home), `t_i` is
     the specialist's own log-odds adjustment to the Elo baseline. It is 0
     when the specialist is silent.
   - Probabilities are clipped to [0.001, 0.999] before log-odds.
   - A "recalibrated market" row (a and b fitted, no models) is reported
     as a reference only. It is not a candidate method.
2. **Methods compared.** These are:
   - market only (`w = 0`);
   - equal weights (`w_i = 1/(k+1)`, the equal-weight log-odds average of
     the market and the k models);
   - unregularized stacking (ridge λ = 10⁻⁶, numerically zero);
   - shrunk stacking (ridge λ from the grid 0, 3, 10, 30, 100, 300, 1,000,
     3,000, 10,000, ∞, chosen by inner walk-forward cross-validation on
     the training seasons only).
3. **How the method is chosen.**
   - The data are the outer walk-forward folds 2023 and 2024 (the
     selection folds). For each fold, weights are fitted on the
     out-of-sample forecasts of 2021 up to the season before.
   - The method with the lowest pooled log loss wins.
   - If a simpler method's paired log-loss difference to the winner has a
     95% interval that includes 0, the simpler method is chosen instead.
     Simplicity order: market only < equal weights < shrunk stacking <
     unregularized stacking.
   - The 2025 fold and the prospective window are never used to choose.
4. **Shrinkage strength.** For each season s after the first training
   season, fit on the seasons before s and score s. λ is the value with
   the lowest mean log loss over those games. Ties go to the larger λ.
   With a single training season, λ = ∞ (market only).
5. **Evidence flag.**
   - It is true only when there is at least one eligible model and the 95%
     bootstrap interval of the synthesized probability excludes the market
     probability.
   - The interval comes from 200 seeded resamples of the weight fit, with λ
     held at its chosen value.
6. **Segment or time-varying weights.**
   - Tested only if Task 007's segment map has a cell where a model adds
     information (adjusted q ≤ 0.05).
   - It has none (best cell: q 0.17), so they are not tested.
7. **Promotion to shadow mode.** Recommended only if two conditions hold
   on data the weights never saw:
   - the synthesis's calibration slope interval includes 1;
   - its paired log-loss difference to the market is not worse: the
     interval's lower end is ≤ 0 and its mean is ≤ 0.002.

## Data

- **Out-of-sample forecasts.** Task 007's development set: each candidate
  forecasts 2021–2025 walk-forward, fitted on 2016 up to the season
  before. This gives 14 candidates at both decision times.
  - Every row carries the last season its forecast was fitted on.
  - The weight fit refuses any row fitted on its own season or later,
    any vault season (2006–2009), and any season in the evaluation window.
- **Market, historical folds.** The nflverse closing line, as in Task 007. It is later than both decision times, which makes it the strictest
  anchor for the models.
- **Market, decision-time check.** The Odds API consensus at kickoff −
  24 h and − 1 h, available for 2025 only (285 games). Weights fitted on
  2021–2024 are applied unchanged.
- **Prospective.** The frozen production synthesis version is recorded
  hourly through the Task 006 recorder as model `synthesis`. Its market is
  the consensus captured at the decision time.

## Refit schedule

- Weights are refit once a year, before the season (from August 1). The
  refit uses every completed season's out-of-sample forecasts, and the
  gate is re-read from the latest Task 007-style report.
- No refit during a season, so a season's prospective record has one
  version.
- Each refit is a new registered version. A weight change larger than
  0.25 or a sign change is flagged in the weight history.

## Success criteria

- [x] The engine weights only 007-eligible models, using out-of-sample
      forecasts, with shrinkage toward the market.
- [x] On data the weights never saw, the synthesis is calibrated and not
      worse than the market on log loss. The comparison to market only and
      to the best single model is reported with intervals.
- [x] Synthetic tests confirm that noise models get near-zero weight and a
      useful model gets positive weight.
- [x] Every output has the interval, per-model contributions, exclusions
      and the evidence flag.
- [x] The evidence flag's out-of-sample record is reported.

## Failure conditions

- Equal weights by default, or any weight for a model that failed the gate.
- Weights fitted on in-sample forecasts, vault seasons or the evaluation
  window.
- A method or segment rule chosen from test results.
- A probability output without its interval and contributions.
- A probability gap reported as an edge without the evidence flag.

## Edge cases

- **No eligible model.** The output is the market consensus with a
  zero-width interval and the flag false, and the report says so.
- **An eligible model has no forecast for a game.** Its term is dropped:
  it contributes 0, the other weights are not renormalized, and the model
  is listed as excluded for that game ("no forecast"). Renormalizing would
  give the remaining models weight they never earned.
- **No market at the decision time.** No synthesized probability. The
  output says "no market" and nothing is recorded. The engine never
  synthesizes from models alone.
- **Probabilities near 0 or 1.** They are clipped to [0.001, 0.999]
  before log-odds, so one extreme forecast cannot dominate.
- **Strongly correlated eligible models.** Ridge shrinkage keeps the
  weights stable. This is tested with two near-identical models.
- **A refit flips a model's sign.** It is flagged in the weight history.
- **Playoff games.** Weights are shared with the regular season (too few
  playoff games to fit their own). Playoff results are described, not
  tested.
- **A forecast newer than as_of.** It is refused and treated as missing.

## Checklist

- [x] Task doc with the pre-registered rules (this file)
- [x] Failing tests first: gate, formula, out-of-sample and vault guard,
      synthetic shrinkage, silent specialists, as_of filtering
- [x] Engine: gate, terms, fit, cross-validation, bootstrap, evidence
      flag, `synthesize`, 002 forecaster adapter
- [x] Registry, weight history, refit schedule
- [x] Method comparison, nested walk-forward evaluation, decision-time
      check, evidence-flag record
- [x] Production version registered; live recording as `synthesis`
- [x] Report, architecture notes, decision, shadow-mode recommendation

## Results

- **Gate.** All 14 candidates are "market is more reliable" at both
  decision times (`vault-007-2026-11-19`). Nothing is eligible.
- **Method comparison** (nine walk-forward candidates admitted, gate off,
  2023–2024 folds, log loss).

  | Method                 | kickoff − 24 h            | kickoff − 1 h             |
  | ---------------------- | ------------------------- | ------------------------- |
  | market only            | 0.6081 (winner)           | 0.6081 (winner)           |
  | shrunk stacking        | +0.0003 [−0.0043, 0.0048] | +0.0007 [−0.0038, 0.0052] |
  | unregularized stacking | +0.0060 [−0.0017, 0.0139] | +0.0100 [−0.0004, 0.0201] |
  | equal weights          | +0.0085 [0.0011, 0.0160]  | +0.0072 [0.0003, 0.0144]  |

  The rule chose **market only** at both decision times. Unregularized
  weights swing and flip sign between folds. Shrunk weights stay below
  0.17 in size.

- **Held out (2025, never used for a choice).** The production synthesis
  equals the market:
  - log loss 0.6070 against the close, slope 1.01 [0.74, 1.36];
  - against the decision-time consensus, slope 1.01–1.02;
  - it beats the best single model by −0.016 to −0.021 log loss.
- **Gate-off diagnostic.**
  - Shrunk stacking is −0.0022 to −0.0024 against the close (intervals
    include 0).
  - Its evidence flag fired on 22–43 games. At kickoff − 1 h those games'
    log loss was −0.019 [−0.034, −0.001] against the close.
  - That is one unadjusted diagnostic, for a method the rule did not
    choose and models the vault found uninformative. It is not evidence.
- **Shadow mode.** The rule is met at both decision times, but only
  because the synthesis is the market. The engine is recorded in shadow
  as model `synthesis`, and it adds nothing beyond the market until a
  model passes the gate.
