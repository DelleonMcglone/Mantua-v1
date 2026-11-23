import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  expiryLine,
  isTradePreviewPath,
  restatement,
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
  void it("lives at /ops/preview", () => {
    assert.ok(isTradePreviewPath("/ops/preview/") && !isTradePreviewPath("/ops"));
  });
});
