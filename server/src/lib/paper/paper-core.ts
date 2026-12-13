/**
 * Task 109 (D-145) — paper trading, the pure half.
 *
 * A paper portfolio is a simulated book of YES positions priced from the
 * same market the real ticket trades, funded with virtual USDC that was
 * snapshotted from the user's wallet once and never debited from it.
 * Everything that decides a number lives here with no I/O so it is
 * unit-tested: how a fill is priced, how a position's basis moves, how a
 * game's final settles it, what the portfolio is worth and how it has
 * done. The store (`paper-store.ts`) persists; the quote layer
 * (`paper-quote.ts`) supplies prices; the routes and the agent tool call
 * both.
 *
 * Two fill sources, always recorded with the fill:
 *   - `pool`: a Mantua market exists; the fill is the real quoter's
 *     output and the hook's fee for this exact input (what the user's own
 *     ticket would execute), so depth and price impact are real.
 *   - `reference`: no market yet; the sportsbook-derived reference line
 *     prices the fill at the hook's ceiling fee (D-105: rate × (1 − p) of
 *     the gross input) with NO price impact, because no depth exists to
 *     model. The trade simulator (Task 094) makes the same choice. A
 *     reference fill is labelled as such everywhere it is shown.
 */

import { MAX_RATE_PIPS } from "../sports/market-fee.ts";
import type {
  PaperFillSource,
  PaperMarketSource,
  PaperPositionStatus,
  PaperPricingMethod,
} from "../../db/schema/paper.ts";
import { lossBrier } from "../calibration/scores.ts";

export type PaperDirection = "buy" | "sell";

/** Round to the 6-decimal USDC grid. */
export const usdc6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Below this wallet balance the portfolio starts at the floor instead. */
export const PAPER_FLOOR_USDC = 100;
/** The hook's ceiling rate as a fraction of the gross input (70 bps). */
export const REFERENCE_FEE_RATE = MAX_RATE_PIPS / 1_000_000;
/** The market's own backstop: nothing trades 12 h after kickoff (D-103). */
export const PAPER_BACKSTOP_MS = 12 * 60 * 60_000;
export const PAPER_MIN_TRADE_USDC = 1;
export const PAPER_MAX_TRADE_USDC = 10_000;

// ─── Starting capital ────────────────────────────────────────────────────────

/** The snapshot rule: the wallet's USDC, or the floor when it holds less. */
export function startingCapital(walletUsdc: number | null): {
  startingUsdc: number;
  source: "wallet" | "floor";
} {
  if (walletUsdc !== null && Number.isFinite(walletUsdc) && walletUsdc >= PAPER_FLOOR_USDC) {
    return { startingUsdc: usdc6(walletUsdc), source: "wallet" };
  }
  return { startingUsdc: PAPER_FLOOR_USDC, source: "floor" };
}

// ─── Tradability ─────────────────────────────────────────────────────────────

export type PaperTradability =
  | { ok: true }
  | { ok: false; code: "closed" | "unknown_event" | "unpriced"; reason: string };

/**
 * The same window the hook enforces: before and during the game, closed
 * once the game is final, postponed or cancelled, or 12 h after kickoff.
 */
export function paperTradability(
  event: { status: string; startsAtMs: number; priceBps: number | null } | null,
  nowMs: number,
): PaperTradability {
  if (!event) {
    return { ok: false, code: "unknown_event", reason: "No game with that id is on the slate." };
  }
  const s = event.status.toLowerCase();
  if (s === "final" || s === "postponed" || s === "cancelled" || s === "canceled") {
    return {
      ok: false,
      code: "closed",
      reason: `Paper trading is closed for this game — it is ${s}.`,
    };
  }
  if (nowMs > event.startsAtMs + PAPER_BACKSTOP_MS) {
    return {
      ok: false,
      code: "closed",
      reason: "Paper trading is closed for this game — more than 12 hours since kickoff.",
    };
  }
  if (event.priceBps === null) {
    return { ok: false, code: "unpriced", reason: "This game has no price yet." };
  }
  return { ok: true };
}

// ─── Fill pricing ────────────────────────────────────────────────────────────

export interface PaperFillMath {
  /** Virtual USDC spent (buy) or received net of fee (sell). */
  usdc: number;
  contracts: number;
  feeUsdc: number;
  /** All-in average per contract, bps. */
  fillPriceBps: number;
}

/**
 * Reference fill: the hook's ceiling fee on the gross input, no price
 * impact. Buy: `amount` USDC → contracts at p after the fee. Sell:
 * `amount` contracts → USDC at p, fee on the gross proceeds.
 */
