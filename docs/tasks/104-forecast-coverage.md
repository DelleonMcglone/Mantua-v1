# Task 104 — Forecast coverage: resolved games against the ledger

## Task description

Roadmap P0.3 asks the data-quality audit to document coverage; P0.4 asks
the scorecard to report forecast coverage for comparable resolved games.
Both were missing: every score in `/api/calibration` and the scorecard
is computed on the games the ledger happens to hold, with no denominator
of games that resolved. The 2026-11-04 and 2026-11-05 scorecards say so
in their limitations.

- `server/src/lib/forecast/coverage.ts` (new, pure): for the resolved
  games in the window, how many have any ledger row, a legacy pregame
  view, one with a sportsbook reference, a settled pregame row, shadow
  rows per checkpoint, legacy checkpoint rows per checkpoint, and a
  scheduled pair (shadow + checkpoint at the same checkpoint); plus the
  games with no forecast at all and the window's first and last kickoff.
  Versioned (`COVERAGE_VERSION`).
- `server/src/lib/forecast/coverage-read.ts` (new): this season's final
  NFL regular-season games from the events table, the same selection the
  shadow recorder's finals use.
- `routes/calibration.ts`: `coverage` block on the report when the games
  were read (the route reads them; the pure builder takes them as an
  optional argument); the `from` / `to` window applies to the games too.
  Cache key bumped.
- `scorecard.ts`: a coverage table under section 1 with counts and
  shares, and the limitation now states the denominator instead of
  saying the metric is absent. Reports rendered before this task keep
  the old limitation and no table.

## Success criteria

- [x] Pure coverage counts verified on a fixture: post-kickoff views do
      not count as pregame; unsettled rows do not count as settled;
      games absent from the resolved list are ignored; empty input gives
      zeros, not undefined.
- [x] The report carries `coverage` only when games were supplied.
- [x] The scorecard renders the table and the denominator sentence with
      coverage, and the "predates Task 104" limitation without it.
- [x] typecheck, eslint --max-warnings 0, prettier; coverage, calibration
      and scorecard test files pass.

## Failure conditions

- Coverage counting evaluation rows as legacy views — excluded via
  `EVALUATION_SOURCES`.
- A window on the route that filters records but not games — both are
  filtered by kickoff.

## Out of scope

- Running the readiness assessment's SQL audit (needs database access).
- Coverage of the venue ledger (Task 100/101 report their own).
