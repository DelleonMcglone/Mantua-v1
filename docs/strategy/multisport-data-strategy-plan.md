# Multisport data strategy: gap analysis, P0 build and owner decisions

Written 2026-12-15 against `main` at `26b5d26`, in answer to the owner's
"Multi-Sport Data Infrastructure Strategy". It maps each section of that
strategy to what the repository already has, records what this change
built, and lists what only the owner can decide.

It reuses `docs/strategy/data-sovereignty-gap-analysis.md` (2026-12-14),
which inventoried storage, rights and the model loop; that document's
findings are referred to rather than repeated. Nothing here changes a
production model, switch or market. D-163 still holds: no league other
than the NFL has a Mantua forecast, and any new model starts in shadow.

## 1. Summary

Most of the strategy's "Phase 1" is already built for current data: the
ESPN registry serves 16 competitions besides the NFL; Polymarket and Kalshi are read for
every league, paper trading prices from venue quotes, and the sportsbook
line is stored on every schedule-league game (migration 0075). What the
repository did not have was the strategy's two foundations for research:

1. **A data-source registry** with licence, attribution, commercial status
   and owner decision per source. **Built here**
   (`server/src/lib/data-sources/registry.ts`, 34 sources), with a rights
   gate (`assertUse`) that an ingestion path calls before it fetches.
2. **Historical statistics for any league but the NFL.** **Built here for
   NBA, men's and women's college basketball and the WNBA**: SportsDataverse team box scores
   (CC BY 4.0, licence read 2026-12-15) into a new `team_game_stats`
   table with a run log, observation/availability timestamps and
   completeness checks (migration 0077).

Everything else that remains needs either more data (built the same way,
source by source) or an owner decision on money or rights (section 5).

## 2. Gap analysis, section by section

