/**
 * Read-only report on the historical tables (migration 0077): the database
 * it reached (host and name only), whether both tables exist, and the rows
 * stored per league and season with the latest ingestion run of each.
 *
 *   npm run history:status -w @mantua/server
 *
 * Exits 1 if the tables are missing, so a workflow can stop before storing.
 */
import pg from "pg";

async function main(): Promise<void> {
  const url = process.env["DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is not set");
  const u = new URL(url);
  console.log(`Database: ${u.hostname}/${u.pathname.slice(1)}`);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const t = await client.query<{ name: string }>(
      `select table_name as name from information_schema.tables
       where table_schema = 'public' and table_name in ('team_game_stats', 'data_ingestion_logs', 'team_game_stat_revisions')`,
    );
    const have = new Set(t.rows.map((r) => r.name));
    for (const name of ["team_game_stats", "data_ingestion_logs", "team_game_stat_revisions"])
      console.log(`${name}: ${have.has(name) ? "present" : "MISSING"}`);
    if (!have.has("team_game_stats") || !have.has("data_ingestion_logs")) {
      console.log("Migration 0077 is not applied; nothing can be stored.");
      process.exitCode = 1;
      return;
    }
    const rows = await client.query<{ league: string; season: number; n: string; games: string }>(
      `select league_slug as league, season, count(*) as n,
              count(distinct provider_game_id) as games
       from team_game_stats group by 1, 2 order by 1, 2`,
    );
    const logs = await client.query<{
      league: string;
      season: number;
      status: string;
      inserted: number;
    }>(
      `select distinct on (league_slug, season) league_slug as league, season, status,
              rows_inserted as inserted
       from data_ingestion_logs order by league_slug, season, finished_at desc`,
    );
    const last = new Map(logs.rows.map((r) => [`${r.league} ${String(r.season)}`, r] as const));
    if (rows.rows.length === 0) console.log("No rows stored yet.");
    for (const r of rows.rows) {
      const l = last.get(`${r.league} ${String(r.season)}`);
      console.log(
        `${r.league} ${String(r.season)}: ${r.n} rows, ${r.games} games; last run ${l ? `${l.status} (+${String(l.inserted)})` : "none"}`,
      );
    }
    if (have.has("team_game_stat_revisions")) {
      const rev = await client.query<{ n: string }>(
        `select count(*) as n from team_game_stat_revisions`,
      );
      console.log(`corrections stored: ${rev.rows.at(0)?.n ?? "0"}`);
    } else {
      console.log("Migration 0078 is not applied; corrections are counted, not stored.");
    }
    const failed = logs.rows.filter((r) => r.status !== "complete" && r.status !== "incomplete");
    for (const f of failed) console.log(`last run ${f.status}: ${f.league} ${String(f.season)}`);
  } finally {
    await client.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
