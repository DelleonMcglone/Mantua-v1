# Task 119 — Research UI P1, part 2: multi-model comparison, calibration

Owner, 2026-12-10: "start P1 of the research UI spec once it merges", then
"continue" after part 1 (Task 118, #335) merged.
Specification `docs/specs/generative-research-ui.md` §6.2, §6.3.
Prompt and refinement: `docs/promptHistory/2026-12-10-research-ui-p1.md`.

Branch: `claude/project-thread-u4et4b` (the session's assigned branch
stands in for `119-research-ui-p1-models-calibration`).

## Task description

Two new visualization kinds in `client/src/features/visualizations/`,
through the adapters, registry and renderer of Tasks 116 and 118. One new
read-only chat tool and two additive fields on the analysis result. No
new dependency, no new endpoint, no schema change.

### What the tool results carry (verified in the checkout)

- `mantua_analyze_market` states the sportsbook line (`bookLine`,
  `probabilities.marketHomeBps`), what the slot serves (`production`:
  `source`, `model`, `version`) with the served number in
  `analysis.probabilityBps`, and the calibrated blend
  (`probabilities.calibratedHomeBps`, null unless the owner enabled it;
  display only, never traded). It states no uncertainty range.
- The served model is either the production slot's or, with the owner's
  `MANTUA_SCORE` switch, the Mantua score model shown in its place. The
  result did not say which. It now does: `production.role`
  (`"production"` or `"score"`).
- The team-strength (Elo) model runs in shadow mode. Its rows are in the
  forecast ledger and are read only by `/api/calibration.shadow`; no
  shadow number is in the analysis result, and this task adds none. The
  result said so only in a sentence; it now also carries
  `probabilities.teamStrengthState` (`"shadow"` or `"off"`).
- No chat tool returned the scored record. `/api/calibration` (public)
  publishes it. New tool `mantua_forecast_calibration` returns the part
  of it a reliability chart needs.

### Kinds

| Kind               | Tool                          | What it draws                                                                                                                                                                           |
| ------------------ | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model_comparison` | `mantua_analyze_market`       | The analysed team's probability by source: the sportsbook consensus as the baseline, the served model with its version and role, the blend when enabled; gaps to the baseline in points |
| `calibration`      | `mantua_forecast_calibration` | Predicted probability against observed frequency in ten bands with the ideal diagonal, games per band, period, model versions, Brier against the matched baseline                       |

### The tool: `mantua_forecast_calibration`

Read-only, in both chats. Input: `league` (optional). From the scored forecast ledger, the same read as
`/api/calibration`:

- Shadow-model and checkpoint rows are left out (another model's rows;
  Task 090). Nothing of the `shadow` section is returned.
- One forecast per game, by the feed's event id: the latest made before
  kickoff that carried a reference price, turned to the home side
  (`homeViews`, the feed's own pairing).
- The result says whose record it is (`model`): the forecasts of Mantua's
  own estimator. A store-served model (the Mantua score model) writes no
  ledger row and is scored separately.
- Only settled, not voided games that carry a reference price at forecast
  time. The model and the baseline are scored on exactly those games, so
  the two Brier scores are comparable. Games left out are counted.
- Bands: ten 10-point bands of the model's home probability, each with
  its games, mean predicted and observed frequency. A band with fewer
  than 10 games is marked thin (`MIN_BIN_N`).
- The paired Brier difference has the seeded bootstrap interval every
  report uses, and the season analysis's label: "agent better", "agent
  worse", "within the noise" or "too few to judge".
- `sufficient` is false below 30 scored games (the autonomy rules' own
  minimum for one band, `AUTONOMY_RULES.minSettledPerBand`). The result
  then still returns its counts, so the chart can say what is missing.

### Rules

- **Shadow stays out of chat.** No shadow or checkpoint number in either
  kind. The model comparison names a shadow model only to say that its
  forecasts are not shown.
- **A consensus-served analysis is not a model.** When the slot serves
  the market consensus there is no model row, so there is nothing to
  compare and no chart.
- **No ensemble is implied.** Each row is one source. The blend is
  labelled as a display-only mix of the model and the line.
- **The model's role is stated**: production, or shown as the Mantua
  score. When the result does not say, the row says "model".
- **Uncertainty is not invented.** The result states none, and the card
  says so.
- **Pregame only**, like the probability bar: a live estimate is never
  set beside a pregame line.
- **Calibration needs a matched, resolved sample.** Below the minimum the
  card says how many games there are and how many are needed, and draws
  no plot and no verdict. A thin band is drawn hollow and marked.
- **No claim of improvement from the noise.** The Brier comparison is
  worded by its label; "within the noise" and "too few to judge" are
  shown as such.
- The model comparison opens collapsed, like the calculator, and does not
  count toward a turn's six: the probability bar already shows the same
  sources for both teams. A step may carry five visualizations.

## Success criteria

Specification §11 for these two features; unit tests for the tool, the
adapters and the registry; browser tests in the Analyst and Agent chats
and on phones; type check, lint, unit tests, build, desktop and mobile
browser suites.

## Failure conditions

- A shadow or checkpoint number in chat.
- A model row for a consensus-served analysis.
- A Brier comparison on different games for the model and the baseline.
- A reliability plot or a verdict from too few games.
- A number that is not in a validated tool result.

## Edge cases

- No sportsbook line: no baseline, so no comparison.
- Away-side analysis: every row is the analysed team.
- Blend enabled: a third row; not enabled: said in a note.
- `production.role` absent (an older result): the row says "model".
- Empty ledger, or nothing settled: `sufficient` false, zero games.
- Games without a reference price: left out and counted.
- A band with no games: not drawn.
- An unknown league filter: zero games, not an error.
- Malformed bins (out of range, counts not whole): the band is dropped.

## Implementation checklist

- [x] Task document and prompt history
- [x] Server: `calibration-tool.ts` (pure) + tests
- [x] Server: tool definition, runners in both chats, shared prompt rule
- [x] Server: `production.role`, `teamStrengthState` + test
- [x] Client: types, adapters + tests
- [x] Client: components, registry, renderer, source pill
- [x] Browser tests (Analyst, Agent, mobile)
- [x] Type check, lint, unit tests, build, browser suites
- [x] Independent code review and fixes
- [x] `docs/architecture.md` updated

## Review

A Claude reviewer agent stood in for the o3 and Gemini reviews, which are
not reachable from this environment. It read the diff against the server
code and confirmed: the model and the baseline are scored on identical
games; no shadow or checkpoint row can reach the result; the home and
away turning; every field name the adapters read; the registry caps.
It found no wrong number on screen. Fixed from its findings, with tests:

- The record did not say whose it is. The ledger holds only the
  estimator's forecasts, so beside a score-model analysis it could be
  taken for the score model's. The result, the prompt rule and the card
  now say so.
- A `modelVersion` input made every distinct value an uncached ledger
  read from a public chat, and a narrowed record was not labelled as
  narrowed. The input is removed; the versions are still listed.
- A game whose latest view had no reference price was dropped even when
  an earlier view had one. The latest view with a reference now stands,
  as in the season track record.
- "Not settled yet" counted forecasts made after kickoff, which are
  never scored.
- Smaller: an assertion that could not fail, a cell assertion that
  depended on whitespace, "1 games" in the plot's label.

Left as it is, and said in the result: a game the feed stored under two
event ids counts as two (the ledger has no team keys to merge them; the
season track record merges them from the season's rows). The ledger read
is the feed's own, newest 20,000 rows.

## Result

- Unit tests: client 498 pass; server 3243 pass, 0 fail, 1 skip that
  predates this change.
- Browser tests: `e2e/research-models.spec.ts` (4) and
  `e2e/mobile/research-models.spec.ts` (360 px and 430 px).
