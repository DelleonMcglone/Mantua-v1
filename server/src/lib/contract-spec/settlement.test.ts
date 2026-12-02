import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { input } from "./extract-fake.ts";
import { known } from "./field.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";
import { checkSettlement, predictedPayout, settlementHistory } from "./settlement.ts";

const bills = extractPolymarketSpec(input("moneyline", "Bills")); // BUF home, tie 50-50
const spreadMia = extractPolymarketSpec(input("spread", "Dolphins")); // MIA by 2+
const over = extractPolymarketSpec(input("total", "Over")); // 25+
const final = (home: number, away: number, overtime: boolean | null = false) => ({
  status: "final" as const,
  homeScore: home,
  awayScore: away,
  overtime,
});
const K = Date.parse("2026-11-22T18:00:00Z");
const H = 3_600_000;

void describe("predictedPayout from the official result (Task 013)", () => {
  void it("winner: win 1, loss 0, tie by the spec (0.5)", () => {
    assert.deepEqual(
      [
        predictedPayout(bills, final(24, 17)).payout,
        predictedPayout(bills, final(17, 24)).payout,
        predictedPayout(bills, final(20, 20)).payout,
      ],
      [1, 0, 0.5],
    );
  });
  void it("spread and total by margin and combined score", () => {
    assert.equal(predictedPayout(spreadMia, final(17, 19)).payout, 1);
    assert.equal(predictedPayout(spreadMia, final(17, 18)).payout, 0);
    assert.equal(predictedPayout(over, final(13, 12)).payout, 1);
    assert.equal(predictedPayout(over, final(12, 12)).payout, 0);
  });
  void it("a total silent on overtime cannot be predicted for a game that went to overtime", () => {
    assert.equal(predictedPayout(over, final(15, 12, true)).payout, null);
    assert.equal(predictedPayout(spreadMia, final(17, 20, true)).payout, 1);
  });
  void it("cancelled or not played by the deadline: the spec's no-result payout", () => {
    assert.equal(
      predictedPayout(bills, {
        status: "cancelled",
        homeScore: null,
        awayScore: null,
        overtime: null,
      }).payout,
      0.5,
    );
  });
  void it("no official result yet: no prediction", () => {
    assert.deepEqual(
      predictedPayout(bills, {
        status: "unknown",
        homeScore: null,
        awayScore: null,
        overtime: null,
      }),
      { payout: null, reason: "no official result yet" },
    );
  });
});

void describe("checkSettlement and history", () => {
  void it("a correct, prompt settlement has no flags", () => {
    const r = checkSettlement(
      bills,
      final(24, 17),
      { payout: 1, settledAt: K + 4 * H, statuses: ["proposed", "resolved"] },
      K,
    );
    assert.deepEqual([r.flags, r.delayHours], [[], 4]);
  });
  void it("mismatch, equal split and dispute are flagged", () => {
    const r = checkSettlement(
      bills,
      final(24, 17),
      { payout: 0.5, settledAt: K + 30 * H, statuses: ["proposed", "disputed", "resolved"] },
      K,
    );
    assert.deepEqual(r.flags, ["mismatch", "equal_split", "disputed"]);
  });
  void it("late only against a known deadline; without one, lateness is not judged", () => {
    const withDeadline = {
      ...bills,
      settlement: { ...bills.settlement, lateAfterHours: known(24, "owner_confirmed") },
    };
    assert.deepEqual(
      checkSettlement(
        withDeadline,
        final(24, 17),
        { payout: 1, settledAt: K + 30 * H, statuses: [] },
        K,
      ).flags,
      ["late"],
    );
    assert.deepEqual(
      checkSettlement(bills, final(24, 17), { payout: 1, settledAt: K + 30 * H, statuses: [] }, K)
        .flags,
      [],
    );
  });
  void it("history per venue: counts, on-time rate only where judged, average delay", () => {
    const withDeadline = {
      ...bills,
      settlement: { ...bills.settlement, lateAfterHours: known(24, "owner_confirmed") },
    };
    const checks = [
      checkSettlement(
        withDeadline,
        final(24, 17),
        { payout: 1, settledAt: K + 4 * H, statuses: [] },
        K,
      ),
      checkSettlement(
        withDeadline,
        final(24, 17),
        { payout: 0, settledAt: K + 30 * H, statuses: [] },
        K,
      ),
      checkSettlement(bills, final(24, 17), { payout: 1, settledAt: K + 2 * H, statuses: [] }, K),
    ];
    assert.deepEqual(settlementHistory(checks), [
      {
        venue: "polymarket",
        settled: 3,
        judgedForTime: 2,
        onTimeRate: 0.5,
        mismatches: 1,
        equalSplits: 0,
        disputes: 0,
        avgDelayHours: 12,
      },
    ]);
  });
});
