import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Seeder capital engine (D-189, migration 0083). Every commitment of the
 * seeder's USDC to a market, from reservation to reclaim. A row is created
 * BEFORE any transaction is sent; its status only moves forward:
 *
 *   reserved → committed → reclaimed
 *            ↘ failed      (nothing confirmed on chain; capital released)
 *            ↘ unverified  (a transaction's outcome is unknown; the capital
 *                           stays counted until reconciliation proves it)
 *
 * Amounts are USDC base units (6 decimals) stored as numeric(38,0).
 */
export const seederCapitalCommitments = pgTable(
  "seeder_capital_commitments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chainId: integer("chain_id").notNull(),
    marketId: varchar("market_id", { length: 66 }).notNull(),
    /** seed (open + seed a pool) or reband (price correction). */
    kind: varchar("kind", { length: 16 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    /** The pass that reserved it (job lease holder). */
    runId: varchar("run_id", { length: 64 }).notNull(),
    leagueId: varchar("league_id", { length: 32 }),
    /** Review F-10 — which allocation the capital counts against:
     *  `standard` (game markets) or `combo`. */
    scope: varchar("scope", { length: 16 }).notNull().default("standard"),
    /** The market's YES/USDC pool, for reconciliation's liquidity read. */
    poolId: varchar("pool_id", { length: 66 }),
    /** The most this commitment can spend (approval ceilings). */
    reservedRaw: numeric("reserved_raw", { precision: 38, scale: 0 }).notNull(),
    /** Measured: seeder USDC before minus after, once confirmed. */
    spentRaw: numeric("spent_raw", { precision: 38, scale: 0 }),
    /** Measured on reclaim: USDC back to the seeder for this market. */
    returnedRaw: numeric("returned_raw", { precision: 38, scale: 0 }),
    /** Gas the transactions burned (paid by Circle's Gas Station or the
     *  raw key), in the chain's 18-decimal native units. */
    gasCostWei: numeric("gas_cost_wei", { precision: 38, scale: 0 }),
    txHashes: jsonb("tx_hashes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    error: text("error"),
    reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
    committedAt: timestamp("committed_at", { withTimezone: true }),
    reclaimedAt: timestamp("reclaimed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // At most one live seed commitment per market: two passes can never
    // fund the same market twice (duplicate creation guard).
    uniqueIndex("seeder_capital_live_seed_uq")
      .on(t.chainId, t.marketId)
      .where(sql`kind = 'seed' AND status IN ('reserved','committed','unverified')`),
    index("seeder_capital_status_idx").on(t.chainId, t.status),
    index("seeder_capital_reserved_at_idx").on(t.chainId, t.reservedAt),
  ],
);

/** One row per engine pass: the balance it saw and what it decided. */
export const seederCapitalSnapshots = pgTable(
  "seeder_capital_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chainId: integer("chain_id").notNull(),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
    /** Null when the balance could not be verified (the pass refused all). */
    balanceRaw: numeric("balance_raw", { precision: 38, scale: 0 }),
    reservedRaw: numeric("reserved_raw", { precision: 38, scale: 0 }).notNull(),
    exposureRaw: numeric("exposure_raw", { precision: 38, scale: 0 }).notNull(),
    activeMarkets: integer("active_markets").notNull(),
    deployedTodayRaw: numeric("deployed_today_raw", { precision: 38, scale: 0 }).notNull(),
    /** Balance change since the previous snapshot that no recorded
     *  commitment or reclaim explains (deposits, withdrawals, errors). */
    unexplainedRaw: numeric("unexplained_raw", { precision: 38, scale: 0 }),
    blocked: varchar("blocked", { length: 32 }),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
  },
  (t) => [index("seeder_capital_snapshots_chain_idx").on(t.chainId, t.takenAt)],
);

/**
 * The emergency pause, flippable without a deploy. A row per chain; no row
 * means not paused. The engine also refuses while `SEEDER_CAPITAL_PAUSED=1`
 * and while SEEDER_LIVE is unset (the owner's activation switch).
 */
export const seederCapitalControls = pgTable("seeder_capital_controls", {
  chainId: integer("chain_id").primaryKey(),
  paused: boolean("paused").notNull().default(false),
  reason: text("reason"),
  setBy: varchar("set_by", { length: 64 }),
  setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  /** Set by the engine when Circle's Gas Station refuses: no commitment
   *  before this time. */
  gasStationCooldownUntil: timestamp("gas_station_cooldown_until", { withTimezone: true }),
});
