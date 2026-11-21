/**
 * Task 013 — Polymarket settlements, read from Gamma's closed markets
 * (`GET /markets?condition_ids=…&closed=true`, documented, at most 100 ids
 * per request). A market counts as settled only when its resolution status
 * is `resolved`, it has a `closedTime`, and its outcome prices are a
 * settlement (each 0, 0.5 or 1, summing to 1). Each outcome token is a
 * contract paid its final price.
 */

import { requestJson, type HttpDeps } from "../http.ts";
import { GAMMA } from "./rest.ts";

type Json = Record<string, unknown>;

export interface ResolvedContract {
  contractId: string;
  payout: number;
  settledAt: number;
  statuses: string[];
}

const list = (v: unknown): string[] => {
  let x: unknown = v;
  if (typeof v === "string") {
    try {
      x = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
};
const time = (v: unknown): number =>
  typeof v === "string"
    ? Date.parse(v.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\+00$/, "$1T$2Z"))
    : NaN;

/**
 * @param m one Gamma market
 * @returns its tokens' settlements, or none when it is not settled
 */
export function parseResolvedMarket(m: Json): ResolvedContract[] {
  const tokens = list(m["clobTokenIds"]);
  const prices = list(m["outcomePrices"]).map(Number);
  const settledAt = time(m["closedTime"]);
  const ok =
    m["closed"] === true &&
    m["umaResolutionStatus"] === "resolved" &&
    Number.isFinite(settledAt) &&
    tokens.length === prices.length &&
    tokens.length > 0;
  const sum = prices.reduce((a, b) => a + b, 0);
  const settlement =
    prices.every((p) => p === 0 || p === 0.5 || p === 1) && Math.abs(sum - 1) < 1e-9;
  if (!ok || !settlement) return [];
  const statuses = list(m["umaResolutionStatuses"]);
  return tokens.map((contractId, i) => ({
    contractId,
    payout: prices[i] ?? NaN,
    settledAt,
    statuses,
  }));
}

/**
 * Settlements for these markets.
 * @param http the REST transport
 * @param conditionIds venue market ids (condition ids)
 */
export async function fetchResolved(
  http: HttpDeps,
  conditionIds: readonly string[],
): Promise<ResolvedContract[]> {
  const out: ResolvedContract[] = [];
  for (let i = 0; i < conditionIds.length; i += 100) {
    const q = conditionIds
      .slice(i, i + 100)
      .map((id) => `condition_ids=${encodeURIComponent(id)}`)
      .join("&");
    const body = await requestJson(http, `${GAMMA}/markets?${q}&closed=true&limit=100`);
    if (Array.isArray(body)) for (const m of body as Json[]) out.push(...parseResolvedMarket(m));
  }
  return out;
}
