import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

/**
 * Task 100 (D-139, D-140) — external VENUE quotes as an internal evaluation
 * ledger, one venue (Polymarket) in the proof of concept.
 *
 * Deliberately its own table, not `market_observations`: every reader of
 * that table (`observationState`, `closingObservation`, `settleFromFinals`
 * behind `/api/calibration`) selects by event id without a source filter,
 * so a venue row there would become a sportsbook "closing line" on a
 * public surface. D-139's licence conditions forbid exactly that. Nothing
 * reads this table except the internal benchmark; it is never served.
 *
 * Append-only. `t24` is the first quote inside 24 h of kickoff, `t1` the
 * first inside 1 h. `quarantined_at` is the clean-stop mechanism (D-139
 * condition 6): rows are marked, never deleted, so the record of what was
 * held stays auditable.
 */
export const VENUE_OBSERVATION_LABELS = ["t24", "t1"] as const;
export type VenueObservationLabel = (typeof VENUE_OBSERVATION_LABELS)[number];

export const venueObservations = pgTable(
  "venue_observations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /** Mantua's provider event id (ESPN / Sportradar), the join key. */
    providerEventId: varchar("provider_event_id", { length: 64 }).notNull(),
    league: varchar("league", { length: 16 }).notNull(),
    kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
    /** `polymarket` in the proof of concept. */
    venue: varchar("venue", { length: 32 }).notNull(),
    /** The venue's event identifier (Polymarket: the Gamma event slug). */
    venueEventId: varchar("venue_event_id", { length: 128 }).notNull(),
    /** The venue's market identifier (Polymarket: the market's conditionId). */
    venueMarketId: varchar("venue_market_id", { length: 128 }).notNull(),
    /** Which venue field the probability was read from (`outcome_price`). */
    quoteType: varchar("quote_type", { length: 32 }).notNull(),
    /** Home-win price as the venue posts it, bps (0.6350 → 6350). */
    homePriceBps: integer("home_price_bps").notNull(),
    awayPriceBps: integer("away_price_bps").notNull(),
    label: varchar("label", { length: 16 }).notNull(),
    hoursToKickoff: varchar("hours_to_kickoff", { length: 16 }).notNull(),
    /** The venue Terms' posted effective date this row was taken under. */
    termsEffectiveDate: varchar("terms_effective_date", { length: 10 }).notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true }),
    provenance: jsonb("provenance")
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => [
    index("venue_observations_event_label_idx").on(t.providerEventId, t.venue, t.label),
    index("venue_observations_observed_idx").on(t.observedAt),
  ],
);

export type VenueObservation = typeof venueObservations.$inferSelect;
export type NewVenueObservation = typeof venueObservations.$inferInsert;
