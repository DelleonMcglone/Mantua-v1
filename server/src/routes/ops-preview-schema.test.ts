import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { confirmSchema, createSchema, refreshSchema } from "./ops-preview-schema.ts";

void describe("trade preview API bodies (Task 028)", () => {
  void it("create_preview takes a paper account, an order type and an optional size and limit price", () => {
    const r = createSchema.parse({ contractId: "tok", accountId: "paper-a", kind: "limit" });
    assert.deepEqual(r, {
      contractId: "tok",
      accountId: "paper-a",
      kind: "limit",
      limitPrice: null,
      size: null,
    });
  });
  void it("has no live option and no other field", () => {
    assert.equal(
      createSchema.safeParse({ contractId: "t", accountId: "a", kind: "market", live: true })
        .success,
      false,
    );
    assert.equal(
      createSchema.safeParse({ contractId: "t", accountId: "a", kind: "market", mode: "live" })
        .success,
      false,
    );
  });
  void it("refuses prices outside (0, 1) and sizes that are not positive", () => {
    assert.equal(
      createSchema.safeParse({ contractId: "t", accountId: "a", kind: "limit", limitPrice: 1 })
        .success,
      false,
    );
    assert.equal(refreshSchema.safeParse({ size: 0 }).success, false);
  });
  void it("the confirmation restates side, size, limit, total cost and maximum loss", () => {
    const ok = { side: "buy", size: 10, limitPrice: 0.42, totalCostUsd: 4.2, maxLossUsd: 4.2 };
    assert.ok(confirmSchema.safeParse(ok).success);
    assert.equal(confirmSchema.safeParse({ ...ok, maxLossUsd: undefined }).success, false);
    assert.equal(confirmSchema.safeParse({ ...ok, side: "sell" }).success, false);
  });
});
