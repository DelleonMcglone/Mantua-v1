/**
 * Phase 8 / A-002, A-014, A-043 — pure adapters from the server's agent tool
 * results to the rows the chat cards render. Kept free of React so the
 * shaping is unit-tested; `CircleAgentChat.tsx` only lays the rows out.
 */

import { exactUnits } from "../analyze/facts/fact-words.ts";

export interface SimulationResult {
  executable: boolean;
  blockers: string[];
  direction: "buy" | "sell";
  amountRaw: string;
  providerEventId: string;
  outcomeIndex: 0 | 1 | 2;
  market: { tradability: string; league: string | null; impliedProbabilityBps: number | null };
  estimate: {
    amountIn: string;
    amountOut: string;
    amountOutMinimum: string;
    effectivePriceBps: number | null;
    priceImpactBps: number | null;
  } | null;
  fees: { feeUsdcRaw: string; feePips: number; playoffs: boolean } | null;
  position: { afterRaw: string; exposureUsd: number | null };
  walletPolicy: { ok: boolean; reason: string | null; remainingTodayUsd: number };
  marketPolicy: { ok: boolean; reason: string | null };
}

export interface CardRow {
  label: string;
  value: string;
}

const usd6 = (raw: string): number => Number(raw) / 1e6;
const pct = (bps: number | null): string => (bps === null ? "—" : `${(bps / 100).toFixed(1)}%`);
const money = (n: number): string => `$${n.toFixed(2)}`;

/**
 * The preview card: title, rows, and whether Confirm may be offered.
 * @param named the side's name, for a reply the model did not read: the
 *   card alone says what is confirmed, so its amounts are not rounded
 */
export function simulationCard(
  sim: SimulationResult,
  named?: string,
): {
  title: string;
  rows: CardRow[];
  blockers: string[];
  canConfirm: boolean;
} {
  const exact = named !== undefined;
  const units = (raw: string): string => (exact ? exactUnits(raw) : null) ?? usd6(raw).toFixed(2);
  const paid = (raw: string): string => `$${units(raw)}`;
  const side =
    named ?? (sim.outcomeIndex === 2 ? "Draw" : sim.outcomeIndex === 0 ? "home" : "away");
  const title =
    sim.direction === "buy"
      ? `Buy ${paid(sim.amountRaw)} of ${side} YES`
      : `Sell ${units(sim.amountRaw)} ${side} YES`;
  const rows: CardRow[] = [];
  if (sim.estimate) {
    rows.push({
      label: sim.direction === "buy" ? "You receive" : "You get back",
      value:
        sim.direction === "buy"
          ? `~${units(sim.estimate.amountOut)} YES (min ${units(sim.estimate.amountOutMinimum)})`
          : `~${paid(sim.estimate.amountOut)} (min ${paid(sim.estimate.amountOutMinimum)})`,
    });
    rows.push({
      label: "Effective price",
      value: `${pct(sim.estimate.effectivePriceBps)}${
        sim.market.impliedProbabilityBps === null
          ? ""
          : ` (market ${pct(sim.market.impliedProbabilityBps)})`
      }`,
    });
    if (sim.estimate.priceImpactBps !== null) {
      rows.push({
        label: "Price impact",
        value: `${(sim.estimate.priceImpactBps / 100).toFixed(2)}%`,
      });
    }
  }
  if (sim.fees) {
    rows.push({
      label: exact ? "Fee" : "Hook fee",
      value: paid(sim.fees.feeUsdcRaw),
    });
  }
  rows.push({
    label: "Position after",
    value: `${usd6(sim.position.afterRaw).toFixed(2)} YES${
      sim.position.exposureUsd === null ? "" : ` · ${money(sim.position.exposureUsd)} at stake`
    }`,
  });
  rows.push({ label: "Cap remaining today", value: money(sim.walletPolicy.remainingTodayUsd) });
  return { title, rows, blockers: sim.blockers, canConfirm: sim.executable };
}

export interface AnalysisResult {
  team: string;
  opponent: string;
  side: "home" | "away";
  market: { impliedProbabilityBps: number | null; liquidityUsdc: number | null } | null;
  analysis: {
    probabilityBps: number;
    discrepancyBps: number | null;
    confidence: string;
    evidence: { factor: string; detail: string; effectBps: number }[];
    riskFactors: string[];
    suggestedAction: { kind: string; rationale: string };
  };
}

