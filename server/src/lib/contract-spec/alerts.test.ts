import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contractSpecAlerts } from "./alerts.ts";

void describe("contractSpecAlerts (Task 013)", () => {
  void it("nothing open: no alert", () => {
    assert.deepEqual(contractSpecAlerts({ changedForReview: [], settlementFlags: [] }), []);
  });
  void it("a rules change is a warning; a mismatch is critical; disputes and splits are warnings", () => {
    const a = contractSpecAlerts({
      changedForReview: [{ contractId: "123456789012345", version: 2 }],
      settlementFlags: [
        { contractId: "c1", gameId: "g1", flags: ["mismatch", "equal_split"] },
        { contractId: "c2", gameId: "g2", flags: ["disputed"] },
      ],
    });
    assert.deepEqual(
      a.map((x) => [x.id, x.severity]),
      [
        ["contract-spec-changed", "warn"],
        ["contract-settlement-mismatch", "critical"],
        ["contract-settlement-disputed", "warn"],
        ["contract-settlement-equal_split", "warn"],
      ],
    );
  });
});
