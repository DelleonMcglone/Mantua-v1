import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Multisport data strategy, P0: historical ingestion (migration 0077).
 *
 * `data_ingestion_logs` is one row per file a historical ingestion read:
 * which registered source (lib/data-sources/registry.ts), which file and
 * its hash, what was read, kept, rejected and revised, and the
 * completeness report. A failed run leaves a row with its error.
 *
 * `team_game_stats` is one row per team per game from a historical
 * dataset. Three times are kept so research never looks ahead:
 *  - `game_starts_at`: when the game the row describes began;
 *  - `available_at`: when this copy of the row is known to have existed
 *    (the published file's last-modified time). Box scores are public at
 *    the final whistle; `available_at` bounds revisions, not first
 *    publication;
 *  - `ingested_at`: when Mantua stored it.
 * Rows are insert-only. A re-run that finds different values for a stored
 * row does not overwrite it: the log counts it as revised and the corrected
 * copy goes to `team_game_stat_revisions` (migration 0078).
 */
export const dataIngestionLogs = pgTable(
  "data_ingestion_logs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sourceId: varchar("source_id", { length: 48 }).notNull(),
    dataset: varchar("dataset", { length: 48 }).notNull(),
    leagueSlug: varchar("league_slug", { length: 16 }).notNull(),
    season: smallint("season").notNull(),
    fileName: varchar("file_name", { length: 128 }).notNull(),
    fileUrl: varchar("file_url", { length: 512 }).notNull(),
    fileSha256: varchar("file_sha256", { length: 64 }),
    fileBytes: bigint("file_bytes", { mode: "number" }),
    filePublishedAt: timestamp("file_published_at", { withTimezone: true }),
    rowsRead: integer("rows_read").notNull().default(0),
    rowsValid: integer("rows_valid").notNull().default(0),
    rowsRejected: integer("rows_rejected").notNull().default(0),
    rowsInserted: integer("rows_inserted").notNull().default(0),
    rowsUnchanged: integer("rows_unchanged").notNull().default(0),
    rowsRevised: integer("rows_revised").notNull().default(0),
    /** complete | incomplete | failed. */
    status: varchar("status", { length: 12 }).notNull(),
    completeness: jsonb("completeness"),
    error: varchar("error", { length: 512 }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("data_ingestion_logs_source_idx").on(t.sourceId, t.dataset, t.leagueSlug, t.season),
  ],
);

export const teamGameStats = pgTable(
  "team_game_stats",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sourceId: varchar("source_id", { length: 48 }).notNull(),
    leagueSlug: varchar("league_slug", { length: 16 }).notNull(),
    /** The season's ending year (2025 = 2024-25), as the source keys it. */
    season: smallint("season").notNull(),
    /** preseason | regular | postseason | other. */
    seasonType: varchar("season_type", { length: 12 }).notNull(),
    /** The ESPN game id; joins `events.provider_event_id` where provider = 'espn'. */
    providerGameId: varchar("provider_game_id", { length: 32 }).notNull(),
    providerTeamId: varchar("provider_team_id", { length: 32 }).notNull(),
    providerOpponentId: varchar("provider_opponent_id", { length: 32 }).notNull(),
    teamAbbreviation: varchar("team_abbreviation", { length: 16 }),
    isHome: boolean("is_home").notNull(),
    teamScore: smallint("team_score").notNull(),
    opponentScore: smallint("opponent_score").notNull(),
    /** Box-score totals by name (field goals, rebounds, turnovers...). */
    stats: jsonb("stats").notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    gameStartsAt: timestamp("game_starts_at", { withTimezone: true }).notNull(),
    /** False when the source gives the date only (NHL): `game_starts_at` is
     *  then the date at 00:00 -05:00, not a start time. */
    startTimeKnown: boolean("start_time_known").notNull().default(true),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
    ingestionLogId: uuid("ingestion_log_id").references(() => dataIngestionLogs.id),
  },
  (t) => [
    uniqueIndex("team_game_stats_key").on(t.sourceId, t.providerGameId, t.providerTeamId),
    index("team_game_stats_league_time_idx").on(t.leagueSlug, t.gameStartsAt),
    index("team_game_stats_team_idx").on(t.leagueSlug, t.providerTeamId, t.gameStartsAt),
  ],
);

export type NewTeamGameStatsRow = typeof teamGameStats.$inferInsert;

/**
 * The source's corrections (migration 0078): a corrected copy of a
 * `team_game_stats` row, insert-only, with the time this copy is known to
 * have existed. The first copy stays untouched in `team_game_stats`, so a
 * question about what was known at a time still sees what was known then.
 * The latest copy of a row is its revision with the latest `available_at`
 * (then `ingested_at`), else the `team_game_stats` row.
 */
export const teamGameStatRevisions = pgTable(
  "team_game_stat_revisions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sourceId: varchar("source_id", { length: 48 }).notNull(),
    leagueSlug: varchar("league_slug", { length: 16 }).notNull(),
    season: smallint("season").notNull(),
    seasonType: varchar("season_type", { length: 12 }).notNull(),
    providerGameId: varchar("provider_game_id", { length: 32 }).notNull(),
    providerTeamId: varchar("provider_team_id", { length: 32 }).notNull(),
    providerOpponentId: varchar("provider_opponent_id", { length: 32 }).notNull(),
    teamAbbreviation: varchar("team_abbreviation", { length: 16 }),
    isHome: boolean("is_home").notNull(),
    teamScore: smallint("team_score").notNull(),
    opponentScore: smallint("opponent_score").notNull(),
    stats: jsonb("stats").notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    gameStartsAt: timestamp("game_starts_at", { withTimezone: true }).notNull(),
    startTimeKnown: boolean("start_time_known").notNull().default(true),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull().defaultNow(),
    ingestionLogId: uuid("ingestion_log_id").references(() => dataIngestionLogs.id),
  },
  (t) => [
    uniqueIndex("team_game_stat_revisions_key").on(
      t.sourceId,
      t.providerGameId,
      t.providerTeamId,
      t.contentHash,
      t.availableAt,
    ),
    index("team_game_stat_revisions_season_idx").on(t.sourceId, t.season),
  ],
);
export type NewDataIngestionLogRow = typeof dataIngestionLogs.$inferInsert;
