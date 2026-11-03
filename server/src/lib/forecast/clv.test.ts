import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { clvItems, clvReport } from "./clv.ts";

void describe("closing-line value (Task 083, Phase 3)", () => {
  void it("selects the side the model favours against the forecast-time reference and signs the move", () => {
    // Own side: agent 55 > book 50; close 56 → +600 on the own side.
    const own = clvItems([
      rec({ id: "a", agentBps: 5500, referenceBookBps: 5000, closingBps: 5600, outcome: 1 }),
    ]).items[0];
    assert.ok(own);
    assert.equal(own.selectedSide, "own");
    assert.equal(own.forecastTimeBps, 5000);
    assert.equal(own.closingBps, 5600);
    assert.equal(own.clvBps, 600);
    assert.equal(own.executable, false);
    assert.equal(own.won, true);
    // Other side: agent 40 < pool 50; close 45 on own side → other side 55 − 50 = +500; own side lost → other side won.
    const other = clvItems([
      rec({ id: "b", agentBps: 4000, referencePoolBps: 5000, closingBps: 4500, outcome: 0 }),
    ]).items[0];
    assert.ok(other);
    assert.equal(other.selectedSide, "other");
    assert.equal(other.clvBps, 500);
    assert.equal(other.executable, true);
    assert.equal(other.won, true);
  });

  void it("skips open, after-kickoff, unreferenced, unclosed and no-selection records, and says why", () => {
    const { items, skipped } = clvItems([
      rec({ id: "open", agentBps: 6000, referenceBookBps: 5000, closingBps: 5500, outcome: null }),
      rec({
        id: "late",
        agentBps: 6000,
        referenceBookBps: 5000,
        closingBps: 5500,
        outcome: 1,
        afterKickoff: true,
      }),
      rec({
        id: "noref",
        agentBps: 6000,
        referenceBookBps: null,
        referencePoolBps: null,
        closingBps: 5500,
        outcome: 1,
      }),
      rec({ id: "noclose", agentBps: 6000, referenceBookBps: 5000, closingBps: null, outcome: 1 }),
      rec({ id: "flat", agentBps: 5000, referenceBookBps: 5000, closingBps: 5500, outcome: 1 }),
    ]);
    assert.equal(items.length, 0);
    assert.deepEqual(skipped, { noReference: 1, noClosing: 1, noSelection: 1 });
  });

  void it("the report splits executable (pool) from reference-only (book)", () => {
    const r = clvReport([
      rec({ id: "1", agentBps: 5500, referenceBookBps: 5000, closingBps: 5600, outcome: 1 }),
      rec({ id: "2", agentBps: 5500, referenceBookBps: 5000, closingBps: 4800, outcome: 0 }),
      rec({ id: "3", agentBps: 7000, referencePoolBps: 6000, closingBps: 6500, outcome: 1 }),
    ]);
    assert.equal(r.all.n, 3);
    assert.equal(r.all.meanClvBps, Math.round((600 - 200 + 500) / 3));
    assert.equal(r.all.medianClvBps, 500);
    assert.ok(Math.abs((r.all.sharePositive ?? 0) - 2 / 3) < 1e-9);
    assert.equal(r.executable.n, 1);
    assert.equal(r.executable.meanClvBps, 500);
    assert.equal(r.referenceOnly.n, 2);
    assert.equal(r.referenceOnly.winRate, 0.5);
  });
});
