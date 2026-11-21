import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseMarketFrame } from "./ws-frame.ts";

const A = "1111";
const M = "0xmarket";
const R = 1_795_000_000_500;

void describe("parseMarketFrame — bad input is reported, never turned into a price", () => {
  void it("non-JSON is malformed", () => {
    assert.equal(parseMarketFrame("{oops", R).malformed.length, 1);
  });
  void it("a change without a timestamp, or with a price above 1, is malformed", () => {
    const noTs = parseMarketFrame(
      JSON.stringify({
        event_type: "price_change",
        market: M,
        price_changes: [{ asset_id: A, price: "0.4", size: "1", side: "BUY" }],
      }),
      R,
    );
    const bad = parseMarketFrame(
      JSON.stringify({
        event_type: "last_trade_price",
        asset_id: A,
        price: "1.4",
        size: "1",
        timestamp: "1",
      }),
      R,
    );
    assert.deepEqual([noTs.events.length, noTs.malformed.length], [0, 1]);
    assert.deepEqual([bad.events.length, bad.malformed.length], [0, 1]);
  });
  void it("unknown event types are counted and ignored", () => {
    assert.equal(
      parseMarketFrame(JSON.stringify({ event_type: "new_market", id: "1" }), R).ignored,
      1,
    );
  });
});
