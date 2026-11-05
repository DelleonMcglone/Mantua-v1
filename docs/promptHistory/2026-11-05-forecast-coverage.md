# Prompt history — forecast coverage (Task 104)

**Original (owner, 2026-11-05):** "… complete all outstanding task"

**Refined:** Of the roadmap's outstanding items that can be completed from
the repository, add the forecast-coverage denominator that P0.3 and P0.4
both call for: for the resolved regular-season games in the report's
window, count which kinds of ledger rows exist (legacy pregame view, with
book reference, settled, shadow per checkpoint, legacy checkpoint per
checkpoint, scheduled pair) and surface it in `/api/calibration` and the
scorecard, versioned, with the limitation rewritten to state the
denominator. Pure counting module plus one read of the events table; no
behaviour change anywhere else.

**Why the refinement is better:** it turns "complete all outstanding
tasks" into the one measurable gap the two scorecards themselves
flagged, keeps the counting pure and testable, and leaves the items that
need production access (the SQL audit, onchain reads) explicitly listed
as not done rather than approximated.
