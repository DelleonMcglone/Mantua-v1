/**
 * Task 117 — card verdicts: draw a complete result, say nothing for a
 * result that is not "ok", and flag one that claims to be fine but is
 * missing a part its card needs.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { cardVerdict } from "./card-check.ts";
import { CARD_SHAPES } from "./card-shapes.ts";

const DRAW = { draw: true };
const venues = (over: Record<string, unknown> = {}) => ({
  status: "ok",
  league: "nfl",
  venues: ["polymarket"],
  venueNotes: {},
  games: [
    {
      polymarket: { comparison: "pregame", gapVsBookPoints: 1.5 },
      kalshi: null,
      venueGapPoints: null,
    },
  ],
  unmatched: [],
  notes: [],
  ...over,
});

void describe("cardVerdict", () => {
  void it("draws a complete result", () => {
    assert.deepEqual(cardVerdict("mantua_prediction_market_prices", venues()), DRAW);
    assert.deepEqual(cardVerdict("mantua_compare_markets", { rows: [] }), DRAW);
    assert.deepEqual(cardVerdict("mantua_compare_markets", {}), DRAW);
    assert.deepEqual(cardVerdict("mantua_get_paper_portfolio", { portfolio: null }), DRAW);
    assert.deepEqual(cardVerdict("mantua_paper_trade", { placed: false, reason: "closed" }), DRAW);
  });

  void it("flags the result that crashed the panel: ok, but no venues list", () => {
    const { venues: _dropped, ...broken } = venues();
    assert.deepEqual(cardVerdict("mantua_prediction_market_prices", broken), {
      draw: false,
      show: "unreadable",
      path: "venues",
    });
    const badQuote = venues({
      games: [{ polymarket: { gapVsBookPoints: 1 }, venueGapPoints: null }],
    });
    assert.equal(
      (cardVerdict("mantua_prediction_market_prices", badQuote) as { path: string }).path,
      "games[].polymarket.comparison",
    );
  });

  void it("says nothing for a result that is not ok", () => {
    assert.deepEqual(cardVerdict("mantua_slate_intelligence", { status: "unknown_league" }), {
      draw: false,
      show: "nothing",
    });
    assert.deepEqual(cardVerdict("mantua_search_markets", { status: "unavailable" }), {
      draw: false,
      show: "nothing",
    });
  });

  void it("flags a result that is not an object at all", () => {
    assert.equal(cardVerdict("mantua_get_performance", null).draw, false);
    assert.equal(cardVerdict("get_portfolio", "7-3").draw, false);
    assert.equal(
      cardVerdict("mantua_get_performance", { totals: { realizedPnlUsd: "4" } }).draw,
      false,
    );
  });

  void it("checks an analysis by the card it will draw: the brief, else the estimator's", () => {
    const analysis = {
      probabilityBps: 6000,
      discrepancyBps: null,
      evidence: [],
      riskFactors: [],
      suggestedAction: { kind: "hold" },
    };
    assert.deepEqual(cardVerdict("mantua_analyze_market", { status: "ok", analysis }), DRAW);
    assert.equal(
      (
        cardVerdict("mantua_analyze_market", { status: "ok", brief: { status: "pregame" } }) as {
          path: string;
        }
      ).path,
      "brief.snapshot",
    );
    // The dossier card reads only the brief's decision.
    const dossier = { status: "ok", questions: [], notes: [], brief: { decision: {} } };
    assert.deepEqual(cardVerdict("mantua_research_further", dossier), DRAW);
    assert.equal(
      (cardVerdict("mantua_research_further", { ...dossier, brief: {} }) as { path: string }).path,
      "brief.decision",
    );
  });

  void it("is never stricter than the card: optional parts may be absent", () => {
    // The Confirm card: no estimate, fees or market is still a preview with its blockers.
    const blocked = {
      executable: false,
      blockers: ["Market is frozen."],
      position: { afterRaw: "0", exposureUsd: null },
      walletPolicy: { remainingTodayUsd: 50 },
    };
    assert.deepEqual(cardVerdict("mantua_simulate_trade", blocked), DRAW);
    // A trade submitted but not yet confirmed has no hash.
    const pending = { status: "pending", txHash: null, explorer: null };
    assert.deepEqual(cardVerdict("mantua_execute_trade", pending), DRAW);
    assert.deepEqual(cardVerdict("mantua_sell_position", { txHash: "0xabc" }), DRAW);
    const row = { priority: "High", polymarket: null };
    const slate = {
      status: "ok",
      header: { counts: {} },
      overview: [row],
      topMatchups: [{ whyDisagree: [] }],
      otherGames: [],
      live: [],
      completed: [],
      takeaway: {},
      followUps: [],
      notes: [],
    };
    assert.deepEqual(cardVerdict("mantua_slate_intelligence", slate), DRAW);
  });

  void it("flags a null entry in a list its card reads into", () => {
    assert.equal(
      (cardVerdict("mantua_simulate_basket", { legs: [null] }) as { path: string }).path,
      "legs[].blockers",
    );
    assert.equal(cardVerdict("get_portfolio", { balances: [null] }).draw, false);
    assert.equal(
      cardVerdict("get_portfolio", { balances: [{ symbol: "USDC", usdValue: "12" }] }).draw,
      false,
    );
  });

  void it("draws tools it has no spec for exactly as before", () => {
    assert.deepEqual(cardVerdict("some_future_tool", null), DRAW);
    assert.ok(Object.keys(CARD_SHAPES).length >= 19);
  });
});
