# Task 116 — Generative research UI, P0: charts from tool results in both chats

Owner, 2026-12-10: the specification `docs/specs/generative-research-ui.md`.
Scope chosen by the owner: the foundation and all of P0 (§5.1–§5.4), one
pull request, merged when CI is green. Prompt and refinement:
`docs/promptHistory/2026-12-10-generative-research-ui.md`.

Branch: `claude/blissful-meitner-x1zn4i` (the session's assigned branch
stands in for `116-generative-research-ui-p0`).

## Task description

Both chats already receive every tool result over the SSE stream. The
Analyst chat kept the data and drew only source pills; the Agent chat drew
tables. This task draws charts from the same results, with no new
endpoint and no model-written chart data.

```
tool_result (SSE) → adapter (validates) → Visualization[] → registry
(select, pair, dedupe, cap) → StepVisualizations → component
```

### What was verified in the checkout (specification §13)

- No `CLAUDE.md` or `AGENTS.md`. Every path in §3 exists.
- The client has no schema library and no chart library. Validation here
  is hand-written guards (`guards.ts`); charts are SVG and CSS. No
  dependency is added (Recharts was not needed: nothing here is
  interactive beyond a hover).
- The client's unit tests are `*.test.ts` under `tsx --test` (no DOM), so
  adapters, the registry and the geometry are unit-tested and the
  components are tested end to end with Playwright and scripted streams.
- Both servers send the client the raw tool result; the untrusted-data
  envelope wraps only what the model reads.
- `mantua_probability_gaps` and `mantua_slate_intelligence` did not say
  whether Mantua's column was a model or the market consensus. Two
  additive fields now say so (below).
- `get_market_history` names a market id, not a team. The adapter names
  the outcome from another read in the same turn (`mantua_analyze_market`
  or `get_game`), and says so when none names it.
- `mantua_compare_platforms` carries a summary of each platform's history
  (first, last, low, high), not the points. The chart draws the first and
  last observations it was given and links the full chart on the compare
  page; a new history contract is a later increment (§5.4).
- `get_team_stats` carries the record and points for and against; yards,
  third-down and red-zone figures are not in any payload, so they are not
  drawn.

### Visualization kinds (`visualization-types.ts`)

| Kind                  | Tools                                                                                                       | What it draws                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `matchup_probability` | `mantua_analyze_market`                                                                                     | Two-sided bars per source: sportsbook consensus, Mantua market, and Mantua's model only when the slot serves a model |
| `team_comparison`     | `mantua_analyze_market` (snapshot), two `get_team_stats`, `get_head_to_head`, `mantua_season_analysis`      | Paired bars per metric, one scale per metric, lower-is-better marked, the games behind each                          |
| `divergence`          | `mantua_probability_gaps`, `mantua_slate_intelligence`, `mantua_prediction_market_prices`                   | Ranked bars around zero in percentage points, with what is compared with what                                        |
| `venue_comparison`    | `mantua_prediction_market_prices`, `mantua_compare_platforms`                                               | One row per game, a dot per source on a shared 0–100% axis, quote type, time, in-play, missing values, fees          |
| `probability_history` | `get_market_history`, `mantua_analyze_market` (recorded line), `mantua_compare_platforms` (history summary) | Observed points only; a lone point is a dot; executable and reference series labelled apart                          |

### Rules the adapters enforce

- Probabilities are basis points 0–10 000 or fractions 0–1 as each tool
  states; anything else is dropped. A missing value is "unavailable",
  never zero.
- A consensus-served estimate is not a model: no model bar, no model
  divergence. A gap row or slate row must say it is a model's and pregame
  to be ranked; a row that does not say is left out.
- A sportsbook line and a venue mid are labelled "reference". A Mantua
  pool price is "executable on Mantua" only when the pool is open and the
  game has not started; otherwise it says "pool not open" or "not
  tradable now". A price history is "recorded", never executable.
