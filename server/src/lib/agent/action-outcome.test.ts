import assert from "node:assert/strict";
import { test } from "node:test";
import { outcomeUnknown } from "./action-outcome.ts";
import { executeBasket } from "./basket.ts";

const named = (name: string, message: string) => Object.assign(new Error(message), { name });

void test("an action is called failed only when the error proves that nothing happened", () => {
  for (const e of [
    new Error("fetch failed"),
    new Error("Request failed with status code 502"),
    new Error("timeout of 30000ms exceeded"),
    new Error("socket hang up"),
    new Error("Failed query: insert into forecasts"),
    new Error("Circle transaction 6f1d did not reach a terminal state within 60000ms"),
    new Error("Circle createContractExecutionTransaction returned no id"),
    Object.assign(new Error("Bad request"), { status: 400 }),
    new Error("The trade could not be recorded.", { cause: new Error("x") }),
    named("WaitForTransactionReceiptTimeoutError", "gone"),
    "odd",
  ])
    assert.equal(outcomeUnknown(e), true, String(e));
  for (const e of [
    named("ExecutionRefusedError", "This confirmation has timed out."),
    named("CircleTransactionFailedError", "Circle transaction 6f1d FAILED: timeout"),
    named("MarketClosedError", "This market is closed."),
    new Error("Insufficient agent balance: needs 500 USDC, has 512.4 USDC."),
    named("SafetyError", "Daily cap $500 would be exceeded."),
    named("MarketDataOutageError", "Trading is paused: the live data feed is stale."),
    named("PriceUnavailableError", "No price."),
    new Error("Your agent wallet holds 3 USDC, less than the 20 asked for."),
  ])
    assert.equal(outcomeUnknown(e), false, String(e));
});

void test("a basket's leg without a clear end is marked, and the others are not", async () => {
  const errors = [
    null,
    Object.assign(new Error("Bad Gateway"), { status: 502 }),
    new TypeError("Cannot read properties of undefined"),
    named("CircleTransactionFailedError", "Circle transaction 6f1d FAILED: reverted"),
    new Error("Not placed. Daily cap: $500 cap."),
  ];
  let n = 0;
  const legs = errors.map((_, i) => ({ providerEventId: String(i), outcomeIndex: 0, amount: 5 }));
  const out = await executeBasket(legs as Parameters<typeof executeBasket>[0], null, () => {
    const e = errors[n++];
    if (e) throw e;
    return Promise.resolve({ txHash: "0x1", received: "1", effectivePriceBps: 5000 });
  });
  assert.deepEqual(
    out.legs.map((l) => [l.status, l.outcomeUnknown]),
    [
      ["filled", undefined],
      ["failed", true],
      ["failed", true],
      ["failed", undefined],
      ["failed", undefined],
    ],
  );
});
