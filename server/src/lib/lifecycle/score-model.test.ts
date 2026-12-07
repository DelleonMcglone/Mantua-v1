/**
 * Beta iteration 5 — the Mantua score: which registered model version may
 * be shown, that the switch (a null score model) leaves the slot's answer
 * alone, and that the edge is one calculation.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mantuaScore, SCORE_MODEL, scoreModelOf, scoreServing } from "./score-model.ts";
import { SLOT } from "./slot-read.ts";
import type { ModelEntry, Replayed } from "./types.ts";

const entry = (version: string, state: ModelEntry["state"], model = SCORE_MODEL): ModelEntry => ({
  slot: SLOT,
  model,
  version,
  state,
  frozenHash: null,
  since: "2026-11-20T00:00:00.000Z",
});
const log = (...models: ModelEntry[]): Replayed => ({ models, slots: new Map() });

describe("the Mantua score model", () => {
  it("is the registered shadow version of the quarterback-aware model", () => {
    assert.deepEqual(
      scoreModelOf(log(entry("x", "production", "v_fix_structural"), entry("a", "shadow"))),
      { model: SCORE_MODEL, version: "a" },
    );
  });

  it("is still shown after a promotion", () => {
    assert.deepEqual(scoreModelOf(log(entry("a", "production"))), {
      model: SCORE_MODEL,
      version: "a",
    });
  });

  it("is never a retired or development version", () => {
    assert.equal(scoreModelOf(log(entry("a", "retired"), entry("b", "development"))), null);
  });

  it("takes the latest registered version when two are live", () => {
    assert.equal(scoreModelOf(log(entry("a", "shadow"), entry("b", "shadow")))?.version, "b");
  });

  it("ignores another slot", () => {
    assert.equal(scoreModelOf(log({ ...entry("a", "shadow"), slot: "other" })), null);
  });
});

describe("what the analysis serves", () => {
  const ref = { model: SCORE_MODEL, version: "a" };
  it("is the slot's own answer while the switch is off", () => {
    assert.equal(scoreServing("market consensus", null), "market consensus");
  });
  it("is the score model with the switch on, also under the kill switch", () => {
    assert.deepEqual(scoreServing("market consensus", ref), ref);
  });
});

describe("the edge", () => {
  it("is Mantua minus the market, in points to one decimal", () => {
    assert.deepEqual(mantuaScore(6410, 6080), {
      probabilityBps: 6410,
      marketBps: 6080,
      edgeBps: 330,
      edgePoints: 3.3,
    });
    assert.equal(mantuaScore(4000, 4580).edgePoints, -5.8);
  });
  it("is unknown without a market price", () => {
    assert.deepEqual(mantuaScore(6410, null), {
      probabilityBps: 6410,
      marketBps: null,
      edgeBps: null,
      edgePoints: null,
    });
  });
});
