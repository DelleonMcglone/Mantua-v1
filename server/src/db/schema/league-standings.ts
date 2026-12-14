import { jsonb, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import type { StandingsGroup } from "../../lib/schedule/standings.ts";

/**
 * One row per schedule league: its standings table as the feed last
 * published it (lib/schedule/standings.ts). Rewritten whole by the
 * schedule sync's standings pass; read by `GET /api/sports/standings` and
 * the home chat. Facts only: no price, forecast or probability.
 *
 * Migration 0065.
 */
export const leagueStandings = pgTable("league_standings", {
  /** The registry's league id, e.g. "nba", "epl". */
  leagueSlug: varchar("league_slug", { length: 32 }).primaryKey(),
  /** The season the table is for, as the feed names it, e.g. "2026-27". */
  season: varchar("season", { length: 96 }).notNull(),
  /** Conferences, leagues or a single table, each with its ranked teams. */
  groups: jsonb("groups").$type<StandingsGroup[]>().notNull(),
  /** When the feed answered. */
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type LeagueStandingsRow = typeof leagueStandings.$inferSelect;
