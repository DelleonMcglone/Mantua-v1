# Snapshot manifest

Readiness plan A3. Written 2026-12-18 from `main` at `528ec538` and the
migrations up to 0088. It lists every table that preserves an outside
observation: what it keeps, the times it records, how it is protected,
whether it has a hash, and the rights state of its source.

This is a manifest of tables, not of files. Mantua keeps no raw vendor
payloads and no object storage, so there are no snapshot files to list.
Row counts come from the coverage report (`coverage-report` workflow), not
from this document.

## Rights state

The column comes from `server/src/lib/data-sources/rights.ts`:

- **authorized**: the registry approves storing the source.
- **restricted**: storing is approved, but the licence sets conditions, or
  a use outside the register happens on the table.
- **unknown**: storing is not in the registry.

None of the tables below holds data whose retention, transfer or
redistribution is recorded, so every row is "retain: unknown". Per the
plan, nothing is deleted and no retention is expanded until the owner
decides.

## Observations from outside sources

| Table                                                  | Source (registry id)                                           | Keeps                                            | Times recorded                                                                          | Protection                                                | Hash                                                | Rights                                                                                                                                      |
| ------------------------------------------------------ | -------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `raw_odds_snapshots` (0039)                            | the-odds-api                                                   | Normalised bookmaker outcomes per snapshot       | `as_of` (snapshot), `bookmaker_last_update` (publication), `commence_at`, `ingested_at` | Insert with ON CONFLICT DO NOTHING; no trigger            | none                                                | authorized (D-152). No historical or live column (gap analysis A3-4)                                                                        |
| `odds_snapshot_fetches` (0039)                         | the-odds-api                                                   | One row per API call; `mode` historical or live  | `requested_at`, `snapshot_at`, `fetched_at`                                             | Convention; no trigger. No status or error column         | none                                                | authorized                                                                                                                                  |
| `no_vig_probabilities` (0039)                          | the-odds-api (derived)                                         | De-vigged price per snapshot                     | inherits `as_of`                                                                        | Convention                                                | none                                                | authorized                                                                                                                                  |
| `consensus_probabilities` (0039)                       | the-odds-api (derived)                                         | Consensus per game and time                      | as of time                                                                              | **Upserted in place**                                     | none                                                | authorized. Recomputation overwrites                                                                                                        |
| `canonical_games` (0039)                               | nflverse                                                       | NFL schedule spine and scores                    | `kickoff_at`, `updated_at`                                                              | **Upserted in place**                                     | none                                                | restricted: commercial unverified (OD-1)                                                                                                    |
| `market_observations` (0034)                           | espn-site-api                                                  | One book's line per game at open, t24, t1        | `observed_at`, `kickoff_at`, `hours_to_kickoff`                                         | Convention; no trigger                                    | none                                                | authorized for storing; commercial unverified (no contract, D-168)                                                                          |
| `event_line_history` (0084)                            | espn-site-api                                                  | Every change of the ESPN line                    | `read_at`, `starts_at`; `kind` open or change                                           | Convention; unique on the open row                        | none                                                | as above                                                                                                                                    |
| `events`                                               | espn-site-api, sportradar-nfl                                  | Current copy of each game                        | `starts_at`, `last_polled_at`, `line_at`, `updated_at`                                  | **Upserted in place**; history in `event_revisions`       | none                                                | authorized for storing; settlement use not in the registry                                                                                  |
| `event_revisions` (0081)                               | espn-site-api, sportradar-nfl                                  | Each change of status, score or start            | `source_time` (when known), `observed_at`                                               | Trigger refuses update and delete                         | `content_hash`                                      | as above                                                                                                                                    |
| `resolutions` (0009, 0082, 0086)                       | espn-site-api, sportradar-nfl                                  | Settlement evidence per market                   | settlement times                                                                        | Trigger (0086)                                            | `evidence_hash`                                     | settlement use not in the registry                                                                                                          |
| `injuries`                                             | espn-site-api, sportradar-nfl                                  | Current injury reports                           | `provider_updated_at`, `reported_at`, `resolved_at`                                     | Updated in place (resolved)                               | none                                                | authorized for storing                                                                                                                      |
| `league_standings`, `teams`, `players`, `team_records` | espn-site-api                                                  | Current tables                                   | sync time                                                                               | **Upserted in place**; past standings are lost            | none                                                | authorized for storing                                                                                                                      |
| `team_game_stats` (0077)                               | sdv-\*, nflverse, openfootball, openfootball-other, retrosheet | Team box score per game                          | `game_starts_at`, `start_time_known`, `available_at`, `ingested_at`                     | Insert-only by code; no trigger                           | `content_hash`; log `file_sha256`                   | restricted: CC BY attribution (SportsDataverse), Retrosheet statement, nflverse OD-1; NHL against NHL.com terms on the owner's risk (OD-10) |
| `team_game_stat_revisions` (0078)                      | as above                                                       | The source's later corrections                   | `observed_at`                                                                           | Convention                                                | `content_hash`                                      | as above                                                                                                                                    |
| `data_ingestion_logs` (0077)                           | as above                                                       | One row per ingested file                        | start and finish                                                                        | Row updated in place at the end of a run                  | `file_sha256`                                       | n/a                                                                                                                                         |
| `venue_observations` (0036), `venue_*` (0042)          | polymarket-intl, kalshi (permit only)                          | Books, trades, status                            | `venue_ts`, `received_at`; `terms_effective_date`, `quarantined_at`                     | Convention; switched off unless the owner's flags are set | `venue_book_snapshots.hash` (venue's own book hash) | restricted: storing Polymarket is not in the registry; Kalshi not permitted without a written permit                                        |
| `research_records` (0054)                              | espn-site-api, sportradar-nfl, nflverse                        | 300-character excerpt and hash of each item read | `published_at`, `retrieved_at`, `recorded_at`                                           | Trigger                                                   | `content_hash`                                      | authorized for storing; sent to Claude (model-provider use not in the registry)                                                             |
| `contract_spec_versions` (0043)                        | polymarket-intl, kalshi                                        | Contract wording                                 | read time                                                                               | Convention                                                | `raw_hash`                                          | restricted, as for venue data                                                                                                               |

