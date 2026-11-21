import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { VenueEvent } from "./adapter.ts";
import { makeBook } from "./book.ts";
import { emptyLive, step, type LiveBook } from "./live-book.ts";
import { level } from "./units.ts";

const C = "tok";
const T0 = 1_795_000_000_000;
const L = (p: string, s: string) => {
  const x = level(p, s);
  if (!x) throw new Error("bad");
  return x;
};
const book = (ts: number, bid = "0.40", ask = "0.42"): VenueEvent => ({
  type: "book",
  snapshot: {
    venue: "polymarket",
    marketId: "m",
    contractId: C,
    book: makeBook([L(bid, "5")], [L(ask, "3")]),
    venueTs: ts,
    receivedAt: ts + 50,
    seq: null,
    hash: "h",
    tickSize: 0.01,
    lastTrade: null,
  },
});
const lvl = (
  ts: number,
  side: "bid" | "ask",
  p: string,
  s: string,
  eb: number | null = null,
  ea: number | null = null,
): VenueEvent => ({
  type: "level",
  contractId: C,
  side,
  price: Number(p),
  native: p,
  sizeContracts: Number(s),
  venueTs: ts,
  receivedAt: ts + 50,
  expectBestBid: eb,
  expectBestAsk: ea,
});
const run = (events: VenueEvent[], from: LiveBook = emptyLive(C)) => {
  let s = from;
  const outs = [];
  for (const e of events) {
    const r = step(s, e);
    s = r.state;
    outs.push(...r.outputs);
  }
  return { s, outs };
};

void describe("live book — gaps, order, crossing", () => {
  void it("an echo that disagrees with the local book is a gap: resync, stop applying", () => {
    const { s, outs } = run([
      book(T0),
      lvl(T0 + 10, "bid", "0.41", "2", 0.39, 0.42),
      lvl(T0 + 20, "bid", "0.405", "1"),
    ]);
    assert.equal(s.resync, "best_mismatch");
    assert.equal(s.top?.bestBid, 0.4);
    assert.deepEqual(
      outs.filter((o) => o.type !== "top"),
      [
        { type: "resync", contractId: C, reason: "best_mismatch" },
        { type: "ignored", contractId: C, reason: "awaiting_resync" },
      ],
    );
  });
  void it("a fresh book clears the resync", () => {
    const first = run([book(T0), lvl(T0 + 10, "bid", "0.41", "2", 0.39, 0.42)]);
    const { s } = run([book(T0 + 30, "0.41", "0.42")], first.s);
    assert.equal(s.resync, null);
    assert.equal(s.top?.bestBid, 0.41);
  });
  void it("an older message after a newer one is out of order and ignored", () => {
    const { s, outs } = run([
      book(T0 + 100),
      lvl(T0 + 50, "bid", "0.41", "2"),
      book(T0 + 20, "0.10", "0.90"),
    ]);
    assert.equal(s.top?.bestBid, 0.4);
    assert.equal(s.outOfOrder, 2);
    assert.equal(outs.filter((o) => o.type === "ignored").length, 2);
  });
  void it("a delta that crosses the book triggers a resync", () => {
    const { s } = run([book(T0), lvl(T0 + 10, "bid", "0.43", "1")]);
    assert.equal(s.resync, "crossed_after_delta");
  });
  void it("a venue top check never triggers a resync: it arrives before the change it reflects", () => {
    const { s } = run([
      book(T0),
      {
        type: "top",
        contractId: C,
        bestBid: 0.4,
        bestAsk: 0.45,
        venueTs: T0 + 5,
        receivedAt: T0 + 6,
      },
    ]);
    assert.equal(s.resync, null);
    assert.equal(s.heardAt, T0 + 6);
  });
  void it("a book in resync accepts a REST snapshot stamped earlier than the last delta", () => {
    const first = run([book(T0 + 100), lvl(T0 + 200, "bid", "0.41", "2", 0.39, 0.42)]);
    const { s } = run([book(T0 + 50, "0.41", "0.42")], first.s);
    assert.equal(s.resync, null);
    assert.equal(s.top?.bestBid, 0.41);
  });
});

void describe("live book — the venue's empty-side echo", () => {
  void it("bid 0 / ask 1 in an echo means that side is empty, not a mismatch", () => {
    const { s } = run([book(T0), lvl(T0 + 10, "ask", "0.42", "0", 0.4, 1)]);
    assert.equal(s.resync, null);
    assert.equal(s.top?.bestAsk, null);
  });
});
