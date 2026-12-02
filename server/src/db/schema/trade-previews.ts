import {
  bigint,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 028 — trade previews and the decisions on them (migration 0053).
 * Both insert-only. A paper order names the preview it was confirmed from
 * (`paper_sim_orders.preview_id`, one order per preview).
 */
const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const tradePreviews = pgTable(
  "trade_previews",
  {
    id: varchar("id", { length: 40 }).primaryKey(),
    createdAt: at("created_at").notNull(),
    expiresAt: at("expires_at").notNull(),
    settingsVersion: integer("settings_version").notNull(),
    accountId: varchar("account_id", { length: 64 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    side: varchar("side", { length: 4 }).notNull(),
    kind: varchar("kind", { length: 8 }).notNull(),
    quantity: numeric("quantity", { precision: 20, scale: 6 }).notNull(),
    limitPrice: numeric("limit_price", { precision: 10, scale: 6 }),
    call: varchar("call", { length: 16 }).notNull(),
    worstPrice: numeric("worst_price", { precision: 10, scale: 6 }),
    specVersion: integer("spec_version"),
    bookSnapshotId: bigint("book_snapshot_id", { mode: "number" }),
    preview: jsonb("preview").notNull(),
    sources: jsonb("sources").notNull(),
    refreshedFrom: varchar("refreshed_from", { length: 40 }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trade_previews_account").on(t.accountId, t.createdAt)],
);

export const tradePreviewDecisions = pgTable(
  "trade_preview_decisions",
  {
    id: serial("id").primaryKey(),
    previewId: varchar("preview_id", { length: 40 }).notNull(),
    at: at("at").notNull(),
    decision: varchar("decision", { length: 12 }).notNull(),
    size: numeric("size", { precision: 20, scale: 6 }).notNull(),
    limitPrice: numeric("limit_price", { precision: 10, scale: 6 }),
    acknowledgements: jsonb("acknowledgements").notNull(),
    reason: text("reason").notNull(),
    nextPreviewId: varchar("next_preview_id", { length: 40 }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trade_preview_decisions_preview").on(t.previewId, t.id)],
);