## Mantua's own records (no third-party rights attached)

Forecasts (0033, 0040), the lifecycle log and shadow runs (0041), trade
calls, theses, ledger, P&L, exposure and risk (0046 to 0051), paper
simulation (0052), previews (0053), monitor events (0055), assistant
(0056), decisions (0057), market rule snapshots (0080) and override
authorizations (0088). Every one is protected by a database trigger. They
can carry third-party facts in their inputs (a price, a score), so they
inherit the source's restrictions when exported.

## Gaps against plan A3

| Requirement                                 | State                                                                                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rights record on each row                   | Only venue rows carry their terms date. Elsewhere it is resolved through the source id                                                               |
| Schema version and source revision on rows  | Migrations only; no per-row schema version                                                                                                           |
| Effective availability time                 | `team_game_stats.available_at` only. Odds rely on `as_of`; events on `observed_at`                                                                   |
| Opening, contemporaneous and closing labels | `market_observations.label` and `event_line_history.kind` record opening. The Odds API rows have no label: opening and closing are derived when read |
| Historical or live label on odds rows       | Only on the fetch log (`mode`)                                                                                                                       |
| Corrections append                          | Yes for events, team history, research, the ledger. No for consensus, canonical games, standings, teams, players, team records                       |
| Encrypted backups and restore check         | Neon's at-rest encryption only. No backup of Mantua's own and no restore test (gap analysis A3-2, needs the owner)                                   |
| Retention and deletion                      | None                                                                                                                                                 |
| Raw payloads                                | None kept. Until the register records what each licence allows, that is the safe default                                                             |

## Source limits the coverage report shows

Three counts in the coverage report look like gaps but are properties of
the sources. Checked 2026-12-19 against the code and ESPN's live feed.
None is filled with an invented value.

| Report count                                                           | Cause                                                                                                                                                                                                                    | Can it be filled?                                                                                                                                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event_revisions.no_source_time` = every row                           | ESPN's scoreboard has no per-game update time. The only timestamps in the feed are on league logos.                                                                                                                      | No. `observed_at`, our clock at the read, is the time of record. The response's HTTP `Date` header is ESPN's clock at serving (cached up to 7 s), which says nothing `observed_at` does not. |
| `injuries`: sportradar rows end 2026-09-23                             | By design. On a trial Sportradar key, injuries and standings are read from ESPN (`active-provider.ts` `referenceProviderFor`; owner report 2026-10-05). The 27 sportradar rows are closed history.                       | Nothing to fill. A production Sportradar key would switch the source back; that is the owner's purchase.                                                                                     |
| `team_game_stats.start_time_unknown` for soccer, MLB, NHL, part of NFL | openfootball, Retrosheet and fastRhockey publish a date only; nflverse has no `gametime` for some games. openfootball's `time` is local with no timezone, so it is kept as a kickoff minute, not turned into an instant. | Not from these sources. Rows are flagged `start_time_known = false`. A split by kickoff time for these leagues needs another source, which is an owner decision.                             |

## Restore check (proposed, not run)

A3-2 in the gap analysis needs the owner, because it creates a temporary
Neon branch.

1. Create a branch of production at a past time.
2. Run `coverage-report` against the branch and against production, both
   read-only.
3. For 2025 NFL odds and one team-history season (NBA 2025), compare row
   counts and a hash of each table's `content_hash` or primary-key column,
   ordered.
4. Delete the branch.

The test passes when the counts and hashes match for every row older than
the branch time.
