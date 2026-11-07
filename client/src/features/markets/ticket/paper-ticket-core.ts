/**
 * Task 109 (D-145) — the paper ticket's pure half: the wire shapes of
 * `/api/paper/quote` and `/api/paper/trade`, the review lines the ticket
 * renders from a quote, and the one primary button it shows. Kept free of
 * React so it runs under node:test like `trade-ticket-core.ts`.
 */

export type PaperFillSource = "pool" | "reference";

export interface PaperQuoteWire {
  providerEventId: string;
  outcomeIndex: 0 | 1;
  outcomeLabel: string;
  matchup: string;
  direction: "buy" | "sell";
  amount: number;
  tradable: { ok: true } | { ok: false; code: string; reason: string };
  referencePriceBps: number | null;
  referenceSource: PaperFillSource | null;
  fill: { usdc: number; contracts: number; feeUsdc: number; fillPriceBps: number } | null;
  fillSource: PaperFillSource | null;
  priceImpactBps: number | null;
  depthUsdc: number | null;
  payoutIfWinUsdc: number | null;
  note: string | null;
  quotedAt: string;
}

export interface PaperQuoteResponse {
  quote: PaperQuoteWire;
  /** The open paper position on this side, for sells. */
  position: { contracts: number; costUsdc: number } | null;
  /** Null until the first paper trade opens the portfolio. */
  cashUsdc: number | null;
  startingUsdc: number | null;
}

export interface PaperTradeResponse {
  quote: PaperQuoteWire;
  fill: {
    id: string;
    direction: "buy" | "sell";
    usdc: number;
    contracts: number;
    fillPriceBps: number;
    fillSource: PaperFillSource;
    createdAt: string;
  };
  position: { id: string; contracts: number; costUsdc: number; status: string };
  cashUsdc: number;
}

export interface PaperLine {
  label: string;
  value: string;
}

const money = (n: number): string => `$${n.toFixed(2)}`;
const cents = (bps: number): string => `${(bps / 100).toFixed(1)}¢`;

/** Position / Price / Fee / Payout from the quote, with the price source named. */
export function paperReviewLines(q: PaperQuoteWire): PaperLine[] {
  if (!q.fill || !q.fillSource) return [];
  const source = q.fillSource === "pool" ? "pool quote" : "reference line";
  const lines: PaperLine[] =
    q.direction === "buy"
      ? [
          { label: "Paper position", value: `${q.fill.contracts.toFixed(2)} contracts` },
          { label: "Fill price", value: `${cents(q.fill.fillPriceBps)} · ${source}` },
          { label: "Fee (simulated)", value: money(q.fill.feeUsdc) },
          { label: "Total", value: money(q.fill.usdc) },
        ]
      : [
          { label: "Selling", value: `${q.fill.contracts.toFixed(2)} contracts` },
          { label: "Fill price", value: `${cents(q.fill.fillPriceBps)} · ${source}` },
          { label: "Fee (simulated)", value: money(q.fill.feeUsdc) },
          { label: "You get (paper)", value: money(q.fill.usdc) },
        ];
  if (q.priceImpactBps !== null) {
    lines.splice(2, 0, {
      label: "Price impact",
      value: `${(q.priceImpactBps / 100).toFixed(2)}%`,
    });
  }
  return lines;
}

export type PaperReadiness = "login" | "waiting" | "closed" | "short" | "ready";

/**
 * Which single primary button the paper ticket shows. `cashUsdc` null
 * means no portfolio yet — the first trade opens one, so cash never
 * blocks it (the server snapshots the wallet and checks).
 */
export function paperReadiness(input: {
  authenticated: boolean;
  quote: PaperQuoteWire | null;
  cashUsdc: number | null;
  heldContracts: number | null;
}): PaperReadiness {
  if (!input.authenticated) return "login";
  const q = input.quote;
  if (!q) return "waiting";
  if (!q.tradable.ok || !q.fill) return "closed";
  if (q.direction === "buy" && input.cashUsdc !== null && q.fill.usdc > input.cashUsdc + 1e-9) {
    return "short";
  }
  if (q.direction === "sell" && (input.heldContracts ?? 0) + 1e-9 < q.fill.contracts) {
    return "short";
  }
  return "ready";
}

/** The sentence under a refused or short ticket. */
export function paperBlockerCopy(
  readiness: PaperReadiness,
  q: PaperQuoteWire | null,
  cashUsdc: number | null,
  heldContracts: number | null,
): string | null {
  if (readiness === "closed") {
    return q && !q.tradable.ok ? q.tradable.reason : "This game cannot be paper traded right now.";
  }
  if (readiness === "short" && q?.fill) {
    return q.direction === "buy"
      ? `Not enough paper cash: this needs ${money(q.fill.usdc)}, your paper portfolio has ${money(cashUsdc ?? 0)}.`
      : `You hold ${(heldContracts ?? 0).toFixed(2)} paper contracts on this side, fewer than the ${q.fill.contracts.toFixed(2)} you are selling.`;
  }
  return null;
}

/** Human amount → the request body the paper routes take. */
export function paperTradeBody(input: {
  providerEventId: string;
  outcomeIndex: 0 | 1;
  direction: "buy" | "sell";
  amount: string;
}): {
  providerEventId: string;
  outcomeIndex: 0 | 1;
  direction: "buy" | "sell";
  amount: number;
} | null {
  const n = Number(input.amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  return {
    providerEventId: input.providerEventId,
    outcomeIndex: input.outcomeIndex,
    direction: input.direction,
    amount: Math.round(n * 1e6) / 1e6,
  };
}