export function referenceFill(
  direction: PaperDirection,
  amount: number,
  priceBps: number,
): PaperFillMath {
  const p = priceBps / 10_000;
  const feeFrac = REFERENCE_FEE_RATE * (1 - p);
  if (direction === "buy") {
    const feeUsdc = usdc6(amount * feeFrac);
    const contracts = usdc6((amount - feeUsdc) / p);
    return {
      usdc: usdc6(amount),
      contracts,
      feeUsdc,
      fillPriceBps: contracts > 0 ? Math.round((amount / contracts) * 10_000) : priceBps,
    };
  }
  const gross = amount * p;
  const feeUsdc = usdc6(gross * feeFrac);
  const usdc = usdc6(gross - feeUsdc);
  return {
    usdc,
    contracts: usdc6(amount),
    feeUsdc,
    fillPriceBps: amount > 0 ? Math.round((usdc / amount) * 10_000) : priceBps,
  };
}

/** Pool fill: the real quoter's output and hook fee, in raw 6-dp units. */
export function poolFill(
  direction: PaperDirection,
  amountInRaw: string,
  amountOutRaw: string,
  feeUsdcRaw: string,
): PaperFillMath {
  const amountIn = Number(amountInRaw) / 1e6;
  const amountOut = Number(amountOutRaw) / 1e6;
  const feeUsdc = usdc6(Number(feeUsdcRaw) / 1e6);
  if (direction === "buy") {
    return {
      usdc: usdc6(amountIn),
      contracts: usdc6(amountOut),
      feeUsdc,
      fillPriceBps: amountOut > 0 ? Math.round((amountIn / amountOut) * 10_000) : 10_000,
    };
  }
  return {
    usdc: usdc6(amountOut),
    contracts: usdc6(amountIn),
    feeUsdc,
    fillPriceBps: amountIn > 0 ? Math.round((amountOut / amountIn) * 10_000) : 0,
  };
}

// ─── Position arithmetic ─────────────────────────────────────────────────────

export interface PaperPositionState {
  contracts: number;
  /** Basis of the contracts still held. */
  costUsdc: number;
  realizedPnlUsdc: number;
  status: PaperPositionStatus;
}

export const EMPTY_POSITION: PaperPositionState = {
  contracts: 0,
  costUsdc: 0,
  realizedPnlUsdc: 0,
  status: "open",
};

export function applyBuy(pos: PaperPositionState, fill: PaperFillMath): PaperPositionState {
  return {
    contracts: usdc6(pos.contracts + fill.contracts),
    costUsdc: usdc6(pos.costUsdc + fill.usdc),
    realizedPnlUsdc: pos.realizedPnlUsdc,
    status: "open",
  };
}

/**
 * A sell releases basis in proportion to the contracts sold (average
 * cost); the difference against the net proceeds is realised. Selling the
 * whole balance closes the position.
 */
export function applySell(pos: PaperPositionState, fill: PaperFillMath): PaperPositionState {
  if (fill.contracts > pos.contracts + 1e-9) {
    throw new Error(
      `Cannot sell ${fill.contracts.toFixed(2)} contracts — the paper position holds ${pos.contracts.toFixed(2)}.`,
    );
  }
  const share = pos.contracts > 0 ? fill.contracts / pos.contracts : 0;
  const basisOut = usdc6(pos.costUsdc * share);
  const remaining = usdc6(pos.contracts - fill.contracts);
  const closed = remaining < 1e-6;
  return {
    contracts: closed ? 0 : remaining,
    costUsdc: closed ? 0 : usdc6(pos.costUsdc - basisOut),
    realizedPnlUsdc: usdc6(pos.realizedPnlUsdc + fill.usdc - basisOut),
    status: closed ? "closed" : "open",
  };
}

export interface PaperSettlement {
  won: boolean | null;
  /** Virtual USDC paid back into cash. */
  settlementUsdc: number;
  state: PaperPositionState;
}

/**
 * Settle from the game's final: a winning YES pays 1, a losing one 0, a
 * void (tie, postponed, cancelled) 0.50 per contract — the market's own
 * rules (docs/specs/market-lifecycle.md).
 */
export function settlePosition(
  pos: PaperPositionState,
  outcome: { won: boolean } | { voided: true },
): PaperSettlement {
  const voided = "voided" in outcome;
  const won = voided ? null : outcome.won;
  const perContract = voided ? 0.5 : won ? 1 : 0;
  const settlementUsdc = usdc6(pos.contracts * perContract);
  return {
    won,
    settlementUsdc,
    state: {
      contracts: 0,
      costUsdc: 0,
      realizedPnlUsdc: usdc6(pos.realizedPnlUsdc + settlementUsdc - pos.costUsdc),
      status: voided ? "voided" : "settled",
    },
  };
}

