import { boolean, index, jsonb, pgTable, serial, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Task 023 — each P&L result as it was produced (migration 0049): its
 * period, the lot method and mark method it was computed under, whether
 * it tied out and whether it was final. Insert-only, so results computed
 * under an earlier lot method stay, labeled with that method.
 */
export const pnlRecords = pgTable(
  "pnl_records",
  {
    id: serial("id").primaryKey(),
    producedAt: timestamp("produced_at", { withTimezone: true, precision: 3 }).notNull(),
    accountType: varchar("account_type", { length: 8 }).notNull(),
    accountId: varchar("account_id", { length: 64 }).notNull(),
    periodKind: varchar("period_kind", { length: 16 }).notNull(),
    periodStart: timestamp("period_start", { withTimezone: true, precision: 3 }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true, precision: 3 }).notNull(),
    lotMethod: varchar("lot_method", { length: 8 }).notNull(),
    markMethod: varchar("mark_method", { length: 8 }).notNull(),
    tiesOut: boolean("ties_out").notNull(),
    final: boolean("final").notNull(),
    result: jsonb("result").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pnl_records_account").on(t.accountId, t.id)],
);
