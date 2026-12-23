import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { eventCoverage } from "./event-coverage.ts";
import { COVERAGE_QUERIES } from "./coverage-queries.ts";

const optional = ["league_seasons", "event_revisions", "market_observations", "event_line_history"];
test("all 16 history combinations stay read-only and omit unavailable inputs", () => {
  for (let mask = 0; mask < 16; mask++) {
    const tables = new Set(optional.filter((_, i) => mask & (1 << i)));
    for (const { sql } of eventCoverage(tables)) {
      assert.match(sql, /^select /);
      assert.doesNotMatch(
        sql,
        /;|\b(insert|update|delete|drop|alter|create|call|copy|grant|revoke|truncate)\b/i,
      );
      for (const name of optional) assert.equal(sql.includes(name), tables.has(name));
    }
  }
});

// Only a disposable PostgreSQL session. Temporary objects shadow public tables.
test(
  "PostgreSQL coverage keeps schedule denominators, source boundaries and exact horizons",
  {
    skip: !process.env.COVERAGE_FIXTURE_URL,
  },
  async () => {
    const client = new pg.Client({ connectionString: process.env.COVERAGE_FIXTURE_URL });
    await client.connect();
    try {
      await client.query(`begin;
      set local search_path = pg_temp;
      create temp table leagues(id int, slug text);
      create temp table events(id int, league_id int, provider text, provider_event_id text, starts_at timestamptz, season_type text, status text, home_team_key text, away_team_key text);
      create temp table league_seasons(league_slug text, season text, season_starts_at timestamptz, season_ends_at timestamptz);
      create temp table event_revisions(event_id int, status text, home_score int, away_score int);
      create temp table market_observations(league text, source text, provider_event_id text, sportsbook text, odds_type text, observed_at timestamptz, kickoff_at timestamptz, raw_home_odds text, raw_away_odds text, spread numeric);
      create temp table event_line_history(league_slug text, provider text, provider_event_id text, book text, draw_bps int, read_at timestamptz, starts_at timestamptz, kind text);
      insert into leagues values(1,'nba');
      insert into events select i,1,'espn',i::text,'2027-01-01','regular','final','A','B' from generate_series(1,2) i;
      insert into league_seasons values('nba','2026-27','2026-10-01','2027-05-01');
      insert into event_revisions values(1,'final',1,0),(1,'final',2,0),(2,'final',null,null);
      insert into market_observations select 'nba','espn','1','book','moneyline', starts_at - n * interval '1 minute',starts_at,'+100','-110',null from events cross join unnest(array[1440,60,59,0]) n where id=1;
      insert into event_line_history select 'nba',case when id=1 then 'espn' else 'other' end,provider_event_id,'b',null,starts_at - interval '1 day',starts_at,'open' from events;
      create temp table canonical_games as select id as game_id, 2026 as season, season_type, starts_at as kickoff_at from events;
      create temp table raw_odds_snapshots as select 1 as canonical_game_id, observed_at as as_of, observed_at as ingested_at, sportsbook as bookmaker_key, source as provider, odds_type as market_key from market_observations;`);
      const run = async (id: string, inputs = optional) => {
        const q = [...eventCoverage(new Set(inputs)), ...COVERAGE_QUERIES].find((q) => q.id === id);
        assert.ok(q);
        return (await client.query<Record<string, string | number | null>>(q.sql)).rows;
      };
      assert.deepEqual(await run("season_coverage"), [
        {
          league: "nba",
          season: "2026-27",
          season_type: "regular",
          provider: "espn",
          events: "2",
          duplicate_events: "2",
          corrected_events: "1",
          missing_pregame: "1",
        },
      ]);
      for (let mask = 0; mask < 16; mask++) {
        const inputs = optional.filter((_, i) => mask & (1 << i));
        const [summary] = await run("season_coverage", inputs);
        assert.equal(summary.events, "2");
        assert.equal(summary.season, mask & 1 ? "2026-27" : null);
        assert.equal(summary.corrected_events, mask & 2 ? "1" : null);
        assert.equal(summary.missing_pregame, mask & 12 ? "1" : null);
        assert.equal((await run("event_coverage", inputs)).length, (mask & 12) === 12 ? 3 : 2);
      }
      const detail = await run("event_coverage");
      assert.equal(detail.length, 3);
      assert.equal(detail.find((r) => r.event_id === 2)?.samples, null);
      assert.equal((await run("season_coverage", []))[0]?.missing_pregame, null);
      assert.equal((await run("season_coverage", ["event_line_history"]))[0]?.missing_pregame, "1");
      for (const row of [
        detail.find((r) => r.basis === "observed_moneyline"),
        (await run("nfl_historical_markets"))[0],
      ]) {
        assert.deepEqual(
          [row?.at_least_24h, row?.one_to_24h, row?.last_hour, row?.after_start],
          ["1", "1", "1", "1"],
        );
      }
      assert.equal((await run("nfl_historical_coverage"))[0]?.missing_pregame, "1");
    } finally {
      await client.query("rollback");
      await client.end();
    }
  },
);