| Strategy section                         | Exists                                                                                                                                                                                                   | Missing                                                                                                                                        | Next step                                                                                                                                                                                      |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Supplied resources                    | nflverse in production (D-129, D-152); ESPN (D-168); The Odds API for NFL (D-152)                                                                                                                        | A per-source record of licence and commercial status                                                                                           | **Built**: data-source registry                                                                                                                                                                |
| 2. Shared historical ingestion           | nflverse CSVs read on the fly by the NFL models; ESPN history of results and schedules (multisport P2, #349)                                                                                             | Any stored box scores or play-level data outside the NFL; a run log for historical files                                                       | **Built**: SportsDataverse team box scores, NBA, NCAAM, WNBA and NCAAW. NHL (fastRhockey), NCAAF (cfbfastR) are registry candidates; each needs its upstream read (section 5)                  |
| 3. League datasets and models            | NFL: Elo, EPA, QB adjustment, estimator, all in shadow or frozen (D-156 to D-163); market consensus served (D-178)                                                                                       | Features and models for every other league                                                                                                     | Feature rows from `team_game_stats` (possession efficiency, rest, home/away) as an offline candidate in shadow, after a predeclared promotion rule per league. No new production model (D-163) |
| 4. Generalized ESPN adapter              | Done: `lib/schedule/registry.ts`, `espn-schedule.ts`, `store.ts`; 16 competitions (plus NFL), standings, college groups and pagination, live pass every 5 minutes                                        | An independent fallback for non-NFL schedules (sovereignty plan 3.2)                                                                           | Owner decision OD-8 on a second schedule source                                                                                                                                                |
| 5. Market intelligence and paper trading | Polymarket/Kalshi readers for every league (`venue-games.ts`, `venue-prices.ts`); paper fills from executable quotes (`lib/paper/`, D-182); ESPN line per game (0075); NFL multi-book history (Task 001) | Timestamped multi-book odds outside the NFL; stored venue books (switched off, D-164); Kalshi storage (not authorized)                         | OD-3 (odds credits); venue storage stays behind the owner's switches                                                                                                                           |
| 6. Budget                                | Odds API NFL plan paid; everything else free                                                                                                                                                             | Verified prices for the college APIs and extra odds credits                                                                                    | OD-3, OD-5                                                                                                                                                                                     |
| 7. Architecture and tables               | `leagues`, `teams`, `players`, `events`, `league_standings`, `injuries`, `game_plays`, `team_records`, `canonical_games`, odds tables, venue tables, `forecasts`, `model_lifecycle_events`               | `data_source_registry`, `data_ingestion_logs`, `team_game_stats`; `player_game_stats`, `player_availability` history, per-sport feature tables | **Built**: registry (as code), `data_ingestion_logs`, `team_game_stats`. Player box scores next, same pattern                                                                                  |
| 8. Historical backfill                   | NFL from nflverse back to 1999; ESPN results for every league's recent seasons                                                                                                                           | Ten seasons of statistics per league                                                                                                           | Run the ingestion for NBA and NCAAM 2016 to 2026 once merged (section 4)                                                                                                                       |
| 9. Roadmap                               | Phases 1 and 3 largely done for current data                                                                                                                                                             | Phase 2 historical ingestion, phase 4 models                                                                                                   | This change starts phase 2                                                                                                                                                                     |
| 10. League priority                      | NFL, then every league at facts-only parity (D-183)                                                                                                                                                      | —                                                                                                                                              | NBA and NCAA basketball first, as the strategy orders                                                                                                                                          |
| 11. Promotion rules                      | `docs/shadow-promotion-criteria.md`, `lib/lifecycle/criteria.ts` (NFL: 849 games per decision time, a full season)                                                                                       | Criteria for any other league                                                                                                                  | Predeclare per league before any candidate is scored (OD-9)                                                                                                                                    |
| 12. Immediate priorities                 | 1 nflverse (in use), 3 ESPN adapter (done), 5 Polymarket/Kalshi (done)                                                                                                                                   | 2 SportsDataverse (started here), 4 college APIs (OD-5), 6 central odds adapter (OD-3), 7 soccer historical (OD-7)                             | —                                                                                                                                                                                              |

### Facts the strategy asked to verify

- **"Sports Trader".** The repository has no provider of that name. The
  licensed NFL provider on record is Sportradar (D-102): contract unsigned,
  trial key failed 2026-11-23, ESPN behind it. Treated as the same until
  the owner says otherwise (OD-2).
- **nflverse licence.** The `nflverse/nflverse-data` repository is CC BY
  4.0 (read 2026-12-15). D-129 still records it as unverified; the
  per-dataset exceptions (FTN charting) were not read. The registry keeps
  commercial status `unverified` until the owner closes D-129 (OD-1).
- **SportsDataverse.** Every data repository read (hoopR NBA and MBB,
  hoopR NBA Stats, wehoop WNBA and WBB, fastRhockey NHL, cfbfastR,
  sportsdataverse-data) carries CC BY 4.0. The licence covers the
  compilation; the facts come from upstream feeds (ESPN for hoopR and
  wehoop, the NHL API for fastRhockey, CollegeFootballData and ESPN for
  cfbfastR). hoopR was approved here because its upstream is ESPN, which
  the owner already approved for production (D-168). The others wait on
  their upstreams.
- **The Odds API soccer keys** were not queried: the catalog call is
  free, but any odds call spends credits (OD-3).

## 3. What this change built

### 3.1 Data-source registry (`server/src/lib/data-sources/registry.ts`)

One typed entry per source: kind, URL, leagues, licence, how and when the
licence was read, attribution text, commercial status, Mantua's status
(`in_use`, `approved`, `candidate`, `needs_owner`, `not_planned`), the
uses `assertUse` allows (`ingest_store`, `model_training`, `display`,
`redistribute`), cost, the decision ids, and notes.

- Seeded from what the repository records: D-102, D-129, D-139, D-152,
  D-164, D-166, D-168, D-182, `docs/sources/research-sources.md` and the
  terms readings in `docs/audits/`. Every source the strategy names has an
  entry. Where nothing was read the entry says `unverified`.
- It is code, not a table: changes go through review with the decision
  that justifies them, and the tests enforce the rules (only `in_use` or
  `approved` sources carry uses; an engineering approval needs a licence
  read that permits commercial use and covers storing and training only;
  a paid source not yet paid for is never usable; every CC licence names
  its attribution).
- It supersedes nothing yet: `lib/research/approved.ts`, the Kalshi gate
  and the venue switches still decide their own paths. Moving them onto
  `assertUse` is the sovereignty plan's task 1.2.

### 3.2 Historical ingestion (`server/src/lib/historical/`, migration 0077)

| Piece                       | What it does                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `team-box.ts`               | Parses a SportsDataverse `team_box_{season}.csv` (dictionary read 2026-12-15) into canonical rows: ESPN game, team and opponent ids, home/away, scores, season type, 23 box-score totals, game start, and a content hash. Rejects rows without ids, scores, a matching season or a zoned start time, with the reason                                                   |
| completeness                | Every game must have two rows that agree (opponents, mirrored scores, one home side, same start); no duplicates; NBA teams must have 82 regular-season games outside 1999, 2012, 2020 and 2021; a season with a game in the last 30 days is reported as possibly in play. Duplicates, disagreeing rows, no rows or over 1% rejected block the season from being stored |
| `fetch.ts`                  | Looks the file up in the release (size, last-modified time), refuses files over 50 MB, downloads it with a generic User-Agent and hashes it                                                                                                                                                                                                                            |
| `store.ts`                  | Writes the log row and new rows in one transaction. Rows are insert-only: a stored row whose values changed upstream is counted as revised and left as it is                                                                                                                                                                                                           |
| `scripts/history-ingest.ts` | `npm run history:ingest -w @mantua/server -- --league nba --seasons 2024,2025 [--dry-run]`. Calls `assertUse(source, "ingest_store")` before anything else                                                                                                                                                                                                             |

`team_game_stats` keeps three times so research cannot look ahead:
`game_starts_at` (the game the row describes), `available_at` (the
published file's last-modified time, which bounds revisions) and
`ingested_at`. A feature for a game may use rows whose game started
before it; box scores are public at the final whistle.

`provider_game_id` is ESPN's game id, the same id the schedule sync stores
as `events.provider_event_id` (provider `espn`), so stored games join to
Mantua's events without name matching.

Attribution: anything shown from these rows must carry "Data from
SportsDataverse (sportsdataverse.org), licensed under CC BY 4.0;
originally from ESPN." Nothing is shown yet; display is not an approved
use.

### 3.3 Checked on real data

Dry run on the published NBA 2025 file (`team_box_2025.csv`, 2026-12-15):
2,648 rows read, 2,648 valid, none rejected; 1,324 games, every one with two
agreeing rows; complete. The first run found two things the check now
knows about:

- The NBA Cup final is coded as a regular-season game, so its two
  finalists (Milwaukee and Oklahoma City in 2025) show 83. From season
  2024 on, 83 is allowed for exactly two teams.
- The All-Star tournament's four teams (ESPN ids 1305xx) are coded as
  regular season. Teams with fewer than 10 regular-season games are left
  out of the per-team count and reported as exhibition teams. Their rows
  are stored as the source codes them, so research must drop them.

Dry run on the published men's college basketball 2025 file (7.3 MB, same
day): 12,572 rows, none rejected; 6,286 games, every one paired and
agreeing (6,163 regular season, 123 postseason); complete with no
change to the check. 365 teams have 10 or more regular-season games (13 to
36 each); 335 opponents outside that group (mostly non-Division I schools)
appear in fewer and are counted as exhibition teams. `lead_changes` is
empty for every college row and `largest_lead` for 20, so features must not
rely on them.

Dry run on the NBA files for 2016 to 2024 (same day): every row valid and
every game paired in all nine seasons. Seven check complete (2020 and 2021
skip the per-team count as shortened seasons). Two are incomplete, each
missing one regular-season game between division rivals, who meet four
times: 2017 has three Atlanta–New York games, 2018 three Brooklyn–Boston
games. The missing game is not in the file under another season type. No
cancellation is known for either, so it is taken to be a gap in the source.
These seasons are not blocked: they would be stored with status
`incomplete` and the finding in the log, and per-team totals for those four
teams are one game short.

Dry run on the men's college basketball files for 2016 to 2024 (same day):
every row valid, every game paired, all nine complete. With no fixed game
count per team, the season shapes were checked against known events:

| Season | Teams with 10+ games | Games each | Postseason games | Last game (UTC) |
| ------ | -------------------: | ---------- | ---------------: | --------------- |
| 2016   |                  351 | 27–35      |              147 | 2016-04-05      |
| 2017   |                  350 | 27–36      |              125 | 2017-04-04      |
| 2018   |                  351 | 27–35      |              134 | 2018-04-03      |
| 2019   |                  353 | 28–35      |              140 | 2019-04-09      |
| 2020   |                  353 | 26–35      |                0 | 2020-03-12      |
| 2021   |                  348 | 10–30      |               89 | 2021-04-06      |
| 2022   |                  360 | 10–35      |              130 | 2022-04-05      |
| 2023   |                  363 | 24–35      |              113 | 2023-04-04      |
| 2024   |                  362 | 27–36      |              120 | 2024-04-09      |

Team counts follow Division I membership (about 350 to 363), 2020 stops on
12 March with no postseason (the tournaments were cancelled), 2021 is the
shortened pandemic season, and each season ends on the national final.
`lead_changes` is empty in every college row of every season. A Division I
team with fewer than 10 games (possible in 2021) would be counted as an
exhibition team; that affects only the report, not what is stored.

WNBA (wehoop, approved for storing and research on the hoopR basis when the
user asked for this dry run): the files for 2016 to 2026 (same day), 0.2 to
0.4 MB each. Every row valid, every game paired. The first run found the
Commissioner's Cup final coded as a regular-season game: from 2021 its two
finalists show one game more (Seattle and Connecticut in 2021, Las Vegas and
Chicago 2022, New York and Las Vegas 2023, Minnesota and New York 2024,
Indiana and Minnesota 2025, Las Vegas and New York 2026, each matching the
real final). The check now allows that, with the league's game count per
season (34 to 2019, 32 in 2021, 36, 40, 40, 44 and 44; 2020's bubble is not
checked). Ten seasons check complete. 2018 is incomplete because Las Vegas
and Washington have 33 games: that is the game Las Vegas forfeited at
Washington in August 2018, which was never played, so the finding stands
and the data is right.

### 3.4 Every published season, all seventeen leagues

Dry run of every season file the seven SportsDataverse releases, nflverse,
Retrosheet and openfootball publish for Mantua's leagues (452 files, about
330 MB, 2026-12-15), with the final parser and checks. Nothing stored.
Every row parsed except one blank NFL row, and every game had its two
agreeing rows. 379 of 428 seasons check complete; the 49 incomplete ones:

