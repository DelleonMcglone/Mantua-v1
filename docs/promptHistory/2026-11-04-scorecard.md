# 2026-11-04 — Production performance scorecard (Task 090, roadmap P0.4)

Owner: "continue the Prioritized Development Roadmap" after Task 089, with
new branch per task. Roadmap P0.4: "Report Brier score, log loss,
calibration, sample size, and forecast coverage for comparable resolved
games. Compare legacy, Elo shadow, and sportsbook reference probabilities
on matched observations. Break down results by favorite/underdog,
home/away, and model disagreement bands. Explicitly distinguish model
forecast quality from hypothetical trade profitability. Track sample size
and uncertainty… Definition of done: a versioned, reproducible scorecard
with matched-game comparisons and clearly stated limitations."

Refined as Task 090: the numbers already exist on `/api/calibration`; the
deliverable is the reproducible artefact — a pure renderer with a version,
a CLI that saves the input beside the output, a SHA-256 for the input,
sections that keep forecast quality, market disagreement, simulation and
governance apart, and a limitations section generated from the report's
own counts (including the minimum detectable paired Brier difference at
the paired n). Forecast coverage is listed as a limitation rather than
built, because it needs the events table. While building the fixture the
legacy sections turned out to include shadow rows; that was fixed and
tested in the same task (D-137) because a scorecard that mixed the two
models would be wrong on its first real render.
