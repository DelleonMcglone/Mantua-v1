/**
 * Task 012 (D-164) — Polymarket's REST side: discovery through Gamma and
 * full books through the CLOB, both documented public endpoints with no
 * key (`docs/venues/polymarket.md`). Discovery pages
 * `GET /events?tag_slug=nfl&closed=false` and keeps game events only
 * (`nfl-{away}-{home}-{YYYY-MM-DD}`), not futures or player-prop events.
 * Books come from `POST /books` in batches well under the venue's 500.
 */

import type { VenueCapabilities } from "../adapter.ts";
import { requestJson, type HttpDeps } from "../http.ts";
import type { BookSnapshot, VenueContract } from "../model.ts";
import { parseClobBook } from "./book.ts";
import { parseGammaEvent } from "./gamma.ts";

export const GAMMA = "https://gamma-api.polymarket.com";
export const CLOB = "https://clob.polymarket.com";
const PAGE = 100;
const MAX_PAGES = 10;
const GAME_SLUG = /^nfl-[a-z]{2,4}-[a-z]{2,4}-\d{4}-\d{2}-\d{2}$/;

/**
 * Polymarket's capabilities. Staleness: the runner refreshes every book by
 * REST every 60 s, so a book unconfirmed for 120 s (two missed refreshes
 * and no stream message) is stale.
 */
export const POLYMARKET_CAPABILITIES: VenueCapabilities = {
  sequence: "hash",
  hasStream: true,
  priceUnit: "usd_per_share",
  stalenessMs: 120_000,
  maxBatch: 100,
};

type Json = Record<string, unknown>;

/**
 * The REST half of the Polymarket adapter.
 * @param http the transport (injected)
 * @param now the clock, unix ms (our received time)
 */
export function polymarketRest(http: HttpDeps, now: () => number) {
  return {
    /**
     * Contracts for NFL games whose venue kickoff is inside the window.
     * @param window unix ms bounds, inclusive
     */
    async discover(window: { from: number; to: number }): Promise<VenueContract[]> {
      const out: VenueContract[] = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const url = `${GAMMA}/events?tag_slug=nfl&closed=false&limit=${String(PAGE)}&offset=${String(page * PAGE)}`;
        const body = await requestJson(http, url);
        if (!Array.isArray(body)) throw new Error("Gamma /events returned a non-array body");
        for (const e of body as Json[]) {
          if (!GAME_SLUG.test(String(e["slug"]))) continue;
          const game = parseGammaEvent(e);
          if (!game || game.startsAt === null) continue;
          if (game.startsAt < window.from || game.startsAt > window.to) continue;
          out.push(...game.contracts);
        }
        if (body.length < PAGE) break;
      }
      return out;
    },
    /**
     * Full books for these contracts.
     * @param contractIds CLOB token ids
     * @returns the books that parsed; one that does not is left out
     */
    async snapshot(contractIds: readonly string[]): Promise<BookSnapshot[]> {
      const out: BookSnapshot[] = [];
      for (let i = 0; i < contractIds.length; i += POLYMARKET_CAPABILITIES.maxBatch) {
        const batch = contractIds.slice(i, i + POLYMARKET_CAPABILITIES.maxBatch);
        const body = await requestJson(http, `${CLOB}/books`, {
          body: batch.map((token_id) => ({ token_id })),
        });
        if (!Array.isArray(body)) throw new Error("CLOB /books returned a non-array body");
        const at = now();
        for (const b of body as Json[]) {
          const s = parseClobBook(b, at);
          if (s) out.push(s);
        }
      }
      return out;
    },
  };
}
