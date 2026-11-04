# Task 089 — Closing line: strict pre-kickoff cutoff

Owner priority, 2026-11-04 (P0 in the owner's reading of the P0 readiness
assessment): "Closing-line capture can occur after kickoff — audit existing
records and design a strict pre-kickoff cutoff." Branch
`089-closing-line-cutoff`; decision D-136.

## Task description

`captureClosingLines` (`lib/forecast/closing-line.ts`) writes each market's
closing reference once, at the first live tick inside a window from five
minutes before kickoff to fifteen minutes after. Before this task a tick
inside the post-kickoff part of that window recorded the feed's line **at
that tick** as `closing_book_bps`, and the pool's latest capture (which
could also be post-kickoff) as `closing_pool_bps`. ESPN's odds block can
carry in-game odds once a game has started, so a "closing" line could be
an in-play line. `closing_captured_at` was stored, so the rows are
identifiable. Closing-line value (`clv.ts`), the market-move slice
(`scoring.ts`) and the shadow disagreement bands read this value.

Two changes, one at each end:

- **Write path.** The grace window stays (a missed pre-kickoff tick is
  why it exists), but never with post-kickoff data. The book line is the
  feed's only while the clock is before kickoff; at or after kickoff it is
  the last pre-kickoff sportsbook observation (`closingObservation`, Task 081) or nothing. The pool price is the last `market_prices` capture
  stamped **before** kickoff.
- **Read path (the audit of existing rows).** `strictClosing` drops an
  outcome row's closing reference when `closing_captured_at ≥
event_starts_at` and flags the record; `settleFromFinals` then fills the
  side from the last pre-kickoff observation, exactly as it already did
  for market-less games. `/api/calibration.totals.closingCapturedAfterKickoff`
  reports how many rows were affected, so the audit the owner asked for is
  a number on the public report rather than a one-off query. Ledger rows
  are never rewritten.

## Success criteria

- [x] `closingBookFor` (pure): before kickoff → the feed's line (or null if
      the feed has none); at or after kickoff → the pre-kickoff observation
      or null; the post-kickoff feed line is never returned.
- [x] `latestPoolBpsBefore` reads only captures with `captured_at <
  kickoff`.
- [x] `strictClosing` (pure): before kickoff → book, else pool; at/after →
      null and `capturedAfterKickoff: true`; no row or no capture time →
      null, not flagged.
- [x] `settleFromFinals` fetches observations for every record whose
      closing is missing, not only open ones; finals still only for open
      records.
- [x] `ScoredRecord.closingCapturedAfterKickoff`; `totals` on the
      calibration report count it.
- [x] Tests for each pure rule; existing closing-candidate, settle-from-
      finals and calibration-totals tests extended, not weakened.
- [x] Typecheck, lint (`--max-warnings 0`), Prettier, full server suite.

## Failure conditions

- Any ledger row updated or deleted — none; `forecasts` is append-only and
  `forecast_outcomes` is only ever coalesced, as before.
- A change to what the agent, the edge qualifier or trading read — none;
  nothing outside the calibration read path consumes `closingBps`.
- A closing reference silently becoming _more_ available than before —
  no; a dropped post-kickoff value is replaced only by a row that is
  pre-kickoff by construction (`hours_to_kickoff > 0`).

## Edge cases

- Tick exactly at kickoff (`now === startsAt`): treated as after kickoff on
  both paths (`<` for the feed line, `>=` for the drop).
- Feed carries no line before kickoff: `closing_book_bps` null; the pool
  capture may still land; read time fills from observations if any.
- No pre-kickoff observation exists and the tick is post-kickoff: book
  null, pool from before kickoff or null; the record scores without CLV
  (`clv.skipped.noClosing`), as a record with no reference always did.
- Rows captured before Task 081 shipped observations (2026-11-02) that are
  post-kickoff: dropped and unfillable; they count in the new total.
- A market-less game: unchanged from Task 081 (no outcome row; observation
  fill at read time).

## Implementation checklist

- [x] `closing-line.ts`: `closingBookFor`, `latestPoolBpsBefore`,
      `captureClosingLines` wired to `closingObservation`.
- [x] `calibration-read.ts`: `strictClosing`, `settleFromFinals` fetch
      rule; `scoring.ts` field; `fixture.ts` default.
- [x] `routes/calibration.ts`: `totals.closingCapturedAfterKickoff`.
- [x] Tests: `closing-line.test.ts`, `calibration-read.test.ts`,
      `settle-from-finals.test.ts`, `routes/calibration.test.ts`.
- [x] Docs: this file, prompt history, D-136, Task 081 §2 note.

## Out of scope, recorded

- The shadow report's disagreement bands and `clv.ts` are unchanged; they
  read `closingBps` and inherit the stricter value.
- The external review steps in the owner's process (o3 pre-review, Gemini
  code review via the `llm` CLI) were not run: the CLI is not available in
  this environment.
- Verifying the count of affected production rows needs the deployed
  report (`/api/calibration.totals.closingCapturedAfterKickoff`) or the
  SQL in the P0 assessment §6.1 query 6; neither is reachable from this
  session.
