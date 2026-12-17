/**
 * Seeder capital engine (D-189) — the event and demand inputs to the
 * funding order, read from what is already stored:
 * - ranked: either team carries a poll rank (events.home_rank/away_rank);
 * - national broadcast: the game has a national TV network (events.broadcast);
 * - demand: paper positions opened on the game in the last seven days,
 *   the interest people have already shown in it.
 * Read-only; a failed read leaves the game at its league and time score.
 */
import { and, gte, inArray, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events } from "../../db/schema/markets.ts";
import { paperPositions } from "../../db/schema/paper.ts";
import { logger } from "../logger.ts";
import type { FundingMeta } from "../sports/markets-onchain.ts";

export const DEMAND_WINDOW_MS = 7 * 86_400_000;

export async function readFundingMeta(
  db: DB,
  providerEventIds: readonly string[],
  now: Date = new Date(),
): Promise<Map<string, FundingMeta>> {
  const out = new Map<string, FundingMeta>();
  if (providerEventIds.length === 0) return out;
  const ids = [...new Set(providerEventIds)];
  try {
    const [eventRows, demandRows] = await Promise.all([
      db
        .select({
          id: events.providerEventId,
          homeRank: events.homeRank,
          awayRank: events.awayRank,
          broadcast: events.broadcast,
        })
        .from(events)
        .where(inArray(events.providerEventId, ids)),
      db
        .select({ id: paperPositions.providerEventId, n: sql<string>`count(*)::text` })
        .from(paperPositions)
        .where(
          and(
            inArray(paperPositions.providerEventId, ids),
            gte(paperPositions.createdAt, new Date(now.getTime() - DEMAND_WINDOW_MS)),
          ),
        )
        .groupBy(paperPositions.providerEventId),
    ]);
    const demand = new Map(demandRows.map((r) => [r.id, Number(r.n)]));
    for (const r of eventRows) {
      out.set(r.id, {
        ranked: r.homeRank != null || r.awayRank != null,
        nationalBroadcast: (r.broadcast ?? "").trim() !== "",
        demand: demand.get(r.id) ?? 0,
      });
    }
  } catch (err) {
    logger.warn({ err }, "seeder capital: funding inputs unreadable; ordering by league and time");
  }
  return out;
}
