import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contractView, type ContractInputs } from "./market-view.ts";

const AS_OF = 1_795_000_600_000;
const STALE = 120_000;
const TOP = {
  venueTs: AS_OF - 30_000,
  receivedAt: AS_OF - 29_000,
  bestBid: 0.89,
  bestAsk: 0.91,
  bidSize: 200,
  askSize: 100,
};
const base: ContractInputs = {
  contract: {
    venue: "polymarket",
    contractId: "c1",
    marketId: "m",
    eventId: "e",
    marketKind: "moneyline",
    outcomeLabel: "Bills",
    line: null,
    title: "Dolphins vs. Bills",
  },
  mapping: {
    status: "review",
    canonicalGameId: "2026_12_MIA_BUF",
    outcome: { kind: "winner", teamKey: "nfl:BUF" },
    flags: ["tie_resolves_half"],
    reasons: ["non_plain_template_not_approved"],
  },
  top: TOP,
  trade: {
    venueTs: AS_OF - 50_000,
    receivedAt: AS_OF - 49_000,
    price: 0.9,
    native: "0.900",
    size: 5,
  },
  status: { status: "open", result: null, observedAt: AS_OF - 3_600_000 },
  stats: {
    observedAt: AS_OF - 600_000,
    volume24hUsd: 100,
    volumeTotalUsd: 5000,
    openInterest: null,
    tradeCount: null,
    liquidityUsd: 1000,
  },
  heartbeat: { at: AS_OF - 10_000, staleContractIds: [] },
};

void describe("contractView (Task 012 get_market, per contract)", () => {
  void it("fresh: the top is current, with mid, spread and both timestamps", () => {
    const v = contractView(base, AS_OF, STALE);
    assert.equal(v.stale, false);
    assert.deepEqual(v.top, {
      bestBid: 0.89,
      bestAsk: 0.91,
      mid: 0.9,
      spread: 0.02,
      bidSize: 200,
      askSize: 100,
      venueTs: AS_OF - 30_000,
      receivedAt: AS_OF - 29_000,
    });
    assert.deepEqual(v.lastTrade, {
      price: 0.9,
      native: "0.900",
      size: 5,
      venueTs: AS_OF - 50_000,
    });
    assert.equal(v.mapping.status, "review");
  });
  void it("no heartbeat near as_of (feed not running): stale, no current top, last known kept", () => {
    const v = contractView(
      { ...base, heartbeat: { at: AS_OF - STALE - 1, staleContractIds: [] } },
      AS_OF,
      STALE,
    );
    assert.equal(v.stale, true);
    assert.deepEqual(v.staleReasons, ["feed_not_confirmed"]);
    assert.equal(v.top, null);
    assert.equal(v.lastKnownTop?.bestBid, 0.89);
  });
  void it("listed stale by the heartbeat, or never priced: stale with the reason", () => {
    assert.deepEqual(
      contractView(
        { ...base, heartbeat: { at: AS_OF - 1, staleContractIds: ["c1"] } },
        AS_OF,
        STALE,
      ).staleReasons,
      ["book_stale"],
    );
    assert.deepEqual(contractView({ ...base, top: null }, AS_OF, STALE).staleReasons, ["no_price"]);
  });
  void it("a one-sided top has no mid and no spread", () => {
    const v = contractView(
      { ...base, top: { ...TOP, bestAsk: null, askSize: null } },
      AS_OF,
      STALE,
    );
    assert.ok(v.top);
    assert.equal(v.top.mid, null);
    assert.equal(v.top.spread, null);
  });
  void it("settled contracts report the result; status comes from the row at or before as_of", () => {
    const v = contractView(
      { ...base, status: { status: "settled", result: "yes", observedAt: AS_OF - 5 } },
      AS_OF,
      STALE,
    );
    assert.deepEqual([v.status, v.settlement], ["settled", "yes"]);
  });
});
