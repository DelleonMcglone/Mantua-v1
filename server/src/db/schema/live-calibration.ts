import {
  doublePrecision,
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
 * Task 006 — live forecast recording for calibration, kept apart from
 * every backtest table.
 *
 * `live_model_forecasts`: one row per (model, version, game, decision
 * time), written before kickoff and never changed. The database enforces
 * it (migration 0040): `recorded_at` is stamped with the database clock
 * whatever the client sends, an insert at or after kickoff is refused, and
 * UPDATE and DELETE are refused. `live_model_outcomes`: one insert-only row
 * per game once final, with the closing line read after the game (the
 * market reference for skill). Scoring joins the two at read time.
 */
export const liveModelForecasts = pgTable(
  "live_model_forecasts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Registry name (Task 005) or v_adjustments. */
    model: varchar("model", { length: 64 }).notNull(),
    /** Registry version; the commit and data stamp go in `inputs`. */
    modelVersion: varchar("model_version", { length: 64 }).notNull(),
    /** nflverse game_id, e.g. 2026_11_DET_PHI. */
    gameId: varchar("game_id", { length: 32 }).notNull(),
    season: integer("season").notNull(),
    /** report (kickoff − 24 h) | inactives (kickoff − 1 h). */
    decision: varchar("decision", { length: 16 }).notNull(),
    pHomeWin: doublePrecision("p_home_win").notNull(),
    /** Scheduled kickoff when the forecast was made. */
    kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
    /** Set by the database (trigger), never by the client. */
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    inputs: jsonb("inputs").notNull().default({}),
  },
  (t) => [
    uniqueIndex("live_model_forecasts_key").on(t.model, t.modelVersion, t.gameId, t.decision),
    index("live_model_forecasts_game_idx").on(t.gameId),
  ],
);

export const liveModelOutcomes = pgTable("live_model_outcomes", {
  gameId: varchar("game_id", { length: 32 }).primaryKey(),
  season: integer("season").notNull(),
  /** Kickoff as played (a moved game is excluded from scoring and counted). */
  kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
  homeScore: integer("home_score").notNull(),
  awayScore: integer("away_score").notNull(),
  /** 1 home won, 0 away won, null for a tie (excluded from scoring). */
  homeWon: smallint("home_won"),
  /** nflverse closing moneyline, no vig, read after the game; null when absent. */
  closingHomeProb: doublePrecision("closing_home_prob"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});
