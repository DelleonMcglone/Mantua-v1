# Task 108 — Confidence measure: does the legacy model sit too close to 50%?

Owner, 2026-11-07 (post-mortem on Jaguars 33, Ravens 10): the agent had
Baltimore at 34.5% against the market's 20%; "it shades big favourites
down and big underdogs up, every game … the miss is always in the same
direction. Next step is measuring it properly: comparing how far the
agent's numbers sit from 50% against how far the markets' do, across
every logged forecast."

## Task description

Three reads of the one question on the settled pregame views, pure, in
`server/src/lib/forecast/confidence.ts` (fit and grid in
`confidence-fit.ts`, the sentence in `confidence-reading.ts`):

1. **Extremity.** Mean |p − 0.5| for the model and for the sportsbook
   reference on the same views; the paired difference with a seeded
   bootstrap 95% interval; the share of views where the model is the one
   nearer 50%.
2. **Market slope.** OLS of logit(model) on logit(reference). Below 1 the
   model's log-odds are a compressed copy of the market's.
3. **Outcome slope.** y ~ σ(a + b·logit p) by Newton–Raphson, for the
   model (with a bootstrap interval on b) and for the reference. b > 1
   means outcomes were more extreme than the forecasts said:
   underconfidence. Then a **temperature grid** (τ ∈ 0.75 … 3 applied to
   the model's log-odds) scored on the same chronological half split and
   30-pair held-out rule as the Task 082 shrinkage grid; a τ is
   recommended only when the held-out half is large enough and it beats
   τ = 1 there.

Wired as `confidence` on `/api/calibration` (legacy rows only, like every
legacy section) and rendered as scorecard section 3b with a limitation
line below ~120 views. Nothing changes what the product shows or trades:
a recommended τ is a candidate for the owner, exactly as the shrinkage
weight is.

## Success criteria

- [x] On a synthetic model whose log-odds are half the truth's, against a
      reference equal to the truth and outcomes laid out to the true
      frequencies (120 views): model nearer 50% on 100% of views with the
      interval excluding zero; market slope ≈ 0.5; model outcome slope
      ≈ 2 with its interval above 1; reference slope ≈ 1; τ = 2
      recommended out of sample.
- [x] A calibrated model: slope ≈ 1, no temperature recommended.
- [x] A thin sample refuses to recommend and says so; an empty ledger is a
      zero report.
- [x] The calibration report carries the measure on legacy rows only; the
      scorecard renders 3b and its limitation, and renders nothing for
      inputs that predate the measure.
- [x] typecheck, eslint --max-warnings 0, prettier; 33 tests across the
      affected files pass.
- [x] First real render (2026-11-07, 18 views) found the `Mean |p − 50%|`
      labels splitting their table column: the Markdown table helper now
      escapes a literal pipe inside a cell (test first), and the 2026-11-07
      record was re-rendered from the fixed renderer.

## Failure conditions

- A temperature applied to production probabilities — none; this is a
  read, like Task 082.
- A recommendation on a thin held-out half — guarded by MIN_TEST_PAIRS.

## Out of scope

- Changing the estimator. If the first real read confirms the direction
  beyond noise, the fix is a separate, versioned task with the owner's
  approval (D-144).

## Erratum (2026-11-17): bootstrap random generator

The seeded generator behind this task's bootstrap intervals,
`(s · 1103515245 + 12345) mod 2^31` computed in floating point, exceeds
2^53, drifts off the integer sequence after one step and falls into short
cycles (11,460 distinct values in 200,000 draws), so its intervals were
too narrow and lopsided. It is replaced by an exact 32-bit generator
(`server/src/lib/forecast/seeded-random.ts`, Mulberry32), keeping the
same seed. Point estimates are unchanged. The confidence reading's bootstrap intervals (the extremity difference and the outcome-slope interval) now come from the corrected generator; the unit tests that require those intervals to exclude 0 on their fixtures still pass. Production readings change on the next deploy.
