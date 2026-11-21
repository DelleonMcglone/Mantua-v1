import {
  bigint,
  bigserial,
  index,
  jsonb,
  numeric,
  pgTable,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 012 (D-164) — venue order books, top-of-book changes and trades,
 * all append-only. `venue_ts` is the venue's time, `received_at` ours; an
 * `as_of` read selects by `received_at` (what Mantua knew then), so nothing
 * is read before it arrived. Full books are stored when the venue's hash
 * changes, at most every five minutes per contract, and after every
 * resync; every top-of-book change is stored. Operator-only (D-139
 * condition 2); Terms date and quarantine on every row.
 */
export const venueBookSnapshots = pgTable(
  "venue_book_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    marketId: varchar("market_id", { length: 128 }).notNull(),
    venueTs: timestamp("venue_ts", { withTimezone: true, precision: 3 }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true, precision: 3 }).notNull(),
    /** rest | stream */
    source: varchar("source", { length: 8 }).notNull(),
    hash: varchar("hash", { length: 128 }),
    seq: bigint("seq", { mode: "number" }),
    tickSize: numeric("tick_size", { precision: 10, scale: 6 }),
    /** [[nativePrice, nativeSize], …], best first. */
    bids: jsonb("bids").notNull(),
    asks: jsonb("asks").notNull(),
    termsEffectiveDate: varchar("terms_effective_date", { length: 10 }).notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true }),
  },
  (t) => [
    unique("venue_book_snapshots_key").on(t.venue, t.contractId, t.receivedAt, t.source),
    index("venue_book_snapshots_at").on(t.venue, t.contractId, t.receivedAt),
  ],
);

export const venueTopOfBook = pgTable(
  "venue_top_of_book",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    venueTs: timestamp("venue_ts", { withTimezone: true, precision: 3 }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true, precision: 3 }).notNull(),
    bestBid: numeric("best_bid", { precision: 10, scale: 6 }),
    bestAsk: numeric("best_ask", { precision: 10, scale: 6 }),
    bidSize: numeric("bid_size", { precision: 20, scale: 4 }),
    askSize: numeric("ask_size", { precision: 20, scale: 4 }),
    termsEffectiveDate: varchar("terms_effective_date", { length: 10 }).notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true }),
  },
  (t) => [index("venue_top_of_book_at").on(t.venue, t.contractId, t.receivedAt)],
);

export const venueTrades = pgTable(
  "venue_trades",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    venueTs: timestamp("venue_ts", { withTimezone: true, precision: 3 }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true, precision: 3 }).notNull(),
    price: numeric("price", { precision: 10, scale: 6 }).notNull(),
    priceNative: varchar("price_native", { length: 16 }).notNull(),
    size: numeric("size", { precision: 20, scale: 4 }),
    termsEffectiveDate: varchar("terms_effective_date", { length: 10 }).notNull(),
    quarantinedAt: timestamp("quarantined_at", { withTimezone: true }),
  },
  (t) => [index("venue_trades_at").on(t.venue, t.contractId, t.receivedAt)],
);
