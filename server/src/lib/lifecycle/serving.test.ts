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
import { serve, servedRole } from "./serving.ts";

const EST = { model: PRODUCTION_ESTIMATOR, version: "task-003+82bd451eb7f9" };
const QB = { model: "v_adjustments", version: "task-004+0f45c5191a20" };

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

  it("never serves a model without a serving implementation", () => {
    const s = serve({ model: "margin-rating", version: "x" }, 6200, 5800);
    assert.equal(s.source, "market consensus");
    assert.equal(s.bps, 5800);
    assert.match(s.statement, /no serving implementation/);
  });

  it("serves a store-served production model from its stored forecast, for either side", () => {
    const stored = {
      homeBps: 7100,
      decision: "report" as const,
      computedAt: "2026-11-29T12:00:00.000Z",
    };
    const home = serve(QB, 6200, 5800, stored, "home");
    assert.equal(home.source, "model");
    assert.equal(home.bps, 7100);
    assert.equal(home.model, "v_adjustments");
    assert.equal(home.version, QB.version);
    assert.equal(serve(QB, 6200, 5800, stored, "away").bps, 2900);
  });

  it("falls back to the market consensus, saying why, when that model has no current forecast", () => {
    const none = serve(QB, 6200, 5800, {
      homeBps: null,
      reason: "it has no forecast for this game yet",
    });
    assert.equal(none.source, "market consensus");
    assert.equal(none.bps, 5800);
    assert.equal(none.model, null);
    assert.match(
      none.statement,
      /Mantua's model \(v_adjustments\) is not shown for this game because it has no forecast for this game yet: this is the market consensus\./,
    );
    const unread = serve(QB, 6200, 5800);
    assert.equal(unread.source, "market consensus");
    assert.match(unread.statement, /its forecast could not be read/);
    assert.equal(serve(QB, 6200, null).bps, null, "never the estimator's number");
  });

  it("a stored forecast is ignored unless the slot names a store-served model", () => {
    const stored = {
      homeBps: 7100,
      decision: "report" as const,
      computedAt: "2026-11-29T12:00:00.000Z",
    };
    assert.equal(serve(EST, 6200, 5800, stored).bps, 6200);
    assert.equal(serve("market consensus", 6200, 5800, stored).bps, 5800);
    assert.equal(serve({ model: "margin-rating", version: "x" }, 6200, 5800, stored).bps, 5800);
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

describe("servedRole (Task 119)", () => {
  const stored = {
    homeBps: 6100,
    decision: "report" as const,
    computedAt: "2026-11-29T12:00:00.000Z",
  };

  it("is production when the slot itself serves the model", () => {
    assert.equal(servedRole(serve(EST, 6200, 5800), EST), "production");
    assert.equal(servedRole(serve(QB, 6200, 5800, stored), QB), "production");
  });

  it("is score when another model is shown in the slot's place", () => {
    const shown = serve(QB, 6200, 5800, stored);
    assert.equal(servedRole(shown, EST), "score");
    assert.equal(servedRole(shown, "market consensus"), "score");
    assert.equal(servedRole(shown, { ...QB, version: "older" }), "score");
  });

  it("is null when the market consensus is served", () => {
    assert.equal(servedRole(serve("market consensus", 6200, 5800), EST), null);
  });
});
