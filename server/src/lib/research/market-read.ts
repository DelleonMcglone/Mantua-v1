/**
 * Task 030 — the market series the "already priced" check reads, per
 * game, as the home team's win probability: the mid of a mapped winner
 * contract's top of book (Task 012; an away-team contract is turned
 * around), else Task 001's consensus. Read-only; quarantined books are
 * left out.
 */

import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import { venueTopOfBook } from "../../db/schema/venue-data-books.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import { anyVenue } from "../venue-data/read-rows.ts";
import type { PricePoint } from "./checks.ts";

export type MarketSeries = Map<string, { venue: string; series: PricePoint[] }>;
const LOOKBACK_MS = 7 * 86_400_000;

/**
 * @param db the Drizzle client
 * @param games the games in scope
 * @param atMs the run's as_of
 */
export async function marketSeries(
  db: DB,
  games: readonly CanonicalGame[],
  atMs: number,
): Promise<MarketSeries> {
  const out: MarketSeries = new Map();
  if (games.length === 0) return out;
  const since = new Date(atMs - LOOKBACK_MS);
  const ids = games.map((g) => g.gameId);
  const maps = await db
    .select()
    .from(venueContractMappings)
    .where(
      and(
        inArray(venueContractMappings.canonicalGameId, ids),
        eq(venueContractMappings.status, "mapped"),
      ),
    );
  for (const g of games) {
    const m = maps.find((x) => {
      const o = x.outcome as { kind?: string; teamKey?: string } | null;
      return (
        x.canonicalGameId === g.gameId &&
        o?.kind === "winner" &&
        (o.teamKey === g.homeTeamKey || o.teamKey === g.awayTeamKey)
      );
    });
    if (!m) continue;
    const home = (m.outcome as { teamKey: string }).teamKey === g.homeTeamKey;
    const rows = await db
      .select()
      .from(venueTopOfBook)
      .where(
        and(
          anyVenue(venueTopOfBook.venue),
          eq(venueTopOfBook.contractId, m.contractId),
          gte(venueTopOfBook.receivedAt, since),
          isNull(venueTopOfBook.quarantinedAt),
        ),
      );
    const series = rows.flatMap((r) => {
      if (r.bestBid === null || r.bestAsk === null) return [];
      const mid = (Number(r.bestBid) + Number(r.bestAsk)) / 2;
      return [{ ms: r.receivedAt.getTime(), mid: home ? mid : 1 - mid }];
    });
    if (series.length > 0) out.set(g.gameId, { venue: m.venue, series });
  }
  const rest = ids.filter((id) => !out.has(id));
  if (rest.length === 0) return out;
  const cons = await db
    .select()
    .from(consensusProbabilities)
    .where(
      and(
        inArray(consensusProbabilities.canonicalGameId, rest),
        gte(consensusProbabilities.asOf, since),
      ),
    );
  for (const id of rest) {
    const series = cons
      .filter((c) => c.canonicalGameId === id)
      .map((c) => ({ ms: c.asOf.getTime(), mid: Number(c.homeProb) }));
    if (series.length > 0) out.set(id, { venue: "consensus (Task 001)", series });
  }
  return out;
}
