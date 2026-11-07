import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_POSITION,
  PAPER_FLOOR_USDC,
  applyBuy,
  applySell,
  checkAgentPaperTrade,
  outcomeFromScore,
  paperAnalytics,
  paperTradability,
  poolFill,
  referenceFill,
  settlePosition,
  startingCapital,
  validatePaperAmount,
  valuePosition,
  type PaperPositionView,
} from "./paper-core.ts";

const view = (over: Partial<PaperPositionView>): PaperPositionView => ({
  id: "p1",
  providerEventId: "1",
  league: "nfl",
  outcomeIndex: 0,
  outcomeLabel: "Home to win",
  eventStartsAt: "2026-11-08T18:00:00.000Z",
  marketId: null,
  contracts: 0,
  costUsdc: 0,
  entryPriceBps: null,
  status: "open",
  realizedPnlUsdc: 0,
  won: null,
  settlementUsdc: null,
  settledAt: null,
  markBps: null,
  markSource: null,
  markValueUsdc: null,
  unrealizedPnlUsdc: null,
  payoutIfWinUsdc: 0,
  ...over,
});

describe("starting capital (D-145)", () => {
  it("snapshots the wallet when it holds at least the floor", () => {
    assert.deepEqual(startingCapital(250), { startingUsdc: 250, source: "wallet" });
    assert.deepEqual(startingCapital(100), { startingUsdc: 100, source: "wallet" });
  });
  it("uses the floor below it, including an empty or unknown wallet", () => {
    assert.deepEqual(startingCapital(12.5), { startingUsdc: PAPER_FLOOR_USDC, source: "floor" });
    assert.deepEqual(startingCapital(0), { startingUsdc: PAPER_FLOOR_USDC, source: "floor" });
    assert.deepEqual(startingCapital(null), { startingUsdc: PAPER_FLOOR_USDC, source: "floor" });
  });
});

describe("tradability mirrors the hook's window", () => {
  const kickoff = Date.parse("2026-11-08T18:00:00Z");
  it("is open before and during the game", () => {
    assert.equal(
      paperTradability(
        { status: "scheduled", startsAtMs: kickoff, priceBps: 6200 },
        kickoff - 3600e3,
      ).ok,
      true,
    );
    assert.equal(
      paperTradability(
        { status: "in_progress", startsAtMs: kickoff, priceBps: 6200 },
        kickoff + 3600e3,
      ).ok,
      true,
    );
  });
  it("closes on final, void statuses, the 12 h backstop, a missing game or price", () => {
    const closed = paperTradability(
      { status: "final", startsAtMs: kickoff, priceBps: 6200 },
      kickoff,
    );
    assert.equal(closed.ok ? null : closed.code, "closed");
    const late = paperTradability(
      { status: "in_progress", startsAtMs: kickoff, priceBps: 6200 },
      kickoff + 12 * 3600e3 + 1,
    );
    assert.equal(late.ok, false);
    const none = paperTradability(null, kickoff);
    assert.equal(none.ok ? null : none.code, "unknown_event");
    const unpriced = paperTradability(
      { status: "scheduled", startsAtMs: kickoff, priceBps: null },
      kickoff,
    );
    assert.equal(unpriced.ok ? null : unpriced.code, "unpriced");
  });
});

describe("reference fill — the hook's ceiling fee, no impact", () => {
  it("buys $25 at 62¢: fee 0.70% × (1 − 0.62) of the gross, contracts from the net", () => {
    const f = referenceFill("buy", 25, 6200);
    assert.equal(f.usdc, 25);
    // 25 × 0.007 × 0.38 = 0.0665
    assert.equal(f.feeUsdc, 0.0665);
    assert.equal(f.contracts, Math.round(((25 - 0.0665) / 0.62) * 1e6) / 1e6);
    assert.ok(f.contracts < 25 / 0.62, "the fee costs contracts");
    assert.ok(f.fillPriceBps > 6200 && f.fillPriceBps < 6230, "all-in price just above the line");
  });
  it("sells contracts at the line, fee on the gross proceeds", () => {
    const f = referenceFill("sell", 10, 6200);
    assert.equal(f.contracts, 10);
    assert.equal(f.feeUsdc, Math.round(6.2 * 0.007 * 0.38 * 1e6) / 1e6);
    assert.equal(f.usdc, Math.round((6.2 - f.feeUsdc) * 1e6) / 1e6);
    assert.ok(f.fillPriceBps < 6200);
  });
});

describe("pool fill — the real quoter's numbers", () => {
  it("reads the raw amounts into human units and the all-in price", () => {
    const f = poolFill("buy", "25000000", "39500000", "66500");
    assert.equal(f.usdc, 25);
    assert.equal(f.contracts, 39.5);
    assert.equal(f.feeUsdc, 0.0665);
    assert.equal(f.fillPriceBps, Math.round((25 / 39.5) * 10_000));
    const s = poolFill("sell", "10000000", "6100000", "16000");
    assert.equal(s.contracts, 10);
    assert.equal(s.usdc, 6.1);
    assert.equal(s.fillPriceBps, 6100);
  });
});