export function analysisCard(a: AnalysisResult): {
  title: string;
  headline: string;
  evidence: CardRow[];
  risks: string[];
  action: string;
} {
  const market = a.market?.impliedProbabilityBps ?? null;
  const headline = `Estimate ${pct(a.analysis.probabilityBps)} · market ${pct(market)}${
    a.analysis.discrepancyBps === null
      ? ""
      : ` · ${a.analysis.discrepancyBps > 0 ? "+" : ""}${(a.analysis.discrepancyBps / 100).toFixed(1)} pts`
  } · ${a.analysis.confidence} confidence`;
  const action =
    a.analysis.suggestedAction.kind === "consider_buy_yes"
      ? "Looks cheap — consider buying YES"
      : a.analysis.suggestedAction.kind === "consider_fade"
        ? "Looks rich — consider the other side"
        : a.analysis.suggestedAction.kind === "no_market_price"
          ? "No market price yet"
          : "Hold: no approved signal";
  return {
    title: `${a.team} vs ${a.opponent} (${a.side})`,
    headline,
    evidence: a.analysis.evidence.map((e) => ({
      label: e.factor,
      value: `${e.effectBps > 0 ? "+" : ""}${(e.effectBps / 100).toFixed(1)} · ${e.detail}`,
    })),
    risks: a.analysis.riskFactors,
    action,
  };
}

export interface DailyBriefResult {
  wallet: {
    usdcBalance: number;
    dailyCapUsd: number;
    spentTodayUsd: number;
    remainingTodayUsd: number;
  };
  positions: { count: number; valueUsd: number; pnlUsd: number };
  performance: { realizedPnlUsd: number; winRate: number | null; wins: number; losses: number };
  policy: { status: string; maxStakePerTradeUsd: number } | null;
  markets: {
    live: { matchup: string; homeWinProbabilityBps: number | null; status: string }[];
    upcoming: { matchup: string; homeWinProbabilityBps: number | null; startsAt: string }[];
  };
}

export function dailyBriefCard(b: DailyBriefResult): {
  rows: CardRow[];
  markets: CardRow[];
} {
  const rows: CardRow[] = [
    {
      label: "Agent wallet",
      value: `${money(b.wallet.usdcBalance)} USDC · ${money(b.wallet.remainingTodayUsd)} of ${money(b.wallet.dailyCapUsd)} cap left today`,
    },
    {
      label: "Open positions",
      value: `${String(b.positions.count)} · ${money(b.positions.valueUsd)} · P&L ${b.positions.pnlUsd >= 0 ? "+" : ""}${money(b.positions.pnlUsd)}`,
    },
    {
      label: "Track record",
      value: `${b.performance.realizedPnlUsd >= 0 ? "+" : ""}${money(b.performance.realizedPnlUsd)} realized · ${
        b.performance.winRate === null
          ? "no resolved markets yet"
          : `${(b.performance.winRate * 100).toFixed(0)}% win rate (${String(b.performance.wins)}-${String(b.performance.losses)})`
      }`,
    },
  ];
  if (b.policy) {
    rows.push({
      label: "Policy",
      value: `${b.policy.status} · max ${money(b.policy.maxStakePerTradeUsd)} per trade`,
    });
  }
  const markets: CardRow[] = [
    ...b.markets.live.map((m) => ({
      label: "LIVE",
      value: `${m.matchup} · home ${pct(m.homeWinProbabilityBps)}`,
    })),
    ...b.markets.upcoming.map((m) => ({
      label: new Date(m.startsAt).toLocaleString(undefined, {
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      }),
      value: `${m.matchup} · home ${pct(m.homeWinProbabilityBps)}`,
    })),
  ];
  return { rows, markets };
}

// ─── Task 109 (D-145) — paper trading cards ──────────────────────────────────

