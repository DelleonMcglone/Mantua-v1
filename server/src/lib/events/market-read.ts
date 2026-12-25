/**
 * Task 031 — the market stream for a window (Task 012): every mapped
 * winner contract on games from five hours before now (games in play) to
 * a week ahead, with its top-of-book points and trades over the baseline
 * and the window, and the venue incidents around it. Quarantined rows are
 * left out. Read-only.
 */

import { and, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueTopOfBook, venueTrades } from "../../db/schema/venue-data-books.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import { venueFeedIncidents } from "../../db/schema/venue-data-feed.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import { anyVenue } from "../venue-data/read-rows.ts";
import type { ContractFeed, Incident } from "./detect-market.ts";
import type { MonitorSettings } from "./settings.ts";

const n = (x: string | null): number | null => (x === null ? null : Number(x));

/** The games the market stream watches at `now`: in play or within a week. */
export const watchedGames = (games: readonly CanonicalGame[], now: number) =>
  games.filter((g) => g.kickoffMs > now - 5 * 3_600_000 && g.kickoffMs <= now + 7 * 86_400_000);

/**
 * @param db the Drizzle client
 * @param games the watched games
 * @param sinceMs the window's start
 * @param untilMs the window's end
 * @param s the monitor settings
 */
export async function marketFeeds(
  db: DB,
  games: readonly CanonicalGame[],
  sinceMs: number,
  untilMs: number,
  s: MonitorSettings,
): Promise<{ feeds: ContractFeed[]; incidents: Incident[] }> {
  if (games.length === 0) return { feeds: [], incidents: [] };
  const maps = await db
    .select()
    .from(venueContractMappings)
    .where(
      and(
        inArray(
          venueContractMappings.canonicalGameId,
          games.map((g) => g.gameId),
        ),
        eq(venueContractMappings.status, "mapped"),
      ),
    );
  const from = new Date(sinceMs - s.baselineHours * 3_600_000 - s.priceWindowMinutes * 60_000);
  const until = new Date(untilMs);
  const feeds: ContractFeed[] = [];
  for (const m of maps) {
    const o = m.outcome as { kind?: string; teamKey?: string } | null;
    const g = games.find((x) => x.gameId === m.canonicalGameId);
    if (!g || o?.kind !== "winner" || !o.teamKey) continue;
    const books = await db
      .select()
      .from(venueTopOfBook)
      .where(
        and(
          anyVenue(venueTopOfBook.venue),
          eq(venueTopOfBook.contractId, m.contractId),
          gte(venueTopOfBook.receivedAt, from),
          lte(venueTopOfBook.receivedAt, until),
          isNull(venueTopOfBook.quarantinedAt),
        ),
      );
    const trades = await db
      .select()
      .from(venueTrades)
      .where(
        and(
          anyVenue(venueTrades.venue),
          eq(venueTrades.contractId, m.contractId),
          gte(venueTrades.receivedAt, from),
          lte(venueTrades.receivedAt, until),
          isNull(venueTrades.quarantinedAt),
        ),
      );
    feeds.push({
      contractId: m.contractId,
      venue: m.venue,
      gameId: g.gameId,
      teamKey: o.teamKey,
      home: o.teamKey === g.homeTeamKey,
      books: books.map((b) => ({
        ms: b.receivedAt.getTime(),
        bid: n(b.bestBid),
        ask: n(b.bestAsk),
        bidSize: n(b.bidSize),
        askSize: n(b.askSize),
      })),
      trades: trades.map((t) => ({ ms: t.receivedAt.getTime(), size: n(t.size) ?? 0 })),
    });
  }
  const guard = s.outageGuardMinutes * 60_000;
  const inc = await db
    .select()
    .from(venueFeedIncidents)
    .where(
      and(
        gte(venueFeedIncidents.at, new Date(sinceMs - s.priceWindowMinutes * 60_000 - guard)),
        lte(venueFeedIncidents.at, new Date(untilMs + guard)),
      ),
    );
  const incidents = inc
    .filter((i) => i.kind !== "connected")
    .map((i) => ({ ms: i.at.getTime(), venue: i.venue, contractId: i.contractId, kind: i.kind }));
  return { feeds, incidents };
}
