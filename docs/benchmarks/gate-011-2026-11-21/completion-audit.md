# Completion audit — Tasks 001–010 (Task 011)

Audited 2026-11-21 against each task doc's success criteria and checklist,
under the method pre-registered in `docs/tasks/011-stage-1-gate.md`
("Completion audit"). **Blocking** means a conclusion of the Stage 1
evidence report (`docs/stage-1-gate-report.md`) depends on the unmet item.

Status words: **met**, **partly met**, **not met**. Every checklist item
not listed below is `[x]` in its task doc, and its code and tests are on
`main` in the task's PR.

## Summary

| Task | PR         | Criteria met | Open items                                                               | Blocking gaps |
| ---- | ---------- | ------------ | ------------------------------------------------------------------------ | ------------- |
| 001  | #232, #233 | 5 of 6       | seasons 2020–2024 not backfilled; production odds history                | none          |
| 002  | #234       | 6 of 6       | two cited run directories no longer exist                                | none          |
| 003  | #235, #236 | 4 of 5       | 80+ favourite band still biased; intervals from the faulty generator     | none          |
| 004  | #237, #238 | 3 of 5       | 80+ band still biased; "no look-ahead" contradicted at −1 h              | none          |
| 005  | #239       | 4 of 5       | "no look-ahead" contradicted at −1 h for qb and injury                   | none          |
| 006  | #240       | 6 of 6       | stale "not running" statements                                           | none          |
| 007  | #241       | 3 of 4       | prospective record running but unpowered; stale statements               | none          |
| 008  | #244       | 5 of 5       | criteria met trivially (no eligible model); README entries               | none          |
| 009  | #245, #246 | 6 of 6       | "no category beat the market" overstated; −1 h cells use excluded inputs | none          |
| 010  | #247       | 7 of 7       | recorder cadence far below hourly; run log empty; a count                | none          |

No completion gap blocks the gate by the pre-registered test: no
conclusion depends on an unmet item. Two items are **integrity failures**
as well as completion gaps: "no look-ahead" (Tasks 004–005, at kickoff −
1 h) and the vault reproduction's 1e−12 rule (efficiency). Treating them
as non-blocking is a judgement the owner must accept as a waiver (D-163,
W-1 and W-2), not a finding of this audit. Three further findings are
**conditions** of the recommended conditional pass (see "Conditions" at
the end).

## Task 001 — historical odds and consensus feed

| Criterion                                                               | Status         | Evidence                                                                                                                                 |
| ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Six seasons (2020–2025) ingested, ≥95% matched with a closing consensus | **partly met** | 2025 only: 100% matched, 100% with a closing line (task doc table). The owner chose the 20K-credit plan; 2024 → 2020 land one per month. |
| `get_consensus(game_id, as_of)` correct and leak-free                   | met            | `lib/odds/as-of.ts`, `read.ts` leak tests                                                                                                |
| Coverage and data-quality report                                        | met            | `odds:report`                                                                                                                            |
| Market-only Brier / log-loss baseline                                   | met            | task doc, nflverse closing baseline 2020–2025                                                                                            |
| Sample join with the model for one season                               | met            | 2025, 284 games                                                                                                                          |
| Typecheck, lint, Prettier, full suite                                   | met            | PR #232 CI                                                                                                                               |

**Gaps.**

- **Seasons 2020–2024 not backfilled** (owner item, open). Non-blocking:
  every vault and development verdict is against the nflverse closing
  line, and the report states that the decision-time market exists only
  for 2025.
- **Production odds history.** The 2025 backfill went into the local
  database only; production has the live incremental feed since
  2026-11-20 (`live-cadence.json`: 84 consensus rows on the latest run).
  Non-blocking for Stage 1; it matters for the prospective record (see
  Task 010).

## Task 002 — market consensus benchmark

All six criteria met (`benchmark:market`, metrics with hand-computed tests,
no-look-ahead harness, first 2025 report, typecheck and suite).

**Gaps.**

- **Two cited run directories are gone.** The task doc cites
  `2026-11-16-05c426e5` and `2026-11-16-d649a0e4`
  (`docs/tasks/002-market-consensus-benchmark.md:87`, `:158`), which are
  not in `docs/benchmarks/`. The 2025 benchmark was rerun by Task 006
  (`calibration-2026-11-17-3efd2cc7`, largest difference reported there),
  so the numbers are reproducible. Non-blocking: the report cites no 002
  run.
