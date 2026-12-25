import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  exactUsd,
  expiryLine,
  isTradePreviewPath,
  readChange,
  restatement,
  routingRunOf,
  rowLine,
  rowValue,
  shown,
  spoken,
  withoutChange,
  withReadableChange,
  type Num,
  type Preview,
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
  void it("shows a portfolio change only when it is whole, else that it is unavailable (plan B2)", () => {
    const whole = {
      status: "available",
      asOf: 1,
      accountType: "paper",
      optimizer: null,
      accounts: 1,
      change: { added: 1, reduced: 0, addedCostUsd: 5 },
      rows: [{ key: "k", label: "l", unit: "usd", proposed: 1, current: null, noAction: null }],
      ledger: { equityUsd: 1, parts: [{ name: "available", usd: 1 }] },
      tradeoffs: [{ topic: "t", direction: "worse", text: "x" }],
      responses: [],
      notes: ["n"],
    };
    assert.equal(readChange(whole), whole);
    for (const k of Object.keys(whole).filter((x) => x !== "accountType")) {
      const { [k]: _gone, ...rest } = whole as Record<string, unknown>;
      const c = readChange(rest);
      assert.ok(c.status === "unavailable" && /could not be read/.test(c.reason), k);
    }
    for (const x of [null, undefined, [], "x", { ...whole, asOf: NaN }, { ...whole, notes: [1] }])
      assert.equal(readChange(x).status, "unavailable");
    const p = { id: "p" } as Preview;
    assert.equal(withReadableChange(p), p);
    const pending: Preview = { ...p, portfolioChange: { status: "pending" } };
    assert.equal(withReadableChange(pending), pending);
    const odd = { ...p, portfolioChange: { status: "?" } } as unknown as Preview;
    assert.equal(withReadableChange(odd).portfolioChange?.status, "unavailable");
    assert.deepEqual(withoutChange(pending), p);
  });
  void it("shows a drawdown to the hundredth of a percent, as it is held against the policy's levels", () => {
    const row = { key: "drawdown_bad_week", unit: "share" } as const;
    assert.deepEqual(
      [rowValue(row, 0.0999), rowValue(row, 0.1), rowValue(row, null)],
      ["9.99%", "10.00%", "not available"],
    );
    assert.equal(rowValue({ key: "bad_week_share", unit: "share" }, 0.0512), "5.1%");
  });
  void it("lives at /ops/preview", () => {
    assert.ok(isTradePreviewPath("/ops/preview/") && !isTradePreviewPath("/ops"));
  });
});
