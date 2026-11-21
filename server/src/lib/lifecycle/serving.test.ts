/**
 * Task 010 — the serving path: the production estimator is served while it
 * is production; on the kill switch, demotion or no production model the
 * market consensus is served and the output says so; a model without a
 * serving implementation (any shadow candidate) is never served; the slot
 * is reread within 60 seconds, falling back to the last known state and
 * then to the committed initial state.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSlotReader, INITIAL_SERVING, PRODUCTION_ESTIMATOR } from "./slot-read.ts";
import { serve } from "./serving.ts";

const EST = { model: PRODUCTION_ESTIMATOR, version: "task-003+82bd451eb7f9" };

describe("serve", () => {
  it("serves the estimator while it is the production model", () => {
    const s = serve(EST, 6200, 5800);
    assert.equal(s.bps, 6200);
    assert.equal(s.source, "model");
    assert.match(s.statement, /production model/);
  });

  it("serves the market consensus when the slot has no production model, and says so", () => {
    const s = serve("market consensus", 6200, 5800);
    assert.equal(s.bps, 5800);
    assert.equal(s.source, "market consensus");
    assert.match(s.statement, /market consensus/);
  });

  it("never serves a model without a serving implementation (a shadow candidate)", () => {
    const s = serve({ model: "v_adjustments", version: "x" }, 6200, 5800);
    assert.equal(s.source, "market consensus");
    assert.equal(s.bps, 5800);
    assert.match(s.statement, /no serving implementation/);
  });

  it("with no market price on market consensus, serves no probability rather than the model's", () => {
    const s = serve("market consensus", 6200, null);
    assert.equal(s.bps, null);
  });
});

describe("createSlotReader", () => {
  it("rereads after 60 seconds, keeps the last known state on error, then the initial state", async () => {
    let now = 0;
    let calls = 0;
    let fail = false;
    const read = createSlotReader(
      () => {
        calls += 1;
        return fail
          ? Promise.reject(new Error("db down"))
          : Promise.resolve("market consensus" as const);
      },
      () => now,
    );
    assert.equal(await read(), "market consensus");
    now = 30_000;
    await read();
    assert.equal(calls, 1);
    now = 61_000;
    fail = true;
    assert.equal(await read(), "market consensus");
    const fresh = createSlotReader(
      () => Promise.reject(new Error("db down")),
      () => 0,
    );
    assert.deepEqual(await fresh(), INITIAL_SERVING);
  });
});

describe("slotAlerts", () => {
  it("raises a critical alert while the slot serves the market consensus, none otherwise", async () => {
    const { slotAlerts } = await import("./slot-alert.ts");
    assert.equal(slotAlerts("market consensus", "nfl-win-probability")[0]?.severity, "critical");
    assert.deepEqual(slotAlerts(EST, "nfl-win-probability"), []);
  });
});