- **"21 points" vs "17 points".** The criterion line says the model is 21
  points short on 80+ favourites (`:90`); the results section says 17,
  not 21 (`:151`). The later figure is the measured one. Non-blocking.

## Task 003 — favourite under-valuation

| Criterion                                              | Status      | Evidence                                                                                                    |
| ------------------------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------- |
| Root cause with a verdict per cause                    | met         | task doc root-cause table                                                                                   |
| Favourite-band bias eliminated on held-out 2025        | **not met** | three of four bands; the 80+ band (37 games) excludes 0 for every candidate (`favourites-2026-11-17-18581`) |
| Slope interval includes 1.0                            | met         | v_fix_structural 1.085 [0.77, 1.40]                                                                         |
| Brier and log loss ≥ v_current                         | met         | intervals include 0, point estimates better                                                                 |
| Before-and-after report and a promotion recommendation | met         | task doc; D-155                                                                                             |

**Gaps.**

- **80+ band.** Disclosed in the task doc and the report's calibration
  section (every version's bands, with intervals). Non-blocking: the
  report claims no fix of that band.
- **Intervals from the faulty generator.** The 003 doc says its intervals
  came from the broken LCG (D-156, fixed in #238). The report's 003 bands
  come from `favourites-2026-11-17-18581`, created after the fix.
- **Split overlap and neutral-site handling** (explorer notes): the
  calibrator seasons 2023–2024 sit inside the development history used by
  later tasks, and the neutral-site rule lives in the schedule. Both are
  disclosed in the 003 doc; neither feeds a Stage 1 conclusion.

## Task 004 — core model adjustments

| Criterion                                                     | Status                       | Evidence                                                                                                                            |
| ------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Each adjustment implemented, versioned, scored with intervals | met                          | `adjustments-2026-11-17-18581`                                                                                                      |
| v_adjustments ≥ v_fix, calibrated, bands unbiased             | **partly met**               | better on Brier and log loss, slope includes 1; the 80+ band still excludes 0                                                       |
| Improvement in targeted segments                              | met                          | task doc                                                                                                                            |
| Ablation per component                                        | met                          | task doc                                                                                                                            |
| No look-ahead leakage, proven by tests                        | **not met at kickoff − 1 h** | the gate's look-ahead audit: v_adjustments changed in 3 of 10 kickoff − 1 h pairs, restored by recorded starters (`lookahead.json`) |

**Gaps.** The −1 h leak is an integrity finding, handled by the
pre-registered rule: v_adjustments at kickoff − 1 h is excluded from the
gate's claims (direction only). The frozen model is not edited, because
editing it would restart the prospective record.

## Task 005 — independent and specialist models

Criteria met except "no look-ahead leakage": **not met at kickoff − 1 h**
for the qb specialist (3 of 10 pairs, recorded starters) and the injury
specialist (8 of 10 pairs, the game's own snap counts). Both excluded at
kickoff − 1 h. The −24 h forecasts passed every check (`lookahead.json`).

## Task 006 — calibration measurement

All six criteria met (`calibration-2026-11-17-3efd2cc7`, migration 0040,
immutability triggers present in production: `prod/prod-audit.json`).

**Gap.** Statements that live recording "is not running" are stale: it has
recorded into production since 2026-11-20 (`prod/prod-audit.json`: 28
version groups, 0 rows at or after kickoff). Corrected by a dated note in
the task doc. Also, nflverse's 2026-11-17 play-by-play re-release moves
efficiency's development scorecard slightly on a rerun; no other model
moves (see the vault reproduction in the report's integrity section).

## Task 007 — unseen games and market information

| Criterion                                                                                             | Status         | Evidence                                                                                               |
| ----------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| Vault audited, approved, locked, evaluated once                                                       | met            | access log, `static-audit.json` `vault`                                                                |
| Frozen models forecasting future games at both decision times, power analysis, weekly interim reports | **partly met** | recording since 2026-11-20; 1 game scored; every line interim (`prod/prospective-2026-11-21/run.json`) |
| Every candidate has a verdict with intervals and FDR                                                  | met            | BH recomputed exactly (`static-audit.json` `fdr`)                                                      |
| Stage 1 evidence report                                                                               | met            | `docs/stage-1-evidence-report.md`, superseded by the Task 011 report where they differ                 |

**Gaps.**

- **Prospective record unpowered.** It is the reason the recommendation is
  conditional. Not a defect of 007.
- **The 2004–2005 rehearsal.** The plan and the architecture row say a
  forecasts-only rehearsal ran on 2004–2005; only the 2014–2015 rehearsal
  run is in `docs/benchmarks/` (`rehearsal-007-2026-11-19`). Non-blocking:
  no verdict depends on it.
- **Game counts.** The vault is described as 933 games with a closing
  line in one place and 890 regular-season paired games in another; both
  are right for what they count (889–890 depending on the decision time's
  pairing). The report quotes the paired count per line.
- **Stale "not running" statements** (`:214`, `:228`). Corrected by a
  dated note.
- **Pre-registration timing rests on a local commit date.** The plan's
  commit `6932af7` is 9 seconds before the vault opened by its committer
  date; the branch was first pushed 22 minutes after the opening (GitHub
  push events, read 2026-11-21). Nothing contradicts the order, but only
  the local timestamp shows it.

## Task 008 — synthesis engine

All five criteria met, trivially: the gate admitted no model, so the
synthesis is the market at both decision times (D-160). The synthesis
truncation cases pass 20 of 20. **Gap:** `docs/benchmarks/README.md` has
no entries for `synthesis-008-2026-11-20` or the 009 runs. Added.

## Task 009 — multi-model disagreement

All six criteria met.

**Gaps.**

- **"No category beat the market" is overstated.** One cell of the track
  record (kickoff − 24 h forecasts explained at kickoff − 1 h, input
  difference, residual factor, 59 games) has a loss-difference interval
  wholly below zero (`explain-009-2026-11-20` `cells[50]`). The doc's
  category-level summary does not mention it. The report lists it under
  "Where forecasts beat the market" with how much it can bear. Corrected
  by a dated note.
- **The kickoff − 1 h cells pool excluded inputs** (qb, injury and
  v_adjustments at −1 h). The report withholds their magnitudes.
- **Rules revised after the first hand check** (disclosed in the doc,
  `preregistered-rules/` and `revision-1/`). The gate's pre-registration
  check uses the commit that governs the final runs.

## Task 010 — shadow mode

All seven criteria met (lifecycle replayed in production: 23 events,
production `v_fix_structural@task-003+82bd451eb7f9`; shadow rerun
identical).

**Gaps.**

- **The recorder runs about every 8 hours, not hourly.** GitHub ran the
  `7 * * * *` schedule three times on 2026-11-20 (`live-cadence.json`).
  The kickoff − 1 h window is one hour wide, so most −1 h forecasts will
  be missed, and −24 h forecasts recorded hours late. The one game scored
  so far was recorded by manual runs. **Condition** (below).
- **The Task 010 run log was empty at the audit** (`prod/prod-audit.json`
  `runLog`): no game fell in a window between the merge and the audit, so
  no production row yet carries an input snapshot id. **Condition.**
- **No decision-time market for the scored game** (`withDecisionMarket` 0) and no synthesis rows (synthesis needs a consensus at the decision
  time). Follows from the cadence and from production having no odds
  history before 2026-11-20. **Condition.**
- **The first outcome predates the criteria commit** (outcome
  2026-11-20 09:58Z, criteria `e1af1d4` 23:32Z). No shadow evaluation
  existed then, so nothing was tuned on it. Disclosed.
- **"the other 10 recorded models"** (`docs/tasks/010-shadow-mode.md:55`)
  should be 12 (8 Task 004–005 models in development plus 4 Task 003
  versions). Corrected.

## Conditions of the recommended conditional pass

1. **Live recording on time.** The recorder must run inside every
   kickoff − 1 h window (an external hourly trigger, as live-sync has, or
   a wider schedule). Until then the −1 h prospective record grows only by
   manual runs.
2. **The first Task 010 run-log rows and snapshot ids in production**,
   confirmed by the next read-only gate audit.
3. **Decision-time market capture** for recorded games, so the outcome
   tests against the decision-time market can accumulate.
4. **The prospective targets**: 1,385 games for the outcome tests, 849
   per decision time for the market-more-reliable test, 300 for closing
   line value, read only when powered.