describe("position arithmetic — average cost", () => {
  it("accumulates buys and realises a proportional sell", () => {
    let pos = applyBuy(EMPTY_POSITION, { usdc: 25, contracts: 40, feeUsdc: 0, fillPriceBps: 6250 });
    pos = applyBuy(pos, { usdc: 15, contracts: 20, feeUsdc: 0, fillPriceBps: 7500 });
    assert.equal(pos.contracts, 60);
    assert.equal(pos.costUsdc, 40);
    // Sell half at 80¢ → proceeds 24, basis out 20, realised +4.
    pos = applySell(pos, { usdc: 24, contracts: 30, feeUsdc: 0, fillPriceBps: 8000 });
    assert.equal(pos.contracts, 30);
    assert.equal(pos.costUsdc, 20);
    assert.equal(pos.realizedPnlUsdc, 4);
    assert.equal(pos.status, "open");
    // Sell the rest at 50¢ → proceeds 15, basis 20, realised −5 → −1 total, closed.
    pos = applySell(pos, { usdc: 15, contracts: 30, feeUsdc: 0, fillPriceBps: 5000 });
    assert.equal(pos.contracts, 0);
    assert.equal(pos.costUsdc, 0);
    assert.equal(pos.realizedPnlUsdc, -1);
    assert.equal(pos.status, "closed");
  });
  it("refuses to sell more than is held", () => {
    const pos = applyBuy(EMPTY_POSITION, {
      usdc: 25,
      contracts: 40,
      feeUsdc: 0,
      fillPriceBps: 6250,
    });
    assert.throws(() =>
      applySell(pos, { usdc: 30, contracts: 41, feeUsdc: 0, fillPriceBps: 7300 }),
    );
  });
});

describe("settlement — the market's rules", () => {
  const pos = applyBuy(EMPTY_POSITION, { usdc: 25, contracts: 40, feeUsdc: 0, fillPriceBps: 6250 });
  it("a win pays $1 per contract, a loss nothing, a void 50¢", () => {
    const win = settlePosition(pos, { won: true });
    assert.equal(win.settlementUsdc, 40);
    assert.equal(win.state.realizedPnlUsdc, 15);
    assert.equal(win.state.status, "settled");
    assert.equal(win.won, true);
    const loss = settlePosition(pos, { won: false });
    assert.equal(loss.settlementUsdc, 0);
    assert.equal(loss.state.realizedPnlUsdc, -25);
    const voided = settlePosition(pos, { voided: true });
    assert.equal(voided.settlementUsdc, 20);
    assert.equal(voided.state.realizedPnlUsdc, -5);
    assert.equal(voided.state.status, "voided");
    assert.equal(voided.won, null);
  });
  it("derives the outcome from the final score, tie → void, not final → null", () => {
    assert.deepEqual(outcomeFromScore(0, { status: "final", homeScore: 24, awayScore: 17 }), {
      won: true,
    });
    assert.deepEqual(outcomeFromScore(1, { status: "final", homeScore: 24, awayScore: 17 }), {
      won: false,
    });
    assert.deepEqual(outcomeFromScore(0, { status: "final", homeScore: 20, awayScore: 20 }), {
      voided: true,
    });
    assert.deepEqual(
      outcomeFromScore(0, { status: "postponed", homeScore: null, awayScore: null }),
      {
        voided: true,
      },
    );
    assert.equal(outcomeFromScore(0, { status: "in_progress", homeScore: 7, awayScore: 3 }), null);
    assert.equal(outcomeFromScore(0, { status: "final", homeScore: null, awayScore: 3 }), null);
  });
});

