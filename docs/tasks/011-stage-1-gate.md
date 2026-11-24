# Task 011 — Stage 1 gate: show when forecasts beat market prices, and when they don't (P0, Stage 1 milestone)

Owner brief, 2026-11-21. Branch `011-stage-1-gate`, from `main` after Task
010 (PR #247). The pasted brief ended at "Engineering standards — TDD for
any code written in this task"; the standards of Tasks 008–010 apply:

- tests first;
- files under 150 lines;
- purpose statements;
- seeded;
- lint and typecheck before every commit;
- architecture notes.

## Owner decisions (2026-11-21, before the audit)

- **Vault reproduction.** A logged "reproduction" opening of the vault,
  under the same plan and frozen code. Its result must match the original
  exactly, and nothing is decided from it.
- **Production reads.** A read-only GitHub workflow using the existing
  `DATABASE_URL` secret. Only SELECT queries, with the results uploaded.
- **Independent review.** A separate agent on a different model, given
  only the repo, the run registry and the report. No Gemini CLI is
  installed. The report says the reviewer is a Claude model.

## Description

This task builds no models. It audits Tasks 001–010, assembles the
Stage 1 evidence report, has it reviewed independently, and prepares a
gate decision and a machine-readable signal eligibility list for Stage 2. The decision needs the owner's sign-off: the agent prepares it and
stops.

## Pre-registered audit method (written before any audit result)

### Completion audit

For each task:

- every success criterion and checklist item: met, partly met or not
  met, with evidence (run id, test, commit);
- every gap, and whether it blocks the gate.

**Blocking.** A gap blocks only if a conclusion of the evidence report
depends on the unmet item.

### Look-ahead

1. **The existing no-look-ahead tests.** They are listed per family
   (models, synthesis, explanations) and must pass.
2. **Future-data invariance on 20 forecasts.**
   - **The sample.** 20 (model, game, decision time) forecasts drawn
     with seed 20261121 from Task 007's development forecasts for 2025,
     plus 20 synthesis cases.
   - **The check.** For each one, every datum dated after the as_of is
     removed (later games' scores, injury report rows filed later, snap
     counts, play-by-play and team stats of later games, the game's own
     post-kickoff data, and consensus snapshots after the as_of). The
     forecast is rebuilt, and it must be identical (|Δp| ≤ 1e−12).
   - **A failure** is look-ahead, and its source is named.
3. **Classification.** A changed forecast is a look-ahead failure.
   - **Where the data was public anyway.** If the changed input is a
     recorded stand-in for information that was public at the as_of (for
     example, the starting QB recorded after the game, when inactives
     were announced before the decision time), it is reported as a proxy
     with its risk.
   - **Either way, the result is excluded.** Every result that uses the
     input is excluded from the gate's claims.
   - **Direction can still be stated.** Leakage can only flatter a
     model. A leaked model that still lost to the market supports "the
     market is more reliable" a fortiori, but its magnitude is not
     quoted.

### Vault

- **The access log.** It must show only the pre-registered evaluation
  (opened, completed) and this task's logged reproduction.
- **The run registry.** No run config (`docs/benchmarks/*/run.json`)
  trains, tunes or calibrates on 2006–2009. Only the vault run tests on
  them.
- **The guards.** The vault guard tests pass.

### Pre-registration

The commit time of each plan must precede the creation time of every
run it governs:

- the 007 evaluation plan;
- the 008 rules;
- the 009 rules;
- the 010 criteria.

### Frozen versions

- **Vault.** The reproduction opening reruns the vault evaluation at the
  frozen hashes. Every number in every verdict line must equal the
  original within 1e−12.
- **Shadow.** The shadow evaluation is run twice on the same production
  data, and the two must be identical.
- **Recorded versions.** Every live record's version maps to a frozen
  hash in `docs/vault/frozen.json` or the lifecycle registry.

### Multiple comparisons

Benjamini–Hochberg q-values are recomputed from the stored raw p-values
of each family (the verdict family and the segment family). They must
equal the stored q-values within 1e−9, and every verdict must follow
from its q-values.

### Live records

On production:

- the immutability and stamping triggers exist and are enabled;
- no live forecast has `recorded_at` at or after its kickoff;
- every forecast's version is registered or frozen.

## Pre-registered gate rules

- **Pass.** Both audits are clean, or have only non-blocking gaps, and
  the report maps where signals beat the market and where they don't,
  with intervals. This holds even if no signal beats the market.
- **Conditional pass.** As for a pass, but key results are still interim
  (an underpowered prospective record). The report lists exactly what
  must be confirmed, and when.
- **Fail.** Any blocking gap, or an integrity failure in a result the
  conclusions rely on. The report lists what must be fixed before
  re-review.

## Pre-registered eligibility rules (per signal and decision time)

| Status           | When                                                                                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **approved**     | vault verdict "adds information beyond market" (FDR-adjusted), integrity clean, and the prospective record powered and not contradicting it    |
| **interim**      | vault "adds information beyond market" with integrity clean but the prospective record underpowered; or a vault verdict of "insufficient data" |
| **not approved** | vault "market is more reliable" or "no measurable information", or the result excluded for integrity                                           |

- **Market consensus** is always approved: it is the baseline Stage 2
  uses when nothing else is.
- **A synthesis version** is listed as what it is: market consensus when
  no model passes the 008 gate.

## Success criteria

- [x] A completion audit of Tasks 001–010, with evidence and the gaps
      classified.
- [x] An integrity audit covering every item above, with evidence.
      Failures are excluded from the gate.
- [x] The Stage 1 evidence report. Every number links to its source run,
      and the "market more reliable" section is as detailed as the "beats
      the market" section.
- [x] An independent review, with every finding recorded and resolved or
      rejected with reasons. Anything shown wrong is rerun.
- [x] A gate decision prepared for the owner's sign-off, and a
      machine-readable signal eligibility list.

## Failure conditions

- A number in the report without a source run.
- An integrity failure hidden, or a leaked result used for a claim.
- The decision recorded as made without the owner.
- A segment or model left out because it was unflattering.

## Checklist

- [x] Task doc with the audit method and gate rules (this file)
- [x] Completion audit
- [x] Integrity audit scripts, tests first
- [x] Vault reproduction opening (logged); shadow rerun; live-store checks
      (read-only workflow)
- [x] Evidence report generator, tests first
- [x] Eligibility list writer, tests first
- [x] Independent review and resolutions
- [x] Gate decision draft (D-163, pending sign-off), architecture notes

## Results (2026-11-21)

- **Report.** `docs/stage-1-gate-report.md` (`npm run gate:report`).
  On the vault, the market is more reliable for all 28 lines (17 distinct
  results). No vault line or segment shows a model adding information.
  The leads (Task 005 efficiency against the 2025 decision-time
  consensus, one Task 009 cell) are uncorrected and used for no claim.
- **Integrity.**
  - Registry, vault log, pre-registration, BH and frozen hashes pass.
  - Look-ahead: 20 + 60 stratified pairs. Injury, qb and v_adjustments
    at kickoff − 1 h are excluded; no kickoff − 24 h forecast changed.
  - The vault reproduction misses the 1e−12 rule for efficiency's
    combination gain (no verdict changed).
  - The production audit is clean, but the live recorder ran about every
    8 hours on its first day.
- **Review.** `docs/benchmarks/gate-011-2026-11-21/review.md`: 15 findings
  (1 blocking), all resolved or disclosed. The extended look-ahead was
  rerun for finding 3.
- **Decision.** D-163, **signed off by the owner on 2026-11-21: conditional
  pass**, accepting waivers W-1 (look-ahead) and W-2 (reproduction).
  Conditions C-1 to C-4 are dated; the pass lapses on 2026-12-01 if C-1 to
  C-3 are not met.
- **Eligibility.** `docs/benchmarks/gate-011-2026-11-21/eligibility.json`:
  no model signal approved; market consensus is the baseline.

## Conditions check, 2026-11-24

Read-only `gate-audit` run 45305484580; evidence in
`docs/benchmarks/gate-011-2026-11-21/prod/conditions-2026-11-24/conditions.json`.
**The owner accepted C-1, C-2 and C-3 as met on 2026-11-24** (D-163).
The lapse on 2026-12-01 no longer applies; C-4 stays open.

- **C-2, run log.** 225 `shadow_runs` rows since 2026-11-21 21:58Z, each
  with a snapshot id (the column is NOT NULL). Reads as met.
- **C-3, decision-time market.** `withDecisionMarket` is 9 of 10 scored
  games on all 30 prospective lines. Reads as met.
- **C-1, on-time recorder.** The cron-job.org dispatch (every hour at :55)
  exists since 2026-11-24. Before it, two week-12 kickoff − 1 h windows were
  missed: the Monday game's, and one of Sunday's two 21:25Z games. Two
  recorder runs were not started by GitHub because of account billing.
- **Integrity.** No forecast at or after kickoff, no unmapped version,
  triggers enabled, shadow re-run identical.
