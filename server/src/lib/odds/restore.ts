/**
 * Task 001 follow-up — restore a dump of the historical odds tables into
 * another database without spending provider credits. The dump is one
 * gzipped NDJSON file per table (`<table>.ndjson.gz`, one `row_to_json`
 * row per line). Rows are inserted in batches through
 * `jsonb_populate_recordset`, so columns map by name and types are cast by
 * Postgres, with `ON CONFLICT DO NOTHING`: rows already present (by id or
 * by the table's unique key) are skipped, and a re-run resumes. One
 * transaction per table; a dry run rolls each back.
 */

import { createReadStream } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";

/** The tables a restore may write, in load order. Nothing else is accepted. */
export const RESTORE_TABLES = [
  "canonical_games",
  "odds_snapshot_fetches",
  "raw_odds_snapshots",
  "no_vig_probabilities",
  "consensus_probabilities",
] as const;
export type RestoreTable = (typeof RESTORE_TABLES)[number];

export const BATCH_ROWS = 1000;

export interface TableSummary {
  table: RestoreTable;
  before: number;
  read: number;
  inserted: number;
  skipped: number;
  after: number;
}

class Rollback extends Error {}

/**
 * Group lines into batches of JSON arrays.
 * @param lines NDJSON lines (blank lines are ignored)
 * @param size rows per batch
 */
export async function* batches(
  lines: AsyncIterable<string>,
  size: number = BATCH_ROWS,
): AsyncGenerator<{ json: string; rows: number }> {
  let buf: string[] = [];
  for await (const line of lines) {
    if (line.trim() === "") continue;
    JSON.parse(line); // a corrupt line fails here, before anything is written from it
    buf.push(line);
    if (buf.length === size) {
      yield { json: `[${buf.join(",")}]`, rows: buf.length };
      buf = [];
    }
  }
  if (buf.length) yield { json: `[${buf.join(",")}]`, rows: buf.length };
}

const count = async (tx: Pick<DB, "execute">, table: RestoreTable): Promise<number> => {
  const r = await tx.execute(sql`select count(*)::int as n from ${sql.identifier(table)}`);
  return (r.rows[0] as { n: number } | undefined)?.n ?? 0;
};

/**
 * @param db the Drizzle client of the database being restored into
 * @param table one of RESTORE_TABLES
 * @param open opens the table's NDJSON lines. Called inside the transaction,
 *   right before reading: a file reader opened earlier would finish a small
 *   file before anything consumed it, and the read would never end.
 * @param dry true: insert inside the transaction, count, then roll back
 */
export async function restoreTable(
  db: DB,
  table: RestoreTable,
  open: () => AsyncIterable<string>,
  dry: boolean,
): Promise<TableSummary> {
  let out: TableSummary = { table, before: 0, read: 0, inserted: 0, skipped: 0, after: 0 };
  try {
    await db.transaction(async (tx) => {
      const before = await count(tx, table);
      let read = 0;
      let inserted = 0;
      for await (const b of batches(open())) {
        const r = await tx.execute(
          sql`insert into ${sql.identifier(table)} select * from jsonb_populate_recordset(null::${sql.identifier(table)}, ${b.json}::jsonb) on conflict do nothing`,
        );
        read += b.rows;
        inserted += r.rowCount ?? 0;
      }
      out = {
        table,
        before,
        read,
        inserted,
        skipped: read - inserted,
        after: await count(tx, table),
      };
      if (dry) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return out;
}

/**
 * @param db the Drizzle client
 * @param dir the directory holding `<table>.ndjson.gz` (a missing file fails the restore)
 * @param dry true: nothing is kept
 */
export async function restoreDump(db: DB, dir: string, dry: boolean): Promise<TableSummary[]> {
  const out: TableSummary[] = [];
  for (const table of RESTORE_TABLES) {
    const open = () =>
      createInterface({
        input: createReadStream(join(dir, `${table}.ndjson.gz`)).pipe(createGunzip()),
        crlfDelay: Infinity,
      });
    out.push(await restoreTable(db, table, open, dry));
  }
  return out;
}
