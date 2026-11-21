/**
 * Task 012 (D-164) — the daily coverage report for one venue. Pure.
 *
 *  - Games: the schedule's games in the reporting horizon, each counted as
 *    having a mapped contract, only contracts in the review queue, or none.
 *  - Prices: average spread over the day's two-sided, uncrossed tops;
 *    average depth within 2¢ of mid over the day's stored winner books.
 *  - Feed: minutes running (heartbeats), minutes connected, connected share
 *    of running time, stale incidents, resyncs, disconnects.
 *  - Quality: flag counts (`coverage-quality.ts`).
 * A venue with no contract and no heartbeat is not listed.
 */

import type { MatchGame } from "../odds/game-match.ts";
import { qualityCounts } from "./coverage-quality.ts";
import type { TopLike } from "./quality.ts";
import { roundP } from "./units.ts";

export interface CoverageInputs {
  venue: string;
  day: { from: number; to: number };
  games: readonly MatchGame[];
  mappings: readonly {
    venue: string;
    contractId: string;
    marketId: string;
    canonicalGameId: string | null;
    status: string;
    marketKind: string;
  }[];
  tops: readonly (TopLike & { contractId: string })[];
  trades: readonly { contractId: string; receivedAt: number }[];
  depths: readonly number[];
  heartbeats: readonly { at: number; connected: boolean }[];
  incidents: readonly { kind: string }[];
}

const mean = (xs: readonly number[], dp = 4): number | null =>
  xs.length === 0
    ? null
    : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10 ** dp) / 10 ** dp;

/**
 * Build the report.
 * @param i the venue's rows for the day and the games in the horizon
 */
export function coverageReport(i: CoverageInputs) {
  const mine = i.mappings.filter((m) => m.venue === i.venue);
  const mappedGames = new Set(
    mine.filter((m) => m.status === "mapped").map((m) => m.canonicalGameId),
  );
  const anyGames = new Set(mine.map((m) => m.canonicalGameId));
  const ids = i.games.map((g) => g.gameId);
  const listed = mine.length > 0 || i.heartbeats.length > 0;
  const spreads = i.tops
    .filter((t) => t.bestBid !== null && t.bestAsk !== null && t.bestAsk > t.bestBid)
    .map((t) => roundP((t.bestAsk ?? 0) - (t.bestBid ?? 0)));
  const connected = i.heartbeats.filter((h) => h.connected).length;
  const count = (k: string) => i.incidents.filter((x) => x.kind === k).length;
  const venue = {
    venue: i.venue,
    mappedGames: ids.filter((g) => mappedGames.has(g)).length,
    queuedOnlyGames: ids.filter((g) => anyGames.has(g) && !mappedGames.has(g)).length,
    avgSpread: mean(spreads),
    avgDepth2cUsd: mean(i.depths, 2),
    runningMinutes: i.heartbeats.length,
    connectedMinutes: connected,
    connectedPctOfRunning:
      i.heartbeats.length === 0 ? null : Math.round((connected / i.heartbeats.length) * 1000) / 10,
    staleIncidents: count("stale"),
    resyncs: count("resync"),
    disconnects: count("disconnected"),
    quality: qualityCounts(i.tops, i.trades, new Map(mine.map((m) => [m.contractId, m.marketId]))),
  };
  return {
    day: i.day,
    games: ids.length,
    gamesWithoutContract: ids.filter((g) => !anyGames.has(g)),
    venues: listed ? [venue] : [],
  };
}

export type CoverageReport = ReturnType<typeof coverageReport>;
