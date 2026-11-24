/**
 * Task 029 — the preview requirement: a paper order passes only with a
 * preview id, a stored preview on the same contract and side, and a
 * `confirmed` decision on it made at or before the order, within the
 * preview's validity, at the order's size and limit.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  previewViolations,
  type OrderRow,
  type PreviewRow,
  type DecisionRow,
} from "./preview-check.ts";

const T = Date.parse("2026-11-29T17:00:00Z");
const order = (o: Partial<OrderRow> = {}): OrderRow => ({
  id: 1,
  contractId: "C",
  side: "yes",
  quantity: 10,
  limitPrice: 0.42,
  placedMs: T + 30_000,
  previewId: "pv-1",
  ...o,
});
const previews: PreviewRow[] = [
  { id: "pv-1", contractId: "C", side: "yes", expiresMs: T + 60_000 },
];
const confirmed = (d: Partial<DecisionRow> = {}): DecisionRow => ({
  previewId: "pv-1",
  atMs: T + 20_000,
  decision: "confirmed",
  size: 10,
  limitPrice: 0.42,
  ...d,
});

void describe("preview requirement (Task 029, check 8)", () => {
  it("passes a paper order confirmed from its own preview", () => {
    assert.deepEqual(previewViolations([order()], previews, [confirmed()]), []);
  });

  it("names every way an order can lack a valid confirmed preview", () => {
    const v = (o: OrderRow, d: DecisionRow[] = [confirmed()]) =>
      previewViolations([o], previews, d).map((x) => x.reason);
    assert.deepEqual(v(order({ previewId: null })), ["no preview id"]);
    assert.deepEqual(v(order({ previewId: "pv-x" })), ["preview not stored"]);
    assert.deepEqual(v(order({ contractId: "D" })), ["preview is on another contract or side"]);
    assert.deepEqual(v(order(), []), ["no confirmed decision on the preview"]);
    assert.deepEqual(v(order(), [confirmed({ decision: "abandoned" })]), [
      "no confirmed decision on the preview",
    ]);
    assert.deepEqual(v(order(), [confirmed({ atMs: T + 40_000 })]), [
      "confirmed after the order was placed",
    ]);
    assert.deepEqual(v(order(), [confirmed({ atMs: T + 70_000 })]), [
      "confirmed after the order was placed",
      "confirmed after the preview expired",
    ]);
    assert.deepEqual(v(order({ quantity: 12 })), ["size or limit differs from the confirmation"]);
    assert.deepEqual(v(order({ limitPrice: null })), [
      "size or limit differs from the confirmation",
    ]);
  });
});