/** The outcome for one side from a final score; null while not final. */
export function outcomeFromScore(
  outcomeIndex: number,
  final: { status: string; homeScore: number | null; awayScore: number | null },
): { won: boolean } | { voided: true } | null {
  const s = final.status.toLowerCase();
  if (s === "postponed" || s === "cancelled" || s === "canceled") return { voided: true };
  if (s !== "final" || final.homeScore === null || final.awayScore === null) return null;
  if (final.homeScore === final.awayScore) return { voided: true };
  const homeWon = final.homeScore > final.awayScore;
  return { won: (outcomeIndex === 0) === homeWon };
}

// ─── Valuation and analytics ─────────────────────────────────────────────────

export interface PaperPositionView {
  id: string;
  providerEventId: string;
  league: string | null;
  outcomeIndex: number;
  outcomeLabel: string;
  eventStartsAt: string;
  marketId: string | null;
  /** Whose price the position is opened, marked and exited at. */
  referenceSource?: PaperMarketSource;
  /** The Polymarket slug or Kalshi event ticker, for a venue position. */
  externalMarketId?: string | null;
  contracts: number;
  costUsdc: number;
  entryPriceBps: number | null;
  status: PaperPositionStatus;
  realizedPnlUsdc: number;
  won: boolean | null;
  settlementUsdc: number | null;
  settledAt: string | null;
  /** Current price of the side, bps, when known (open positions only). */
  markBps: number | null;
  markSource: PaperFillSource | null;
  markValueUsdc: number | null;
  unrealizedPnlUsdc: number | null;
  /** What the position pays if the side wins (contracts × $1). */
  payoutIfWinUsdc: number;
}

export interface PaperFillView {
  id: string;
  positionId: string;
  providerEventId: string;
  outcomeIndex: number;
  outcomeLabel: string;
  direction: PaperDirection;
  usdc: number;
  contracts: number;
  fillPriceBps: number;
  referencePriceBps: number;
  feeUsdc: number;
  fillSource: PaperFillSource;
  marketSource?: PaperMarketSource;
  externalMarketId?: string | null;
  /** When the reference price was read from its source. */
  priceTimestamp?: string | null;
  matchConfidence?: string | null;
  estimatedSlippageBps?: number | null;
  executionMode?: "paper";
  pricingMethod?: PaperPricingMethod;
  priceImpactBps: number | null;
  actor: "user" | "agent";
  agentProbabilityBps: number | null;
  thesis: string | null;
  createdAt: string;
}

export interface PaperAnalytics {
  startingUsdc: number;
  cashUsdc: number;
  /** Mark value of the open positions (unknown marks count at cost). */
  openValueUsdc: number;
  equityUsdc: number;
  realizedPnlUsdc: number;
  unrealizedPnlUsdc: number;
  totalPnlUsdc: number;
  /** (equity − starting) / starting. */
  returnPct: number;
  openPositions: number;
  decided: number;
  wins: number;
  losses: number;
  voided: number;
  winRate: number | null;
  /** Largest peak-to-trough fall of realised equity, USDC. */
  maxDrawdownUsdc: number;
  /** Brier score of the agent's own probabilities on decided positions, when recorded. */
  agentBrier: { n: number; score: number } | null;
  fills: number;
  disclaimer: string;
}

export const PAPER_DISCLAIMER =
  "Simulated results. Paper trades spent no USDC and moved no market; fills priced from the pool use the real quoter and fee, fills priced from Polymarket or Kalshi use that market's best ask or bid and its recorded fee without reading the rest of its order book, and fills priced from the sportsbook line are indicative and assume no price impact. Nothing here implies a future return, and simulated P&L is never combined with realised onchain P&L.";

/** Mark an open position; null mark → value at cost, unrealised unknown. */
export function valuePosition(
  pos: Omit<
    PaperPositionView,
    "markBps" | "markSource" | "markValueUsdc" | "unrealizedPnlUsdc" | "payoutIfWinUsdc"
  >,
  mark: { bps: number; source: PaperFillSource } | null,
): PaperPositionView {
  const open = pos.status === "open" && pos.contracts > 0;
  const markValue = open && mark ? round2(pos.contracts * (mark.bps / 10_000)) : null;
  return {
    ...pos,
    markBps: open && mark ? mark.bps : null,
    markSource: open && mark ? mark.source : null,
    markValueUsdc: markValue,
    unrealizedPnlUsdc: markValue === null ? null : round2(markValue - pos.costUsdc),
    payoutIfWinUsdc: round2(pos.contracts),
  };
}