export interface PaperTradeResult {
  placed: boolean;
  reason?: string;
  fill?: {
    direction: "buy" | "sell";
    outcomeLabel: string;
    matchup: string;
    usdc: number;
    contracts: number;
    fillPriceBps: number;
    referencePriceBps: number;
    feeUsdc: number;
    fillSource: "pool" | "venue" | "reference";
    marketSource?: "mantua" | "polymarket" | "kalshi" | "sportsbook" | null;
    marketSourceLabel?: string | null;
    externalMarketId?: string | null;
    estimatedSlippageBps?: number | null;
    priceImpactBps: number | null;
    payoutIfWinUsdc: number | null;
    potentialNetProfitUsdc?: number | null;
    maxLossUsdc?: number | null;
    thesis: string;
    probabilityBps: number | null;
  };
  /** Whether Mantua has a tradable market for this side. */
  mantuaMarket?: "active" | "none";
  /** Polymarket and Kalshi for this trade, when they were consulted. */
  comparableMarkets?: {
    source: string;
    label: string;
    status: "selected" | "available" | "rejected" | "no_market" | "unavailable";
    yesAskBps: number | null;
    volume: { value: number; unit: "usd" | "contracts" } | null;
    allInPriceBps: number | null;
    note: string | null;
  }[];
  sourceNote?: string | null;
  disclosure?: string | null;
  portfolio?: {
    startingUsdc: number;
    cashUsdc: number;
    equityUsdc: number;
    openPositions: number;
    paperBudgetRemainingTodayUsd: number;
  } | null;
}

const cents = (bps: number): string => `${(bps / 100).toFixed(1)}¢`;

type Comparable = NonNullable<PaperTradeResult["comparableMarkets"]>[number];

function compactVolume(v: NonNullable<Comparable["volume"]>): string {
  const n =
    v.value >= 1_000_000
      ? `${(v.value / 1_000_000).toFixed(1)}M`
      : v.value >= 1_000
        ? `${(v.value / 1_000).toFixed(0)}K`
        : v.value.toFixed(0);
  return v.unit === "usd" ? `$${n} volume` : `${n} contracts traded`;
}

/** One comparable market: its ask and volume, and why it was or was not used. */
export function comparableMarketRow(m: Comparable): CardRow {
  const parts: string[] = [];
  if (m.yesAskBps !== null) parts.push(`ask ${cents(m.yesAskBps)}`);
  if (m.volume) parts.push(compactVolume(m.volume));
  if (m.status === "selected") parts.push("priced this fill");
  else if (m.status !== "available" && m.note) parts.push(m.note);
  else if (m.status === "available") parts.push("not used: the other price was better");
  return { label: m.label, value: parts.join(" · ") || "unavailable" };
}

/** The paper fill card: always titled as simulated, the price source named. */
export function paperTradeCard(r: PaperTradeResult): {
  title: string;
  rows: CardRow[];
  thesis: string | null;
  refused: string | null;
  /** Polymarket and Kalshi for this trade; empty when they were not consulted. */
  comparables: CardRow[];
  /** Where the price came from and what it does not show. */
  sourceNote: string | null;
  /** "Illustrative simulation. No real funds are used." when the server sent it. */
  disclosure: string | null;
} {
  const comparables = (r.comparableMarkets ?? []).map(comparableMarketRow);
  if (!r.placed || !r.fill) {
    return {
      title: "Paper trade not recorded",
      rows: [],
      thesis: null,
      refused: r.reason ?? "Not tradable.",
      comparables,
      sourceNote: null,
      disclosure: null,
    };
  }
  const f = r.fill;
  const title =
    f.direction === "buy"
      ? `Paper buy · ${money(f.usdc)} of ${f.outcomeLabel}`
      : `Paper sell · ${f.contracts.toFixed(2)} ${f.outcomeLabel}`;
  const sourceLabel =
    f.fillSource === "pool"
      ? "pool quote"
      : f.fillSource === "venue"
        ? `${f.marketSourceLabel ?? "prediction market"} price`
        : "reference line, indicative";
  const rows: CardRow[] = [{ label: "Game", value: f.matchup }];
  if (r.mantuaMarket === "none") {
    rows.push({ label: "Mantua market", value: "None active for this game" });
  }
  if (f.fillSource === "venue") {
    rows.push({
      label: "Reference market",
      value: `${f.marketSourceLabel ?? "Prediction market"}${f.externalMarketId ? ` · ${f.externalMarketId}` : ""}`,
    });
  }
  rows.push(
    {
      label: f.direction === "buy" ? "Contracts" : "Received",
      value: f.direction === "buy" ? f.contracts.toFixed(2) : money(f.usdc),
    },
    {
      label: f.fillSource === "pool" ? "Fill price" : "Simulated entry price",
      value: `${cents(f.fillPriceBps)} · ${sourceLabel}`,
    },
    { label: "Fee (simulated)", value: money(f.feeUsdc) },
  );
  if (f.fillSource === "venue" && f.estimatedSlippageBps != null) {
    rows.push({
      label: "Estimated slippage",
      value: `${cents(f.estimatedSlippageBps)} from the mid; depth not read`,
    });
  }
  if (f.priceImpactBps !== null) {
    rows.push({ label: "Price impact", value: `${(f.priceImpactBps / 100).toFixed(2)}%` });
  }
  if (f.payoutIfWinUsdc !== null) {
    rows.push({ label: "Pays if it wins", value: money(f.payoutIfWinUsdc) });
  }
  if (f.potentialNetProfitUsdc != null) {
    rows.push({ label: "Potential net profit", value: money(f.potentialNetProfitUsdc) });
  }
  if (f.maxLossUsdc != null) {
    rows.push({ label: "Maximum loss", value: money(f.maxLossUsdc) });
  }
  if (f.probabilityBps !== null) {
    rows.push({ label: "Agent's probability", value: pct(f.probabilityBps) });
  }
  if (r.portfolio) {
    rows.push({
      label: "Paper portfolio",
      value: `${money(r.portfolio.cashUsdc)} cash · ${money(r.portfolio.equityUsdc)} equity · ${String(r.portfolio.openPositions)} open`,
    });
    rows.push({
      label: "Paper budget left today",
      value: money(r.portfolio.paperBudgetRemainingTodayUsd),
    });
  }
  return {
    title,
    rows,
    thesis: f.thesis,
    refused: null,
    comparables,
    sourceNote: r.sourceNote ?? null,
    disclosure: r.disclosure ?? null,
  };
}

