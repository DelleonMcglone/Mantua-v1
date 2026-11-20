# Stage 1 evidence report — do Mantua's forecasts add information beyond the market?

Task 007, 2026-11-19. Sources:

- the vault run `docs/benchmarks/vault-007-2026-11-19`, evaluated once
  under the pre-registered plan `docs/evaluation-plan-007.md` (commit
  `6932af7`; access log `docs/vault/access-log.jsonl`);
- the power study `docs/benchmarks/power-007-2026-11-19`;
- Tasks 002–006.

## The answer

**No.** None of the 14 candidates adds detectable information beyond the
closing line on games none of them had seen. For every one of them, at
both decision times, the market is the more reliable estimate.

The vault is 890 regular-season games from 2006–2009 with a closing line.
Each model was fitted only on 2001–2005 and frozen by code hash.

|                                     | Task 004–005 models (9)                                                              | Task 003 estimator versions (5)          |
| ----------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------- |
| Verdict, both decision times        | market is more reliable                                                              | market is more reliable                  |
| Model − market log loss per game    | +0.015 to +0.023                                                                     | +0.027 to +0.070                         |
| Adjusted p (one family of 84 tests) | 0.035 to 0.050                                                                       | 0.004 to 0.012                           |
| Coefficient beyond the market       | 0.01 to 0.14; every interval includes 0                                              | −0.02 to 0.04; every interval includes 0 |
| Out-of-sample combination gain      | +0.0003 to +0.0033 log loss (adding the model made the blend worse); no p below 0.62 | −0.0003 to +0.0011; no p below 0.37      |

Six lines sit exactly at the threshold (adjusted p 0.0496): margin-rating
and efficiency at both times, and qb and v_adjustments at kickoff − 1 h.
Their "market is more reliable" verdict is borderline. "No measurable
information" would be the reading a hair above it. Either way, none adds
information.

## How confident we can be

- **That no candidate adds a large gain: high.** The vault can detect a
  combination gain of 0.006 log loss per game at α 0.05, or 0.010 under
  the strictest correction. Nothing came close. Every gain estimate was
  zero or positive, meaning adding the model to the market made things
  worse.
- **That no candidate adds a small gain: low.** The gains seen in
  development were 0.002–0.003, and a test needs 3,800–8,700 games to
  detect those. The vault cannot rule them out. No dataset we have can:
  the decision-time market exists only from 2020.
- **The market used is the strictest.** It is the closing line, later
  than both decision times. A model that trades earlier competes with an
  earlier, weaker line. That test needs decision-time prices, which only
  the prospective record will have.
- **Era.** 2006–2009 football differs from today's. Development results
  (Tasks 005–006, 2021–2025) agree: every model trailed the close by
  0.009–0.018 Brier and none added information.

## Calibration on the vault

- **The Task 004–005 models are well calibrated.** Slopes run 0.99–1.12,
  every interval includes 1.
- **`v_current`, the estimator before D-154, is underconfident:** slope
  1.27 [1.01, 1.58]. That is the third independent confirmation of the
  Task 003 diagnosis.
- **`v_fix_structural`, the estimator now in production, is calibrated:**
  slope 0.84 [0.67, 1.04].
- **The isotonic calibrator is badly overconfident:** slope 0.49
  [0.25, 0.74]. It should not be used.

## Where the market wins

The segment map tests 322 cells, under one false-discovery family.

- **Where a model adds information:** nowhere. The best cell was
  team-stats-logistic in QB-change games at kickoff − 1 h: raw p 0.031,
  adjusted 0.17.
- **Where the market is more reliable,** in 33 cells:
  - **Big favourites (80%+),** for efficiency and `v_current`.
  - **QB-change games at kickoff − 1 h,** for margin-rating, efficiency,
    team-stats-logistic and isotonic. The three independent models carry
    no quarterback information.
  - **The Task 003 versions,** broadly: games with normal rest, normal
    injuries and no QB change. That reflects their overall gap to the
    market, not a weak spot.
- **Playoffs** (42 games with a market): described only, too few to
  test.

## Closing line value

The vault could not test it, because there is no pre-close line before 2020. On 2025, a development season and not evidence, no model's
disagreement with the market predicted where the line moved. Most slopes
were zero or negative.

That 2025 check mixed sources: the Odds API consensus at decision time
against nflverse's closing line. That alone can distort the result. The
prospective test uses one source for both lines.

## The economic check (illustrative, not evidence)

Flat stakes at the closing moneyline, betting when the model's expected
profit after fees exceeds 3%. Every candidate's return per unit staked
has an interval containing zero. Point estimates run from −6.5% to
+5.7%, with 650–810 bets out of 890 games. This shows nothing either
way, and is no evidence of an edge.

## The prospective test

It has been recording into production since 2026-11-20. The 14 frozen
candidates are recorded before kickoff under their code-hash versions,
and the market is captured hourly. From Task 008 (D-160) the synthesis
engine's production version is recorded too, as model `synthesis`. It
equals the market consensus, because no candidate passes the gate.

The pre-registered targets are:

| Test                 | Games per decision time | About        |
| -------------------- | ----------------------- | ------------ |
| Outcome tests        | 1,385                   | 5 seasons    |
| Market more reliable | 849                     | 3 seasons    |
| Closing line value   | 300                     | through 2027 |

Every result before then is interim. The rest of 2026 is about 136 games.

## What this means for Stage 1

- **Don't override the market.** Mantua's models should not override the
  market's price. Where they are used, they should lean on it.
- **The case for any model rests on what hasn't been tested.** It needs
  either decision-time information the close later absorbs (closing line
  value, prospective) or gains smaller than any available history can
  show.
- **The production estimator is calibrated but not better than the
  market.** Its probabilities are honest. They are not an edge.