export function paperAnalytics(
  portfolio: { startingUsdc: number; cashUsdc: number },
  positions: readonly PaperPositionView[],
  fills: readonly Pick<
    PaperFillView,
    "positionId" | "agentProbabilityBps" | "direction" | "createdAt"
  >[],
): PaperAnalytics {
  const open = positions.filter((p) => p.status === "open" && p.contracts > 0);
  const openValue = open.reduce((s, p) => s + (p.markValueUsdc ?? p.costUsdc), 0);
  const unrealized = open.reduce((s, p) => s + (p.unrealizedPnlUsdc ?? 0), 0);
  const realized = positions.reduce((s, p) => s + p.realizedPnlUsdc, 0);
  const equity = portfolio.cashUsdc + openValue;
  const settled = positions.filter((p) => p.status === "settled");
  const wins = settled.filter((p) => p.won === true).length;
  const losses = settled.filter((p) => p.won === false).length;
  const voided = positions.filter((p) => p.status === "voided").length;
  const decided = wins + losses;

  // Realised equity curve in settlement/close order, for the drawdown.
  const closedInOrder = positions
    .filter((p) => p.status !== "open")
    .sort((a, b) => (a.settledAt ?? a.eventStartsAt).localeCompare(b.settledAt ?? b.eventStartsAt));
  let eq = 0;
  let peak = 0;
  let maxDd = 0;
  for (const p of closedInOrder) {
    eq += p.realizedPnlUsdc;
    peak = Math.max(peak, eq);
    maxDd = Math.max(maxDd, peak - eq);
  }

  // The agent's own probability, when it recorded one with the buy, scored
  // against the decided outcome of the position it opened.
  const decidedById = new Map<string, 0 | 1>(settled.map((p) => [p.id, p.won === true ? 1 : 0]));
  const scored: number[] = [];
  for (const f of fills) {
    if (f.direction !== "buy" || f.agentProbabilityBps === null) continue;
    const y = decidedById.get(f.positionId);
    if (y === undefined) continue;
    scored.push(lossBrier(f.agentProbabilityBps / 10_000, y));
  }

  return {
    startingUsdc: round2(portfolio.startingUsdc),
    cashUsdc: round2(portfolio.cashUsdc),
    openValueUsdc: round2(openValue),
    equityUsdc: round2(equity),
    realizedPnlUsdc: round2(realized),
    unrealizedPnlUsdc: round2(unrealized),
    totalPnlUsdc: round2(equity - portfolio.startingUsdc),
    returnPct:
      portfolio.startingUsdc > 0
        ? Math.round(((equity - portfolio.startingUsdc) / portfolio.startingUsdc) * 10_000) / 100
        : 0,
    openPositions: open.length,
    decided,
    wins,
    losses,
    voided,
    winRate: decided > 0 ? Math.round((wins / decided) * 1000) / 10 : null,
    maxDrawdownUsdc: round2(maxDd),
    agentBrier:
      scored.length > 0
        ? {
            n: scored.length,
            score:
              Math.round((scored.reduce((s, x) => s + x, 0) / scored.length) * 10_000) / 10_000,
          }
        : null,
    fills: fills.length,
    disclaimer: PAPER_DISCLAIMER,
  };
}

// ─── Agent limits ────────────────────────────────────────────────────────────

export interface PaperPolicyRead {
  enabled: boolean;
  maxStakePerTradeUsd: number;
  dailyBudgetUsd: number;
}

/** Code, not the model, decides whether the agent may paper trade this. */
export function checkAgentPaperTrade(
  policy: PaperPolicyRead,
  trade: { direction: PaperDirection; usdc: number; spentTodayUsd: number; thesis: string },
): string | null {
  if (!policy.enabled) return "Paper trading by the agent is switched off in the user's policy.";
  if (trade.thesis.trim().length < 10) {
    return "A paper trade needs a thesis of at least ten characters — say why.";
  }
  if (trade.direction !== "buy") return null;
  if (trade.usdc > policy.maxStakePerTradeUsd) {
    return `Per-trade paper limit: this is $${trade.usdc.toFixed(2)}, the policy allows at most $${String(policy.maxStakePerTradeUsd)} per paper trade.`;
  }
  const remaining = Math.max(0, policy.dailyBudgetUsd - trade.spentTodayUsd);
  if (trade.usdc > remaining) {
    return `Daily paper budget: $${String(policy.dailyBudgetUsd)} per day, $${trade.spentTodayUsd.toFixed(2)} used today, $${remaining.toFixed(2)} remaining — this trade needs $${trade.usdc.toFixed(2)}.`;
  }
  return null;
}

/** Validate a human-units amount for the direction. */
export function validatePaperAmount(direction: PaperDirection, amount: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return "Amount must be a positive number.";
  if (direction === "buy" && amount < PAPER_MIN_TRADE_USDC) {
    return `The smallest paper trade is $${String(PAPER_MIN_TRADE_USDC)}.`;
  }
  if (direction === "buy" && amount > PAPER_MAX_TRADE_USDC) {
    return `The largest paper trade is $${String(PAPER_MAX_TRADE_USDC)}.`;
  }
  return null;
}