export interface PaperPortfolioResult {
  portfolio: {
    startingUsdc: number;
    cashUsdc: number;
    snapshotSource: string;
  } | null;
  analytics?: {
    equityUsdc: number;
    realizedPnlUsdc: number;
    unrealizedPnlUsdc: number;
    totalPnlUsdc: number;
    returnPct: number;
    openPositions: number;
    wins: number;
    losses: number;
    voided: number;
    winRate: number | null;
    maxDrawdownUsdc: number;
  };
  positions?: {
    outcomeLabel: string;
    status: string;
    contracts: number;
    costUsdc: number;
    unrealizedPnlUsdc: number | null;
    realizedPnlUsdc: number;
    won: boolean | null;
  }[];
}

const signed = (n: number): string => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toFixed(2)}`;

export function paperPortfolioCard(r: PaperPortfolioResult): {
  title: string;
  rows: CardRow[];
  positions: CardRow[];
  empty: boolean;
} {
  if (!r.portfolio || !r.analytics) {
    return { title: "Paper portfolio", rows: [], positions: [], empty: true };
  }
  const a = r.analytics;
  const rows: CardRow[] = [
    {
      label: "Virtual capital",
      value: `${money(r.portfolio.startingUsdc)} start · ${money(r.portfolio.cashUsdc)} cash`,
    },
    {
      label: "Equity",
      value: `${money(a.equityUsdc)} (${a.returnPct >= 0 ? "+" : ""}${a.returnPct.toFixed(1)}%)`,
    },
    {
      label: "Simulated P&L",
      value: `${signed(a.realizedPnlUsdc)} realized · ${signed(a.unrealizedPnlUsdc)} open`,
    },
    {
      label: "Record",
      value:
        a.winRate === null
          ? `${String(a.openPositions)} open · nothing settled yet`
          : `${String(a.wins)}-${String(a.losses)}${a.voided ? ` (${String(a.voided)} void)` : ""} · ${a.winRate.toFixed(0)}% · drawdown ${money(a.maxDrawdownUsdc)}`,
    },
  ];
  const positions: CardRow[] = (r.positions ?? []).slice(0, 8).map((p) => ({
    label: p.outcomeLabel,
    value:
      p.status === "open"
        ? `${p.contracts.toFixed(2)} contracts · ${p.unrealizedPnlUsdc === null ? "unmarked" : signed(p.unrealizedPnlUsdc)}`
        : `${p.status}${p.won === null ? "" : p.won ? " · won" : " · lost"} · ${signed(p.realizedPnlUsdc)}`,
  }));
  return { title: "Paper portfolio (simulated)", rows, positions, empty: false };
}
