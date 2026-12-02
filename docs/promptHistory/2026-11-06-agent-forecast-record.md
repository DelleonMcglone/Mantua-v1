# Prompt history — forecast record on the public agent page (Task 107)

**Original (owner, 2026-11-06):** "start P2.3 now"

**Refined:** Add the forecast half of the public agent page: for the
agent owner's own ledger rows, show sample size, Brier and log loss,
calibration bins and error, the sportsbook reference with the paired
difference and the smallest gap an interval could clear at that n, every
outcome including losses, and model-version and source provenance, with
generated sentences that say what the numbers cannot show. Keep it
visibly separate from realised P&L, chain-verified fills and the
simulated block (Task 070), exclude evaluation rows, add no parameter
that filters by outcome, and keep the mapping to rows pure and tested on
both sides of the wire.

**Why the refinement is better:** it maps each noun in the roadmap's
definition of done to a field, reuses the scoring the calibration report
already uses rather than inventing a second one, and makes the honesty
requirements (no selective wins, no noisy result dressed as a finding)
properties of the code rather than of the copy.
