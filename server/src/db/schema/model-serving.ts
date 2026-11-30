import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * The current forecast of a production model whose number is computed by
 * the batch job, not inside a request (owner, 2026-11-30: build the
 * quarterback-aware model so it can be served).
 *
 * One row per (model, version, game), replaced on every refresh: this is
 * a cache of what the model says now. It is NOT the scoring record. The
 * scored forecasts stay in `live_model_forecasts`, written once at each
 * decision time and never changed (migration 0040). The serving path
 * reads a row only while the lifecycle log names that model and version
 * as the slot's production model.
 */
export const modelServingForecasts = pgTable(
  "model_serving_forecasts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    model: varchar("model", { length: 64 }).notNull(),
    modelVersion: varchar("model_version", { length: 64 }).notNull(),
    /** nflverse game_id, e.g. 2026_13_CAR_TB. */
    gameId: varchar("game_id", { length: 32 }).notNull(),
    /** The feed's event id for the same game (nflverse's `espn` column). */
    providerEventId: varchar("provider_event_id", { length: 128 }).notNull(),
    season: integer("season").notNull(),
    /** report | inactives: the information rule the forecast was built under. */
    decision: varchar("decision", { length: 16 }).notNull(),
    pHomeWin: doublePrecision("p_home_win").notNull(),
    /** Scheduled kickoff when the forecast was computed. */
    kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
    /** Set by the database on every write. */
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
    inputs: jsonb("inputs").notNull().default({}),
  },
  (t) => [
    uniqueIndex("model_serving_forecasts_key").on(t.model, t.modelVersion, t.gameId),
    index("model_serving_forecasts_event_idx").on(t.providerEventId),
  ],
);

export type ModelServingForecast = typeof modelServingForecasts.$inferSelect;
