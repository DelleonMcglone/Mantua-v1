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
  unique,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 027 — the paper engine's own records (migration 0052): accounts,
 * orders, state changes, rests, cancel requests, fills and engine runs.
 * Money and positions are in the Task 022 ledger. All insert-only.
 */
const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const recordedAt = () => timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow();

export const simAccounts = pgTable("paper_sim_accounts", {
  accountId: varchar("account_id", { length: 64 }).primaryKey(),
  mode: varchar("mode", { length: 12 }).notNull(),
  strategy: varchar("strategy", { length: 120 }).notNull(),
  startingCapital: numeric("starting_capital", { precision: 20, scale: 6 }).notNull(),
  createdAt: at("created_at").notNull(),
  replaces: varchar("replaces", { length: 64 }),
  note: text("note"),
  recordedAt: recordedAt(),
});

export const simOrders = pgTable(
  "paper_sim_orders",
  {
    id: serial("id").primaryKey(),
    accountId: varchar("account_id", { length: 64 }).notNull(),
    mode: varchar("mode", { length: 12 }).notNull(),
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    side: varchar("side", { length: 4 }).notNull(),
    kind: varchar("kind", { length: 8 }).notNull(),
    quantity: numeric("quantity", { precision: 20, scale: 6 }).notNull(),
    limitPrice: numeric("limit_price", { precision: 10, scale: 6 }),
    tif: varchar("tif", { length: 4 }).notNull(),
    expiresAt: at("expires_at"),
    placedAt: at("placed_at").notNull(),
    settingsVersion: integer("settings_version").notNull(),
    links: jsonb("links"),
    checks: jsonb("checks").notNull(),
    predictedCosts: jsonb("predicted_costs"),
    decisionMid: numeric("decision_mid", { precision: 10, scale: 6 }),
    liquidityLabel: varchar("liquidity_label", { length: 16 }),
    /** Task 028: the confirmed trade preview the order came from (migration 0053). */
    previewId: varchar("preview_id", { length: 40 }),
    recordedAt: recordedAt(),
  },
  (t) => [index("paper_sim_orders_account").on(t.accountId, t.placedAt)],
);

export const simOrderEvents = pgTable(
  "paper_sim_order_events",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull(),
    at: at("at").notNull(),
    state: varchar("state", { length: 20 }).notNull(),
    reason: text("reason").notNull(),
    filled: numeric("filled", { precision: 20, scale: 6 }).notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("paper_sim_order_events_order").on(t.orderId, t.id)],
);

export const simOrderRests = pgTable("paper_sim_order_rests", {
  orderId: integer("order_id").primaryKey(),
  at: at("at").notNull(),
  queueAhead: numeric("queue_ahead", { precision: 20, scale: 6 }).notNull(),
  recordedAt: recordedAt(),
});

export const simCancelRequests = pgTable("paper_sim_cancel_requests", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  at: at("at").notNull(),
  reason: text("reason").notNull(),
  recordedAt: recordedAt(),
});

export const simFills = pgTable(
  "paper_sim_fills",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull(),
    seq: integer("seq").notNull(),
    accountId: varchar("account_id", { length: 64 }).notNull(),
    mode: varchar("mode", { length: 12 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    side: varchar("side", { length: 4 }).notNull(),
    at: at("at").notNull(),
    price: numeric("price", { precision: 10, scale: 6 }).notNull(),
    quantity: numeric("quantity", { precision: 20, scale: 6 }).notNull(),
    liquidity: varchar("liquidity", { length: 5 }).notNull(),
    rule: varchar("rule", { length: 16 }).notNull(),
    fee: numeric("fee", { precision: 20, scale: 6 }).notNull(),
    feeVersion: integer("fee_version"),
    bookReceivedAt: at("book_received_at"),
    tradeId: bigint("trade_id", { mode: "number" }),
    tookSide: varchar("took_side", { length: 3 }),
    tookPrice: numeric("took_price", { precision: 10, scale: 6 }),
    costCheck: jsonb("cost_check"),
    settingsVersion: integer("settings_version").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [
    unique("paper_sim_fills_order_seq").on(t.orderId, t.seq),
    index("paper_sim_fills_contract").on(t.mode, t.contractId, t.at),
  ],
);

export const simRuns = pgTable("paper_sim_runs", {
  id: serial("id").primaryKey(),
  mode: varchar("mode", { length: 12 }).notNull(),
  fromAt: at("from_at").notNull(),
  toAt: at("to_at").notNull(),
  summary: jsonb("summary").notNull(),
  recordedAt: recordedAt(),
});