| League           | Seasons                | Complete | Incomplete, and why                                                                                                                                                                                                              |
| ---------------- | ---------------------- | -------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFL              | 1999–2026              |       24 | Source gaps in nflverse's team stats: 1999 BAL at STL (week 1) missing and a blank all-zero row for PHI at CAR; 2000 SD at KC and BUF at MIA missing. 2022: BUF–CIN cancelled after Damar Hamlin's collapse (real). 2026 in play |
| NBA              | 1994–2027              |       24 | Source gaps: 1994 (5 games missing), 1996 (42), 1997, 1998, 2000 (28), 2013 (6, one of them the Boston–Indiana game cancelled after the Boston Marathon bombing), 2014 (1), 2017 (1), 2018 (1). 2027 is in play                  |
| NCAAM            | 2003–2027              |       22 | 2003 and 2004 are near empty (2 and 24 rows): thin coverage. 2027 is in play                                                                                                                                                     |
| WNBA             | 2003–2026              |       23 | 2018: the Las Vegas forfeit, which is real                                                                                                                                                                                       |
| NCAAW            | 2004–2027              |       10 | 2004 to 2016 have thin coverage (at most 151 teams with 10 or more games; Division I has over 300). 2027 is in play                                                                                                              |
| NHL              | 2010–2027              |       15 | Source gaps: 2010 and 2011 each miss one Atlanta–Phoenix game (game numbers 1019 and 868 of 1,230). 2027 is in play. Profiled only; not approved for storing                                                                     |
| MLB              | 1871–2026              |      156 | None. Retrosheet game logs; profiled only, not approved for storing (OD-11)                                                                                                                                                      |
| College football | 2004–2026              |       21 | 2020: COVID-shortened schedules, so only 48 teams reached 10 games (the coverage floor is 110). 2026 is in play                                                                                                                  |
| EPL              | 2010–2026              |       16 | 2026-27 in play (330 of 380 matches unscored)                                                                                                                                                                                    |
| La Liga          | 2012–2026              |       14 | 2026-27 in play                                                                                                                                                                                                                  |
| Bundesliga       | 2010–2026              |       16 | 2026-27 in play                                                                                                                                                                                                                  |
| Serie A          | 2013–2026              |       12 | 2024-25: the last matchday (10 matches) has no scores in the source. 2026-27 in play                                                                                                                                             |
| Ligue 1          | 2014–2026              |       10 | 2019-20: COVID, season stopped after 279 matches (real). 2025-26: Nantes–Toulouse marked cancelled in the source. 2026-27 in play                                                                                                |
| Liga MX          | 2018, 2019, 2020, 2024 |        3 | 2019-20: COVID, Clausura cancelled (real); other seasons not in the source                                                                                                                                                       |
| Champions League | 2011–2019, 2024        |        9 | 2024-25: the final (PSG–Inter) has no score in the source; 2020–2023 not in the source                                                                                                                                           |
| Europa League    | 2020–2024              |        4 | 2021-22: RB Leipzig–Spartak Moskva cancelled (both legs, Russian clubs suspended; real). Earlier seasons not in the source                                                                                                       |
| MLS              | 2025                   |        0 | 346 of 510 matches unscored in the source; no other season                                                                                                                                                                       |

