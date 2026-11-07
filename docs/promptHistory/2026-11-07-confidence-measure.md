# Prompt history — confidence measure (Task 108)

**Original (owner, 2026-11-07):** post-mortem on Jaguars 33, Ravens 10,
ending: "Next step is measuring it properly: comparing how far the
agent's numbers sit from 50% against how far the markets' do, across
every logged forecast. If it's consistently too timid, that's one fix
instead of ten small ones."

**Refined:** Add a pure confidence measure to the calibration report and
scorecard, on the settled pregame legacy views: the paired extremity
difference against the sportsbook reference with a bootstrap interval
and the share of views where the model is nearer 50%; the slope of the
model's log-odds on the market's; the outcome slope of a logistic fit
for the model and for the reference with a bootstrap interval; and a
temperature grid scored out of sample under the same split rule as the
shrinkage grid, recommending a stretch only when it beats as-is on a
large enough held-out half. Change nothing the product shows or trades.

**Why the refinement is better:** the owner's measure (distance from
50%) is one of three reads that can disagree — a model can be nearer 50%
than the market yet calibrated if the market is overconfident — so the
outcome slope is included as the read that answers "too timid relative
to reality", and the temperature grid turns "one fix" into a number
tested out of sample before anyone applies it.
