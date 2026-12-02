# Prompt history — scheduled legacy checkpoint (Task 103)

**Original (owner, 2026-11-05):** "Renumber yours to 102, then approve
Step 1 and complete all outstanding task"

**Refined:** Implement Step 1 of the forecast-pairing fix as designed in
`docs/audits/2026-11-04-forecast-pairing-investigation.md` §6: at the live
tick that writes a shadow Elo row for a (game, checkpoint), also run the
legacy estimator once for the home side and append its view under a new
ledger source `checkpoint`, snapshotting the checkpoint and hours to
kickoff. Pair shadow rows with the same-checkpoint legacy row when one
exists. Keep `checkpoint` rows out of the edge qualifier's calibration
count, the autonomy-readiness rules and every legacy section of the
calibration report (investigation §7 question 2, recommendation "no").
No new flag, no migration, no change to what the product shows or trades.

**Why the refinement is better:** it names the single write path, the
pairing rule, and the three exclusions the design called out, so the
research change cannot move a trading gate, and it scopes the rest of
"all outstanding tasks" to what can be done from the repository: the
renumbering (Task 102, #202) and this task. The remaining outstanding
items that need production or owner access are listed in the report.
