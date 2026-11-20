# Task 010 — Run new models in shadow mode before production (Stage 1, P0)

Owner brief, 2026-11-20. Branch `010-shadow-mode`, from `main` after Task
009 (PR #245). The pasted brief ended at "Success criteria — The lifecycle
registry,"; the success criteria below are written from its requirements.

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

| Model                        | Report   | Initial state   | Why                                                                                                                                        |
| ---------------------------- | -------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `v_fix_structural`           | 003      | **production**  | Deployed since D-154; Task 003 recommended observing it with its production forecasts as the record; grandfathered (owner decision above). |
| `v_adjustments`              | 004      | **shadow**      | Task 004: "replace v_fix with v_adjustments as the shadow-mode candidate", better than v_fix out of sample, calibrated.                    |
| `synthesis`                  | 008      | **shadow**      | D-160: shadow mode recommended, as a recording (it equals the market until a model passes the gate).                                       |
| `shadow-elo`                 | 087      | **shadow**      | Already in shadow under D-134; owner decision above.                                                                                       |
| the other 10 recorded models | 005, 003 | **development** | Task 007: "market is more reliable", with no shadow recommendation. They stay recorded for the 007 prospective test.                       |

## Success criteria

- [ ] A lifecycle registry with the four states, valid and invalid
      transitions tested, and every transition logged with who, when, why
      and the evidence.
- [ ] Exactly one production model per slot. Market consensus is
      production when none is approved, and the serving path states it.
- [ ] Shadow output is readable only by evaluation and monitoring code.
      Tests prove no user-facing path returns or uses it.
- [ ] A shadow failure cannot change the production forecast or its
      timing.
- [ ] Every shadow forecast carries its input snapshot id. Production and
      candidates share one snapshot per run, and operational data are
      recorded per run.
- [ ] An automated weekly shadow report covers every candidate against
      production and the market, with intervals, interim labels, paired
      differences, disagreements, operational health and alerts.
- [ ] Promotion criteria committed before any result. Promotion only with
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

- [ ] Task doc and promotion criteria committed before any result
- [ ] Failing tests first: transitions, isolation, failure isolation, same
      snapshot, frozen hashing, approval, rollback, kill switch, demotion
- [ ] Registry (migration, store, CLI) and transition log
- [ ] Isolation guard; serving path reads the slot
- [ ] Recorder: snapshot id, per-model isolation, run log
- [ ] Weekly shadow report, alerts, automatic demotion, workflow
- [ ] Architecture notes, runbook, decision
