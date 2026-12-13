import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analysisCard,
  dailyBriefCard,
  paperPortfolioCard,
  paperTradeCard,
  simulationCard,
} from "./agent-cards.ts";

void describe("simulationCard", () => {
  const base = {
    executable: true,
    blockers: [],
    direction: "buy" as const,
    amountRaw: "10000000",
    providerEventId: "401",
    outcomeIndex: 0 as const,
    market: { tradability: "open", league: "nfl", impliedProbabilityBps: 6000 },
    estimate: {
      amountIn: "10000000",
      amountOut: "16000000",
      amountOutMinimum: "15840000",
      effectivePriceBps: 6250,
      priceImpactBps: 250,
    },
    fees: { feeUsdcRaw: "0", feePips: 0, playoffs: false },
    position: { afterRaw: "16000000", exposureUsd: 10 },
    walletPolicy: { ok: true, reason: null, remainingTodayUsd: 90 },
    marketPolicy: { ok: true, reason: null },
  };

  void it("shapes an executable buy with a confirm offer", () => {
    const c = simulationCard(base);
    assert.equal(c.title, "Buy $10.00 of home YES");
    assert.equal(c.canConfirm, true);
    assert.deepEqual(c.rows[0], { label: "You receive", value: "~16.00 YES (min 15.84)" });
    assert.deepEqual(c.rows[1], { label: "Effective price", value: "62.5% (market 60.0%)" });
    assert.deepEqual(c.rows.at(-1), { label: "Cap remaining today", value: "$90.00" });
  });

  void it("withholds confirm and lists blockers when not executable", () => {
    const c = simulationCard({
      ...base,
      executable: false,
      blockers: ["Daily cap: …"],
      estimate: null,
    });
    assert.equal(c.canConfirm, false);
    assert.deepEqual(c.blockers, ["Daily cap: …"]);
    assert.equal(
      c.rows.some((r) => r.label === "You receive"),
      false,
    );
  });
});

void describe("analysisCard / dailyBriefCard", () => {
  void it("summarises the estimate against the market", () => {
    const c = analysisCard({
      team: "Atlanta Falcons",
      opponent: "New Orleans Saints",
      side: "home",
      market: { impliedProbabilityBps: 5500, liquidityUsdc: 2500 },
      analysis: {
        probabilityBps: 7583,
        discrepancyBps: 2083,
        confidence: "high",
        evidence: [{ factor: "venue", detail: "at home", effectBps: 250 }],
        riskFactors: ["thin pool"],
        suggestedAction: { kind: "consider_buy_yes", rationale: "" },
      },
    });
    assert.equal(c.headline, "Estimate 75.8% · market 55.0% · +20.8 pts · high confidence");
    assert.equal(c.action, "Looks cheap — consider buying YES");
    assert.deepEqual(c.evidence[0], { label: "venue", value: "+2.5 · at home" });
  });

  void it("lays out the brief rows", () => {
    const c = dailyBriefCard({
      wallet: { usdcBalance: 120.5, dailyCapUsd: 100, spentTodayUsd: 10, remainingTodayUsd: 90 },
      positions: { count: 2, valueUsd: 31.2, pnlUsd: -1.5 },
      performance: { realizedPnlUsd: 3.5, winRate: 0.5, wins: 1, losses: 1 },
      policy: { status: "active", maxStakePerTradeUsd: 25 },
      markets: {
        live: [{ matchup: "NO @ ATL", homeWinProbabilityBps: 6600, status: "live" }],
        upcoming: [],
      },
    });
    assert.equal(c.rows[0]?.value, "$120.50 USDC · $90.00 of $100.00 cap left today");
    assert.equal(c.rows[2]?.value, "+$3.50 realized · 50% win rate (1-1)");
    assert.deepEqual(c.markets[0], { label: "LIVE", value: "NO @ ATL · home 66.0%" });
  });
});

