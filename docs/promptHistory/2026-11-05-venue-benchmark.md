# 2026-11-05 — Venue benchmark (Task 101)

## Original prompt

Owner: "flag is set in production, start the benchmark task", after Task
100 (the Polymarket evaluation ledger) merged and the production flag was
set.

## Refined prompt

Build the internal benchmark that D-140 reserved for its own task:

- Pair each venue `t24` / `t1` quote with Mantua's own view of the same
  game at the same checkpoint — the legacy model's latest pregame view,
  the shadow Elo row at that checkpoint, and the sportsbook observation at
  that checkpoint — on settled games only, home perspective.
- Report comparison statistics about Mantua's forecaster only: the
  subject's Brier and log loss, the paired per-game Brier difference
  against the venue with a bootstrap interval, the mean absolute gap, and
  the share of games where both favour the same team. Never a venue
  price, probability or series; prove it with a test.
- Operator-only surfaces: an `/api/ops/*` endpoint behind the operator
  key and a script that renders the JSON as Markdown.
- Reuse the shadow report's scorer and bootstrap; tests first; the full
  checks; D-141 for the surface decision.

## Why the refinement is better

"The benchmark task" is named but not specified anywhere. D-139 condition
2 constrains what it may output, and D-140 item 6 says it must never
surface a venue price. The refinement turns those into the report's
shape (differences and agreement, not levels), fixes the pairing rule
(same checkpoint, not latest row, which Task 088 showed matters), and
chooses operator-only surfaces so the public calibration view stays as
it is.

## Success criteria agreed

Exact-value tests on hand-computed pairs; a serialised-report test with
no venue price; operator-only access; all checks green.

## Failure criteria agreed

A venue quote on any surface; a public route; scoring a quarantined row;
cross-checkpoint pairing.
