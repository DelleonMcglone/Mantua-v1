import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  exactUsd,
  expiryLine,
  isTradePreviewPath,
  restatement,
  routingRunOf,
  rowLine,
  shown,
  spoken,
  type Num,
} from "./preview-core.ts";

const n = (over: Partial<Num>): Num => ({
  key: "k",
  label: "Total cost",
  value: 4.2,
  unit: "usd",
  source: { task: "Task 018", path: "atSize.totalCostUsd" },
  ...over,
});

void describe("trade preview screen, pure half (Task 028)", () => {
  void it("reads every unit plainly, and says when a number is not available", () => {
    assert.equal(shown(n({})), "$4.20");
    assert.equal(shown(n({ value: -1.5 })), "−$1.50");
    assert.equal(shown(n({ unit: "probability", value: 0.4003 })), "40.0%");
    assert.equal(shown(n({ unit: "price", value: 0.42 })), "0.42 (42.0¢)");
    assert.equal(shown(n({ unit: "contracts", value: 10 })), "10 contracts");
    assert.equal(shown(n({ unit: "usd_per_contract", value: 0.035 })), "$0.035 a contract");
    assert.equal(shown(n({ value: null })), "not available");
  });
  void it("gives every number a screen-reader label with what it includes and its source", () => {
    assert.equal(
      spoken(n({ includes: "average fill, fees and other costs" })),
      "Total cost: $4.20, average fill, fees and other costs. Source: Task 018.",
    );
  });
  void it("states the expiry as a time, never a countdown", () => {
    const at = Date.parse("2026-11-29T17:01:00Z");
    assert.equal(
      expiryLine({ expiresAt: at }, at - 30_000),
      "This preview is valid until 17:01:00 UTC, or until the price moves, whichever comes first.",
    );
    assert.match(expiryLine({ expiresAt: at }, at + 1), /^This preview expired at 17:01:00 UTC/);
    assert.doesNotMatch(
      expiryLine({ expiresAt: at }, at - 30_000),
      /seconds left|hurry|now or|only/i,
    );
  });
  void it("restates side, size, price limit, total cost and maximum loss", () => {
    assert.deepEqual(
      restatement({ side: "buy", size: 10, limitPrice: 0.42, totalCostUsd: 4.2, maxLossUsd: 4.2 }),
      [
        "Side: buy the outcome token",
        "Size: 10 contracts",
        "Price limit: 0.42 (42.0¢)",
        "Total cost: $4.20",
        "Maximum loss: $4.20",
      ],
    );
  });
  void it("shows ledger parts to the last digit kept, so they add up to the total (plan B2)", () => {
    assert.deepEqual([9897.5, 97.502501, 0, -1.25, 0.1 + 0.2].map(exactUsd), [
      "$9897.50",
      "$97.502501",
      "$0.00",
      "−$1.25",
      "$0.30",
    ]);
  });
  void it("says a comparison row in one sentence, an absent figure included (plan B2)", () => {
    assert.equal(
      rowLine({
        key: "k",
        label: "Bad-week loss",
        unit: "usd",
        proposed: 5,
        current: null,
        noAction: null,
      }),
      "Bad-week loss: $5.00 with this trade, not available now, not available with no action",
    );
  });
  void it("a run with an odd or missing field is refused whole, in plain words (plan B3)", () => {
    const run = {
      label: "Simulation",
      status: "filled",
      reason: null,
      at: 1_000,
      book: { snapshotId: 7, receivedAt: null },
      venue: "polymarket",
      requested: 10,
      routed: 10,
      filled: 10,
      limitPrice: 0.5,
      averagePrice: null,
      feesUsd: 0.1,
      totalUsd: 5.1,
      fills: [{ price: 0.5, contracts: 10, feeUsd: 0.1 }],
      notes: ["n"],
    };
    assert.equal(routingRunOf(run), run);
    const odd: unknown[] = [undefined, null, "x", {}, []];
    for (const k of Object.keys(run)) odd.push({ ...run, [k]: undefined }, { ...run, [k]: {} });
    odd.push({ ...run, status: "zzz" }, { ...run, at: 1e300 }, { ...run, averagePrice: "0.4" });
    odd.push({ ...run, fills: [null] }, { ...run, notes: [1] });
    odd.push({ ...run, book: { snapshotId: 7, receivedAt: "x" } });
    for (const x of odd)
      assert.throws(() => routingRunOf(x), /could not be read/, JSON.stringify(x));
  });
  void it("lives at /ops/preview", () => {
    assert.ok(isTradePreviewPath("/ops/preview/") && !isTradePreviewPath("/ops"));
  });
});
