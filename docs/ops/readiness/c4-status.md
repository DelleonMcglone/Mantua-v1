# Stage 1 gate condition C-4: requirements, status, remediation

## What C-4 requires

The text is in `docs/decisions/v2-open-decisions.md` (D-163's conditions, around line 2700), amended by D-184 (around line 2730).

C-4 requires the **prospective test** to be powered on games that had not been played when their forecasts were recorded. The targets per decision time (kickoff − 24 h and kickoff − 1 h) are:

| Test                                                              | Target                                                                                            | Source                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Outcome tests (model vs decision-time market, log loss and Brier) | **1,470** scored games (was 1,385; raised by D-184 after the Track B power study grouped by week) | `server/src/lib/evidence/prospective.ts:23` `TARGETS.outcome` |
| "Market more reliable"                                            | 849                                                                                               | `TARGETS.marketMoreReliable`                                  |
| CLV                                                               | 300                                                                                               | `TARGETS.clv`                                                 |

Until a test reaches its target, its result is "interim": not evidence for or against a model.

## Status

From the weekly `prospective-report` workflow, run of 2026-12-16 05:16Z:

| Decision time  | Scored                          | Outcome target | CLV target |
| -------------- | ------------------------------- | -------------- | ---------- |
| kickoff − 24 h | about 36 to 37 per frozen model | 36 of 1,385    | 36 of 300  |
| kickoff − 1 h  | about 34 to 35                  | 34 of 1,385    | 34 of 300  |

C-4 is **open and not close**. At about 16 NFL games a week in season, and two decision times, 1,470 scored games per decision time takes about five NFL seasons. The CLV target (300) is the nearest. It needs about 265 more games, roughly 17 game weeks, which runs past this season's playoffs into the 2027 season.

The weekly report still printed the old target (1,385). The code holds 1,470; the run used a build before D-184 merged. Confirm the next run prints 1,470.

## Stray versions in the report

The report also lists `1.0.0+f38c46c57189` and `task-003+0637855a84c5` as "Frozen: no (new record)", with 1 to 2 games each. Both hashes were recomputed from the commit of #310 (2026-11-29) and match exactly.

They are rows recorded during the #310 window, which moved the frozen closure; #317 restored it the same day. Since then:

- no file in the closure has changed on main;
- `frozen-versions.test.ts` passes.

This is a known, closed incident. The rows stay; deciding about them is the owner's call (memory: frozen closure rule).

## Proposed remediation

1. **Do not waive C-4, and do not lower its targets to reach them sooner.** It closes only with time. Lowering the target after seeing interim data would spend the test.
2. **Keep the evidence flowing.** The hourly `calibration-live` records forecasts and the weekly `prospective-report` scores them; both run green. No action is needed beyond keeping Actions billing and the Neon quota healthy (both have stopped the pipeline before).
3. **Small report fixes**, which do not change any rule:
   - add a "market more reliable n of 849" column to `report.md` (it is in `run.json`, not the table);
   - print the target version, so a stale build is visible.
4. **What Stage 3 can do meanwhile.** C-4 gates any _model signal_. It does not gate market-consensus markets: production serves the market consensus (D-178 kill switch on). The seeder's activation is gated by the security review and the owner, not by C-4.
