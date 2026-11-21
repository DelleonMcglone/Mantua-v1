import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseResolvedMarket } from "./resolved.ts";

const base = {
  conditionId: "0xc",
  clobTokenIds: '["A", "B"]',
  closed: true,
  closedTime: "2026-11-22 22:31:04+00",
  umaResolutionStatus: "resolved",
  umaResolutionStatuses: '["proposed", "resolved"]',
};

void describe("parseResolvedMarket (Task 013, Gamma closed-market shape)", () => {
  void it("a resolved market pays each token its final outcome price, with the settlement time", () => {
    assert.deepEqual(parseResolvedMarket({ ...base, outcomePrices: '["1", "0"]' }), [
      {
        contractId: "A",
        payout: 1,
        settledAt: Date.parse("2026-11-22T22:31:04Z"),
        statuses: ["proposed", "resolved"],
      },
      {
        contractId: "B",
        payout: 0,
        settledAt: Date.parse("2026-11-22T22:31:04Z"),
        statuses: ["proposed", "resolved"],
      },
    ]);
  });
  void it("an equal split pays half to each", () => {
    assert.deepEqual(
      parseResolvedMarket({ ...base, outcomePrices: '["0.5", "0.5"]' }).map((x) => x.payout),
      [0.5, 0.5],
    );
  });
  void it("not resolved, no settlement time, or prices that are not a settlement: nothing", () => {
    assert.deepEqual(
      parseResolvedMarket({
        ...base,
        umaResolutionStatus: "proposed",
        outcomePrices: '["1", "0"]',
      }),
      [],
    );
    assert.deepEqual(
      parseResolvedMarket({ ...base, closedTime: null, outcomePrices: '["1", "0"]' }),
      [],
    );
    assert.deepEqual(parseResolvedMarket({ ...base, outcomePrices: '["0.93", "0.07"]' }), []);
  });
});
