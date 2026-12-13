import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./users.ts";

/**
 * Task 109 (D-145) — paper trading: a persistent simulated portfolio per
 * user, in its OWN tables. Nothing here is money: no wallet, no chain, no
 * row in `market_fills`, `portfolio_transactions`, the activity trade
 * kinds, the agent ledger or the forecast ledger. The separation is the
 * product rule (simulated and realised results are never mixed), so the
 * tables carry it rather than a flag on a shared row.
 *
 * Money and contract amounts are `numeric`, as everywhere else in the
 * schema; the service rounds to the 6-decimal USDC grid.
 */

export const PAPER_PORTFOLIO_STATUSES = ["active", "reset"] as const;
export type PaperPortfolioStatus = (typeof PAPER_PORTFOLIO_STATUSES)[number];

/** Where the starting capital came from. */
export const PAPER_SNAPSHOT_SOURCES = ["wallet", "floor"] as const;
export type PaperSnapshotSource = (typeof PAPER_SNAPSHOT_SOURCES)[number];

export const PAPER_POSITION_STATUSES = ["open", "closed", "settled", "voided"] as const;
export type PaperPositionStatus = (typeof PAPER_POSITION_STATUSES)[number];

/** pool: Mantua's own quoter. venue: the best ask or bid of a matched
 *  Polymarket or Kalshi market. reference: the sportsbook line, indicative. */
export const PAPER_FILL_SOURCES = ["pool", "venue", "reference"] as const;
export type PaperFillSource = (typeof PAPER_FILL_SOURCES)[number];

/** Whose price a paper fill was worked from (owner's spec 2026-12-13, D-182). */
export const PAPER_MARKET_SOURCES = ["mantua", "polymarket", "kalshi", "sportsbook"] as const;
export type PaperMarketSource = (typeof PAPER_MARKET_SOURCES)[number];

/** pool_quote: Mantua's quoter. order_book: a venue's top of book.
 *  indicative: a sportsbook line nobody can trade at. */
export const PAPER_PRICING_METHODS = ["pool_quote", "order_book", "indicative"] as const;
export type PaperPricingMethod = (typeof PAPER_PRICING_METHODS)[number];

/**
 * One portfolio per user at a time. A reset closes the active row (status
 * `reset`, `reset_at` stamped) and opens a new one, so history survives
 * and performance is always measured against one stable starting amount.
 */
export const paperPortfolios = pgTable(
  "paper_portfolios",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 8 }).notNull().default("active"),
    /** Virtual USDC the portfolio started with — the snapshot, never re-synced. */
    startingUsdc: numeric("starting_usdc", { precision: 20, scale: 6 }).notNull(),
    /** Virtual USDC not currently in a position. */
    cashUsdc: numeric("cash_usdc", { precision: 20, scale: 6 }).notNull(),
    /** wallet = the user's USDC balance at creation; floor = the minimum,
     *  because the wallet held less. */
    snapshotSource: varchar("snapshot_source", { length: 8 }).notNull(),
    /** The wallet USDC read at creation (human units), for the record. */
    snapshotWalletUsdc: numeric("snapshot_wallet_usdc", { precision: 20, scale: 6 }),
    snapshotWalletAddress: varchar("snapshot_wallet_address", { length: 42 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    resetAt: timestamp("reset_at", { withTimezone: true }),
  },
  (t) => [
    index("paper_portfolios_user_idx").on(t.userId, t.createdAt),
    uniqueIndex("paper_portfolios_user_active_uq")
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
  ],
);

export type PaperPortfolio = typeof paperPortfolios.$inferSelect;
export type NewPaperPortfolio = typeof paperPortfolios.$inferInsert;

/**
 * One row per (portfolio, game, side): the simulated YES position, with
 * average-cost basis. `contracts` falls to zero on a full exit (status
 * `closed`); settlement writes the payout and the realised result.
 */
