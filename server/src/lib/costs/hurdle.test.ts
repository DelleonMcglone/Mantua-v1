import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareVenueCosts } from "./compare.ts";
import { estimateCosts } from "./estimate.ts";
import { input } from "./estimate-fake.ts";
import { makerFillProbability } from "./fill-prob.ts";
import { hurdleSvg, hurdleTable, renderHurdle } from "./hurdle.ts";
import { fileVersions } from "./schedule.ts";

const versions = fileVersions("polymarket");
const NOW = Date.parse("2026-11-22T12:00:00Z");

void describe("hurdle (Task 016)", () => {
  void it("over the fill price the hurdle is the fee per contract: 0.05 × p × (1 − p), highest at 50¢", () => {
    const t = hurdleTable(versions, "sports_fees_v3", NOW);
    assert.ok(t.ok);
    const at = (price: number, size: number) =>
      t.rows.find((r) => r.price === price && r.size === size)?.hurdle;
    assert.deepEqual(
      [at(0.5, 100), at(0.05, 100), at(0.95, 100), at(0.25, 1000)],
      [0.0125, 0.00238, 0.00238, 0.00938],
    );
    assert.equal(t.rows.length, 19 * 3);
  });
  void it("a measured delay and other costs add to it; fee rounding shows at the smallest size", () => {
    const t = hurdleTable(versions, "sports_fees_v3", NOW, 0.002, [0.37], [5]);
    assert.ok(t.ok);
    // 5 × 0.05 × 0.37 × 0.63 = 0.058275 → 0.05828 (5 dp) → 0.01166 per contract (5 dp), + 0.002
    assert.deepEqual([t.rows[0]?.feePerContract, t.rows[0]?.hurdle], [0.01166, 0.01366]);
  });
  void it("no schedule at as_of: no table", () => {
    assert.deepEqual(hurdleTable(versions, "sports_fees_v3", Date.parse("2026-05-01T00:00:00Z")), {
      ok: false,
      reason: "no fee schedule in force at as_of",
    });
  });
  void it("renders a table in points and a chart", () => {
    const t = hurdleTable(versions, "sports_fees_v3", NOW);
    assert.ok(t.ok);
    assert.match(renderHurdle("polymarket", t.rows), /\| 0\.50 \| 1\.25 \| 1\.25 \| 1\.25 \|/);
    assert.match(hurdleSvg("Hurdle", t.rows), /^<svg [^>]*>[\s\S]*<polyline[\s\S]*<\/svg>$/);
  });
});

void describe("cross-venue comparison and maker fill probability", () => {
  void it("equivalent contracts: the lowest all-in price per contract is cheapest; unpriced venues say why", () => {
    const a = estimateCosts(input());
    const b = estimateCosts(
      input({
        venue: "other",
        versions: versions.map((v) => ({
          ...v,
          feeTypes: {
            sports_fees_v3: { ...(v.feeTypes["sports_fees_v3"] ?? ({} as never)), takerRate: 0.01 },
          },
        })),
      }),
    );
    const c = compareVenueCosts([
      { venue: "polymarket", contractId: "c1", costs: a },
      { venue: "other", contractId: "c2", costs: b },
      {
        venue: "third",
        contractId: "c3",
        costs: { available: false, reason: "no fee schedule in force at as_of" },
      },
    ]);
    assert.deepEqual(
      [c.cheapest?.venue, c.ranked.map((r) => r.allInPerContract)],
      ["other", [0.44546, 0.45532]],
    );
    assert.deepEqual(c.unpriced, [
      { venue: "third", contractId: "c3", reason: "no fee schedule in force at as_of" },
    ]);
  });
  void it("one priced venue is not a comparison", () => {
    const c = compareVenueCosts([
      { venue: "polymarket", contractId: "c1", costs: estimateCosts(input()) },
    ]);
    assert.deepEqual(
      [c.cheapest, c.note],
      [null, "one venue priced: nothing to compare (D-164 approves Polymarket only)"],
    );
  });
  void it("a resting bid fills when the ask falls to it within the horizon", () => {
    const H = 60_000;
    const rows = [
      { t: 0, bid: 0.4, ask: 0.42 },
      { t: 30_000, bid: 0.39, ask: 0.4 }, // window 1: ask reaches the 0.40 bid → filled
      { t: H, bid: 0.39, ask: 0.41 }, // window 2 rests at 0.39; ask stays above → not filled
      { t: 2 * H, bid: 0.39, ask: 0.41 },
    ];
    assert.deepEqual(makerFillProbability([rows], H), { probability: 0.5, pairs: 2 });
    assert.deepEqual(makerFillProbability([], H), { probability: 0, pairs: 0 });
  });
});
