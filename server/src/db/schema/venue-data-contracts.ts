import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 012 (D-164) — venue contracts, their status history, their mapping
 * to canonical games, and venue statistics. Operator-only data (D-139
 * condition 2): no public route reads these tables. Every row carries the
 * venue Terms' effective date and a nullable `quarantined_at`; a clean stop
 * marks rows, never deletes them (D-139 conditions 5 and 6).
 */
export const venueContracts = pgTable(
  "venue_contracts",
  {
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    eventId: varchar("event_id", { length: 128 }).notNull(),
    marketId: varchar("market_id", { length: 128 }).notNull(),
    title: text("title").notNull(),
    marketKind: varchar("market_kind", { length: 16 }).notNull(),
    outcomeLabel: varchar("outcome_label", { length: 64 }).notNull(),
    line: numeric("line", { precision: 8, scale: 2 }),
    rawWording: text("raw_wording").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    homeName: varchar("home_name", { length: 64 }).notNull(),
    homeAlias: varchar("home_alias", { length: 64 }).notNull(),
    awayName: varchar("away_name", { length: 64 }).notNull(),
    awayAlias: varchar("away_alias", { length: 64 }).notNull(),
    tickSize: numeric("tick_size", { precision: 10, scale: 6 }),
    minOrderSize: numeric("min_order_size", { precision: 18, scale: 4 }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    termsEffectiveDate: varchar("terms_effective_date", { length: 10 }).notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.venue, t.contractId] }),
    index("venue_contracts_event").on(t.venue, t.eventId),
  ],
);

/** Append-only: one row per status the contract was seen in (open, paused, closed, settled). */
export const venueContractStatus = pgTable(
  "venue_contract_status",
  {
    id: serial("id").primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    /** yes / no / half once settled. */
    result: varchar("result", { length: 8 }),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    termsEffectiveDate: varchar("terms_effective_date", { length: 10 }).notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true }),
  },
  (t) => [index("venue_contract_status_at").on(t.venue, t.contractId, t.observedAt)],
);

/** The current mapping of each contract; `review` rows are the owner's queue. */
export const venueContractMappings = pgTable(
  "venue_contract_mappings",
  {
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    status: varchar("status", { length: 8 }).notNull(),
    canonicalGameId: varchar("canonical_game_id", { length: 32 }),
    outcome: jsonb("outcome"),
    flags: jsonb("flags")
      .notNull()
      .default(sql`'[]'::jsonb`),
    reasons: jsonb("reasons")
      .notNull()
      .default(sql`'[]'::jsonb`),
    templateId: varchar("template_id", { length: 16 }).notNull(),
    template: text("template").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.venue, t.contractId] }),
    index("venue_contract_mappings_game").on(t.canonicalGameId),
    index("venue_contract_mappings_status").on(t.status),
  ],
);

/** Append-only venue statistics, taken at each discovery. */
export const venueMarketStats = pgTable(
  "venue_market_stats",
  {
    id: serial("id").primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    volume24hUsd: numeric("volume_24h_usd", { precision: 20, scale: 4 }),
    volumeTotalUsd: numeric("volume_total_usd", { precision: 20, scale: 4 }),
    openInterest: numeric("open_interest", { precision: 20, scale: 4 }),
    tradeCount: numeric("trade_count", { precision: 20, scale: 0 }),
    liquidityUsd: numeric("liquidity_usd", { precision: 20, scale: 4 }),
    termsEffectiveDate: varchar("terms_effective_date", { length: 10 }).notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true }),
  },
  (t) => [index("venue_market_stats_at").on(t.venue, t.contractId, t.observedAt)],
);
