/**
 * The queries behind the read-only coverage report
 * (scripts/coverage-report.ts; Data and Model Ownership Readiness Plan, A2;
 * docs/strategy/data-model-ownership/gap-analysis.md §2.2).
 *
 * Every query is a single SELECT: `coverage-queries.test.ts` refuses
 * anything else. Each one reports per competition: rows, earliest and
 * latest, the fields that are missing, duplicates, and, where a table holds
 * observations, how many were made before the game started (pregame) and
 * how many after (retrospective or in play). Missing tables are skipped by
 * the script, not created.
 */

export interface CoverageQuery {
  /** Report section id. */
  id: string;
  /** The table the section reads; the section is skipped when it is absent. */
  table: string;
  requires?: readonly string[];
  /** What a row means, for the report header. */
  about: string;
  sql: string;
}

export function coverageQueries(hasLineAt: boolean): readonly CoverageQuery[] {
  return [
    {
      id: "events",
      requires: ["leagues"],
      table: "events",
      about:
        "Games (current copy). past_open = started over a day ago and still scheduled or in progress; final_no_score = final without both scores; dup_groups = same league, teams and start more than once (playoff slots whose teams are not yet known, key ending :TBD, are not counted); line counts are unavailable on schemas without line_at. lined_pregame = a line read before the start",
      sql: `select l.slug as league, count(*) as rows,
       min(e.starts_at) as earliest, max(e.starts_at) as latest,
       count(*) filter (where e.status = 'final') as finals,
       count(*) filter (where e.status = 'final' and (e.home_score is null or e.away_score is null)) as final_no_score,
       count(*) filter (where e.starts_at < now() - interval '1 day' and e.status in ('scheduled', 'in_progress')) as past_open,
       count(*) filter (where e.status in ('postponed', 'cancelled')) as postponed_or_cancelled,
       ${hasLineAt ? "count(*) filter (where e.line_at < e.starts_at)" : "null::bigint"} as lined_pregame,
       ${hasLineAt ? "count(*) filter (where e.line_at >= e.starts_at)" : "null::bigint"} as lined_after_start,
       (select count(*) from (
          select 1 from events d where d.league_id = e.league_id
            and d.home_team_key not like '%:TBD' and d.away_team_key not like '%:TBD'
          group by d.home_team_key, d.away_team_key, d.starts_at having count(*) > 1) x) as dup_groups
from events e join leagues l on l.id = e.league_id
group by l.slug, e.league_id order by l.slug`,
    },
    {
      id: "event_duplicates",
      requires: ["leagues", "markets", "event_revisions", "game_plays", "resolution_reviews"],
      table: "events",
      about:
        "Every row of a dup_groups group: same league, teams and start more than once. markets, revisions and plays = rows in those tables that point at this copy; reviews = its settlement reviews (state, policy, chain, resolved date)",
      sql: `select l.slug as league, e.starts_at, e.home_team_key as home, e.away_team_key as away,
       e.provider, e.provider_event_id, e.provider_ids::text as provider_ids,
       e.status, e.home_score, e.away_score, e.season_type, e.last_polled_at,
       (select count(*) from markets m where m.event_id = e.id) as markets,
       (select count(*) from event_revisions r where r.event_id = e.id) as revisions,
       (select count(*) from game_plays g where g.event_id = e.id) as plays,
       (select string_agg(rr.state || ' ' || rr.policy || ' chain ' || rr.chain_id
                || coalesce(' resolved ' || to_char(rr.resolved_at, 'YYYY-MM-DD'), '')
                || case when rr.operator_hold_at is not null then ' hold' else '' end, ' / ')
          from resolution_reviews rr where rr.provider_event_id = e.provider_event_id) as reviews
from events e join leagues l on l.id = e.league_id
where (e.league_id, e.home_team_key, e.away_team_key, e.starts_at) in (
  select league_id, home_team_key, away_team_key, starts_at from events
  where home_team_key not like '%:TBD' and away_team_key not like '%:TBD'
  group by league_id, home_team_key, away_team_key, starts_at having count(*) > 1)
order by l.slug, e.starts_at, e.home_team_key, e.provider`,
    },
    {
      id: "event_revisions",
      table: "event_revisions",
      about:
        "Recorded changes to a game's status, score or start (append-only, 0081). corrected_events = games with more than one distinct final score. no_source_time is every espn row by design: ESPN's scoreboard publishes no per-game update time, so observed_at (our clock at the read) is the only time a change has",
      sql: `select r.provider, count(*) as rows, count(distinct r.event_id) as events,
       min(r.observed_at) as earliest, max(r.observed_at) as latest,
       count(*) filter (where r.source_time is null) as no_source_time,
       (select count(*) from (
          select event_id from event_revisions f
          where f.provider = r.provider and f.status = 'final'
          group by event_id having count(distinct (f.home_score, f.away_score)) > 1) x) as corrected_events
from event_revisions r group by r.provider order by r.provider`,
    },
    {
      id: "market_observations",
      table: "market_observations",
      about: "One sportsbook line per game at fixed times (labels open, t24, t1)",
      sql: `select league, count(*) as rows, count(distinct provider_event_id) as games,
       min(kickoff_at) as earliest, max(kickoff_at) as latest,
       count(*) filter (where observed_at < kickoff_at) as pregame,
       count(*) filter (where observed_at >= kickoff_at) as after_start,
       count(*) filter (where label = 'open') as label_open,
       count(*) filter (where label = 't24') as label_t24,
       count(*) filter (where label = 't1') as label_t1,
       count(*) filter (where home_implied_bps is null) as no_price
from market_observations group by league order by league`,
    },
    {
      id: "event_line_history",
      table: "event_line_history",
      about: "Every change of the ESPN line per game (kind open or change)",
      sql: `select league_slug as league, count(*) as rows, count(distinct provider_event_id) as games,
       min(starts_at) as earliest, max(starts_at) as latest,
       count(*) filter (where kind = 'open') as opens,
       count(*) filter (where read_at < starts_at) as pregame,
       count(*) filter (where read_at >= starts_at) as after_start
from event_line_history group by league_slug order by league_slug`,
    },
    {
      id: "nfl_historical_coverage",
      table: "canonical_games",
      requires: ["raw_odds_snapshots"],
      about:
        "Canonical NFL schedule by season, including games with no mapped snapshot. Pregame horizons use canonical kickoff. Samples count observed book snapshots, excluding reconstructed forecasts. Missing counts use distinct game IDs across all sources and markets.",
      sql: `select season, season_type, count(*) as games,
       count(*) filter (where pregame = 0) as missing_pregame,
       count(*) filter (where early = 0) as missing_at_least_24h,
       count(*) filter (where late = 0) as missing_last_hour
from (select g.game_id, g.season, g.season_type,
       count(*) filter (where s.as_of < g.kickoff_at) as pregame,
       count(*) filter (where s.as_of <= g.kickoff_at - interval '24 hours') as early,
       count(*) filter (where s.as_of > g.kickoff_at - interval '1 hour' and s.as_of < g.kickoff_at) as late
from canonical_games g left join raw_odds_snapshots s on s.canonical_game_id = g.game_id
group by g.game_id, g.season, g.season_type) x group by 1,2 order by 1,2`,
    },
    {
      id: "nfl_historical_markets",
      table: "canonical_games",
      requires: ["raw_odds_snapshots"],
      about:
        "Observed NFL snapshots by canonical game, source and market. Book counts are distinct. Snapshot times are historical as-of times, not ingestion times. Unmatched snapshots remain in raw_odds_snapshots.",
      sql: `select g.season, g.season_type, g.game_id, s.provider, s.market_key,
       count(distinct s.bookmaker_key) as books, count(*) as samples,
       max(s.as_of) as latest, max(s.ingested_at) as last_ingested,
       count(*) filter (where s.as_of <= g.kickoff_at - interval '24 hours') as at_least_24h,
       count(*) filter (where s.as_of > g.kickoff_at - interval '24 hours' and s.as_of <= g.kickoff_at - interval '1 hour') as one_to_24h,
       count(*) filter (where s.as_of > g.kickoff_at - interval '1 hour' and s.as_of < g.kickoff_at) as last_hour,
       count(*) filter (where s.as_of >= g.kickoff_at) as after_start
from canonical_games g join raw_odds_snapshots s on s.canonical_game_id = g.game_id
group by 1,2,3,4,5 order by 1,2,3,4,5`,
    },
    {
      id: "raw_odds_snapshots",
      table: "raw_odds_snapshots",
      about:
        "The Odds API NFL moneylines, by year of the game. There is no historical/live column on this table: pregame = snapshot before the start",
      sql: `select extract(year from commence_at)::int as year, count(*) as rows,
       count(distinct provider_event_id) as games,
       min(as_of) as earliest_snapshot, max(as_of) as latest_snapshot,
       count(*) filter (where as_of < commence_at) as pregame,
       count(*) filter (where as_of >= commence_at) as after_start,
       count(*) filter (where in_play) as flagged_in_play,
       count(*) filter (where bookmaker_last_update is null) as no_publication_time,
       count(*) filter (where canonical_game_id is null) as unmatched
from raw_odds_snapshots group by 1 order by 1`,
    },
    {
      id: "odds_snapshot_fetches",
      table: "odds_snapshot_fetches",
      about: "Odds API calls by mode (historical or live)",
      sql: `select mode, count(*) as fetches, min(snapshot_at) as earliest, max(snapshot_at) as latest
from odds_snapshot_fetches group by mode order by mode`,
    },
    {
      id: "team_game_stats",
      table: "team_game_stats",
      about:
        "Stored team history (0077). dup_rows = the same source, game and team more than once; available_before_start = availability earlier than the game (should be 0). start_time_unknown = the source publishes the game's date only (openfootball, Retrosheet, fastRhockey, and nflverse games with no gametime); those rows are flagged start_time_known = false and dated 00:00 US Eastern, not given an invented time",
      sql: `select league_slug as league, source_id as source,
       min(season) as first_season, max(season) as last_season,
       count(distinct season) as seasons, count(*) as rows,
       count(distinct provider_game_id) as games,
       count(*) filter (where not start_time_known) as start_time_unknown,
       count(*) filter (where available_at < game_starts_at) as available_before_start,
       count(*) - count(distinct (provider_game_id, provider_team_id)) as dup_rows
from team_game_stats group by 1, 2 order by 1, 2`,
    },
    {
      id: "injuries",
      table: "injuries",
      about:
        "Injury reports (current rows; a resolved report keeps resolved_at). Injuries have come from ESPN since the Sportradar trial quota starved the feed (active-provider.ts referenceProviderFor); sportradar rows are closed history from before that, not a stopped feed",
      sql: `select provider, count(*) as rows,
       min(reported_at) as earliest, max(reported_at) as latest,
       count(*) filter (where resolved_at is null) as open,
       count(*) filter (where provider_updated_at is null) as no_source_time
from injuries group by provider order by provider`,
    },
  ];
}
export const COVERAGE_QUERIES = coverageQueries(true);
