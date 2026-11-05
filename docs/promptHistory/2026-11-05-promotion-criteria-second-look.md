# Prompt history — promotion criteria second look (Task 106)

**Original (owner, 2026-11-05):** "Go with option (a) and bump the
criteria version"

**Refined:** Implement §5.4 option (a) of the pairing investigation:
keep every threshold of criteria version 2026-11-03.1, declare 120
paired games a checkpoint at which the criteria are printed but nothing
is decided, and pre-declare a second look at 260 paired games (about the
end of 2027 week 8) with the same thresholds at which an all-met result
proposes promotion. Bump the version to 2026-11-05.1, expose the look
and a `promotable` flag beside `allMet`, print them on the scorecard,
and record the amendment in D-134 and Task 087 before the first paired
game settles.

**Why the refinement is better:** it fixes the two numbers and the
meaning of each look in code and in the decision log at the same time,
so the gate stays pre-registered, and it keeps older scorecard inputs
renderable.