export const paperPositions = pgTable(
  "paper_positions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    portfolioId: uuid("portfolio_id")
      .notNull()
      .references(() => paperPortfolios.id, { onDelete: "cascade" }),
    providerEventId: varchar("provider_event_id", { length: 64 }).notNull(),
    league: varchar("league", { length: 16 }),
    /** 0 home, 1 away — whose YES the position holds. */
    outcomeIndex: smallint("outcome_index").notNull(),
    outcomeLabel: varchar("outcome_label", { length: 120 }).notNull(),
    eventStartsAt: timestamp("event_starts_at", { withTimezone: true }).notNull(),
    /** The Mantua market, when one existed at the time of the first fill. */
    marketId: varchar("market_id", { length: 66 }),
    /** Whose price opened the position. A Polymarket or Kalshi position is
     *  priced, marked and exited on that same market until it closes. Null
     *  on rows from before migration 0062. */
    referenceSource: varchar("reference_source", { length: 12 }),
    /** The Polymarket slug or Kalshi event ticker, for a venue position. */
    externalMarketId: varchar("external_market_id", { length: 80 }),
    contracts: numeric("contracts", { precision: 20, scale: 6 }).notNull().default("0"),
    /** USDC spent on the contracts still held (average-cost basis). */
    costUsdc: numeric("cost_usdc", { precision: 20, scale: 6 }).notNull().default("0"),
    /** open | closed | settled | voided */
    status: varchar("status", { length: 8 }).notNull().default("open"),
    /** Realised simulated P&L: exits and settlement, USDC. */
    realizedPnlUsdc: numeric("realized_pnl_usdc", { precision: 20, scale: 6 })
      .notNull()
      .default("0"),
    /** Settlement: did the side win? Null while open/closed or voided. */
    won: boolean("won"),
    /** The virtual USDC settlement paid back (1, 0 or 0.50 per contract). */
    settlementUsdc: numeric("settlement_usdc", { precision: 20, scale: 6 }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("paper_positions_portfolio_side_uq").on(
      t.portfolioId,
      t.providerEventId,
      t.outcomeIndex,
    ),
    index("paper_positions_status_idx").on(t.status, t.eventStartsAt),
  ],
);

export type PaperPosition = typeof paperPositions.$inferSelect;
export type NewPaperPosition = typeof paperPositions.$inferInsert;

/**
 * Every simulated fill, append-only in practice (the service never
 * updates one). Carries how it was priced so a result can be read back
 * honestly: `fill_source` pool means the same quoter and hook fee the real
 * ticket uses; reference means no pool existed and the sportsbook-derived
 * line priced it with the hook's ceiling fee and no price impact.
 */
export const paperFills = pgTable(
  "paper_fills",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    portfolioId: uuid("portfolio_id")
      .notNull()
      .references(() => paperPortfolios.id, { onDelete: "cascade" }),
    positionId: uuid("position_id")
      .notNull()
      .references(() => paperPositions.id, { onDelete: "cascade" }),
    /** buy | sell */
    direction: varchar("direction", { length: 4 }).notNull(),
    /** Virtual USDC spent (buy) or received net of fee (sell). */
    usdc: numeric("usdc", { precision: 20, scale: 6 }).notNull(),
    contracts: numeric("contracts", { precision: 20, scale: 6 }).notNull(),
    /** All-in average price paid or received per contract, bps. */
    fillPriceBps: integer("fill_price_bps").notNull(),
    /** The side's price before the trade (pool mark or reference line), bps. */
    referencePriceBps: integer("reference_price_bps").notNull(),
    feeUsdc: numeric("fee_usdc", { precision: 20, scale: 6 }).notNull(),
    /** pool | venue | reference */
    fillSource: varchar("fill_source", { length: 10 }).notNull(),
    /** mantua | polymarket | kalshi | sportsbook */
    marketSource: varchar("market_source", { length: 12 }),
    /** The Polymarket slug or Kalshi event ticker the price came from. */
    externalMarketId: varchar("external_market_id", { length: 80 }),
    /** When the reference price was read from its source. */
    priceTimestamp: timestamp("price_timestamp", { withTimezone: true }),
    /** How the outside market was matched to the game: teams_and_kickoff
     *  or teams_and_date. Null when the price is Mantua's or a sportsbook's. */
    marketMatchConfidence: varchar("market_match_confidence", { length: 24 }),
    /** What crossing from the mid to the fill price cost, bps. Null when
     *  the source gave no bid and ask to measure it from. */
    estimatedSlippageBps: integer("estimated_slippage_bps"),
    /** Always paper: nothing in this table is a real order. */
    executionMode: varchar("execution_mode", { length: 8 }).notNull().default("paper"),
    /** pool_quote | order_book | indicative */
    pricingMethod: varchar("pricing_method", { length: 12 }),
    /** Value depth of the pool (2·L·√p) when known, USDC. */
    depthUsdc: numeric("depth_usdc", { precision: 20, scale: 6 }),
    priceImpactBps: integer("price_impact_bps"),
    /** user | agent */
    actor: varchar("actor", { length: 8 }).notNull().default("user"),
    sessionId: varchar("session_id", { length: 64 }),
    /** The agent's own probability for the side when it traded, bps. */
    agentProbabilityBps: integer("agent_probability_bps"),
    /** The reasoning recorded with the trade (required from the agent). */
    thesis: text("thesis"),
    quotedAt: timestamp("quoted_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("paper_fills_portfolio_time_idx").on(t.portfolioId, t.createdAt),
    index("paper_fills_position_idx").on(t.positionId),
  ],
);

export type PaperFill = typeof paperFills.$inferSelect;
export type NewPaperFill = typeof paperFills.$inferInsert;
