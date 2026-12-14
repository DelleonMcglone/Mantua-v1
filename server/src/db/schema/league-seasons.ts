import { boolean, integer, jsonb, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import type { SeasonCalendar } from "../../lib/schedule/season-state.ts";

/**
 * One row per registry league (lib/schedule/registry.ts): the season the
 * feed currently describes, and the next season's opening when the league
 * is between seasons. Written only by the schedule sync; the season state
 * itself is derived on read (lib/schedule/season-state.ts), never stored.
 *
 * Migration 0063. Games stay in `events`; this table holds no game.
 */
export const leagueSeasons = pgTable("league_seasons", {
  /** The registry's league id, e.g. "nba", "epl". */
  leagueSlug: varchar("league_slug", { length: 32 }).primaryKey(),
  /** The feed's name for the season, e.g. "2026" or "2026-27 LALIGA". */
  season: varchar("season", { length: 64 }).notNull(),
  seasonYear: integer("season_year"),
  seasonStartsAt: timestamp("season_starts_at", { withTimezone: true }),
  seasonEndsAt: timestamp("season_ends_at", { withTimezone: true }),
  /** preseason | regular | postseason | offseason, as the feed reported. */
  phase: varchar("phase", { length: 16 }),
  /** The feed's own name for the phase, e.g. "Sprint Season". */
  phaseName: varchar("phase_name", { length: 64 }),
  /** Game days, or weeks and rounds, for the page's navigation. */
  calendar: jsonb("calendar").$type<SeasonCalendar>().notNull(),
  /** When the feed last answered for this league. */
  factsFetchedAt: timestamp("facts_fetched_at", { withTimezone: true }).notNull(),
  /** When the league's games were last written from the feed. */
  gamesSyncedAt: timestamp("games_synced_at", { withTimezone: true }),
  /** The next season, filled while the league is between seasons. */
  nextSeasonLabel: varchar("next_season_label", { length: 96 }),
  /** Its first game that is not an exhibition; null when none is listed. */
  nextSeasonStartsAt: timestamp("next_season_starts_at", { withTimezone: true }),
  /** True only when the date was checked against the league's own
   *  announcement. A date read from the feed alone is not confirmed. */
  nextDateConfirmed: boolean("next_date_confirmed").notNull().default(false),
  /** Where the date came from, e.g. "espn" or an official page. */
  nextDateSource: varchar("next_date_source", { length: 200 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type LeagueSeasonRow = typeof leagueSeasons.$inferSelect;
