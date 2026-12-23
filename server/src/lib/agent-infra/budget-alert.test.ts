/** The budget alert arithmetic, on made-up numbers. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetStatus } from "./budget-alert.ts";

const DAY = 86_400_000;
const period = { periodStartMs: 0, periodEndMs: 30 * DAY };

void test("on pace: no threshold crossed, the budget outlasts the period", () => {
  const s = budgetStatus({ ...period, budgetUsd: 300, spentUsd: 90, nowMs: 10 * DAY });
  assert.equal(s.level, "ok");
  assert.deepEqual(s.crossed, []);
  assert.equal(s.remainingUsd, 210);
  assert.equal(s.projectedExhaustionMs, Math.round((10 * DAY * 300) / 90));
  assert.equal(s.exhaustsBeforePeriodEnd, false);
});

void test("spending too fast is a warning before any threshold is crossed", () => {
  const s = budgetStatus({ ...period, budgetUsd: 300, spentUsd: 120, nowMs: 6 * DAY });
  assert.deepEqual([s.level, s.crossed, s.projectedExhaustionMs], ["warning", [], 15 * DAY]);
  assert.equal(s.exhaustsBeforePeriodEnd, true);
});

void test("thresholds: crossed late in the period is a warning, crossed early is critical", () => {
  const late = budgetStatus({ ...period, budgetUsd: 300, spentUsd: 240, nowMs: 29 * DAY });
  assert.deepEqual([late.level, late.crossed], ["warning", [0.5, 0.8]]);
  const early = budgetStatus({ ...period, budgetUsd: 300, spentUsd: 240, nowMs: 12 * DAY });
  assert.deepEqual([early.level, early.crossed], ["critical", [0.5, 0.8]]);
  const top = budgetStatus({ ...period, budgetUsd: 300, spentUsd: 290, nowMs: 30 * DAY });
  assert.deepEqual([top.level, top.crossed], ["critical", [0.5, 0.8, 0.95]]);
});

void test("spent out is exhausted now; nothing spent projects nothing", () => {
  const out = budgetStatus({ ...period, budgetUsd: 300, spentUsd: 300, nowMs: 20 * DAY });
  assert.deepEqual(
    [out.level, out.remainingUsd, out.projectedExhaustionMs],
    ["exhausted", 0, 20 * DAY],
  );
  const none = budgetStatus({ ...period, budgetUsd: 300, spentUsd: 0, nowMs: 20 * DAY });
  assert.deepEqual([none.level, none.projectedExhaustionMs], ["ok", null]);
});

void test("unusable inputs are refused", () => {
  assert.throws(() => budgetStatus({ ...period, budgetUsd: 0, spentUsd: 1, nowMs: DAY }));
  assert.throws(() => budgetStatus({ ...period, budgetUsd: 10, spentUsd: -1, nowMs: DAY }));
  assert.throws(() =>
    budgetStatus({ budgetUsd: 10, spentUsd: 1, periodStartMs: 5, periodEndMs: 5, nowMs: 6 }),
  );
});
