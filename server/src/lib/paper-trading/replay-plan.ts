/**
 * Task 027 — the replay's planning step: from a fixed seed, random
 * moments in the period, and at each one an order on one of the chosen
 * contracts, priced from the book stored at or before that moment and
 * checked against the spec in force at that same moment (Task 013's
 * as-of reader) — never the period's start, so a contract whose spec
 * arrived mid-week is replayed from then on (gate 029 correction,
 * 2026-11-23). An order that cannot be planned is counted under its
 * reason, so none silently disappears. Pure: the reads are passed in.
 */

import { micro, type Micro } from "../pnl/dec.ts";
import type { ReplayConfig } from "./replay-orders.ts";
import type { OrderRequest } from "./types.ts";

export interface PlanReads {
  /** The best bid and ask of the book stored at or before `at`; null when none was stored. */
  quote(contractId: string, at: number): Promise<{ bid: Micro | null; ask: Micro | null } | null>;
  /** The spec in force at `at`; null when none was known yet. */
  spec(contractId: string, at: number): Promise<{ tickSize: Micro | null } | null>;
}

export const SKIP_REASONS = [
  "no_contracts",
  "no_spec",
  "tick_unknown",
  "no_book",
  "one_sided_book",
  "limit_below_tick",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export interface PlannedOrder {
  at: number;
  kind: string;
  order: OrderRequest;
}
export interface ReplayPlan {
  orders: PlannedOrder[];
  /** Every requested order not planned, by reason; with `orders`, they add up to the configured count. */
  skipped: Record<SkipReason, number>;
}

/** A seeded generator in [0, 1) (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param c the configuration
 * @param accountId the replay account
 * @param from the period's start, unix ms
 * @param to the period's end, unix ms
 * @param contracts the contracts to draw from
 * @param r the as-of reads
 * @returns the orders in time order, and the skipped ones by reason
 */
export async function planReplay(
  c: ReplayConfig,
  accountId: string,
  from: number,
  to: number,
  contracts: readonly string[],
  r: PlanReads,
): Promise<ReplayPlan> {
  const skipped = Object.fromEntries(SKIP_REASONS.map((k) => [k, 0])) as Record<SkipReason, number>;
  if (contracts.length === 0)
    return { orders: [], skipped: { ...skipped, no_contracts: c.orders } };
  const rand = seeded(c.seed);
  const out: PlannedOrder[] = [];
  for (let k = 0; k < c.orders; k++) {
    const id = contracts[Math.floor(rand() * contracts.length)];
    const at = Math.floor(from + rand() * (to - from - c.restingHoldMs));
    const kind = c.kinds[k % c.kinds.length];
    const size = c.sizes[Math.floor(rand() * c.sizes.length)];
    const why = await reason(r, id, at, kind);
    if (typeof why === "string") {
      skipped[why] += 1;
      continue;
    }
    out.push({
      at,
      kind,
      order: {
        accountId,
        contractId: id,
        side: "buy",
        kind: kind === "market" ? "market" : "limit",
        quantity: micro(size),
        limitPrice: why.limit,
        tif: kind === "market" || kind === "limit_cross" ? "IOC" : "GTD",
        expiresAt: kind.startsWith("resting") ? at + c.restingHoldMs : null,
        links: null,
        // replay orders are the configured test set, run in a rolled-back shadow ledger: no preview
        previewId: null,
      },
    });
  }
  return { orders: out.sort((x, y) => x.at - y.at), skipped };
}

/** The order's limit price at `at`, or why it cannot be planned then. */
async function reason(
  r: PlanReads,
  id: string,
  at: number,
  kind: string,
): Promise<SkipReason | { limit: Micro | null }> {
  const spec = await r.spec(id, at);
  if (!spec) return "no_spec";
  const t = spec.tickSize;
  if (t === null) return "tick_unknown";
  const q = await r.quote(id, at);
  if (!q) return "no_book";
  if (q.bid === null || q.ask === null) return "one_sided_book";
  const limit =
    kind === "market"
      ? null
      : kind === "limit_cross"
        ? q.ask
        : kind === "resting_at_bid"
          ? q.bid
          : q.bid - t;
  return limit !== null && limit < t ? "limit_below_tick" : { limit };
}
