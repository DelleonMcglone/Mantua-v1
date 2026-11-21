/**
 * Task 012 — test-only harness for the feed: the recorded Gamma fixture's
 * contracts, a fake adapter whose books the test sets by hand, an
 * in-memory sink and a clock the test advances. Never imported by
 * production code.
 */

import { readFileSync } from "node:fs";
import type { VenueAdapter } from "./adapter.ts";
import { VenueFeed } from "./feed.ts";
import type { BookSnapshot } from "./model.ts";
import { parseClobBook } from "./polymarket/book.ts";
import { parseGammaEvent } from "./polymarket/gamma.ts";
import { POLYMARKET_CAPABILITIES } from "./polymarket/rest.ts";
import { MemorySink } from "./sink-memory.ts";
import type { FeedSink } from "./sink.ts";

export const KICK = Date.parse("2026-11-22T18:00:00Z");
const game = parseGammaEvent(
  JSON.parse(
    readFileSync(new URL("./fixtures/polymarket/gamma-event.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>,
);
export const CONTRACTS = game?.contracts ?? [];
export const GAMES = [
  { gameId: "2026_12_MIA_BUF", homeTeamKey: "nfl:BUF", awayTeamKey: "nfl:MIA", kickoffMs: KICK },
];

type Books = Record<string, { bid: string; ask: string; hash: string }>;

/**
 * A feed over the fixture.
 * @param t0 the clock's start, unix ms
 * @param sinkOverride a sink to write to instead of the in-memory one
 */
export function setup(t0: number, sinkOverride?: FeedSink) {
  let now = t0;
  let books: Books = {};
  const snap = (id: string): BookSnapshot | null => {
    const b = books[id] as Books[string] | undefined;
    if (!b) return null;
    return parseClobBook(
      {
        market: "m",
        asset_id: id,
        timestamp: String(now),
        hash: b.hash,
        bids: [{ price: b.bid, size: "10" }],
        asks: [{ price: b.ask, size: "10" }],
      },
      now,
    );
  };
  const adapter: VenueAdapter = {
    venue: "polymarket",
    capabilities: POLYMARKET_CAPABILITIES,
    discover: () => Promise.resolve(CONTRACTS),
    snapshot: (ids) => Promise.resolve(ids.map(snap).filter((s): s is BookSnapshot => s !== null)),
  };
  const sink = new MemorySink(GAMES);
  const feed = new VenueFeed({ adapter, sink: sinkOverride ?? sink, now: () => now, approved: [] });
  return {
    feed,
    sink,
    setBooks: (b: Books) => {
      books = b;
    },
    tick: (ms: number) => {
      now += ms;
    },
    now: () => now,
    ids: CONTRACTS.map((c) => c.contractId),
  };
}
