# 2026-11-04 — Shadow pairing alignment, Step 0 (Task 088)

Owner, after reading `docs/audits/2026-11-04-p0-readiness-assessment.md`:
"The highest priority is the legacy and Elo comparison… I would not
immediately implement the proposed legacy recorder. First, have Claude
Code confirm whether the evaluation can use existing legacy forecasts
fairly… The objective is to compare model quality under the same
information conditions, not merely accumulate 120 games." Authorized one
read-only follow-up: "Investigate the forecast pairing problem, determine
whether it prevents a statistically valid 120-game evaluation, and
propose the smallest correction. Keep it read-only until the
implementation plan is approved."

Delivered as `docs/audits/2026-11-04-forecast-pairing-investigation.md`:
the gate's criteria 2 and 3 cannot both be met at n = 120 (per-game SD
≈ 0.093 ⇒ 0.0166 minimum detectable difference); misalignment is
one-directional against legacy; coverage depends on user scans. Proposed
Step 0 (report-only) and Step 1 (scheduled legacy checkpoint row).

Owner: "Go ahead with Step 0, the read-only report change."

Refined as Task 088: gap fields on every pair; windows t24 ± 6 h, t1 ± 2 h
declared and versioned before any paired game settles; an `alignment`
summary per checkpoint; `promotionAligned` judged by the same
`evaluatePromotion` as the existing block. Why this shape: the owner's
question ("can existing legacy forecasts be used fairly?") becomes a
measurement the report answers from the first game week, without writing
anything, and the thresholds stay in one function so the two blocks can
never disagree on what "met" means.
