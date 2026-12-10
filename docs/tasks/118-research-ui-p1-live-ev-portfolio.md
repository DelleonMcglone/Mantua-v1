# Task 118 — Research UI P1, part 1: live game, EV simulator, portfolio

Owner, 2026-12-10: "start P1 of the research UI spec once it merges".
Specification `docs/specs/generative-research-ui.md` §6.1, §6.4, §6.5.
Prompt and refinement: `docs/promptHistory/2026-12-10-research-ui-p1.md`.
Part 2 (multi-model comparison, calibration) is Task 119.

Branch: `claude/blissful-meitner-x1zn4i` (the session's assigned branch
stands in for `118-research-ui-p1-live-ev-portfolio`).

## Task description

Three new visualization kinds in `client/src/features/visualizations/`,
through the adapters, registry and renderer Task 116 built. No new
endpoint and no dependency. One additive server field: the live reads
now say when the stored score was last polled (`scoreAsOf`).

### What the tool results carry (verified in the checkout)

- `get_live_game_state` (in progress only): `game`, `score`, `period`,
  `clock`, `possession`, `teamTotals` (box-score lines as the feed
  displays them, with `asOf`).
- `get_play_by_play`: `game` (with status and scores), `quarters`
  (`pointsInPeriod`, `inProgress`), `teamTotals`.
- `mantua_analyze_market`: the pool price and its state, the sportsbook
  line, and Mantua's probability with `production.source`.
- `mantua_get_portfolio`: `marketPositions` (label, value, P&L, null
  when unpriced) and `marketTotals`. `mantua_get_paper_portfolio`:
  `positions` (cost, mark value, status) and `analytics`. Both exist only
  in the signed-in Agent chat, so the portfolio charts are
  authenticated-only by construction.
- Neither portfolio result carries a P&L history, so none is drawn.

### Kinds

| Kind                 | Tools                                                | What it draws                                                                                                                                          |
| -------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `live_game`          | `get_live_game_state`, `get_play_by_play`            | Score, period and clock, points by quarter, and the box-score lines the feed sent (first downs, total yards, turnovers), with the box score's own time |
| `ev_simulator`       | `mantua_analyze_market`                              | A read-only calculator: price, probability, contracts → cost, payout, gross expected profit, expected return                                           |
| `portfolio_exposure` | `mantua_get_portfolio`, `mantua_get_paper_portfolio` | Value by position and by game, the largest share, P&L per position; simulated and real never together                                                  |

### Rules

- **Live.** A live scoreboard is labelled in play and carries two times,
  kept apart: the score's (`scoreAsOf`, the last poll of the game) and
  the box score's own. When the score's time is not stated, it says so. A
  finished game says final. Points by quarter are drawn only when the
  play log covers the game from the first quarter. No probability is drawn here, so
  no live number sits beside a pregame one. A field the play log does
  not carry is left out, not filled.
- **EV.** For a $1 binary contract: cost = n·c, gross expected profit =
  n·(p − c), expected return = (p − c)/c for c > 0. The price is seeded
  from an open Mantua pool, else from the sportsbook line marked as a
  reference that no trade fills at. The probability is seeded only when
  the slot serves a model; when it serves the market consensus the field
  is empty for the reader to fill. A pool price counts as executable only
  while the pool is open and the price is at most fifteen minutes old
  (`pool.ts`, the brief's own staleness rule; the P0 probability bar now
  uses it too). Every result says "before fees and
  slippage" and that the probability is an estimate. It places nothing:
  there is no order button, and trading keeps its own confirm step.
- **Portfolio.** One chart per result, titled real or simulated. "Open
  positions" are positions in open markets; the others are counted in a
  note. Both sides of one market are separate rows. An unpriced position
  is listed as unpriced and left out of shares. Shares
  are arithmetic on the values shown; no correlation or risk estimate is
  inferred.
- The calculator opens collapsed, so an analysis does not grow by a
  panel nobody asked for. A step may now carry four visualizations, and
  the calculator does not count toward a turn's six.
- A card's id includes its content, so a later read that differs (the
  portfolio after a trade, the game a quarter on) is a new card and an
  identical read is not repeated.

## Success criteria

Specification §11 for these three features; unit tests for adapters and
the EV arithmetic (the specification's fixture: 64¢, 68%, 100 contracts
→ $64 cost, $4 gross expected profit); browser tests in the Analyst and
Agent chats; type check, lint, unit tests, build, desktop and mobile
browser suites.

## Failure conditions

- A defaulted probability when no model is served.
- A calculator that can place or prepare an order.
- Simulated and real balances in one chart, or a P&L history that the
  result does not contain.
- A live figure shown without its time, or beside a pregame probability.

## Edge cases

- Live state with no plays ingested: score only; period and clock absent.
- Play-by-play of a finished game: "final", quarters without an
  in-progress mark.
- Overtime: a fifth period column.
- Box-score values are display strings ("7:01", "3-9"): printed as sent.
- EV inputs out of range (price ≤ 0 or ≥ $1, probability outside 0–100%,
  contracts < 0, non-numbers): no result, and the field says why.
- No pool and no line: the price starts empty.
- An empty portfolio, or every position unpriced: no chart.
- A closed paper position: not exposure, left out.

## Implementation checklist

- [x] Task document and prompt history
- [x] Types for the three kinds
- [x] `ev-math.ts` + tests
- [x] Adapters: live game, EV seed, portfolio + tests
- [x] Registry entries and step cap + tests
- [x] Components
- [x] Browser tests (Analyst, Agent, mobile)
- [x] Type check, lint, unit tests, build, browser suites
- [x] Independent code review and fixes (a Claude reviewer agent stood in for o3 and Gemini, which are not reachable from this environment)
- [x] `docs/architecture.md` updated

## Review

The reviewer checked the adapters against the server's real results. It
confirmed the side of every price and probability, the box-score keys,
the consensus rule and that real and simulated money are never summed,
and found four bugs and smaller issues, all fixed with tests and
confirmed:

- The scoreboard showed the box score's time as the score's, or none.
- Both sides of one market shared a row id.
- A second portfolio or live read in a turn was dropped as a repeat.
- A failed live-state read took the box score from a finished game's card.
- Smaller: stale pool prices called executable; quarter points from a
  play log that starts late; positions in closed markets under "open";
  the calculator taking chart slots; "1,000" read as 1; and input and
  accessibility details of the calculator.

Left as it is: possession is the team's abbreviation; at halftime the
server still marks the second quarter as in progress; the paper total
leaves out unmarked positions (said on the chart), while the server's
analytics count them at cost.

## Result

- Unit tests: 85 for the visualization layer (477 in the client); the
  server suite passes with one new test for `scoreAsOf`.
- Browser tests: `e2e/research-p1.spec.ts` (3) and
  `e2e/mobile/research-p1.spec.ts` (360 px and 430 px).
