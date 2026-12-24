import { test } from "node:test";
import assert from "node:assert/strict";
import { positionOf } from "./monitor.ts";

const a = { accountId: "a", quantity: 1000 };
const b = { accountId: "b", quantity: 10 };
const order = (accountId: string, filled: bigint) => ({ accountId, filled });

void test("a decision's position is the one in the account its order filled in, never another account's", () => {
  const at = (positions: (typeof a)[], orders: ReturnType<typeof order>[]) =>
    positionOf({ positions, orders })?.accountId ?? null;
  assert.equal(at([a, b], [order("b", 10n)]), "b");
  // a later order that did not fill does not move the decision to its account
  assert.equal(at([a, b], [order("a", 10n), order("b", 0n)]), "a");
  // an order still working in an account that already holds the contract
  assert.equal(at([a, b], [order("b", 0n)]), "b");
  // the order's account holds nothing: another account's position is not the decision's
  assert.equal(at([a], [order("b", 0n)]), null);
  // no order yet, or one account for both: as before
  assert.equal(at([a, b], []), "a");
  assert.equal(at([a], [order("a", 10n)]), "a");
  assert.equal(at([], []), null);
});
