import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 081 (calibration brief, 2026-11-02) — sportsbook odds as OBSERVATIONS.
 *
 * The events table keeps one book line per game and overwrites it on every
 * poll, so nothing could say what the market believed 24 hours or 1 hour
 * before kickoff. Every observation now lands here as its own row with its
 * own timestamp and raw prices, never updated. Labels mark the ones the
 * evaluation reads: `open` (first seen), `t24` (first inside 24 h), `t1`
 * (first inside 1 h); `tick` rows record every other change. The closing
 * line is defined at read time as the last row before kickoff.
 */
export const MARKET_OBSERVATION_LABELS = ["open", "t24", "t1", "tick"] as const;
export type MarketObservationLabel = (typeof MARKET_OBSERVATION_LABELS)[number];

export const marketObservations = pgTable(
  "market_observations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    providerEventId: varchar("provider_event_id", { length: 64 }).notNull(),
    league: varchar("league", { length: 16 }),
    kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
    /** Feed the quote came through (espn) and the book it named (DraftKings…). */
    source: varchar("source", { length: 32 }).notNull(),
    sportsbook: varchar("sportsbook", { length: 64 }),
    /** moneyline | spread — what the implied probability was derived from. */
    oddsType: varchar("odds_type", { length: 16 }).notNull(),
    rawHomeOdds: varchar("raw_home_odds", { length: 16 }),
    rawAwayOdds: varchar("raw_away_odds", { length: 16 }),
    spread: numeric("spread", { precision: 5, scale: 1 }),
    /** Vig-removed home win probability, bps. */
    homeImpliedBps: integer("home_implied_bps").notNull(),
    noVigMethod: varchar("no_vig_method", { length: 32 }).notNull(),
    label: varchar("label", { length: 16 }).notNull(),
    hoursToKickoff: numeric("hours_to_kickoff", { precision: 8, scale: 2 }).notNull(),
    provenance: jsonb("provenance")
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => [
    index("market_observations_event_time_idx").on(t.providerEventId, t.observedAt),
    index("market_observations_label_idx").on(t.providerEventId, t.label),
  ],
);

export type MarketObservation = typeof marketObservations.$inferSelect;
export type NewMarketObservation = typeof marketObservations.$inferInsert;
