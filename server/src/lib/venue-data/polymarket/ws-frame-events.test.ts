import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseMarketFrame } from "./ws-frame.ts";

const A = "1111";
const B = "2222";
const M = "0xmarket";
const R = 1_795_000_000_500;

void describe("parseMarketFrame — trades, ticks, top checks, settlement", () => {
  void it("last_trade_price is a trade with its own time; tick_size_change a tick", () => {
    const f = parseMarketFrame(
      JSON.stringify([
        {
          event_type: "last_trade_price",
          asset_id: A,
          market: M,
          price: "0.456",
          size: "219.2",
          side: "BUY",
          timestamp: "1795000000200",
        },
        {
          event_type: "tick_size_change",
          asset_id: A,
          market: M,
          old_tick_size: "0.01",
          new_tick_size: "0.001",
          timestamp: "1795000000300",
        },
      ]),
      R,
    );
    assert.deepEqual(f.events, [
      {
        type: "trade",
        contractId: A,
        price: 0.456,
        native: "0.456",
        sizeContracts: 219.2,
        venueTs: 1_795_000_000_200,
        receivedAt: R,
      },
      { type: "tick", contractId: A, tickSize: 0.001, venueTs: 1_795_000_000_300, receivedAt: R },
    ]);
  });
  void it("best_bid_ask is a top check; market_resolved settles winner yes, the rest no", () => {
    const f = parseMarketFrame(
      JSON.stringify([
        {
          event_type: "best_bid_ask",
          market: M,
          asset_id: A,
          best_bid: "0.73",
          best_ask: "0.77",
          spread: "0.04",
          timestamp: "1795000000400",
        },
        {
          event_type: "market_resolved",
          market: M,
          assets_ids: [A, B],
          winning_asset_id: B,
          winning_outcome: "Bills",
          timestamp: "1795000000500",
        },
      ]),
      R,
    );
    assert.deepEqual(f.events, [
      {
        type: "top",
        contractId: A,
        bestBid: 0.73,
        bestAsk: 0.77,
        venueTs: 1_795_000_000_400,
        receivedAt: R,
      },
      { type: "settled", contractId: A, result: "no", venueTs: 1_795_000_000_500, receivedAt: R },
      { type: "settled", contractId: B, result: "yes", venueTs: 1_795_000_000_500, receivedAt: R },
    ]);
  });
});
