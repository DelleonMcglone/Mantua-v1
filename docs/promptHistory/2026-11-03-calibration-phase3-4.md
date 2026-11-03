# 2026-11-03 — NFL forecast calibration, Phases 3 and 4

Owner: "continue with phase 3 and 4".

Delivered as Task 083 (`docs/tasks/083-calibration-phase3-4.md`). Phase 3:
signed closing-line value with an explicit selected side, split
executable (pool) vs reference-only (book); a fee- and depth-aware trade
simulation on executable pool quotes only, with every assumption printed
and a disclaimer — both honest zeros today because no ledger forecast has
had a Mantua pool quote. Phase 4: ablations of home advantage, record
prior and form weight (raising home advantage closes the gap to the close
and worsens held-out Brier at every step: overfitting, nothing promoted);
an Elo rating seeded from the prior season beats the deployed estimator
on 2026 weeks 5–8 (0.2348 vs 0.2434) and loses on 2025 weeks 5–18 (0.2320
vs 0.2168), so it is the candidate to revisit, not a change. D-131.
