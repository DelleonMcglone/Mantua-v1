import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reconcile, reconcileMarket } from "./reconcile.ts";

const m = (dbState: string, chainState: Parameters<typeof reconcileMarket>[0]["chainState"]) =>
  reconcileMarket({ marketId: "0x01", dbState, chainState })?.finding ?? "agree";

void describe("reconcileMarket (Track A2)", () => {
  void it("agrees when both sides say the same", () => {
    for (const s of ["OPEN", "FROZEN", "RESOLVED", "SETTLED", "INVALID"] as const) {
      assert.equal(m(s, s), "agree");
    }
  });
  void it("flags the database claiming more than the chain", () => {
    assert.equal(m("RESOLVED", "FROZEN"), "db_ahead");
    assert.equal(m("SETTLED", "OPEN"), "db_ahead");
    assert.equal(m("INVALID", "FROZEN"), "db_ahead");
  });
  void it("calls a sync lag a warning", () => {
    assert.equal(m("FROZEN", "RESOLVED"), "db_behind");
    assert.equal(m("OPEN", "FROZEN"), "db_behind");
    assert.equal(m("INVALID", "SETTLED"), "db_behind");
  });
  void it("flags terminal disagreement and unknown states", () => {
    assert.equal(m("RESOLVED", "INVALID"), "conflict");
    assert.equal(m("INVALID", "RESOLVED"), "conflict");
    assert.equal(m("WEIRD", "OPEN"), "conflict");
  });
  void it("separates never-created from vanished markets", () => {
    assert.equal(m("OPEN", null), "not_created");
    assert.equal(m("FROZEN", null), "missing_after_open");
    assert.equal(m("SETTLED", null), "missing_after_open");
  });
  void it("counts and splits serious from warnings", () => {
    const r = reconcile([
      { marketId: "a", dbState: "OPEN", chainState: "OPEN" },
      { marketId: "b", dbState: "RESOLVED", chainState: "FROZEN" },
      { marketId: "c", dbState: "FROZEN", chainState: "RESOLVED" },
    ]);
    assert.equal(r.checked, 3);
    assert.equal(r.agree, 1);
    assert.deepEqual(
      r.serious.map((x) => x.marketId),
      ["b"],
    );
    assert.deepEqual(
      r.warnings.map((x) => x.marketId),
      ["c"],
    );
  });
});
