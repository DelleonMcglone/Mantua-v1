/**
 * Task 029 — the Stage 2 gate's production reads, SELECT only: the
 * immutability triggers on every record table, the paper orders with
 * their previews and preview decisions (check 8), account counts (check
 * 6), research findings by status (check 9), and the inventory of the
 * legacy pre-Stage-2 surfaces (amendment A-1).
 */

import { sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import type { DecisionRow, OrderRow, PreviewRow } from "./preview-check.ts";

const rows = async (db: DB, q: string) => (await db.execute(sql.raw(q))).rows;
const num = (v: unknown): number => Number(v);
const str = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));
const ms = (v: unknown): number => new Date(String(v)).getTime();

/** Tables whose rows must never change once recorded (check 11). */
export const RECORD_TABLES = [
  "live_model_forecasts",
  "live_model_outcomes",
  "trade_calls",
  "theses",
  "thesis_events",
  "trade_previews",
  "trade_preview_decisions",
  "ledger_events",
  "paper_sim_orders",
  "paper_sim_fills",
  "decisions",
  "decision_steps",
  "research_findings",
  "assistant_turns",
] as const;

/** @returns each record table's user triggers, and the tables that have none */
export async function recordTriggers(db: DB) {
  const list = RECORD_TABLES.map((t) => `'${t}'`).join(",");
  const found = await rows(
    db,
    `select c.relname as table, t.tgname as trigger, t.tgenabled as enabled from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relname in (${list}) order by 1, 2`,
  );
  const withTrigger = new Set(found.filter((r) => r["enabled"] !== "D").map((r) => r["table"]));
  return { triggers: found, without: RECORD_TABLES.filter((t) => !withTrigger.has(t)) };
}

/** @returns every persisted paper order, stored preview and preview decision */
export async function previewRows(db: DB) {
  const orders: OrderRow[] = (
    await rows(
      db,
      "select id, mode, contract_id, side, quantity, limit_price, placed_at, preview_id from paper_sim_orders order by id",
    )
  ).map((r) => ({
    id: num(r["id"]),
    contractId: str(r["contract_id"]),
    side: str(r["side"]),
    quantity: num(r["quantity"]),
    limitPrice: r["limit_price"] === null ? null : num(r["limit_price"]),
    placedMs: ms(r["placed_at"]),
    previewId: r["preview_id"] === null ? null : str(r["preview_id"]),
  }));
  const previews: PreviewRow[] = (
    await rows(db, "select id, contract_id, side, expires_at from trade_previews")
  ).map((r) => ({
    id: str(r["id"]),
    contractId: str(r["contract_id"]),
    side: str(r["side"]),
    expiresMs: ms(r["expires_at"]),
  }));
  const decisions: DecisionRow[] = (
    await rows(
      db,
      "select preview_id, at, decision, size, limit_price from trade_preview_decisions order by id",
    )
  ).map((r) => ({
    previewId: str(r["preview_id"]),
    atMs: ms(r["at"]),
    decision: str(r["decision"]),
    size: num(r["size"]),
    limitPrice: r["limit_price"] === null ? null : num(r["limit_price"]),
  }));
  return { orders, previews, decisions };
}

/** @returns counts that need no module: accounts, ledger events, findings, decisions, legacy rows */
export async function counts(db: DB) {
  const one = async (q: string) => rows(db, q);
  return {
    accounts: await one("select type, count(*)::int as n from portfolio_accounts group by type"),
    ledgerEvents: await one(
      "select a.type as account_type, e.type as event_type, count(*)::int as n from ledger_events e join portfolio_accounts a on a.id = e.account_id group by 1, 2 order by 1, 2",
    ),
    paperOrdersByMode: await one(
      "select mode, count(*)::int as n from paper_sim_orders group by mode",
    ),
    reconciliation: await one(
      "select account_id, status, max(id) as last_run from reconciliation_runs group by account_id, status",
    ),
    findingsByStatus: await one(
      "select status, count(*)::int as n from research_findings group by status",
    ),
    decisions: await one("select count(*)::int as n from decisions"),
    // why the Task 027 replay plans orders or not: books per contract in its 7-day window, and tick sizes
    replayInputs: await one(
      "with b as (select contract_id, count(*)::int as n, count(*) filter (where quarantined_at is null)::int as clean from venue_book_snapshots where received_at >= now() - interval '7 days' group by contract_id) select count(*)::int as contracts, count(*) filter (where clean >= 5)::int as with_5_clean_books, max(clean) as most_books, (select count(*)::int from b join venue_contracts c on c.contract_id = b.contract_id where c.tick_size is not null) as with_tick, (select count(*)::int from venue_book_snapshots where received_at >= now() - interval '7 days' and quarantined_at is not null) as quarantined from b",
    ),
    // the replay reads each contract's tick from the spec valid at the window's start
    replaySpecs: await one(
      "with b as (select contract_id from venue_book_snapshots where received_at >= now() - interval '7 days' and quarantined_at is null group by contract_id having count(*) >= 5) select count(*)::int as contracts, count(*) filter (where exists (select 1 from contract_spec_versions s where s.contract_id = b.contract_id and s.valid_from <= now() - interval '7 days'))::int as spec_at_window_start, count(*) filter (where exists (select 1 from contract_spec_versions s where s.contract_id = b.contract_id))::int as spec_ever from b",
    ),
    legacy: {
      paperPortfolios: await one("select count(*)::int as n from paper_portfolios"),
      paperPositions: await one("select count(*)::int as n from paper_positions"),
      paperFills: await one(
        "select fill_source, count(*)::int as n, max(quoted_at) as last, count(agent_probability_bps)::int as with_agent_probability from paper_fills group by fill_source",
      ),
    },
  };
}
