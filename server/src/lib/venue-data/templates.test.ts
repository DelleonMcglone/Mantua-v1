import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CONTRACTS, GAMES } from "./feed-fake.ts";
import { mapContract } from "./mapping.ts";
import { APPROVED_WORDING_TEMPLATES } from "./templates.ts";

void describe("D-165 approved templates (Task 012)", () => {
  void it("the recorded fixture's moneyline, spread and total contracts now map, flags kept", () => {
    const rs = CONTRACTS.map((c) => mapContract(c, GAMES, APPROVED_WORDING_TEMPLATES));
    assert.deepEqual(
      rs.map((r) => [r.marketKind, r.status]),
      [
        ["moneyline", "mapped"],
        ["moneyline", "mapped"],
        ["spread", "mapped"],
        ["spread", "mapped"],
        ["total", "mapped"],
        ["total", "mapped"],
      ],
    );
    assert.ok(rs.find((r) => r.marketKind === "total")?.flags.includes("overtime_unstated"));
  });
  void it("an approval never overrides a game problem: a moved kickoff stays in review", () => {
    const moved = GAMES.map((g) => ({ ...g, kickoffMs: g.kickoffMs + 3 * 3_600_000 }));
    const r = mapContract(CONTRACTS[0], moved, APPROVED_WORDING_TEMPLATES);
    assert.deepEqual([r.status, r.reasons], ["review", ["kickoff_moved"]]);
  });
  void it("a reworded contract is a new template and goes back to review", () => {
    const c = {
      ...CONTRACTS[0],
      rawWording: `${CONTRACTS[0].rawWording}\nOnly regulation time counts.`,
    };
    assert.equal(mapContract(c, GAMES, APPROVED_WORDING_TEMPLATES).status, "review");
  });
});