describe("paperTradeCard (Task 109)", () => {
  it("names the price source, the fee and the payout, and carries the thesis", () => {
    const c = paperTradeCard({
      placed: true,
      fill: {
        direction: "buy",
        outcomeLabel: "Browns to win",
        matchup: "Steelers at Browns",
        usdc: 25,
        contracts: 40.21,
        fillPriceBps: 6217,
        referencePriceBps: 6200,
        feeUsdc: 0.0665,
        fillSource: "reference",
        priceImpactBps: null,
        payoutIfWinUsdc: 40.21,
        thesis: "Home form and a healthy line.",
        probabilityBps: 6800,
      },
      portfolio: {
        startingUsdc: 250,
        cashUsdc: 225,
        equityUsdc: 250,
        openPositions: 1,
        paperBudgetRemainingTodayUsd: 75,
      },
    });
    assert.equal(c.title, "Paper buy · $25.00 of Browns to win");
    assert.equal(c.refused, null);
    assert.equal(c.thesis, "Home form and a healthy line.");
    const byLabel = Object.fromEntries(c.rows.map((r) => [r.label, r.value]));
    assert.equal(byLabel["Simulated entry price"], "62.2¢ · reference line, indicative");
    assert.equal(byLabel["Pays if it wins"], "$40.21");
    assert.equal(byLabel["Agent's probability"], "68.0%");
    assert.equal(byLabel["Paper budget left today"], "$75.00");
    assert.equal(byLabel["Price impact"], undefined, "no impact on a reference fill");
  });
  it("with no Mantua market, names the venue that priced the fill and lists the comparable markets", () => {
    const c = paperTradeCard({
      placed: true,
      fill: {
        direction: "buy",
        outcomeLabel: "Buffalo Bills to win",
        matchup: "Miami Dolphins at Buffalo Bills",
        usdc: 24.93,
        contracts: 41,
        fillPriceBps: 6080,
        referencePriceBps: 5950,
        feeUsdc: 0.33,
        fillSource: "venue",
        marketSource: "kalshi",
        marketSourceLabel: "Kalshi",
        externalMarketId: "KXNFLGAME-26DEC20MIABUF",
        estimatedSlippageBps: 50,
        priceImpactBps: null,
        payoutIfWinUsdc: 41,
        potentialNetProfitUsdc: 16.07,
        maxLossUsdc: 24.93,
        thesis: "Bills at home off a bye.",
        probabilityBps: null,
      },
      mantuaMarket: "none",
      comparableMarkets: [
        {
          source: "polymarket",
          label: "Polymarket",
          status: "available",
          yesAskBps: 6200,
          volume: { value: 1_250_000, unit: "usd" },
          allInPriceBps: 6290,
          note: null,
        },
        {
          source: "kalshi",
          label: "Kalshi",
          status: "selected",
          yesAskBps: 6000,
          volume: { value: 84_000, unit: "contracts" },
          allInPriceBps: 6080,
          note: null,
        },
      ],
      sourceNote: "There is no active Mantua market for this game.",
      disclosure: "Illustrative simulation. No real funds are used.",
    });
    const byLabel = Object.fromEntries(c.rows.map((r) => [r.label, r.value]));
    assert.equal(byLabel["Mantua market"], "None active for this game");
    assert.equal(byLabel["Reference market"], "Kalshi · KXNFLGAME-26DEC20MIABUF");
    assert.equal(byLabel["Simulated entry price"], "60.8¢ · Kalshi price");
    assert.equal(byLabel["Estimated slippage"], "0.5¢ from the mid; depth not read");
    assert.equal(byLabel["Potential net profit"], "$16.07");
    assert.equal(byLabel["Maximum loss"], "$24.93");
    assert.deepEqual(c.comparables, [
      {
        label: "Polymarket",
        value: "ask 62.0¢ · $1.3M volume · not used: the other price was better",
      },
      { label: "Kalshi", value: "ask 60.0¢ · 84K contracts traded · priced this fill" },
    ]);
    assert.equal(c.disclosure, "Illustrative simulation. No real funds are used.");
  });
  it("a refused comparable market shows its reason, never a price it did not return", () => {
    const c = paperTradeCard({
      placed: false,
      reason: "This game has no price yet.",
      comparableMarkets: [
        {
          source: "kalshi",
          label: "Kalshi",
          status: "rejected",
          yesAskBps: null,
          volume: null,
          allInPriceBps: null,
          note: "Kalshi returned no ask for this team.",
        },
      ],
    });
    assert.deepEqual(c.comparables, [
      { label: "Kalshi", value: "Kalshi returned no ask for this team." },
    ]);
  });
  it("a refusal renders as not recorded with the reason", () => {
    const c = paperTradeCard({ placed: false, reason: "Daily paper budget reached." });
    assert.equal(c.title, "Paper trade not recorded");
    assert.equal(c.refused, "Daily paper budget reached.");
    assert.equal(c.rows.length, 0);
  });
});

describe("paperPortfolioCard (Task 109)", () => {
  it("summarises capital, equity, simulated P&L and the record", () => {
    const c = paperPortfolioCard({
      portfolio: { startingUsdc: 250, cashUsdc: 204, snapshotSource: "wallet" },
      analytics: {
        equityUsdc: 238,
        realizedPnlUsdc: -15,
        unrealizedPnlUsdc: 3,
        totalPnlUsdc: -12,
        returnPct: -4.8,
        openPositions: 2,
        wins: 1,
        losses: 1,
        voided: 1,
        winRate: 50,
        maxDrawdownUsdc: 30,
      },
      positions: [
        {
          outcomeLabel: "Browns to win",
          status: "open",
          contracts: 40,
          costUsdc: 25,
          unrealizedPnlUsdc: 3,
          realizedPnlUsdc: 0,
          won: null,
        },
        {
          outcomeLabel: "Jets to win",
          status: "settled",
          contracts: 0,
          costUsdc: 0,
          unrealizedPnlUsdc: null,
          realizedPnlUsdc: -25,
          won: false,
        },
      ],
    });
    assert.equal(c.empty, false);
    assert.match(c.title, /simulated/);
    const byLabel = Object.fromEntries(c.rows.map((r) => [r.label, r.value]));
    assert.equal(byLabel["Equity"], "$238.00 (-4.8%)");
    assert.equal(byLabel["Simulated P&L"], "−$15.00 realized · +$3.00 open");
    assert.equal(byLabel["Record"], "1-1 (1 void) · 50% · drawdown $30.00");
    assert.equal(c.positions[1]?.value, "settled · lost · −$25.00");
  });
  it("no portfolio is an empty card", () => {
    assert.equal(paperPortfolioCard({ portfolio: null }).empty, true);
  });
});
