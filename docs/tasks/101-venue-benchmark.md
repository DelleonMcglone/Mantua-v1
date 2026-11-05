# Task 101 — Venue benchmark: Mantua's forecaster against the Polymarket ledger

Owner, 2026-11-05: "flag is set in production, start the benchmark task",
after Task 100 merged (#199) and `POLYMARKET_OBSERVATIONS_ENABLED=1` was
set on the Production target. Prompt history
`docs/promptHistory/2026-11-05-venue-benchmark.md`; decision D-141.

## Task description

The internal benchmark D-140 item 6 reserved for its own task: pair the
venue's `t24` / `t1` quotes with Mantua's own views of the same games and
report **comparison statistics about Mantua's forecaster only** (D-139
condition 2). Three subjects per checkpoint: the legacy model's latest
pregame view, the shadow Elo row at the same checkpoint, and the
sportsbook observation at the same checkpoint. For each: paired count,
the subject's own Brier and log loss, the paired per-game Brier
difference (subject − venue) with a seeded bootstrap 95% interval, the
mean absolute probability gap, and how often both favour the same team.

Surfaces, all operator-only:

- `GET /api/ops/venue-benchmark` (`routes/ops-venue-benchmark.ts`),
  behind `MANTUA_OPS_KEY`, returns the JSON report.
- `npm run benchmark:venue -w @mantua/server -- [source=<url|file>] [out=<path>]`
  renders it as Markdown to stdout (or a path), reading the endpoint
  with the key from the shell.

Code: `lib/venues/venue-benchmark-types.ts` (the report shape),
`lib/venues/venue-benchmark.ts` (pure pairing and statistics),
`lib/venues/venue-benchmark-read.ts` (the three reads),
`lib/venues/venue-benchmark-render.ts` (Markdown). The pairing scorer and
bootstrap are the shadow report's, exported rather than copied.

## How D-139 condition 2 is kept

- The report carries no venue price, probability or series: only
  differences, gaps, agreement rates and the subject's own scores. A test
  serialises the report and asserts no venue price appears in it.
- Quarantined rows are counted in coverage and excluded from every pair.
- Both surfaces are operator-only; nothing is added to `/api/calibration`,
  its CSV or the scorecards.

## Success criteria

- [x] Pure benchmark: pairs per checkpoint and subject; the shadow subject
      uses the row at the same checkpoint, not the latest; the sportsbook
      subject uses the earliest `t24` / `t1` observation per game across
      feeds; home perspective throughout (tests).
- [x] Statistics: subject Brier and log loss, paired Brier difference
      with bootstrap CI, mean absolute gap, same-favourite share, with
      exact-value tests on hand-computed pairs.
- [x] Output contains no venue price (test), and says so (`disclosure`).
- [x] Operator endpoint guarded by `requireOpsAuth`; Markdown renderer and
      script; `benchmark:venue` npm script.
- [x] Typecheck, lint, prettier and the full server suite pass.
- [ ] **First reading (owner's hands):** once settled games carry venue
      rows at both checkpoints, pull the report and record the first
      paired counts here. Until then every `n` is 0 by construction.

**Pull mechanism verified, 2026-11-05 20:25 UTC.** `MANTUA_OPS_KEY` was
added to the Production target and the deployment redeployed (two tries:
the first value did not survive its paste and the guard answered 401 as
designed; a value written to a file and fed to both Vercel and the shell
matched). `npm run benchmark:venue` against the production endpoint then
rendered the report: generated 2026-11-05T20:25:46Z, terms date
2026-08-11, **0 venue rows across 0 games, quarantined 0**, every paired
count 0. Not a benchmark result but a collection finding: the Task 100
flag was not on the Production target (see Task 100's first-run record),
so no venue row could exist. The reading is repeated once the flag is in
place and Jacksonville at Baltimore (2026-11-06 01:15 UTC) has settled.

## Failure conditions

- A venue quote or series on any surface — none; asserted by test.
- A public route — none; the endpoint is `/api/ops/*` behind the key.
- Scoring a quarantined row — none.
- Pairing the shadow model's latest row against a different checkpoint's
  venue quote — none; the checkpoint is matched exactly.

## Edge cases

- A game with a venue quote but no Mantua view, or no settled outcome:
  counted in coverage, absent from pairs.
- Two feeds writing `t24` for one game: the earliest observation wins.
- A 50/50 view on either side: excluded from the same-favourite share.
- No rows at all: every `n` is 0, intervals are null, the report still
  renders.

## Out of scope

- Any promotion or trading decision from the benchmark; it informs the
  owner, it changes nothing.
- A second venue, retrospective history, or the venue's standalone
  calibration.
- Publishing the result; if the owner wants a note in a scorecard it is
  the comparison statistics only, by hand.

## Implementation checklist

- [x] Task document, prompt history, D-141, architecture paragraph.
- [x] Tests first for the pure benchmark and the renderer; then modules.
- [x] Read module, ops route, app mount, script, npm script.
- [x] `npm test`, `tsc -b --noEmit`, `eslint`, `prettier` green.
- [x] Operator key set in production; pull mechanism verified end to end
      (2026-11-05 20:25 UTC, 0 rows: flag absent, recorded above).
- [ ] First reading with pairs recorded here once they exist.