College baseball (asked for the same day, not dry-run): SportsDataverse
publishes NCAA baseball games, schedules and team stats for 2011 to 2026,
but its source is stats.ncaa.org, and the NCAA's terms of service name
"statistics, updated scores" as NCAA Content that may not be used for
commercial purposes without express permission (stats.ncaa.org also
refused a plain request with 403). As with MLB's Stats API, the
re-publisher's CC BY licence cannot grant more, so the source is recorded
as not permitted and the registry refuses even a dry run (OD-13). College
baseball is not a Mantua league; ESPN, already approved, carries it.

College softball (asked for the same day, not dry-run): SportsDataverse
publishes no softball games at all, only reference tables of conference
membership (`ncaa_softball_groups`, 1982–2025), partly drawn from
stats.ncaa.org. Any game history would come from the NCAA under the same
terms as baseball, so OD-13 covers both. Not a Mantua league either.

College hockey, men's and women's (asked for the same day, not dry-run):
the same picture. SportsDataverse publishes only conference membership
tables (`ncaa_mhockey_groups`, `ncaa_whockey_groups`), no games, so
OD-13 covers it too. Not a Mantua league.

NFL (added on request the same day): nflverse is already in production
use (`in_use`, D-129; commercial status still OD-1), so its team stats by
game (`stats_team_week_{season}.csv`, about 140 stats from passing EPA to
punting) were joined on the nflverse game id to its one schedule file
(`games.csv`, fetched once per run) for scores, game type and the start,
New York time converted to UTC. The release lookup now takes a repository
(nflverse/nflverse-data). The stats use each franchise's current code
(LV, LAC, LA) while the schedule keeps the code of the day (OAK, SD, STL):
compared by the current code, which is kept as the id so a franchise is
one team across its moves. 16 regular-season games a team to 2020, 17
since.

