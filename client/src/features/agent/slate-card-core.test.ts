import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzePrompt,
  assessmentTone,
  factorStateLabel,
  gapLabel,
  paperTradePrompt,
  pctOf,
  priorityTone,
  referenceLabel,
} from "./slate-card-core.ts";

describe("slate card helpers (Task 110)", () => {
  it("formats gaps with a sign and unknowns as a dash", () => {
    assert.equal(gapLabel(16.3), "+16.3");
    assert.equal(gapLabel(-29.1), "−29.1");
    assert.equal(gapLabel(0), "0.0");
    assert.equal(gapLabel(null), "—");
    assert.equal(pctOf(7820), "78.2%");
    assert.equal(pctOf(null), "—");
  });
  it("no assessment tone reads as go: audits and research warn, monitor and paper are neutral-positive", () => {
    assert.equal(assessmentTone("Audit forecast"), "warn");
    assert.equal(assessmentTone("Research further"), "warn");
    assert.equal(assessmentTone("Paper trade"), "up");
    assert.equal(assessmentTone("Pass"), "neutral");
    assert.equal(priorityTone("High"), "warn");
    assert.equal(priorityTone(null), "neutral");
  });
  it("prompts name the matchup and keep paper trading simulated", () => {
    assert.equal(analyzePrompt("Cardinals @ Seahawks"), "Analyze Cardinals @ Seahawks in depth.");
    assert.match(
      paperTradePrompt("Commanders", "Rams @ Commanders"),
      /^Paper trade \$25 on Commanders/,
    );
    assert.match(
      paperTradePrompt("Commanders", "Rams @ Commanders"),
      /Do not execute any real trade/,
    );
    assert.equal(referenceLabel("book"), "Book");
    assert.equal(factorStateLabel("interpreted"), "model");
  });
});

describe("Polymarket helpers (Task 111)", async () => {
  const { hasPolymarket, polymarketPrompt, usdShort } = await import("./slate-card-core.ts");
  it("formats liquidity and detects a Polymarket scan", () => {
    assert.equal(usdShort(434352.4), "$434k");
    assert.equal(usdShort(3_065_442), "$3.1M");
    assert.equal(usdShort(850), "$850");
    assert.equal(usdShort(null), "—");
    const header = {
      title: "",
      dateLabel: "",
      dataCheckedAt: "",
      dataAsOf: null,
      counts: { scheduled: 0, live: 0, completed: 0, postponed: 0 },
      mantuaMarketsOpen: 0,
    };
    assert.equal(hasPolymarket({ header }), false);
    assert.equal(hasPolymarket({ header: { ...header, polymarketMatched: 0 } }), true);
    assert.match(
      polymarketPrompt("Cardinals @ Seahawks"),
      /^What does Polymarket say about Cardinals @ Seahawks/,
    );
  });
});
