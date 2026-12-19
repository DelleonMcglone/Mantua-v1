# ESPN shadow model training: suspension (D-191, E-2)

Founder decision D-191 item 2, 2026-12-19: unverified ESPN model training
is suspended.

## What stops

| Model                             | Experiment       | Fitted on                         | Where it ran                                                     |
| --------------------------------- | ---------------- | --------------------------------- | ---------------------------------------------------------------- |
| NFL shadow Elo                    | EXP-028 (D-134)  | Stored ESPN finals of the season  | `routes/cron-live-sync.ts`, behind `TEAM_STRENGTH_MODEL_ENABLED` |
| Per-league schedule Elo v1 and v2 | EXP-034, EXP-033 | Stored ESPN finals of each league | `routes/cron-schedule-sync.ts`, behind `SCHEDULE_SHADOW_MODELS`  |

Both recorders now also ask the data rights registry
(`lib/data-sources/training-gate.ts`). ESPN is `suspended` for
`model_training`, so neither runs, whatever its switch says. The owner's
switches are left as they are.

## What does not change

- Everything already recorded stays, unchanged.
- No forecast is reconstructed for a game played during the suspension.
- The promotion criteria and rule v2 are not edited. No holdout is used.
- Production forecasts are unaffected: neither model is in production,
  and the kill switch (D-178) stays on.
- Models fitted on other sources are unaffected.

## Operational impact

- The two crons run as before, minus the shadow step. They behave as they
  do with the switches off, which is a state both have run in.
- `/api/calibration` shadow row counts stop growing. Reports that pair
  shadow and legacy forecasts (Task 103) get no new pairs.
- Each affected experiment's paired-game count stops until recording
  resumes. Games in the gap can never be paired. This is recorded as
  EXP-039 in `docs/experiments/registry.json`.
- One log line per process when a recorder is skipped.

## Not covered

- Offline scripts and reports that read ESPN results (for example
  `schedule-elo-report`) are run by hand and are not run during the
  suspension. They are not blocked in code.
- Models whose training sources the registry authorizes are not touched,
  including nflverse-trained models. D-191 item 3 forbids _additional_
  commercial training on unverified inputs; it does not stop what runs.

## Resuming

Change the registry entry for `espn-site-api` / `model_training` in
`rights-registry.ts` to `authorized`, with the evidence, in a reviewed PR.
Before any forecast after the gap is scored, state how the gap is handled.

## Rollback

Revert the PR. The recorders return to their switches alone.
