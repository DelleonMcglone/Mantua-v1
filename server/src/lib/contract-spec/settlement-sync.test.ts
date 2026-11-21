import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { input, RETRIEVED } from "./extract-fake.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";
import { syncSettlements, type SettlementRow, type SettlementSyncDeps } from "./settlement-sync.ts";

const bills = extractPolymarketSpec(input("moneyline", "Bills"));
const K = Date.parse("2026-11-22T18:00:00Z");

function deps(over: Partial<SettlementSyncDeps> = {}) {
  const rows: SettlementRow[] = [];
  const d: SettlementSyncDeps = {
    pending: () =>
      Promise.resolve([
        {
          contractId: bills.identity.contractId,
          marketId: bills.identity.marketId,
          canonicalGameId: "2026_12_MIA_BUF",
          kickoffMs: K,
        },
      ]),
    resolved: () =>
      Promise.resolve([
        {
          contractId: bills.identity.contractId,
          payout: 1,
          settledAt: K + 4 * 3_600_000,
          statuses: ["proposed", "resolved"],
        },
      ]),
    result: () =>
      Promise.resolve({ status: "final", homeScore: 24, awayScore: 17, overtime: null }),
    spec: () =>
      Promise.resolve({
        contractId: bills.identity.contractId,
        version: 1,
        validFrom: RETRIEVED,
        rawHash: "h",
        spec: bills,
        complete: false,
        missing: [],
        diff: null,
        reviewStatus: "initial",
      }),
    save: (r) => {
      rows.push(r);
      return Promise.resolve();
    },
    ...over,
  };
  return { d, rows };
}

void describe("syncSettlements (Task 013)", () => {
  void it("a settled contract is checked against the spec in force at settlement", async () => {
    const { d, rows } = deps();
    assert.deepEqual(await syncSettlements(d), { checked: 1, flagged: 0 });
    assert.deepEqual(
      [rows[0]?.predictedPayout, rows[0]?.flags, rows[0]?.specVersion, rows[0]?.delayHours],
      [1, [], 1, 4],
    );
  });
  void it("a payout that disagrees with the official result is flagged", async () => {
    const { d, rows } = deps({
      result: () =>
        Promise.resolve({ status: "final", homeScore: 10, awayScore: 17, overtime: null }),
    });
    assert.deepEqual(await syncSettlements(d), { checked: 1, flagged: 1 });
    assert.deepEqual(rows[0]?.flags, ["mismatch"]);
  });
  void it("no spec in force at settlement: recorded, not predicted, flagged", async () => {
    const { d, rows } = deps({ spec: () => Promise.resolve(null) });
    await syncSettlements(d);
    assert.deepEqual([rows[0]?.predictedPayout, rows[0]?.flags], [null, ["no_spec"]]);
  });
  void it("not settled yet: nothing recorded", async () => {
    const { d, rows } = deps({ resolved: () => Promise.resolve([]) });
    assert.deepEqual(await syncSettlements(d), { checked: 0, flagged: 0 });
    assert.equal(rows.length, 0);
  });
});
