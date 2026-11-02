# 2026-11-02 — NFL forecast calibration and evaluation, Phase 1

Owner prompt 1: the brief "Mantua NFL Forecast Calibration and Evaluation"
(four named probabilities, append-only market observations, no-vig
consensus, Brier/log loss/CLV with chronological splits, a logit
shrinkage candidate tested on a weight grid, nothing user-facing or
trade-affecting without a flag and approval; the November 1 ten-game
comparison as a diagnostic, not a target) with "Before you do anything
explain to me you understand and what the plan is."

Owner prompt 2: approval to proceed with Phase 1 on a branch from main,
tests first; preserve the independent model; reuse Tasks 077/079/080;
investigate free historical odds (nflverse) before any paid provider and
document coverage, timestamps, licensing, limits; capture 24 h and 1 h
before kickoff with 1 h as the primary benchmark; reproduce November 1
where possible; return with findings before Phase 2; do not optimise
toward November 1.

Delivered as Task 081 (`docs/tasks/081-calibration-phase1.md`): market
observations with raw prices and labels; four labelled probabilities on
every analysis; home-gap and paired comparison in the calibration report
with a date window; nflverse closing-line benchmark in the replay
(119 games: estimator 0.2413 vs close 0.2259, paired +0.0154 with an
interval through zero; below the market in 61%, mean −359 bps). Decisions
D-128, D-129.

Follow-up the same day: the live report showed November 1 as twelve
pending rows (no Mantua market → no outcome row). Settled at read time
from the canonical final and the last pre-kickoff observation
(`settle-from-finals.ts`), so the reproduction can run.

Reproduction (after the settlement fix): ledger November 1 window — 7/10
picks with one pass (brief: 7, 2, 1), Mantua Brier 0.2005 (brief 0.202),
book at forecast time 0.1780 (brief's 0.165 was the close; nflverse close
0.1699), below the book in 8 of 11 (brief 9 of 10), mean gap −689 bps,
paired Brier +0.026 [−0.039, +0.091]. Phase 1 complete; awaiting the
owner's decision on Phase 2.
