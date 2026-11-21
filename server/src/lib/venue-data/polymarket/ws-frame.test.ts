import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseMarketFrame } from "./ws-frame.ts";

const A = "1111";
const B = "2222";
const M = "0xmarket";
const R = 1_795_000_000_500;

void describe("parseMarketFrame (Task 012, Polymarket market channel shapes)", () => {
  void it("PONG is a heartbeat, not data", () => {
    assert.deepEqual(parseMarketFrame("PONG", R), {
      events: [],
      malformed: [],
      ignored: 0,
      pong: true,
    });
  });
  void it("a book message becomes a book snapshot", () => {
    const f = parseMarketFrame(
      JSON.stringify({
        event_type: "book",
        asset_id: A,
        market: M,
        bids: [{ price: "0.40", size: "5" }],
        asks: [{ price: "0.42", size: "3" }],
        timestamp: "1795000000000",
        hash: "h1",
      }),
      R,
    );
    const snaps = f.events.flatMap((e) => (e.type === "book" ? [e.snapshot] : []));
    assert.equal(f.events.length, 1);
    assert.equal(snaps[0].venueTs, 1_795_000_000_000);
    assert.equal(snaps[0].receivedAt, R);
    assert.equal(snaps[0].hash, "h1");
  });
  void it("price_change: one level event per change, BUY = bid, with the best bid/ask echo", () => {
    const f = parseMarketFrame(
      JSON.stringify({
        event_type: "price_change",
        market: M,
        price_changes: [
          {
            asset_id: A,
            price: "0.41",
            size: "10",
            side: "BUY",
            hash: "o1",
            best_bid: "0.41",
            best_ask: "0.42",
          },
          { asset_id: B, price: "0.60", size: "0", side: "SELL", hash: "o2" },
        ],
        timestamp: "1795000000100",
      }),
      R,
    );
    assert.deepEqual(f.events, [
      {
        type: "level",
        contractId: A,
        side: "bid",
        price: 0.41,
        native: "0.41",
        sizeContracts: 10,
        venueTs: 1_795_000_000_100,
        receivedAt: R,
        expectBestBid: 0.41,
        expectBestAsk: 0.42,
      },
      {
        type: "level",
        contractId: B,
        side: "ask",
        price: 0.6,
        native: "0.60",
        sizeContracts: 0,
        venueTs: 1_795_000_000_100,
        receivedAt: R,
        expectBestBid: null,
        expectBestAsk: null,
      },
    ]);
  });
});
