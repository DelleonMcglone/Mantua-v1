import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 001 (D-152) — game identity for the historical odds feed.
 *
 * `canonical_games` is the schedule spine: one row per NFL game from
 * nflverse's `games.csv`, keyed by its `game_id` (`2023_01_DET_KC`), with
 * the kickoff in UTC, the neutral-site flag, scores once final and ESPN's
 * id for joins with the live tables. `game_mapping` records every provider
 * event ever seen and what it matched: `matched`, `unmatched` or
 * `ambiguous`. Unmatched rows are kept and reported, never dropped.
 */
export const canonicalGames = pgTable(
  "canonical_games",
  {
    /** nflverse game_id, e.g. 2023_01_DET_KC. */
    gameId: varchar("game_id", { length: 32 }).primaryKey(),
    season: integer("season").notNull(),
    week: integer("week").notNull(),
    /** REG | POST | PRE, as nflverse labels it. */
    seasonType: varchar("season_type", { length: 8 }).notNull(),
    /** Mantua team keys (`nfl:KC`), the schedule's home designation. */
    homeTeamKey: varchar("home_team_key", { length: 16 }).notNull(),
    awayTeamKey: varchar("away_team_key", { length: 16 }).notNull(),
    kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
    neutralSite: boolean("neutral_site").notNull().default(false),
    espnEventId: varchar("espn_event_id", { length: 32 }),
    homeScore: integer("home_score"),
    awayScore: integer("away_score"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("canonical_games_season_idx").on(t.season, t.seasonType)],
);

export const GAME_MATCH_STATUSES = ["matched", "unmatched", "ambiguous"] as const;
export type GameMatchStatus = (typeof GAME_MATCH_STATUSES)[number];

export const gameMapping = pgTable(
  "game_mapping",
  {
    provider: varchar("provider", { length: 32 }).notNull(),
    providerEventId: varchar("provider_event_id", { length: 64 }).notNull(),
    /** Null when unmatched or ambiguous. */
    canonicalGameId: varchar("canonical_game_id", { length: 32 }),
    status: varchar("status", { length: 16 }).notNull(),
    /** teams+kickoff | teams+kickoff-swapped | none. */
    matchMethod: varchar("match_method", { length: 32 }).notNull(),
    providerHomeName: varchar("provider_home_name", { length: 96 }).notNull(),
    providerAwayName: varchar("provider_away_name", { length: 96 }).notNull(),
    providerCommenceAt: timestamp("provider_commence_at", { withTimezone: true }).notNull(),
    /** Provider's home is the schedule's away (neutral-site games). */
    homeAwaySwapped: boolean("home_away_swapped").notNull().default(false),
    kickoffDeltaMinutes: integer("kickoff_delta_minutes"),
    /** Why it failed, or the candidate ids when ambiguous. */
    detail: jsonb("detail")
      .notNull()
      .default(sql`'{}'::jsonb`),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerEventId] }),
    index("game_mapping_canonical_idx").on(t.canonicalGameId),
    index("game_mapping_status_idx").on(t.status),
  ],
);

export type CanonicalGameRow = typeof canonicalGames.$inferSelect;
export type NewCanonicalGameRow = typeof canonicalGames.$inferInsert;
export type GameMappingRow = typeof gameMapping.$inferSelect;
export type NewGameMappingRow = typeof gameMapping.$inferInsert;
