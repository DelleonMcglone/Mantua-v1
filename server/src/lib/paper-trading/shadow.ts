/**
 * Task 027 — the replay's own ledger. Inside the replay's transaction,
 * every table that holds accounts, ledger events, paper records or
 * recorded portfolio results gets an empty temporary table of the same
 * shape and name. PostgreSQL resolves a table name to the session's
 * temporary table first, so every Task 022–026 reader, unchanged, sees
 * only the replay's accounts, and market data (books, trades, specs,
 * fees, games) still comes from the stored tables. Temporary ids come
 * from temporary sequences. The transaction is always rolled back, so
 * nothing a replay writes is kept and live paper is never touched.
 */

import { sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";

/** Tables a replay must not read from or write to. */
export const SHADOWED = [
  "portfolio_accounts",
  "ledger_events",
  "portfolio_audit_log",
  "reconciliation_runs",
  "reconciliation_issues",
  "pnl_records",
  "exposure_snapshots",
  "risk_status_snapshots",
  "paper_sim_accounts",
  "paper_sim_orders",
  "paper_sim_order_events",
  "paper_sim_order_rests",
  "paper_sim_cancel_requests",
  "paper_sim_fills",
  "paper_sim_runs",
] as const;

const rows = (r: unknown): Record<string, unknown>[] =>
  (r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]);

/**
 * Put an empty temporary table in front of each shadowed table, for this transaction only.
 * @param tx the replay's transaction (it must be rolled back at the end)
 * @returns the tables shadowed (those that exist)
 */
export async function shadowLedger(tx: DB): Promise<string[]> {
  const done: string[] = [];
  for (const name of SHADOWED) {
    const exists = rows(await tx.execute(sql`SELECT to_regclass(${`public.${name}`}) AS r`))[0]?.[
      "r"
    ];
    if (!exists) continue;
    await tx.execute(
      sql.raw(
        `CREATE TEMP TABLE "${name}" (LIKE public."${name}" INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES) ON COMMIT DROP`,
      ),
    );
    const serials = rows(
      await tx.execute(
        sql`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${name} AND column_default LIKE 'nextval(%'`,
      ),
    );
    for (const s of serials) {
      const col = String(s["c"]);
      const seq = `${name}_${col}_replay_seq`;
      await tx.execute(sql.raw(`CREATE TEMP SEQUENCE "${seq}"`));
      await tx.execute(
        sql.raw(
          `ALTER TABLE pg_temp."${name}" ALTER COLUMN "${col}" SET DEFAULT nextval('pg_temp."${seq}"')`,
        ),
      );
    }
    done.push(name);
  }
  return done;
}

/** @returns true when a table name resolves to this session's temporary table */
export async function isShadowed(tx: DB, name: string): Promise<boolean> {
  const r = rows(
    await tx.execute(
      sql`SELECT n.nspname LIKE 'pg_temp%' AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.oid = to_regclass(${`"${name}"`})`,
    ),
  );
  return r[0]?.["t"] === true;
}
