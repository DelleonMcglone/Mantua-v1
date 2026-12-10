# Task 119 — Research UI P1, part 2: model comparison and calibration

Owner, 2026-12-10: "start P1 of the research UI spec once it merges".
Specification `docs/specs/generative-research-ui.md` §6.2, §6.3. Prompt
and refinement: `docs/promptHistory/2026-12-10-research-ui-p1.md`. Part 1
was Task 118.

Branch: `claude/blissful-meitner-x1zn4i` (the session's assigned branch
stands in for `119-research-ui-p1-models-calibration`).

## Decisions (owner, 2026-12-10)

- **Shadow models stay out of chat.** They are scored on the public
  calibration feed and nowhere in a chat result; the comparison says so
  and shows none of their numbers.
- **Calibration comes from a new read-only chat tool**, not from a chart
  fetching the feed, so the model sees the numbers it describes.

## Task description

### §6.2 Multi-model comparison (client only)

No tool returns more than one independent forecast, and none is an
ensemble. What an analysis does carry is drawn in the matchup probability
chart, which now states each row's role and version instead of adding a
second chart for the same numbers:

- the sportsbook line: the consensus baseline, a reference;
- the Mantua market price: executable or not (Task 118's rule);
- the production model, with its name and version, and its distance from
  the line in percentage points, only while the slot serves a model;
- the calibrated blend (`probabilities.calibratedHomeBps`), when the
  server has it switched on: "display only, never traded".

Under the rows, a status block says what is served for this game (the
model's name and version, then the server's own `production.statement`
word for word; or that the number is the market consensus), the
estimator's own confidence grade when a model is served, and that no
ensemble is served. The client never says "production" itself: a served
model can still be under evaluation, and only the server knows. There is
no interval in the result, so none is drawn.

### §6.3 Forecast calibration (server tool + chart)

- **Server** `lib/forecast/calibration-tool.ts` (with
  `calibration-games.ts`, `calibration-pair.ts`):
  `mantua_forecast_calibration`, read-only, in the Agent chat and the
  Analyst chat, NFL only. From the ledger read `/api/calibration` uses.
  - **One forecast a game**: the last own row logged before kickoff, per
    `providerEventId`, turned to the home team. A game analysed ten times
    is one game, so a band cannot fill from a handful of games.
  - Shadow and checkpoint rows are excluded. A model served from the live
    store is not in the ledger at all; the note says so.
  - Returns the period, the sample in games, ten 10-point bins (count,
    mean predicted, observed) each marked `enough` against the autonomy
    rule's minimum per band, the Brier score of Mantua and of the
    reference price **on the same games**, the bootstrap 95% interval of
    their per-game difference and a label (`too few to judge`, `within
the noise`, `agent better`, `agent worse`: `season/noise.ts`), and
    the games per model version (a hash, not a registry version).
  - `insufficient_data` with nothing settled; `unknown_version` when the
    league has a record but none under the version asked for.
  - Production holds the ledger read for a minute in process, so no input
    can force a fresh read or be answered with another input's summary.
- **Client** `calibration` kind: predicted against observed with the
  ideal diagonal, one point per bin (hollow when the bin is short), the
  table behind it, the period, how many versions and the matched Brier
  pair with the tool's reading against chance.

### Rules

- The Brier pair is always matched: the same games for both. A direction
  ("lower") is put in words only when the tool's label names one, which
  needs the rule's minimum sample and an interval that excludes zero;
  otherwise "too few to compare" or "within what chance alone produces".
- A bin under the minimum is hollow and says "too few"; an empty bin has
  no point.
- No shadow number anywhere.

## Success criteria

Specification §11 for these two features; unit tests for the tool's
summary (matched scoring, insufficient data, exclusion of evaluation
rows) and for the adapters; browser tests in both chats; type check,
lint, unit tests, build, desktop and mobile browser suites.

## Failure conditions

- A shadow model's number in a chat result or a chart.
- A Brier comparison on unmatched samples, or a claim of improvement on a
  sample under the minimum.
- An ensemble or an interval implied where none is served.

## Edge cases

- Consensus served: no model row, no distance, the status says so.
- A forecast with no reference price: in the bins, not in the Brier pair.
- Every bin short (today's ledger): every point hollow.
- A model-version filter that matches nothing: `unknown_version`.
- One game analysed many times, or from both sides: one game.
- A served model that is not the production one: no "production" word.
- A calibrated blend that is null: no row.

## Implementation checklist

- [x] Task document
- [x] Server: `calibration-tool.ts` + tests; registered in both chats
- [x] Client: `calibration` kind, adapter + tests, chart
- [x] Client: roles, versions and status in the matchup probability chart + tests
- [x] Browser tests (Analyst, Agent, mobile)
- [x] Type check, lint, unit tests, build, browser suites
- [x] Independent code review and fixes
- [x] `docs/architecture.md` updated

## Review

o3 and Gemini are not reachable from this environment; an independent
reviewer agent stood in, before and after the fixes. Findings, all fixed
with tests:

1. The cached answer for "no version" could be replaced by the answer for
   a version literally named "all", and any new version string forced a
   fresh ledger read. Now the read is held, not the answers.
2. A model in shadow state can be the one served (the score switch); the
   chart called it the "production model". The client no longer says
   production; it repeats the server's statement.
3. A game counted once per analysis, so thirty rows of five games could
   fill a band. Now one forecast a game, home side.
4. "Lower" was declared on any difference above the minimum sample. Now
   only when the interval of the difference excludes zero.
5. Leagues were mixed against a per-league threshold. Now NFL only.
6. A registry version ("1") passed as a filter read as "nothing settled".
   Now `unknown_version`, with a note that versions are hashes.

Not changed, flagged to the owner: the forecast version is a hash that
includes every chat tool's name and description, so adding this tool (as
any tool before it) starts a new version, and the edge qualifier's
per-version settled count starts again from zero.

## Result

Server: 3242 tests, 3241 pass, 1 skipped (pre-existing). Client: 492 unit
tests pass; build clean; 68 desktop and 40 mobile browser tests pass.
Lint and type check clean. All on scripted fixtures, not production data.
