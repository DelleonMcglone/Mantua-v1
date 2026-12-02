# Task 090 — Production performance scorecard (roadmap P0.4)

Roadmap P0.4, "Establish a production performance baseline — a versioned,
reproducible scorecard with matched-game comparisons and clearly stated
limitations." Taken after Tasks 088 and 089 on the owner's "continue the
roadmap". Branch `090-scorecard`; decision D-137 for the correction found
on the way.

## Task description

Everything P0.4 asks to report already exists as numbers on
`/api/calibration` (Tasks 077–087): Brier, log loss, calibration, sample
sizes, the matched legacy-vs-book comparison, shadow-vs-legacy pairing with
favourite bands, subgroups and disagreement bands, CLV, the trade
simulation and the autonomy rules. What did not exist was the artefact:
a dated, versioned document that renders those numbers under separate,
labelled headings, states its limitations from its own counts, and can be
reproduced byte for byte from a saved input.

Delivered:

- `lib/forecast/scorecard.ts` — `renderScorecard(report, {source,
renderedAt})`, pure; `SCORECARD_VERSION`; `limitations(report)`
  generated from counts (sample size, the minimum detectable paired Brier
  difference at the paired n, alignment coverage when Task 088's fields
  are present, closing-line provenance when Task 089's are).
- `lib/forecast/scorecard-format.ts` — number formatting, Markdown tables,
  `minDetectableBrierDiff(n)` with the per-game SD from Tasks 085/086.
- `scripts/scorecard.ts` + `npm run scorecard` — source is a URL or a
  saved JSON file; writes the Markdown and the JSON beside it.
- `docs/scorecards/README.md` — how to run, what the sections mean, the
  commit convention.

## Correction found: shadow rows contaminated the legacy sections

`buildCalibrationReport` passed every ledger row to the legacy slices, the
home-gap pairing, CLV, the simulation, HITL and autonomy readiness.
Shadow Elo rows (Task 087) are `no_trade` forecasts, so once collection
runs they would have been counted as legacy views: `all.n` inflated, the
home-gap "latest pregame view" per game replaced by the later shadow t1
row, CLV mixed, and the autonomy rules fed a second model's forecasts.
Fixed here: the legacy sections read only non-shadow rows; `shadow`
reads all; `totals.shadowRows` reports the split. Tested.

## Success criteria

- [x] One command renders the scorecard from a URL or a file; the raw
      input is saved beside it; the output prints the input's SHA-256 and
      every version it depends on (renderer, legacy and shadow model
      versions, promotion criteria, alignment windows when present,
      autonomy rules).
- [x] Sections keep forecast quality, market disagreement, hypothetical
      simulation and governance apart; realized execution is explicitly
      out of scope and pointed to the agent ledger.
- [x] Limitations are generated, not hand-written, and include the
      minimum detectable paired Brier difference at the report's paired n.
- [x] The renderer accepts reports with and without the Task 088 / 089
      fields (branches are independent).
- [x] Shadow rows no longer enter legacy sections; totals say how many
      there were.
- [x] Tests: sections and provenance present; deterministic output and
      hash sensitivity; limitations wording with and without later fields;
      empty report; `minDetectableBrierDiff(120) ≈ 0.0166`; the
      calibration route excludes shadow rows from `all`, `homeGap`, `clv`.
- [x] CLI exercised end to end on a fixture report (output in the PR
      description).
- [x] Typecheck, lint (`--max-warnings 0`), Prettier, full server suite.

## Failure conditions

- A scorecard that blends sections into one "performance" number — the
  renderer has no such line and the README forbids hand edits.
- Any write outside `docs/scorecards/` or any read of a database — the
  script reads one JSON document and writes two files.
- Reporting a baseline number in this task — none; no production report
  is reachable from this session. The first real scorecard is rendered by
  the owner against the deployed API.

## Edge cases

- Empty report: every table renders `_none_`, shadow section says there
  are no rows, limitations still print.
- Reports from before Task 088 / 089: the alignment and post-kickoff
  closing lines are described as absent rather than zero.
- Voided games, pending rows and after-kickoff rows appear in the sample
  table and nowhere in the scores (unchanged from the report).

## Out of scope, recorded

- Forecast coverage (share of resolved games with a timestamp-aligned
  forecast and benchmark) needs the events table and is not on
  `/api/calibration`; listed in the limitations, left for a later task.
- Away-side favourite/underdog subgroups (the Task 087 text lists four
  subgroups, the report computes two) — unchanged; a criteria-scope
  decision for the owner (P0.2-11 in the readiness assessment).
- The external review steps in the owner's process (o3 pre-review, Gemini
  code review via the `llm` CLI) were not run: the CLI is not available in
  this environment.

## Task 104 (2026-11-05) — coverage

The report and the scorecard now carry a forecast-coverage block
(`lib/forecast/coverage.ts`): the resolved regular-season games in the
window against the ledger's rows by kind, with shares. The limitation
that said coverage was absent now states the denominator.

## Task 108 (2026-11-07) — confidence

Section 3b: extremity against the book, market slope, outcome slope with
a bootstrap interval, and a temperature grid scored out of sample
(`lib/forecast/confidence.ts`). A limitation line names the sample below
~120 views. Inputs rendered before this task carry no section.
