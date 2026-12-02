# Shadow-mode promotion criteria (pre-registered)

Task 010, committed 2026-11-20, before any candidate's shadow results were
computed or looked at. These criteria cannot change after results are seen.
A change needs a new version of this file, the reason, and the owner's
approval in the decision log, and it applies only to shadow records that
start after it.

Applies to the forecast slot **NFL win probability**
(`nfl-win-probability`). The decision times are kickoff − 24 h and
kickoff − 1 h (owner decision, 2026-11-20).

## What a recommendation needs

A candidate gets a promotion recommendation only when **every** item below
holds at **both** decision times. A recommendation is not a promotion:
promotion needs the owner's explicit approval, recorded in the registry
(`docs/runbook-shadow-mode.md`).

### 1. Sample and period (no early promotion)

- **Games.** At least **849 scored games per decision time** in the
  candidate's shadow record, under one frozen version. This is the Task 007
  power target for a paired loss test against a benchmark
  (`docs/benchmarks/power-007-2026-11-19`).
- **Period.** At least **one complete season** (regular season and
  playoffs) inside the shadow record.
- **No early promotion.** No promotion before both hold, however good the
  interim numbers look. Every result before then is labelled interim.
- **Closing line value supports, never replaces.** It needs at least 300
  games per decision time to be read at all, and on its own it can never
  meet any item below.

### 2. Operational

- **Coverage.** The candidate forecast at least **99%** of the games the
  production model forecast, at each decision time, over the shadow
  period. A forecast refused as invalid (probability outside (0, 1),
  required fields missing) counts as missing.
- **Run failures.** At most **1%** of recorder runs failed for the
  candidate.
- **No unresolved critical failure.** No critical alert for the candidate
  is open.

### 3. Statistical (on the shadow record)

- **Calibrated.** The calibration slope's 95% interval includes 1.0 (Task
  006 scorecard, seeded bootstrap).
- **Not worse than production.** The paired per-game log-loss difference,
  candidate − production on the same games, has a 95% upper bound of at
  most **+0.002**.
- **To replace production, one of:**
  - **A significant improvement.** The 95% upper bound of that difference
    is below 0.
  - **A documented reason.** Equal accuracy (mean within ±0.002, both
    bounds within ±0.005) **and** a fixed known bias: a favourite band
    whose model − observed interval excludes 0 for production includes 0
    for the candidate, on the same games. The reason is written into the
    evidence report.

### 4. Consistent with history (Task 007)

The evidence report sets the candidate's live result beside its
development and vault results (Tasks 004–008, the vault run
`vault-007-2026-11-19`).

- **Better than the vault.** If the live paired loss against the market is
  better than the vault's by more than its own 95% interval, the report
  says "contradicts the vault: investigate", and no recommendation is made
  until the owner has seen the investigation.
- **Calibration disagrees.** The same applies if the live calibration
  slope interval does not overlap the vault's.

### 5. The market check

- **When both lose to the market.** If both the candidate and production
  are significantly worse than the market (paired log loss against the
  decision-time consensus, 95% lower bound above 0), the report says so.
  It also adds: "market consensus as production is the alternative". That
  choice is the owner's.
- **Neither is a blocker.** Neither statement blocks or makes a
  recommendation by itself.

## Monitoring thresholds (alerts)

These are reported in the weekly shadow report. A critical alert also
fails the workflow run, which emails the owner.

| Alert                                         | Threshold                                                                                                    | Severity |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------- |
| Recorder run failed for a model               | any failed run                                                                                               | warn     |
| Repeated failures                             | 3 consecutive failed runs, or weekly coverage below 95%                                                      | critical |
| Slow run                                      | a run over 10 minutes                                                                                        | warn     |
| Input errors                                  | a missing input file, or no consensus for a due game                                                         | warn     |
| Calibration drift                             | last 100 scored games: slope outside [0.6, 1.5] or ECE above 0.08                                            | warn     |
| Candidate significantly worse (early warning) | at least 100 paired games, candidate − production log loss with mean above +0.02 and 95% lower bound above 0 | warn     |
| Production severe                             | see automatic demotion                                                                                       | critical |

## Automatic demotion of the production model

If, over its last **200 scored games** at either decision time, the
production model:

- has log loss minus the decision-time consensus with mean above **+0.10**
  and 95% lower bound above **+0.05**, or
- has a calibration slope whose 95% interval lies entirely outside
  **[0.5, 2.0]**,

then the slot falls back to **market consensus** automatically, a critical
alert fires, and the transition is logged with the evidence.

- **Why these thresholds.** They sit beyond anything seen historically.
  The worst model − market gap in Task 007's vault was +0.070, and no
  slope interval fell outside [0.5, 2.0] except the isotonic calibrator's,
  which never reached production. They catch a broken model, not a
  merely weaker one.
- **No automatic replacement.** The slot is never handed to another
  model without the owner's approval.

## Kill switch

- **What it does.** One command sets the slot to market consensus at once
  and fires a critical alert.
- **How fast.** The serving path rereads the slot within 60 seconds.
- **Reversing it.** Restoring production is a logged transition with the
  owner's approval.
