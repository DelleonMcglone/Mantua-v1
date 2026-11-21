# Task 010 — Run new models in shadow mode before production (Stage 1, P0)

Owner brief, 2026-11-20. Branch `010-shadow-mode`, from `main` after Task
009 (PR #245). The pasted brief ended at "Success criteria — The lifecycle
registry,"; the success criteria below are written from its requirements.

**Status: done.** Decision D-162. Operations are in
`docs/runbook-shadow-mode.md`, and the criteria in
`docs/shadow-promotion-criteria.md` (committed `e1af1d4`, before any
result).

## Owner decisions (2026-11-20, before the build)

- **Decision times.** Kickoff − 24 h and kickoff − 1 h, the times every
  candidate has been recorded at since 2026-11-20.
  - The brief asked for Friday and kickoff − 90 min. Those times are fixed
    inside the frozen model code, so adding them would make new versions
    and restart every prospective record.
  - Friday and −90 min stay a separate decision.
- **Production today.** The deployed estimator, `v_fix_structural` (the
  D-154 weights: margin 200 bps per point, form gap 1,000), is registered
  as the production model. It is grandfathered from the owner's
  2026-11-16 decision to keep the live weights. Nothing users see changes
  in this task unless the kill switch or automatic demotion fires.
- **Shadow Elo** (Task 087, D-134) joins the lifecycle as a shadow
  candidate, keeping its record.

## Description

A lifecycle for every model in the slot "NFL win probability":
development → shadow → production → retired.

- **Logging.** Every transition is logged with who, when, why and the
  evidence.
- **One production model.** The slot has exactly one production model at
  a time. With none, production is the market consensus, and the serving
  path says so.
- **Shadow output.** Candidates run in shadow on the same inputs and
  decision times as production. Their forecasts are recorded and scored,
  and only evaluation and monitoring code can read them.
- **Weekly report.** It compares each candidate with production and the
  market, with operational checks and alerts.
- **Promotion.** It needs the pre-registered criteria
  (`docs/shadow-promotion-criteria.md`) and the owner's recorded approval.
- **Rollback, kill switch and automatic demotion** are built and tested.

## Which candidates qualify

| Model                                                     | Report   | Initial state   | Why                                                                                                                                        |
| --------------------------------------------------------- | -------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `v_fix_structural`                                        | 003      | **production**  | Deployed since D-154; Task 003 recommended observing it with its production forecasts as the record; grandfathered (owner decision above). |
| `v_adjustments`                                           | 004      | **shadow**      | Task 004: "replace v_fix with v_adjustments as the shadow-mode candidate", better than v_fix out of sample, calibrated.                    |
| `synthesis`                                               | 008      | **shadow**      | D-160: shadow mode recommended, as a recording (it equals the market until a model passes the gate).                                       |
| `shadow-elo`                                              | 087      | **shadow**      | Already in shadow under D-134; owner decision above.                                                                                       |
| the other 12 recorded models (Task 011 audit: 12, not 10) | 005, 003 | **development** | Task 007: "market is more reliable", with no shadow recommendation. They stay recorded for the 007 prospective test.                       |

## Success criteria

- [x] A lifecycle registry with the four states, valid and invalid
      transitions tested, and every transition logged with who, when, why
      and the evidence.
- [x] Exactly one production model per slot. Market consensus is
      production when none is approved, and the serving path states it.
- [x] Shadow output is readable only by evaluation and monitoring code.
      Tests prove no user-facing path returns or uses it.
- [x] A shadow failure cannot change the production forecast or its
      timing.
- [x] Every shadow forecast carries its input snapshot id. Production and
      candidates share one snapshot per run, and operational data are
      recorded per run.
- [x] An automated weekly shadow report covers every candidate against
      production and the market, with intervals, interim labels, paired
      differences, disagreements, operational health and alerts.
- [x] Promotion criteria committed before any result. Promotion only with
      recorded owner approval. Rollback, kill switch and automatic
      demotion tested.

## Failure conditions

- A shadow forecast reaches a user, an agent, EV, a trade preview or
  execution.
- A candidate promoted automatically, or without recorded approval.
- A candidate's code or parameters changed without a new version.
- Promotion criteria written or changed after results were seen.
- A shadow failure delays or changes the production forecast.

## Edge cases

- **Production model missing a forecast** for a game: that game is not
  in the paired comparison, and it is counted.
- **A candidate fails on one run:** the other models' rows from that run
  are kept, and the failure is logged.
- **A postponed game:** excluded and counted (the Task 006 scorer's
  15-minute rule).
- **The registry unreadable at serving time:** the last known slot state
  is used; with none, the registry's committed initial state.
- **The kill switch while a demotion is pending:** both are logged. The
  slot stays on market consensus.
- **A new version of a shadow candidate:** a new registry row with its own
  shadow record, never pooled with the old one.

## Checklist

- [x] Task doc and promotion criteria committed before any result
- [x] Failing tests first: transitions, isolation, failure isolation, same
      snapshot, frozen hashing, approval, rollback, kill switch, demotion
- [x] Registry (migration, store, CLI) and transition log
- [x] Isolation guard; serving path reads the slot
- [x] Recorder: snapshot id, per-model isolation, run log
- [x] Weekly shadow report, alerts, automatic demotion, workflow
- [x] Architecture notes, runbook, decision

## What was built

| Piece                           | Where                                                                                                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lifecycle log, replay, commands | `server/src/lib/lifecycle/{types,events,commands}.ts`; migration `0041_model_lifecycle.sql` (append-only, seeded with the registry above)                                                                      |
| Store and CLI                   | `lib/lifecycle/store.ts` (per-slot advisory lock); `scripts/lifecycle.ts` (`npm run lifecycle`), approval typed at a terminal (`approval.ts`)                                                                  |
| Serving                         | `serving.ts`, `slot-read.ts` (60 s cache, last known, then initial state), `served-analysis.ts`; wired into the analysis tool (`lib/sports/agent-sports-tools.ts`)                                             |
| Isolation                       | `isolation.ts` and its test (static scan of server and client, user-facing ledger readers); `proposal-followup.ts` filters explicitly                                                                          |
| Failure isolation               | `isolate.ts`; recorder families (`scripts/live-families.ts`); shadow Elo bounded in the live tick (`routes/cron-live-sync.ts`)                                                                                 |
| Same snapshot, run log          | `snapshot.ts`, `scripts/input-snapshot.ts`; `shadow_runs` written by the recorder (never blocking it)                                                                                                          |
| Weekly report                   | `shadow-run.ts`, `shadow-eval.ts`, `shadow-stats.ts`, `shadow-ops.ts`, `shadow-production.ts`, `shadow-md.ts`; `scripts/shadow-report.ts`, `shadow-explain.ts`; workflow `.github/workflows/shadow-report.yml` |
| Criteria, demotion, alerts      | `criteria.ts`, `demotion.ts`, `alerts.ts`, `slot-alert.ts` (ops alerts)                                                                                                                                        |

## Verified

- **Unit tests.** Every requirement listed under the engineering
  standards has a failing test written first (`f3c0283`): lifecycle
  transitions (valid and invalid), approval, rollback, kill switch,
  demotion, serving, isolation, failure isolation, snapshots, frozen
  versions, criteria and alerts. More were added during the build:
  shadow statistics, ledger alignment, the end-to-end evaluation, and
  kill-switch tests on the analysis tool itself. Every one of them passes.
- **Local database, end to end:**
  - migration 0041 applies, and the seeded log replays to the registry
    above;
  - `kill` switches the slot to market consensus;
  - `restore` and `promote` refuse without a terminal;
  - promoting `v_adjustments` is refused (no serving implementation);
  - an UPDATE on the log is refused by the trigger;
  - the test kill was undone with a restore labelled as a local test.
- **Recorder dry run** (Sunday −1 h window): every model family ran
  isolated with a run record, and all 18 due pairs got forecasts.
- **Shadow report on an empty store:** every candidate interim, no
  alerts.

## Not done here

- **Friday and −90 min decision times.** An owner decision; they would
  restart every record.
- **A serving implementation for `v_adjustments`.** Live Elo and QB
  values in the app (Task 004's note). It is needed before it could ever
  be promoted, and it is not needed for shadow.
- **Live numbers.** The production database gets migration 0041 when this
  merges, and the recorder's run log and snapshot ids start then. The
  first weekly report runs the Tuesday after.