describe("valuation and analytics", () => {
  it("marks an open position and reports P&L, win rate, return and drawdown", () => {
    const open = valuePosition(
      view({ id: "a", contracts: 40, costUsdc: 25, entryPriceBps: 6250 }),
      { bps: 7000, source: "reference" },
    );
    assert.equal(open.markValueUsdc, 28);
    assert.equal(open.unrealizedPnlUsdc, 3);
    assert.equal(open.payoutIfWinUsdc, 40);
    const unmarked = valuePosition(view({ id: "u", contracts: 10, costUsdc: 6 }), null);
    assert.equal(unmarked.markValueUsdc, null);
    assert.equal(unmarked.unrealizedPnlUsdc, null);
    const won = view({
      id: "w",
      status: "settled",
      won: true,
      realizedPnlUsdc: 15,
      settlementUsdc: 40,
      settledAt: "2026-11-01T00:00:00.000Z",
    });
    const lost = view({
      id: "l",
      status: "settled",
      won: false,
      realizedPnlUsdc: -25,
      settlementUsdc: 0,
      settledAt: "2026-11-02T00:00:00.000Z",
    });
    const voided = view({
      id: "v",
      status: "voided",
      realizedPnlUsdc: -5,
      settlementUsdc: 20,
      settledAt: "2026-11-03T00:00:00.000Z",
    });
    // Starting 250; cash after the fills and settlements: 250 − 25 − 6 − 25 − 25 − 25 + 40 + 0 + 20 = 204.
    const a = paperAnalytics(
      { startingUsdc: 250, cashUsdc: 204 },
      [open, unmarked, won, lost, voided],
      [
        { positionId: "w", agentProbabilityBps: 7000, direction: "buy", createdAt: "x" },
        { positionId: "l", agentProbabilityBps: 6000, direction: "buy", createdAt: "x" },
        { positionId: "a", agentProbabilityBps: 6500, direction: "buy", createdAt: "x" },
        { positionId: "u", agentProbabilityBps: null, direction: "buy", createdAt: "x" },
      ],
    );
    assert.equal(a.openValueUsdc, 34, "unknown mark counts at cost");
    assert.equal(a.equityUsdc, 238);
    assert.equal(a.realizedPnlUsdc, -15);
    assert.equal(a.unrealizedPnlUsdc, 3);
    assert.equal(a.totalPnlUsdc, -12);
    assert.equal(a.returnPct, -4.8);
    assert.equal(a.openPositions, 2);
    assert.equal(a.wins, 1);
    assert.equal(a.losses, 1);
    assert.equal(a.voided, 1);
    assert.equal(a.winRate, 50);
    // Realised curve: +15 → −10 → −15; peak 15, trough −15 → drawdown 30.
    assert.equal(a.maxDrawdownUsdc, 30);
    // Brier over the two decided positions with a recorded probability:
    // (0.7 − 1)² = 0.09, (0.6 − 0)² = 0.36 → 0.225.
    assert.deepEqual(a.agentBrier, { n: 2, score: 0.225 });
    assert.equal(a.fills, 4);
    assert.match(a.disclaimer, /Simulated/);
  });
  it("an empty portfolio reports zeros and no win rate", () => {
    const a = paperAnalytics({ startingUsdc: 100, cashUsdc: 100 }, [], []);
    assert.equal(a.equityUsdc, 100);
    assert.equal(a.returnPct, 0);
    assert.equal(a.winRate, null);
    assert.equal(a.agentBrier, null);
  });
});

describe("agent limits — code decides", () => {
  const policy = { enabled: true, maxStakePerTradeUsd: 25, dailyBudgetUsd: 100 };
  it("allows a buy inside the limits with a thesis", () => {
    assert.equal(
      checkAgentPaperTrade(policy, {
        direction: "buy",
        usdc: 25,
        spentTodayUsd: 50,
        thesis: "Form and injuries favour the home side.",
      }),
      null,
    );
  });
  it("refuses when disabled, without a thesis, over the per-trade limit or the daily budget", () => {
    const thesis = "Form and injuries favour the home side.";
    assert.match(
      checkAgentPaperTrade(
        { ...policy, enabled: false },
        { direction: "buy", usdc: 5, spentTodayUsd: 0, thesis },
      ) ?? "",
      /switched off/,
    );
    assert.match(
      checkAgentPaperTrade(policy, { direction: "buy", usdc: 5, spentTodayUsd: 0, thesis: "ok" }) ??
        "",
      /thesis/,
    );
    assert.match(
      checkAgentPaperTrade(policy, { direction: "buy", usdc: 26, spentTodayUsd: 0, thesis }) ?? "",
      /Per-trade/,
    );
    assert.match(
      checkAgentPaperTrade(policy, { direction: "buy", usdc: 25, spentTodayUsd: 80, thesis }) ?? "",
      /Daily paper budget/,
    );
  });
  it("sells are exits: no stake limits, thesis still required", () => {
    assert.equal(
      checkAgentPaperTrade(policy, {
        direction: "sell",
        usdc: 500,
        spentTodayUsd: 100,
        thesis: "Taking the paper profit before the half.",
      }),
      null,
    );
  });
});

describe("amount validation", () => {
  it("bounds buys and rejects nonsense", () => {
    assert.equal(validatePaperAmount("buy", 25), null);
    assert.match(validatePaperAmount("buy", 0.5) ?? "", /smallest/);
    assert.match(validatePaperAmount("buy", 10_001) ?? "", /largest/);
    assert.match(validatePaperAmount("sell", -1) ?? "", /positive/);
    assert.match(validatePaperAmount("buy", Number.NaN) ?? "", /positive/);
    assert.equal(validatePaperAmount("sell", 0.25), null);
  });
});
