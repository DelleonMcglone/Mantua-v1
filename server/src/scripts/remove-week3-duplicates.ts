/**
 * One-off: remove the 13 Sportradar copies of NFL week 3 games
 * (lib/data-sources/week3-duplicates.ts). Owner-approved 2026-12-19.
 *
 *   npm run week3:dedupe -w @mantua/server            dry run (rolls back)
 *   npm run week3:dedupe -w @mantua/server -- apply   deletes, if every check passes
 *
 * One transaction. The copies are locked FOR UPDATE first, so nothing can
 * start pointing at them while the checks run. Then every column in the
 * database named like `*event_id` or `*game_id` is scanned for their ids,
 * each copy must have exactly one ESPN twin with the same teams, start and
 * final score, and the delete must remove exactly 13 rows. Any failure
 * rolls back. Without `apply` it always rolls back. Settlement reviews of
 * the copies are not touched; they may stay only if dormant (Base chain).
 */
import pg from "pg";

import {
  checkRemoval,
  type GameRow,
  type Reference,
  type ReviewRow,
  WEEK3_SPORTRADAR_IDS,
} from "../lib/data-sources/week3-duplicates.ts";

const ROW = `e.id, e.provider, e.provider_event_id as "providerEventId", l.slug as league,
  e.home_team_key as home, e.away_team_key as away, e.starts_at as "startsAt", e.status,
  e.home_score as "homeScore", e.away_score as "awayScore"`;

async function main(): Promise<void> {
  const url = process.env["DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is not set");
  const apply = process.argv.slice(2).includes("apply");
  const u = new URL(url);
  console.log(`Database: ${u.hostname}/${u.pathname.slice(1)} — ${apply ? "APPLY" : "dry run"}`);

  const client = new pg.Client({ connectionString: url, statement_timeout: 120_000 });
  await client.connect();
  let committed = false;
  try {
    await client.query("begin isolation level serializable");
    const ids = [...WEEK3_SPORTRADAR_IDS];
    const copies = (
      await client.query<GameRow>(
        `select ${ROW} from events e join leagues l on l.id = e.league_id
         where e.provider = 'sportradar' and e.provider_event_id = any($1)
         for update of e`,
        [ids],
      )
    ).rows;
    const espnRows = (
      await client.query<GameRow>(
        `select ${ROW} from events e join leagues l on l.id = e.league_id
         where e.provider = 'espn' and (e.league_id, e.home_team_key, e.away_team_key, e.starts_at) in (
           select league_id, home_team_key, away_team_key, starts_at from events
           where provider = 'sportradar' and provider_event_id = any($1))`,
        [ids],
      )
    ).rows;

    // Every id column anywhere, against both the copies' row ids and their Sportradar ids.
    const keys = [...ids, ...copies.map((c) => c.id)];
    const columns = (
      await client.query<{ table: string; column: string }>(
        `select table_name as table, column_name as column from information_schema.columns
         where table_schema = 'public' and table_name <> 'events'
           and column_name ~ '(^|_)(event|game)_id$'
         order by 1, 2`,
      )
    ).rows;
    const references: Reference[] = [];
    for (const c of columns) {
      const t = client.escapeIdentifier(c.table);
      const col = client.escapeIdentifier(c.column);
      const n = await client.query<{ n: string }>(
        `select count(*)::text as n from ${t} where ${col}::text = any($1)`,
        [keys],
      );
      references.push({ ...c, rows: Number(n.rows[0]?.n ?? 0) });
    }
    const viaIds = await client.query<{ n: string }>(
      `select count(*)::text as n from events
       where provider <> 'sportradar' and provider_ids ->> 'sportradar' = any($1)`,
      [ids],
    );
    references.push({
      table: "events",
      column: "provider_ids",
      rows: Number(viaIds.rows[0]?.n ?? 0),
    });
    console.log(`Scanned ${String(references.length)} id columns.`);

    // Settlement reviews of the copies and their ESPN twins (the one
    // reference allowed to stay behind, if dormant: week3-duplicates.ts).
    const reviews = (
      await client.query<ReviewRow>(
        `select provider_event_id as "providerEventId", chain_id as "chainId", state,
                operator_hold_at is not null as "onHold"
         from resolution_reviews where provider_event_id = any($1)`,
        [[...ids, ...espnRows.map((e) => e.providerEventId)]],
      )
    ).rows;
    console.log(`Read ${String(reviews.length)} settlement reviews of the copies and their twins.`);

    const check = checkRemoval(copies, espnRows, references, ids, reviews);
    for (const p of check.pairs)
      console.log(
        `  ${p.remove.startsAt.toISOString().slice(0, 10)} ${p.remove.home ?? "?"}–${p.remove.away ?? "?"} ` +
          `${String(p.remove.homeScore)}-${String(p.remove.awayScore)}: remove sportradar ${p.remove.providerEventId}, keep espn ${p.keep.providerEventId}`,
      );
    if (!check.ok) {
      for (const p of check.problems) console.error(`REFUSED: ${p}`);
      throw new Error(`${String(check.problems.length)} checks failed; nothing removed`);
    }

    const deleted = await client.query<{ id: string }>(
      `delete from events where provider = 'sportradar' and provider_event_id = any($1) and id = any($2::uuid[])
       returning id`,
      [ids, copies.map((c) => c.id)],
    );
    if (deleted.rowCount !== ids.length)
      throw new Error(
        `delete touched ${String(deleted.rowCount)} rows, expected ${String(ids.length)}`,
      );

    if (apply) {
      await client.query("commit");
      committed = true;
      console.log(`Removed ${String(deleted.rowCount)} Sportradar copies. The ESPN rows stay.`);
    } else {
      await client.query("rollback");
      console.log(
        `Dry run: all checks passed; ${String(deleted.rowCount)} rows would be removed. Rolled back.`,
      );
    }
  } finally {
    if (!committed) await client.query("rollback").catch(() => undefined);
    await client.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
