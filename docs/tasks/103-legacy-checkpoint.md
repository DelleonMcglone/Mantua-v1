# Task 103 — Scheduled legacy checkpoint row (Step 1 of the pairing fix)

Owner, 2026-11-05: "approve Step 1". Step 1 was designed in
`docs/audits/2026-11-04-forecast-pairing-investigation.md` §6 after Step 0
(Task 088, alignment windows) shipped.

## Task description

The legacy model's ledger rows are written only when someone asks for a
view (page, analyst, agent scan, proposal). The shadow model's rows are
written on a schedule (first live tick inside 24 h and inside 1 h of
kickoff). So the pairing the promotion gate runs on compares a scheduled
Elo number with whatever legacy view user activity happened to produce,
often days earlier, and the 120-game gate's sample is set by traffic, not
by the pipeline.

This task writes one legacy row per (game, checkpoint) at the same tick
that writes the shadow row, under a new ledger source `checkpoint`:

- `server/src/lib/forecast/legacy-checkpoint.ts` (new): for each shadow
  row written this tick, run the deterministic legacy estimator
  (`analyzeMarket`, home side) and append the result with
  `source = "checkpoint"`, `action = "no_trade"`, the legacy
  `modelVersion`, and an inputs snapshot that also carries `checkpoint`
  and `hoursToKickoff`. One failure never stops the others.
- `routes/cron-live-sync.ts`: called right after the shadow recorder,
  only for the rows that recorder wrote this tick, so a missed window is
  missed for both models and the sample stays symmetric. Same guard as
  shadow: flag on, NFL, never on delayed data. The response carries
  `legacyCheckpoints: { written, failed }`.
- `shadow-report.ts`: a shadow (game, checkpoint) pairs with the
  `checkpoint` row of the same (game, checkpoint) when one exists; the
  latest legacy pregame view of any source remains the fallback. The
  aligned block therefore fills from the scheduled pairs.
- Excluded on purpose (investigation §6, open question 2): `checkpoint`
  rows do not count toward the edge qualifier's 30-settled calibration
  gate (`calibrationStatus`), the autonomy-readiness rules, or any legacy
  section of `/api/calibration` (`all`, slices, `homeGap`, `clv`,
  simulation, `hitl`). They are evaluation rows, like shadow rows, and
  are counted in `totals.checkpointRows`.

No schema migration: `source` is `varchar(16)`; the append-only trigger
is untouched. No new flag: the two recorders are enabled together.

## Success criteria

- [x] A row built from a successful analysis carries source `checkpoint`,
      the legacy model version, outcome index 0, and `checkpoint` +
      `hoursToKickoff` in its snapshot; a non-ok analysis yields no row.
- [x] One game's estimator failure is contained: the other games' rows
      are still written and the failure is counted.
- [x] `pairShadow` prefers the same-checkpoint `checkpoint` row over an
      older view of another source (gap ≈ 0), and still pairs through
      the fallback when no checkpoint row exists.
- [x] `buildCalibrationReport` keeps `checkpoint` rows out of the legacy
      sections and counts them in `totals.checkpointRows`;
      `totals.shadowRows` stays the shadow count.
- [x] `calibrationStatus` ignores `checkpoint` rows.
- [x] The scorecard prints the checkpoint-row count.
- [x] typecheck, eslint --max-warnings 0, prettier, and the forecast,
      calibration and scorecard test files pass.

## Failure conditions

- A `checkpoint` row reaching the edge gate, readiness or any legacy
  section — guarded by tests.
- A legacy row written for a game whose shadow row was not written this
  tick — the recorder only receives the planner's output.
- The estimator call throwing out of the tick — contained per game and
  reported, never thrown.

## Edge cases

- The estimator returns `not_found` / `unavailable` (no catalog event,
  no probability): no row, counted as failed.
- Both checkpoints for one game can land on the same tick after an
  outage; each gets its own legacy row.
- Legacy `modelVersion` changes with every prompt edit; pairing does not
  filter legacy by version, so pairs survive, and per-version counts
  fragment as before (known, investigation §6).

## Out of scope

- The §5.4 promotion-criteria choice (owner's, still open).
- Running queries A–C against production (needs database access).

## Implementation checklist

- [x] `FORECAST_SOURCES` gains `checkpoint`.
- [x] Shadow recorder exposes the rows it wrote this tick.
- [x] `legacy-checkpoint.ts` + tests.
- [x] Live-sync hook + response field.
- [x] Pairing preference + tests.
- [x] Gate and legacy-section exclusions + tests.
- [x] Scorecard row.
- [x] Docs: this task, prompt history, D-142, Task 087 §1/§3, pairing
      investigation status, architecture, `.env.example`.
