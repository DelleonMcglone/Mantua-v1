# Task 122 — hide the model's version and provenance from the Analyst view

## Description

Reviewing an Analyst answer for an NFL game, the win-probability chart
showed "version task-004+0f45c5191a20" on the model's row and, below,
"Served for this game: v_adjustments, version task-004+0f45c5191a20.
Mantua's model (v_adjustments) for NFL win probability." The owner said
on 2026-12-10 that a user should not see this. It is internal
provenance: it stays in the result and the server's records, and leaves
the chart.

## Success criteria

- No row of the probability chart draws a version.
- While a model is served, the status block has no "Served for this
  game" sentence, no version and none of the server's
  `production.statement`.
- The result, the row's `version` field and all server logging are
  unchanged.
- When no model is served, the reader is still told the number is the
  market consensus.

## Failure conditions

- A version string or the "Served for this game" sentence anywhere in
  the chart.
- Any change to what the server records or returns.
- The client claiming "production" for a served model.

## Edge cases

- Model served with a confidence: the confidence line stays, first.
- No model served: the consensus sentence stays, with the server's
  statement when it gave one.
- The calibrated blend's row also loses its drawn version.

## Follow-up (owner said yes, 2026-12-11)

The model's internal name leaves the labels too: the chart row and the
expected-value calculator's probability label read "Mantua model", not
"Mantua model (v_adjustments)".

## Checklist

- [x] Failing tests for the two labels, then the labels changed

- [x] Failing unit test for the status block
- [x] Status block: no served-model sentence (`adapter-probability.ts`)
- [x] Row: no drawn version (`ProbabilityBar.tsx`)
- [x] Browser test updated (`research-p1-models.spec.ts`)
- [x] `docs/architecture.md` and prompt history updated
- [x] Type check, lint, unit and browser tests pass
