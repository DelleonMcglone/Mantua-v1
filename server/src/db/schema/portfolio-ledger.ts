import {
  boolean,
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
 * Task 022 — the portfolio ledger (migration 0048). `ledger_events` is
 * append-only: a database trigger refuses UPDATE and DELETE, and a
 * correction is a new event that reverses the original. A venue record id
 * is stored encrypted (`venue_record_enc`) with a keyed hash beside it
 * (`venue_record_key`) whose uniqueness makes ingestion idempotent. An
 * account's outside identifier (a public wallet address) is stored
 * encrypted with a four-character hint. Rates, reconciliation rows and
 * the audit log are insert-only too. Operator-only.
 */
export const portfolioAccounts = pgTable("portfolio_accounts", {
  id: varchar("id", { length: 64 }).primaryKey(),
  type: varchar("type", { length: 8 }).notNull(),
  venue: varchar("venue", { length: 32 }).notNull(),
  currency: varchar("currency", { length: 16 }).notNull(),
  label: varchar("label", { length: 64 }).notNull(),
  identifierEnc: text("identifier_enc"),
  identifierHint: varchar("identifier_hint", { length: 8 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ledgerEvents = pgTable(
  "ledger_events",
  {
    id: serial("id").primaryKey(),
    accountId: varchar("account_id", { length: 64 }).notNull(),
    venue: varchar("venue", { length: 32 }).notNull(),
    type: varchar("type", { length: 16 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }),
    side: varchar("side", { length: 4 }),
    quantity: numeric("quantity", { precision: 24, scale: 6 }),
    price: numeric("price", { precision: 12, scale: 6 }),
    amount: numeric("amount", { precision: 24, scale: 6 }).notNull(),
    currency: varchar("currency", { length: 16 }).notNull(),
    venueTime: timestamp("venue_time", { withTimezone: true, precision: 3 }).notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    source: varchar("source", { length: 8 }).notNull(),
    venueRecordEnc: text("venue_record_enc"),
    venueRecordKey: varchar("venue_record_key", { length: 64 }),
    reverses: integer("reverses"),
    estimated: boolean("estimated").notNull().default(false),
    note: text("note"),
    links: jsonb("links"),
  },
  (t) => [index("ledger_events_account").on(t.accountId, t.venueTime, t.id)],
);

export const portfolioFxRates = pgTable("portfolio_fx_rates", {
  id: serial("id").primaryKey(),
  currency: varchar("currency", { length: 16 }).notNull(),
  usd: numeric("usd", { precision: 18, scale: 8 }).notNull(),
  source: text("source").notNull(),
  at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reconciliationRuns = pgTable("reconciliation_runs", {
  id: serial("id").primaryKey(),
  accountId: varchar("account_id", { length: 64 }).notNull(),
  at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
  status: varchar("status", { length: 24 }).notNull(),
  derived: jsonb("derived").notNull(),
  reported: jsonb("reported"),
  issues: integer("issues").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reconciliationIssues = pgTable("reconciliation_issues", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").notNull(),
  accountId: varchar("account_id", { length: 64 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),
  contractId: varchar("contract_id", { length: 128 }),
  derived: numeric("derived", { precision: 24, scale: 6 }).notNull(),
  reported: numeric("reported", { precision: 24, scale: 6 }).notNull(),
  difference: numeric("difference", { precision: 24, scale: 6 }).notNull(),
  likelyCause: text("likely_cause").notNull(),
  eventIds: jsonb("event_ids").notNull(),
  at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
});

export const portfolioAuditLog = pgTable("portfolio_audit_log", {
  id: serial("id").primaryKey(),
  at: timestamp("at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  actor: varchar("actor", { length: 64 }).notNull(),
  accountType: varchar("account_type", { length: 8 }).notNull(),
  accountId: varchar("account_id", { length: 64 }),
  action: varchar("action", { length: 48 }).notNull(),
  detail: jsonb("detail").notNull(),
});
