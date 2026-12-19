# NFL final standings reference, 2020 to 2025 (EXP-038)

Test fixtures for a future tiebreak engine. Nothing in production reads them, and nothing here is shown to users.

| File                                         | What                                                                                                                                                                   | Source                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `nfl-regular-season-games-2020-2025.csv`     | 1,615 regular-season results (the input)                                                                                                                               | nflverse schedules via nflreadr 1.5.1                      |
| `nfl-final-standings-2020-2025.nflseedr.csv` | 192 team-seasons: record, division rank, conference rank 1–16, the tiebreak step that decided each tie (`wins` counts a tie as half; `true_wins` is the count of wins) | nflseedR 2.1.0 `nfl_standings()`, workflow run 50430967962 |
| `nfl-official-seeds-2020-2025.espn.csv`      | The official final conference rank (`playoffSeed`) and record of each team                                                                                             | ESPN standings feed, read 2026-12-19                       |

nflseedR's conference ranks equal the official ones in all 192 team-seasons (`nfl-reference.test.ts` checks this). Team codes differ in two cases: nflverse `LA` and `WAS` are ESPN `LAR` and `WSH`.

Limits: nflseedR stops at strength of schedule and then breaks ties at random; no tie in these six seasons went that far. Clinching and elimination scenarios are not covered. nflverse's commercial status is unverified, so these files are for internal tests only.

See `docs/experiments/exp-038-nflseedr-results.md`.

`../nfl-tiebreak.ts` is the TypeScript engine tested against these files (`../nfl-tiebreak.test.ts`).

## `nfl-games-2010-2019.csv` (EXP-041)

2,670 regular-season and postseason results for 2010 to 2019 from nflverse `games.csv` (read 2026-12-19), the sealed test data of EXP-041 (`docs/experiments/exp-041-rating-uncertainty-preregistration.md`, Amendment 2). Holdout `nfl-playoff-odds-2011-2019`: do not use it to build or tune anything. Internal only.

## `nfl-games-2001-2005.csv` and `nfl-final-standings-2002-2005.nflseedr.csv` (EXP-042)

1,327 regular-season and postseason results for 2001 to 2005 from nflverse `games.csv` (read 2026-12-19), and nflseedR 2.1.0's final standings for 2002 to 2005 (workflow run 50491111724). The sealed test data of EXP-042 (`docs/experiments/exp-042-division-topseed-preregistration.md`, Amendment 1). Holdout `nfl-division-topseed-2002-2005`: do not use them to build or tune anything. Internal only.
