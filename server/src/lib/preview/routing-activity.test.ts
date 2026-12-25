import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RoutingRun, RoutingStatus } from "./routing-view.ts";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";
const { routingLine } = await import("./routing-activity.ts");

void describe("the line of a simulated routing answer (plan B3)", () => {
  const ran = (status: RoutingStatus) =>
    routingLine("pv-1", { status: "ran", run: { status } as RoutingRun });

  void it("says for each outcome only what is true of it", () => {
    const room = /may count towards the limits/;
    const none = /^nothing: no simulated fill/;
    const want: [RoutingStatus, RegExp, RegExp][] = [
      ["filled", /whole size was filled/, room],
      ["partly_filled", /part of the preview's size/, room],
      ["not_filled", /nothing was filled/, none],
      ["not_routed", /nothing was routed/, none],
      ["unfinished", /interrupted/, room],
    ];
    for (const [status, happened, affects] of want) {
      const l = ran(status);
      assert.match(l?.happened[0] ?? "", happened);
      assert.match(l?.affects[0] ?? "", affects);
      assert.equal(l?.key, `pv-1 ${status}`);
    }
  });

  void it("a refusal keeps no reason and does not claim that no run is stored", () => {
    const l = routingLine("pv-1", {
      status: "refused",
      reason: "the run cannot be finished: 12.34 dollars",
    });
    const said = JSON.stringify(l);
    assert.match(said, /started no new simulated run/);
    assert.doesNotMatch(said, /12\.34|stored no run|no order was simulated/);
  });

  void it("an answer to ask again, or for no preview, has none", () => {
    assert.equal(routingLine("pv-1", { status: "busy", reason: "x" }), null);
    assert.equal(routingLine("pv-1", { status: "unknown", reason: "x" }), null);
  });
});
