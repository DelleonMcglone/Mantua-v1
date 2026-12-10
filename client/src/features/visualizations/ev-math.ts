/**
 * Task 118 — the expected-value arithmetic of a binary contract that pays
 * $1 if its team wins (specification §6.4).
 *
 *   cost                  = n · c
 *   payout if it wins     = n · $1
 *   gross expected profit = n · (p − c)
 *   expected return       = (p − c) / c      for c > 0
 *
 * Gross: before fees and slippage, and exactly as good as p, which is an
 * estimate. Inputs are the reader's or seeded from a tool result; anything
 * out of range gives no result and says which input and why. Pure.
 */

export interface EvInputs {
  /** Price per contract in cents, more than 0 and less than 100. */
  priceCents: number;
  /** Probability the team wins, in percent, 0 to 100. */
  probabilityPct: number;
  /** Contracts, zero or more. */
  contracts: number;
}

export interface EvResult {
  costUsd: number;
  payoutIfWinUsd: number;
  lossIfLoseUsd: number;
  grossExpectedProfitUsd: number;
  /** (p − c) / c as a fraction: 0.0625 is +6.25%. */
  expectedReturn: number;
  /** The probability at which the expected profit is zero: the price. */
  breakevenPct: number;
}

export type EvOutcome =
  | { ok: true; result: EvResult }
  | { ok: false; field: keyof EvInputs; why: string };

/** Most contracts the calculator works with: beyond this the figures are not a retail order. */
export const MAX_CONTRACTS = 1_000_000;

const cents = (usd: number): number => Math.round(usd * 100) / 100;

/**
 * @param i price, probability and contracts
 * @returns the figures, or the first input that is out of range and why
 */
export function expectedValue(i: EvInputs): EvOutcome {
  if (!Number.isFinite(i.priceCents) || i.priceCents <= 0 || i.priceCents >= 100) {
    return { ok: false, field: "priceCents", why: "Enter a price above 0¢ and below 100¢." };
  }
  if (!Number.isFinite(i.probabilityPct) || i.probabilityPct < 0 || i.probabilityPct > 100) {
    return { ok: false, field: "probabilityPct", why: "Enter a probability from 0% to 100%." };
  }
  if (!Number.isFinite(i.contracts) || i.contracts < 0 || i.contracts > MAX_CONTRACTS) {
    return {
      ok: false,
      field: "contracts",
      why: `Enter from 0 to ${MAX_CONTRACTS.toLocaleString("en-US")} contracts.`,
    };
  }
  const c = i.priceCents / 100;
  const p = i.probabilityPct / 100;
  const cost = i.contracts * c;
  return {
    ok: true,
    result: {
      costUsd: cents(cost),
      payoutIfWinUsd: cents(i.contracts),
      lossIfLoseUsd: cents(cost),
      grossExpectedProfitUsd: cents(i.contracts * (p - c)),
      expectedReturn: Math.round(((p - c) / c) * 10_000) / 10_000,
      breakevenPct: i.priceCents,
    },
  };
}

/**
 * Text of a number field as a number; NaN for an empty or malformed one.
 * A decimal comma with one or two digits after it is read as a decimal
 * point ("64,5"); a thousands comma ("1,000") is refused rather than read
 * as 1. A leading or trailing point is allowed (".5", "64.").
 */
export function parseField(text: string): number {
  const raw = text.trim();
  const t = /^\d+,\d{1,2}$/.test(raw) ? raw.replace(",", ".") : raw;
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : Number.NaN;
}
