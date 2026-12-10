/**
 * Task 116 — history from observed points only.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  marketHistoryAdapter,
  outcomeOfMarket,
  platformHistoryAdapter,
} from "./adapter-history.ts";
import type { ProbabilityHistory, StepLike } from "./visualization-types.ts";

const step = (tool: string, data: unknown): StepLike => ({ id: tool, tool, status: "ok", data });
const history = (points: unknown[]) => ({ status: "ok", marketId: "0xabc", points });
const pt = (capturedAt: string, impliedProbability: unknown) => ({
  capturedAt,
  impliedProbability,
  source: "pool",
});

void describe("marketHistoryAdapter", () => {
  void it("draws every valid capture oldest first, as recorded Mantua pool prices", () => {
    const [v] = marketHistoryAdapter(
      history([
        pt("2026-12-10T01:00:00.000Z", 0.64),
        pt("2026-12-09T01:00:00.000Z", 0.61),
        pt("not a time", 0.7),
        pt("2026-12-09T12:00:00.000Z", 64),
      ]),
      { steps: [] },
    ) as ProbabilityHistory[];
    assert.deepEqual(v.series[0]?.points, [
      { t: "2026-12-09T01:00:00.000Z", price: 0.61 },
      { t: "2026-12-10T01:00:00.000Z", price: 0.64 },
    ]);
    assert.equal(v.series[0]?.mantuaPool, true);
    assert.equal(v.outcome, null);
    assert.match(v.notes[0], /names the market, not the team/);
  });

  void it("keeps a single capture single, and draws nothing without one", () => {
    const [one] = marketHistoryAdapter(history([pt("2026-12-10T01:00:00.000Z", 0.5)]), {
      steps: [],
    }) as ProbabilityHistory[];
    assert.equal(one.series[0]?.points.length, 1);
    assert.deepEqual(marketHistoryAdapter(history([]), { steps: [] }), []);
    assert.deepEqual(marketHistoryAdapter({ status: "unavailable" }, { steps: [] }), []);
  });

  void it("names the team from an analysis or a game read in the same turn", () => {
    const analysis = step("mantua_analyze_market", {
      team: "Philadelphia Eagles",
      market: { marketId: "0xabc" },
    });
    const game = step("get_game", {
      markets: [{ marketId: "0xdef", outcomeLabel: "Dallas Cowboys to win" }],
    });
    const ctx = { steps: [analysis, game] };
    assert.equal(outcomeOfMarket(ctx, "0xabc"), "Philadelphia Eagles");
    assert.equal(outcomeOfMarket(ctx, "0xdef"), "Dallas Cowboys");
    assert.equal(outcomeOfMarket(ctx, "0x000"), null);
    const [v] = marketHistoryAdapter(history([pt("2026-12-10T01:00:00.000Z", 0.5)]), ctx);
    assert.equal(v.title, "Philadelphia Eagles to win: Mantua market price");
  });
});

void describe("platformHistoryAdapter", () => {
  const series = (platform: string, over: Record<string, unknown> = {}) => ({
    platform,
    label: platform,
    status: "ok",
    points: 40,
    from: "2026-12-03T00:00:00.000Z",
    to: "2026-12-10T00:00:00.000Z",
    firstPrice: 0.58,
    lastPrice: 0.64,
    ...over,
  });
  const result = (list: unknown[]) => ({
    status: "ok",
    comparePath: "/?open=compare&q=eagles",
    history: { game: "DAL at PHI", team: "Philadelphia Eagles", series: list },
  });

  void it("draws each platform's first and last observation and links the rest", () => {
    const [v] = platformHistoryAdapter(
      result([
        series("mantua"),
        series("polymarket", { points: 1 }),
        series("kalshi", { status: "no_market", note: "none" }),
      ]),
      { steps: [] },
    ) as ProbabilityHistory[];
    assert.deepEqual(
      v.series.map((s) => [s.key, s.points.length, s.observations, s.mantuaPool]),
      [
        ["mantua_market", 2, 40, true],
        ["polymarket", 1, 1, false],
      ],
    );
    assert.equal(v.link?.path, "/?open=compare&q=eagles");
  });

  void it("draws nothing without the history block, and never follows an outside link", () => {
    assert.deepEqual(platformHistoryAdapter({ status: "ok" }, { steps: [] }), []);
    const outside = { ...result([series("mantua")]), comparePath: "https://example.com/x" };
    const [v] = platformHistoryAdapter(outside, { steps: [] }) as ProbabilityHistory[];
    assert.equal(v.link, null);
    const backslash = { ...result([series("mantua")]), comparePath: "/\\example.com/x" };
    assert.equal(
      (platformHistoryAdapter(backslash, { steps: [] })[0] as ProbabilityHistory).link,
      null,
    );
    const tab = { ...result([series("mantua")]), comparePath: "/\t/example.com/x" };
    assert.equal((platformHistoryAdapter(tab, { steps: [] })[0] as ProbabilityHistory).link, null);
    const slashes = { ...result([series("mantua")]), comparePath: "//example.com/x" };
    assert.equal(
      (platformHistoryAdapter(slashes, { steps: [] })[0] as ProbabilityHistory).link,
      null,
    );
  });
});
