/**
 * Task 013 — Polymarket market clarifications: notes published after
 * trading begins that change how a market settles
 * (`GET /market-clarifications?market_id=`, documented, public). Part of
 * the raw rules text, so a new one makes a new spec version. Read through
 * the Task 012 REST transport; cached per market for `ttlMs`, since
 * clarifications are rare and every discovery pass asks.
 */

import { requestJson, type HttpDeps } from "../http.ts";
import { GAMMA } from "./rest.ts";

type Json = Record<string, unknown>;

/** Clarifications are re-read at most every 6 hours per market. */
export const CLARIFICATIONS_TTL_MS = 6 * 3_600_000;

/**
 * A cached reader.
 * @param http the REST transport
 * @param now the clock
 * @param ttlMs how long a market's list is reused
 * @returns marketRef → clarifications, oldest first
 */
export function clarificationsReader(
  http: HttpDeps,
  now: () => number,
  ttlMs = CLARIFICATIONS_TTL_MS,
) {
  const cache = new Map<string, { at: number; items: { content: string; postedAt: number }[] }>();
  return async (marketRef: string): Promise<{ content: string; postedAt: number }[]> => {
    const hit = cache.get(marketRef);
    if (hit && now() - hit.at < ttlMs) return hit.items;
    const body = await requestJson(
      http,
      `${GAMMA}/market-clarifications?market_id=${encodeURIComponent(marketRef)}`,
    );
    const list = Array.isArray(body) ? (body as Json[]) : [];
    const items = list
      .map((c) => ({
        content: typeof c["content"] === "string" ? c["content"] : "",
        postedAt: Date.parse(String(c["txTimestamp"])),
      }))
      .filter((c) => c.content !== "" && Number.isFinite(c.postedAt))
      .sort((a, b) => a.postedAt - b.postedAt);
    cache.set(marketRef, { at: now(), items });
    return items;
  };
}
