import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_ELAPSED_MS, parseUsageEvent, summarizeUsage } from "./usage-core.ts";

describe("usage events", () => {
  it("accepts only a listed name and surface", () => {
    assert.deepEqual(parseUsageEvent({ name: "agent_manage", surface: "phone" }), {
      name: "agent_manage",
      surface: "phone",
      elapsedMs: null,
    });
    assert.equal(parseUsageEvent({ name: "what did the user type", surface: "phone" }), null);
    assert.equal(parseUsageEvent({ name: "agent_manage", surface: "tablet" }), null);
    assert.equal(parseUsageEvent(null), null);
    assert.equal(parseUsageEvent("agent_manage"), null);
  });

  it("keeps nothing else from the body", () => {
    const parsed = parseUsageEvent({
      name: "ask_message_research",
      surface: "desktop",
      message: "analyze the Eagles",
      wallet: "0xabc",
    });
    assert.deepEqual(Object.keys(parsed ?? {}).sort(), ["elapsedMs", "name", "surface"]);
  });

  it("rounds and caps the elapsed time, and refuses a bad one", () => {
    const at = (elapsedMs: unknown) =>
      parseUsageEvent({ name: "ask_first_open", surface: "desktop", elapsedMs });
    assert.equal(at(4200.6)?.elapsedMs, 4201);
    assert.equal(at(9e9)?.elapsedMs, MAX_ELAPSED_MS);
    assert.equal(at(-1), null);
    assert.equal(at("4200"), null);
    assert.equal(at(Number.NaN), null);
  });

  it("summarizes counts, the time to first open and research to trade", () => {
    const row = (name: string, surface = "desktop", elapsedMs: number | null = null) => ({
      name,
      surface,
      elapsedMs,
    });
    const summary = summarizeUsage(
      [
        row("ask_first_open", "desktop", 4000),
        row("ask_first_open", "phone", 20_000),
        row("ask_first_open", "phone", 8000),
        row("ask_first_open", "phone", null),
        row("trade_submitted"),
        row("trade_submitted"),
        row("trade_after_research"),
        row("not_a_name"),
      ],
      30,
    );
    const first = summary.counts.find((c) => c.name === "ask_first_open");
    assert.deepEqual(first, { name: "ask_first_open", total: 4, desktop: 1, phone: 3 });
    assert.deepEqual(summary.firstOpen, { samples: 3, medianMs: 8000, within15s: 2 });
    assert.deepEqual(summary.researchToTrade, { trades: 2, afterResearch: 1, share: 0.5 });
  });

  it("says nothing it has no data for", () => {
    const summary = summarizeUsage([], 7);
    assert.equal(summary.firstOpen.medianMs, null);
    assert.equal(summary.researchToTrade.share, null);
    assert.ok(summary.counts.every((c) => c.total === 0));
  });
});
