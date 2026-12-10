# Task 115 — Season analysis: what this season's games say, without picking winners

Owner, 2026-12-10: the agent must aggregate what it has accumulated over
the 2026 season so bettors make the best-informed decisions, above all in
the playoffs. It does not predict winners (established: the models have
not beaten the closing line). Prompt and refinement:
`docs/promptHistory/2026-12-10-season-analysis.md`.

Branch: `claude/blissful-meitner-x1zn4i` (the session's assigned branch
stands in for `115-season-analysis`).

## Task description

A pure season layer (`server/src/lib/season/`) over rows Mantua already
stores, one DB read seam, one agent tool and one brief factor.

### Data (stored rows only; nothing fetched live)

| Need                     | Source                                                                      |
| ------------------------ | --------------------------------------------------------------------------- |
| Results                  | `events` (final, NFL, the season by `seasonYearOf`), twins merged           |
| Closing price and spread | `market_observations`: the last row before kickoff (Task 089's rule)        |
| Points by quarter        | `game_plays` scoring plays: the score after each quarter's last score       |
| Turnovers                | `events.team_totals` box score (`turnovers`)                                |
| Seeds                    | `team_records` (`conferenceRank` is ESPN's `playoffSeed`), with `updatedAt` |
| Mantua's record          | the forecast ledger via `readScoredRecords` (the `/api/calibration` read)   |

### Analyses (pure, tested)

1. **Team vs the market** (`vs-market.ts`). Wins above the market =
   Σ(result − closing probability), a tie counted as half. Its 95%
   interval is ±1.96·√Σp(1−p): the spread of wins the market's own prices
   imply. Against the spread: covers / non-covers / pushes on the closing
   spread, with a Wilson 95% interval for the cover rate.
2. **Season trends** (`trends.ts`). Points for and against per quarter
   (OT apart) on games with stored plays; turnovers per game, both ways;
   close games (decided by 8 or fewer); the last four games' average
   margin against the season's; record and margin against teams with a
   winning record now.
3. **Playoff picture** (`playoff-picture.ts`). Per conference, the official
   seeds 1–7 then the rest by seed, the standings row's as-of time; per
   team, regular-season games left and those opponents' current win
   rate; record against teams seeded 1–7 now. Clinch status is not in the
   stored feed and is reported as unavailable, never computed.
4. **Mantua's track record** (`track-record.ts`). One view per game (the
   latest scoreable one), turned to the home side. Per team: games, the
   agent's and the reference's Brier, and the paired difference with the
   seeded bootstrap interval every report here uses. Per favourite band
   (reference price): games, the agent's mean, the reference's mean and
   the observed win rate.

### Noise labels (`noise.ts`)

- Fewer than **6** games behind a figure: `too few to judge`; no verdict.
- Track record per team: fewer than **10** games: `too few to judge`.
- An interval that holds the no-difference value (0 wins above the
  market, a 50% cover rate, a 0 Brier difference): `within the noise`.
- Otherwise a direction word (`above the market`, `below the market`,
  `covered more often`, `covered less often`, `agent worse`, `agent
better`) and always the interval beside it.

### Surfaces

- **Agent tool `mantua_season_analysis`** (read-only): `team` (required),
  `opponent` (optional; both profiles side by side), `include`
  (`market`, `trends`, `playoffs`, `track` — default all). Returns every
  figure with `games`, `asOf` and its label, and a `use` line: context and
  research priorities, never a pick.
- **Matchup brief** `keyFactors.season`: one paragraph for the two teams
  (record against the market, form, turnovers, seeds), state `confirmed`
  when read, `unverified` "not read" when the read failed. Context only:
  it never moves the probability. The client renders it as "Season
  context".
- **Prompts**: `agent-chat.ts` says when to call the tool and how to word
  it (sample sizes, never "will win", never "edge").

## Success criteria

- Every number is traceable to stored rows; tests prove each figure on a
  fixture season with known answers.
- Labels: a 5-game figure is `too few to judge`; an interval that holds
  the null is `within the noise`.
- Server and client type check, lint (zero warnings) and the season tests
  pass; no existing test breaks.
- New files stay under 150 lines each.

## Failure conditions

- A figure drawn from a game counted twice (twin rows), a preseason game,
  an unfinished game, or a line recorded at or after kickoff.
- A pick, an "edge" or "will win/cover" in any output.
- A brief that fails because the season read failed.

## Edge cases

- Twin event rows: merged before counting; the richer row's line and plays
  are kept.
- Ties: half a win against the market; a push against the spread.
- No line before kickoff, no spread, no plays, no box score: the game is
  left out of that figure only, and the figure's `games` says so.
- A team with no final games yet (week 1): every figure `too few to judge`.
- Overtime: its points are reported apart from the four quarters.
- Postseason: playoff games count, and are also reported apart, so a
  playoff run is visible; preseason never counts.
- Standings rows from an older season or absent: the playoff picture says
  unavailable with the reason.
- Unknown team name: the same didYouMean answer the other tools give.

## Implementation checklist

- [x] Task document and prompt history
- [x] `noise.ts` + tests (Wilson, wins-above interval, labels)
- [x] `nfl-divisions.ts` + tests (32 teams, 8 divisions of 4, canonical keys)
- [x] `season-games.ts` and `game-parts.ts` + tests (closing line rule, quarter points, turnovers, twins, preseason)
- [x] `vs-market.ts` + tests
- [x] `trends.ts` and `records.ts` + tests
- [x] `playoff-picture.ts` + tests
- [x] `track-record.ts` + tests
- [x] `season-text.ts` + tests (brief paragraph; no pick words)
- [x] `season-read.ts` (DB seam) and `season-tool.ts` (tool) + tests with a fake seam
- [x] Agent tool registered in `agent-chat.ts` with prompt guidance
- [x] Brief factor in `matchup-brief.ts`, wired in `analyze_market`, rendered in the client
- [x] Type check, lint, tests
- [x] Independent code review and fixes (a Claude reviewer agent stood in for o3 and Gemini: neither CLI nor API is reachable from this environment)
- [x] `docs/architecture.md` updated