- A finished or postponed game is not priced across platforms; a game in
  play never shows the pregame sportsbook line; quotes in different
  states are listed, not drawn on one axis.
- No synthetic anchors, no duplicated points, no extrapolation.
- A result that fails validation yields no visualization; the pills,
  cards and prose are unchanged.

### Registry (`visualization-registry.ts`)

One pass over a turn's successful steps: run the tool's adapters (each
sees only the reads that arrived up to its own), pair the
`get_team_stats` results into one comparison only when exactly two teams
of one season were read, drop repeats by a stable id built from the games
or teams, cap a turn at 6 visuals and a step at 3. Keyed by step id, so a
chart sits beside the read it came from and does not move while the text
streams.

### Server (additive)

- `mantua_probability_gaps`: each gap row carries `phase` and
  `mantuaSource` ("model" or "market consensus").
- `mantua_slate_intelligence`: each row carries `mantuaSource`. A stored
  model can be missing for one game, so the source is per row, not per
  slate.

### Client (shared)

- `aggregator-core.ts` `chartGeometry` made generic over the series key so
  the research chart reuses it.

## Success criteria

The specification's §11 for P0, plus: client and server type check, lint
with zero warnings, unit tests, the client build, and the new end-to-end
tests for the Analyst and the Agent chat; no existing test changes
meaning.

## Failure conditions

- A chart value not present in a validated tool result.
- A consensus-served number drawn as an independent model, or a reference
  drawn as executable.
- Any change to wallet, quota, consent or trade behaviour.

## Edge cases

- The existing end-to-end fixtures send `get_team_stats` as
  `{ record: "7-3" }`: no chart, no error.
- One `get_team_stats` result: no comparison (nothing to pair).
- Two results of different seasons: not paired.
- Three or more teams, or a team read with no record: not paired, since
  arrival order is not a matchup. A third team arriving later withdraws a
  pair already drawn; a wrong matchup is worse than a missing chart.
- Two different games or teams read by the same tool in one turn: two
  charts (ids are built from the rows).
- A slate with no pregame gap, or every gap null: no divergence chart.
- A venue with no market: shown as unavailable, never as a zero.
- One history point: a dot and "1 observation"; no line.
- Long team names and a 360 px screen: labels truncate, nothing scrolls
  sideways.
- A repeated tool call for the same game: one chart.

## Implementation checklist

- [x] Task document, prompt history, the specification stored in `docs/specs`
- [x] `guards.ts`, `visualization-types.ts` + tests
- [x] Adapters: matchup, team comparison, divergence, venues, history + tests
- [x] Registry: pairing, dedupe, caps + tests
- [x] Server: `phase` and `mantuaSource` on gap rows, `mantuaSource` on slate rows + tests
- [x] Components and `StepVisualizations`
- [x] Analyst chat and Agent chat integration
- [x] End-to-end tests (desktop and mobile)
- [x] Type check, lint, unit tests, build, end-to-end
- [x] Independent code review and fixes (a Claude reviewer agent stood in for o3 and Gemini, which are not reachable from this environment; six findings and the smaller ones fixed with tests, then confirmed)
- [x] `docs/architecture.md` updated

## Result

- Unit tests: 58 for the visualization layer (437 in the client), 3 226
  in the server suite.
- End to end: `analyst-visualizations.spec.ts` (3), `agent-visualizations.spec.ts`
  (2), `mobile/visualizations.spec.ts` (360 px and 430 px, production build).
- Not done here, by scope: P1 and P2 of the specification; a history
  contract carrying every platform's points; the Analyst chat's own
  matchup, slate and venue cards (it draws the charts, the Agent keeps
  the cards).
- Found, not changed: the Agent chat's existing cards cast their tool
  result without checking it, so a malformed result can crash the panel
  (seen when a test fixture omitted `venues`). The new layer validates;
  the old cards are a separate task.
