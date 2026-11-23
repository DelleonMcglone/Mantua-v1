import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregate, GROUPINGS, labelOf } from "./aggregate.ts";
import { trade } from "./attribution-fake.ts";
import { reportCard } from "./card.ts";

const t = (preview: { id: string; call: string; againstCall: boolean } | null) =>
  trade({ q: 10, proceeds: 10, cost: 4.2, fees: 0.07, execution: 0 }, { preview });

void describe("trades against the call (Task 028, in Task 025's attribution)", () => {
  void it("groups trades by the preview they were confirmed from: against the call, with it, or no preview", () => {
    assert.ok(GROUPINGS.includes("previewCall"));
    const rows = [
      t({ id: "pv-1", call: "Pass", againstCall: true }),
      t({ id: "pv-2", call: "Actionable", againstCall: false }),
      t(null),
    ].map((x) => ({ t: x, c: reportCard(x, 0.01) }));
    assert.deepEqual(
      rows.map((r) => labelOf(r.t, r.c, "previewCall")),
      ["against the call", "with the call", "no preview"],
    );
    assert.deepEqual(
      aggregate(rows, "previewCall").map((g) => g.group),
      ["against the call", "no preview", "with the call"],
    );
  });
});
