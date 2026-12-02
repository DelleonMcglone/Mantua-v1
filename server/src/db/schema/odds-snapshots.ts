import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 001 (D-152) — the odds feed's three layers plus its fetch ledger.
 *
 * `raw_odds_snapshots`: one row per (provider, snapshot, event, book,
 * market), the outcomes exactly as received. `no_vig_probabilities`: the
 * moneyline rows with the vig removed, one per method. `consensus_
 * probabilities`: one row per canonical game, snapshot, aggregate method
 * and no-vig method, with the contributing books. Every row carries
 * `as_of` (= the snapshot time); nothing is ever updated except a
 * consensus recomputation, which upserts the same key. In-play rows are
 * stored and flagged, never aggregated. The fetch ledger lives in
 * `odds-fetches.ts`.
 */
export const rawOddsSnapshots = pgTable(
  "raw_odds_snapshots",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    provider: varchar("provider", { length: 32 }).notNull(),
    asOf: timestamp("as_of", { withTimezone: true }).notNull(),
    providerEventId: varchar("provider_event_id", { length: 64 }).notNull(),
    canonicalGameId: varchar("canonical_game_id", { length: 32 }),
    commenceAt: timestamp("commence_at", { withTimezone: true }).notNull(),
    homeTeamName: varchar("home_team_name", { length: 96 }).notNull(),
    awayTeamName: varchar("away_team_name", { length: 96 }).notNull(),
    bookmakerKey: varchar("bookmaker_key", { length: 48 }).notNull(),
    bookmakerLastUpdate: timestamp("bookmaker_last_update", { withTimezone: true }),
    /** h2h | spreads | totals. */
    marketKey: varchar("market_key", { length: 16 }).notNull(),
    /** The provider's outcomes array, verbatim. */
    outcomes: jsonb("outcomes").notNull(),
    /** Snapshot at or after the canonical kickoff. */
    inPlay: boolean("in_play").notNull().default(false),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("raw_odds_snapshots_key").on(
      t.provider,
      t.asOf,
      t.providerEventId,
      t.bookmakerKey,
      t.marketKey,
    ),
    index("raw_odds_snapshots_game_idx").on(t.canonicalGameId, t.asOf),
  ],
);

export const noVigProbabilities = pgTable(
  "no_vig_probabilities",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    provider: varchar("provider", { length: 32 }).notNull(),
    asOf: timestamp("as_of", { withTimezone: true }).notNull(),
    providerEventId: varchar("provider_event_id", { length: 64 }).notNull(),
    canonicalGameId: varchar("canonical_game_id", { length: 32 }),
    bookmakerKey: varchar("bookmaker_key", { length: 48 }).notNull(),
    rawHomePrice: integer("raw_home_price").notNull(),
    rawAwayPrice: integer("raw_away_price").notNull(),
    homeImplied: numeric("home_implied", { precision: 9, scale: 7 }).notNull(),
    awayImplied: numeric("away_implied", { precision: 9, scale: 7 }).notNull(),
    overround: numeric("overround", { precision: 9, scale: 7 }).notNull(),
    noVigMethod: varchar("no_vig_method", { length: 16 }).notNull(),
    homeProb: numeric("home_prob", { precision: 9, scale: 7 }).notNull(),
    awayProb: numeric("away_prob", { precision: 9, scale: 7 }).notNull(),
    inPlay: boolean("in_play").notNull().default(false),
  },
  (t) => [
    uniqueIndex("no_vig_probabilities_key").on(
      t.provider,
      t.asOf,
      t.providerEventId,
      t.bookmakerKey,
      t.noVigMethod,
    ),
    index("no_vig_probabilities_game_idx").on(t.canonicalGameId, t.asOf),
  ],
);

export const consensusProbabilities = pgTable(
  "consensus_probabilities",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    canonicalGameId: varchar("canonical_game_id", { length: 32 }).notNull(),
    asOf: timestamp("as_of", { withTimezone: true }).notNull(),
    kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
    provider: varchar("provider", { length: 32 }).notNull(),
    /** median | mean | weighted. */
    aggregateMethod: varchar("aggregate_method", { length: 16 }).notNull(),
    noVigMethod: varchar("no_vig_method", { length: 16 }).notNull(),
    homeProb: numeric("home_prob", { precision: 9, scale: 7 }).notNull(),
    awayProb: numeric("away_prob", { precision: 9, scale: 7 }).notNull(),
    bookCount: integer("book_count").notNull(),
    /** Contributing bookmaker keys. */
    books: jsonb("books").$type<string[]>().notNull(),
    /** Data-quality flags raised on this snapshot (quality.ts). */
    flags: jsonb("flags").$type<string[]>().notNull().default([]),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("consensus_probabilities_key").on(
      t.canonicalGameId,
      t.asOf,
      t.provider,
      t.aggregateMethod,
      t.noVigMethod,
    ),
    index("consensus_probabilities_asof_idx").on(t.canonicalGameId, t.asOf),
  ],
);

export type RawOddsSnapshotRow = typeof rawOddsSnapshots.$inferSelect;
export type NewRawOddsSnapshotRow = typeof rawOddsSnapshots.$inferInsert;
export type NewNoVigRow = typeof noVigProbabilities.$inferInsert;
export type ConsensusRow = typeof consensusProbabilities.$inferSelect;
export type NewConsensusRow = typeof consensusProbabilities.$inferInsert;
