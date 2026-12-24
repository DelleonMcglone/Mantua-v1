import { integer, jsonb, pgTable, primaryKey, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

/**
 * EXEC-05 — the append-only event log of SIMULATED orders at SIMULATED
 * venues: no row is a real order, a real fill or real money. One log per
 * `runId`, events 1, 2, 3, … with no gap. Written and read only by
 * `lib/external-exec-sim/order-log-db.ts`; the migration that creates the
 * table holds its checks, its unique indexes and its append-only guards.
 */
export const simulatedOrderEvents = pgTable(
  "simulated_order_events",
  {
    runId: varchar("run_id", { length: 100 }).notNull(),
    seq: integer("seq").notNull(),
    /** Which store wrote the row and its how-manieth write it was: how a writer knows its own. */
    writer: uuid("writer").notNull(),
    writeNo: integer("write_no").notNull(),
    event: jsonb("event").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "simulated_order_events_pk", columns: [t.runId, t.seq] })],
);
