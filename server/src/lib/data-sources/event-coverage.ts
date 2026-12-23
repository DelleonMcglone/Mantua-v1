import type { CoverageQuery } from "./coverage-queries.ts";

// Use only fixed SQL fragments. An older database can still report its actual
// event denominator without pretending a missing history table is empty.
export function eventCoverage(tables: ReadonlySet<string>): CoverageQuery[] {
  const seasons = tables.has("league_seasons");
  const revisions = tables.has("event_revisions");
  const feeds: string[] = [];
  if (tables.has("market_observations")) {
    feeds.push(`select league, source, provider_event_id, sportsbook as book,
      odds_type as market, observed_at as seen, kickoff_at as kickoff,
      case when raw_home_odds is not null and raw_away_odds is not null then 'observed_moneyline'
           when spread is not null then 'spread_derived' else 'unverified_input' end as basis
      from market_observations`);
  }
  if (tables.has("event_line_history")) {
    feeds.push(`select league_slug as league, provider as source, provider_event_id, book,
      case when draw_bps is null then 'two_way' else 'three_way' end as market,
      read_at as seen, starts_at as kickoff, 'book_' || kind as basis from event_line_history`);
  }
  const inputs = ["market_observations", "event_line_history", "league_seasons", "event_revisions"];
  const missing = inputs.filter((name) => !tables.has(name));
  const availability = missing.length ? "Unavailable tables: " + missing.join(", ") + "." : "";
  const base = `select l.slug as league, e.provider, e.provider_event_id, e.id as event_id,
    e.starts_at, e.season_type, e.status,
    ${seasons ? "s.season" : "null::text"} as season,
    ${revisions ? "r.final_scores > 1" : "null::boolean"} as corrected,
    case when e.home_team_key not like '%:TBD' and e.away_team_key not like '%:TBD'
      then count(*) over (partition by e.league_id, e.home_team_key, e.away_team_key, e.starts_at)
    end as copies
    from events e join leagues l on e.league_id = l.id
    ${
      seasons
        ? `left join league_seasons s on s.league_slug = l.slug
      and e.starts_at between s.season_starts_at and s.season_ends_at`
        : ""
    }
    ${
      revisions
        ? `left join (select event_id, count(distinct (home_score, away_score)) as final_scores
      from event_revisions where status = 'final' and home_score is not null and away_score is not null
      group by event_id) r on e.id = r.event_id`
        : ""
    }`;
  const quotes = feeds.length
    ? `select league, source, provider_event_id, market, book, basis,
    count(*) as samples, max(seen) as latest,
    count(*) filter (where seen <= kickoff - interval '24 hours') as at_least_24h,
    count(*) filter (where seen > kickoff - interval '24 hours' and seen <= kickoff - interval '1 hour') as one_to_24h,
    count(*) filter (where seen > kickoff - interval '1 hour' and seen < kickoff) as last_hour,
    count(*) filter (where seen >= kickoff) as after_start
    from (${feeds.join(" union all ")}) f group by 1,2,3,4,5,6`
    : "";
  const detail = `select g.*,
    ${
      quotes
        ? `q.market, q.book, q.basis, q.samples, q.latest,
      round(extract(epoch from (now() - q.latest))) as age_seconds,
      q.at_least_24h, q.one_to_24h, q.last_hour, q.after_start,
      coalesce(q.at_least_24h + q.one_to_24h + q.last_hour, 0) > 0 as pregame`
        : "null::boolean as pregame"
    }
    from (${base}) g
    ${
      quotes
        ? `left join (${quotes}) q on q.source = g.provider and q.league = g.league
      and q.provider_event_id = g.provider_event_id`
        : ""
    }`;
  return [
    {
      id: "season_coverage",
      table: "events",
      requires: ["leagues"],
      about: `Distinct stored events. Missing pregame means no matching pre-start row in available histories. Duplicate counts include all copies. Unknown seasons have no matching calendar. Corrections require distinct complete finals. ${availability}`,
      sql: `select league, season, season_type, provider, count(*) as events,
        count(*) filter (where copies > 1) as duplicate_events,
        ${revisions ? "count(*) filter (where corrected)" : "null::bigint"} as corrected_events,
        ${quotes ? "count(*) filter (where not has_pregame)" : "null::bigint"} as missing_pregame
        from (select league, season, season_type, provider, event_id, copies, corrected,
          bool_or(pregame) as has_pregame from (${detail}) d group by 1,2,3,4,5,6,7) x
        group by 1,2,3,4 order by 1,2,3,4`,
    },
    {
      id: "event_coverage",
      table: "events",
      requires: ["leagues"],
      about: `Stored games matched by provider, league and provider event ID. Horizons use kickoff at capture. Age measures last recorded change or observation, not feed health. Book opens use first read time. Reconstructed forecasts are excluded. Null means unavailable. ${availability}`,
      sql:
        detail + " order by league, starts_at, event_id" + (quotes ? ", market, book, basis" : ""),
    },
  ];
}