Europa League (added on request the same day): football.json has none,
but openfootball's champions-league repo (also CC0) has it from 2020-21 in
its plain-text Football.TXT format: round headings, date lines whose year
appears once (group sections restart their dates, so a date without a
year is placed by month: July to December is the season's first year),
match lines whose time carries over from the line above, and five score
forms (`F`, `F (H)`, `E a.e.t. (F, H)`, `P pen. E a.e.t. (F, H)`,
`F [awarded]`) plus `[cancelled]`. Each file states its match count, and
the parser checks it: all five matched. Writing this found that the
downloader decoded every file as Latin-1, which garbled UTF-8 names (Bodø,
Beşiktaş) in the soccer files too; only Retrosheet's zips are Latin-1 now,
and the soccer results above are unchanged.

Soccer (added on request the same day): SportsDataverse has only a
Transfermarkt release, whose terms are doubtful, so soccer was profiled
from openfootball's football.json (CC0, public domain). It has results
only: date, local kick-off time with no zone (kept as
`local_kickoff_minutes`, `start_time_known` false), team names (no ids;
names longer than the 32-character id column keep 23 characters and a
hash) and half-time, full-time, extra-time and penalty scores, no stats.
The full-time score is the score (90 minutes, as soccer markets settle).
Domestic leagues are a double round robin, so each team should play
2 x (teams - 1) regular-season games; a match listed with no score is
unplayed or missing, and leaves the season incomplete. Recent files write
goalless draws as a bare `[0, 0]`, accepted as the full-time score. The
source has errors: a 2024-25 Champions League shootout is recorded 4-4.
Seasons are the starting year (2024 = 2024-25); MLS is the calendar year.

College football (added on request the same day): cfbfastR's ESPN team
box release has stats, team, home/away and the game id only, so each row is
joined on the ESPN game id to the matching schedule release, which has the
start time, season type, both teams and the scores; both name ESPN as their
only upstream, so they are approved for storing on the hoopR basis (a new
registry entry; cfbfastR's CollegeFootballData-based data stays a
candidate under OD-10). The pair is hashed as one input and available once
both files existed. Box rows for games the schedule marks cancelled or
postponed are skipped and counted, not rejected (242 in 2020, 26 in 2017,
the hurricane season). Seasons are the starting year (2024 = the 2024-25
bowl cycle); coverage is FBS plus its opponents, 117 to 138 teams with 10
or more regular-season games, against a floor of 110.

MLB (added on request the same day): SportsDataverse has no MLB team box
release, and its `mlb_schedules` release comes from MLB's Stats API, whose
notice allows only individual, non-commercial, non-bulk use without MLBAM's
written authorization, so the registry refuses even a dry run of it.
Retrosheet's notice allows any use, commercial included, if its statement
appears prominently, so MLB was profiled from Retrosheet's game logs: one
line per regular-season game with both teams' batting, pitching and
fielding totals, Retrosheet team codes (NYA, not ESPN ids), and a date with
no time (`start_time_known` false). No postseason (separate files, not
read). MLB has no fixed game count (ties, unplayed rainouts, tiebreakers),
so each team's game numbers are checked for gaps instead. All 156 seasons,
1871 to 2026, are complete: 236,068 games, 0 rejected, no gaps. Games per
team match history: 1972, 1981, 1994 and 1995 strikes, 58 to 60 in 2020,
161 where a rainout was never made up, 162 otherwise.

NHL (fastRhockey, added on request the same day): the files come from the
NHL's own API, not ESPN, so D-168 does not cover them and the registry keeps
the source a candidate. Dry runs need only a read licence that does not
forbid commercial use (`assertProfile`); storing still needs
`ingest_store`, which this source does not have (OD-10). The layout differs
from the ESPN files: one row per team with no opponent columns, NHL ids
(joining Mantua's ESPN-keyed events needs a crosswalk), and a date with no
time (`start_time_known` is false and `game_starts_at` is the date at
00:00 -05:00). The first run failed every season: about a third of games
"disagreed" because `goals_against` is the goalie's figure (shots minus
saves), which leaves out empty-net and shootout goals (332 of 1,398 games
in 2025). The opponent's score now comes from the other team's row and
`goals_against` is kept as a stat. Then every game pairs, and 15 of 18
seasons check complete against 82 games (2013, 2020 and 2021 not counted).

Two fixes came out of this run:

- **Line breaks inside quoted fields.** The NBA 2006 file has records whose
  quoted text field spans lines; the line-by-line parser split them and
  rejected 492 fragments, which blocked the season. Records are now read
  as CSV records, and 2006 parses whole (2,638 rows, complete).
- **GitHub's API limit.** The release was looked up once per season, and
  60 unauthenticated calls an hour ran out partway through. It is now
  looked up once per release per run; `GITHUB_TOKEN`, when set, is sent to
  api.github.com only.

What "complete" proves differs by league: the NBA and the WNBA from 2016 are
checked against the league's game count per team; the college leagues and
the WNBA before 2016 only against pairing and, for college, a floor of 300
teams with 10 or more games. Before any training, use the NBA from 2001,
men's college basketball from 2005, women's college basketball from 2017,
and the WNBA from 2003, and drop the incomplete seasons or treat their
missing games as missing.

### 3.5 Not done here, on purpose

- No production run. Migration 0077 runs on merge; the backfill is a
  command for whoever runs it, with the database of their choice.
- No workflow or schedule. Box scores for past seasons do not change;
  a weekly in-season refresh can be added once the backfill is checked.
- No features, models, display or agent tools on the new data.

## 4. How to run the backfill

```bash
npm run history:ingest -w @mantua/server -- --league nba --seasons 2016,2017,2018,2019,2020,2021,2022,2023,2024,2025,2026 --dry-run
```

Leagues: `nba`, `ncaam`, `wnba`, `ncaaw`. Drop `--dry-run` to store
(needs `DATABASE_URL`). For more than about 50 seasons in an hour, set
`GITHUB_TOKEN` (GitHub allows 60 unauthenticated API calls an hour). Each NBA season file is
about 1.5 MB and each NCAAM file about 7.3 MB (release listing, 2026-12-12).
Ten seasons of both are about 90 MB of downloads and roughly 145,000 rows.

## 5. Owner decisions needed

| #     | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Why it is the owner's                               | Recommendation                                                                                                                 |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| OD-1  | Close D-129: accept nflverse under CC BY 4.0 for commercial use, excluding datasets with their own terms (FTN charting)                                                                                                                                                                                                                                                                                                                                        | Rights; every NFL model sits on it                  | Accept, and add the attribution line where nflverse-derived numbers are shown                                                  |
| OD-2  | Confirm "Sports Trader" is Sportradar, and whether to sign or drop it (D-102)                                                                                                                                                                                                                                                                                                                                                                                  | Contract and cost                                   | Decide with the sovereignty plan's decision 3                                                                                  |
| OD-3  | Odds API credits for leagues beyond the NFL (strategy: 20,000 credits, about $30 a month, unverified), or SportsGameOdds instead                                                                                                                                                                                                                                                                                                                               | Paid quota                                          | Hold: the ESPN line on every game (0075) is free and already stored; buy only when a league has a model candidate to benchmark |
| OD-4  | Confirm the engineering approval of SportsDataverse hoopR (NBA, NCAAM), wehoop (WNBA, NCAAW) and cfbfastR's ESPN team box and schedules (college football) for storing and research, and decide whether derived numbers may be shown (with attribution)                                                                                                                                                                                                        | Rights for display; ESPN facts                      | Confirm storing and research; decide display later                                                                             |
| OD-5  | CollegeFootballData / CollegeBasketballData paid tier (strategy: about $5 a month, unverified)                                                                                                                                                                                                                                                                                                                                                                 | Paid subscription                                   | Hold until the SportsDataverse college data (free) is profiled                                                                 |
| OD-6  | API-Football or another paid soccer source                                                                                                                                                                                                                                                                                                                                                                                                                     | Paid subscription                                   | Hold; no soccer model is planned before an authorized historical source exists                                                 |
| OD-7  | Commercial rights: MoneyPuck (permission needed), Natural Stat Trick (no licence), American Soccer Analysis (CC BY-SA: is a model trained on it an adaptation?), StatsBomb Open Data (custom PDF licence)                                                                                                                                                                                                                                                      | Legal reading or a request to the owner of the data | Ask MoneyPuck; have counsel read ASA's share-alike and StatsBomb's licence; skip Natural Stat Trick                            |
| OD-8  | A second source for non-NFL schedules and results (ESPN is the only one, without a contract)                                                                                                                                                                                                                                                                                                                                                                   | Rights and cost                                     | football-data.org free tier for soccer, the NHL and MLB official APIs for those leagues, each after its terms are read         |
| OD-9  | Promotion criteria per league before any NBA or NCAAM candidate is scored (games per decision time, the market comparison, the holdout)                                                                                                                                                                                                                                                                                                                        | Changes the lifecycle rules (D-162)                 | Predeclare before the first shadow run; nothing promoted on history alone                                                      |
| OD-10 | Upstream reads for the other SportsDataverse candidates: fastRhockey (NHL API; profiled 2026-12-15, 15 of 18 seasons complete, NHL ids and dates only), cfbfastR's CollegeFootballData-based data (play-by-play with EPA; its ESPN-only team box and schedules are approved under OD-4)                                                                                                                                                                        | Rights                                              | Read the NHL and CFBD terms before the other two                                                                               |
| OD-11 | MLB history: approve Retrosheet game logs for storing and research, with its required statement shown prominently wherever the data or a product built on it appears. MLB's own Stats API (and re-publications of it, such as SportsDataverse's `mlb_schedules`) allows only individual, non-commercial, non-bulk use without MLBAM's written authorization; seeking that authorization is the other route                                                     |
| OD-12 | Soccer history: approve openfootball (CC0, public domain, no conditions) for storing and research for the big five leagues, where every finished season checks complete; Liga MX, the Champions League and MLS are too patchy to rely on, the Europa League is covered from 2020-21 only, and no free source with a read licence covers soccer box stats yet (football-data.co.uk publishes no licence, only a disclaimer; Transfermarkt's terms are doubtful) |
| OD-13 | College baseball (and softball and hockey, which have no free game history at all): not a Mantua league, and the only free history (SportsDataverse's `ncaa_baseball_*` releases) comes from stats.ncaa.org, whose terms bar commercial use of statistics and scores without the NCAA's permission. To add the league, choose between asking the NCAA, or reading ESPN's college baseball (approved under D-168) and building its history going forward        |

## 6. Next P0 pieces that need no approval

1. Player box scores (`player_game_stats`) from the same hoopR releases,
   same pattern, after the team table is checked on real data.
2. Move the research and venue gates onto `assertUse` (sovereignty 1.2).
3. A read-only report joining `team_game_stats` to `events` by ESPN id, to
   measure how many of Mantua's stored games have statistics.
