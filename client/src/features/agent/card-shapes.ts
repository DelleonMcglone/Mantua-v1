/**
 * Task 117 — what each Agent-chat card needs from its tool result.
 *
 * One spec per tool, read off the card's own code: the containers it maps
 * or indexes, and the numbers and strings it calls a method on. A value a
 * card only prints is not listed: a missing one prints nothing and does
 * not throw, and a stricter spec would hide a card that works. Paths and
 * types are shape-check.ts's. Keep a spec in step with its card.
 */
import { RESEARCH_SHAPES } from "./card-shapes-research.ts";
import type { ShapeSpec } from "./shape-check.ts";

export { ANALYSIS, BRIEF } from "./card-shapes-research.ts";

const BALANCES: ShapeSpec = { balances: "array", "balances[].usdValue": "number??" };
// A pending trade has no hash yet: the receipt case draws that state itself.
const TRADE: ShapeSpec = { txHash: "string??", explorer: "string??" };

/** Tool name → the parts its card cannot draw without. */
export const CARD_SHAPES: Readonly<Partial<Record<string, ShapeSpec>>> = {
  ...RESEARCH_SHAPES,
  mantua_simulate_trade: {
    blockers: "array",
    market: "object??",
    estimate: "object??",
    fees: "object??",
    position: "object",
    "position.exposureUsd": "number?",
    walletPolicy: "object",
    "walletPolicy.remainingTodayUsd": "number",
  },
  mantua_paper_trade: {
    fill: "object??",
    "fill.usdc": "number",
    "fill.contracts": "number",
    "fill.fillPriceBps": "number",
    "fill.feeUsdc": "number",
    "fill.priceImpactBps": "number?",
    "fill.payoutIfWinUsdc": "number?",
    "fill.probabilityBps": "number?",
    portfolio: "object??",
    "portfolio.cashUsdc": "number",
    "portfolio.equityUsdc": "number",
    "portfolio.paperBudgetRemainingTodayUsd": "number",
  },
  mantua_get_paper_portfolio: {
    portfolio: "object??",
    "portfolio.startingUsdc": "number",
    "portfolio.cashUsdc": "number",
    analytics: "object??",
    "analytics.equityUsdc": "number",
    "analytics.returnPct": "number",
    "analytics.realizedPnlUsdc": "number",
    "analytics.unrealizedPnlUsdc": "number",
    "analytics.winRate": "number?",
    "analytics.maxDrawdownUsdc": "number",
    positions: "array??",
    // Each is read on open rows or on closed rows only.
    "positions[].contracts": "number??",
    "positions[].unrealizedPnlUsdc": "number??",
    "positions[].realizedPnlUsdc": "number??",
  },
  mantua_preview_action: { tool: "string" },
  mantua_execute_trade: TRADE,
  mantua_sell_position: TRADE,
  mantua_simulate_basket: {
    legs: "array",
    "legs[].blockers": "array",
    "legs[].contracts": "number?",
  },
  mantua_execute_basket: { legs: "array", "legs[].status": "string??" },
  mantua_compare_markets: {
    rows: "array??",
    "rows[].priceBps": "number??",
    "rows[].moveTodayPoints": "number?",
  },
  mantua_daily_brief: {
    wallet: "object",
    "wallet.usdcBalance": "number",
    "wallet.remainingTodayUsd": "number",
    "wallet.dailyCapUsd": "number",
    positions: "object",
    "positions.valueUsd": "number",
    "positions.pnlUsd": "number",
    performance: "object",
    "performance.realizedPnlUsd": "number",
    "performance.winRate": "number?",
    policy: "object??",
    "policy.maxStakePerTradeUsd": "number",
    markets: "object",
    "markets.live": "array",
    "markets.live[].matchup": "string??",
    "markets.upcoming": "array",
    "markets.upcoming[].matchup": "string??",
  },
  mantua_get_performance: {
    totals: "object",
    "totals.realizedPnlUsd": "number",
    "totals.winRate": "number?",
    "totals.openCostUsd": "number",
  },
  mantua_get_portfolio: {
    ...BALANCES,
    marketTotals: "object",
    "marketTotals.valueUsd": "number",
    "marketTotals.pnlUsd": "number",
  },
  mantua_search_markets: { rows: "array", "rows[].status": "string" },
  send: { to: "string", txHash: "string" },
  get_portfolio: BALANCES,
  manage_wallet: { address: "string" },
  get_user_wallet: { balances: "array??", "balances[].usdValue": "number??" },
};
