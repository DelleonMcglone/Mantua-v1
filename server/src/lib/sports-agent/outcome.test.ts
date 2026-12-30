import assert from "node:assert/strict";
import { test } from "node:test";
import { basketOutcome, outcomeUnknown } from "./outcome.ts";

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
    new Error("Your agent wallet holds 3 USDC, less than the 20 asked for."),
  ])
    assert.equal(outcomeUnknown(e), false, String(e));
});

void test("a basket's leg without a clear end is marked, and the others are not", () => {
  const leg = (status: string, error: string | null) => ({ status, error });
  const out = basketOutcome({
    placedUsdc: 40,
    legs: [
      leg("filled", null),
      leg("failed", "Request failed with status code 502"),
      leg("failed", "Circle transaction 6f1d FAILED: reverted"),
      leg("failed", "The price moved too far."),
    ],
  }) as { placedUsdc: number; legs: { outcomeUnknown?: true }[] };
  assert.equal(out.placedUsdc, 40);
  assert.deepEqual(
    out.legs.map((l) => l.outcomeUnknown),
    [undefined, true, undefined, undefined],
  );
});
