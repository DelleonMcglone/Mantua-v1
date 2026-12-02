/**
 * Task 031 — test fixtures: research findings, status observations and
 * one contract's book and trade stream with a chosen final mid, spread,
 * depth and recent volume. Tests never read a live stream.
 */

import type { Stored } from "../research/store-read.ts";
import type { ContractFeed } from "./detect-market.ts";
import type { StatusObservation } from "./detect-status.ts";

/** 2026-11-29T15:00Z, two hours before game G1. */
export const NOW = Date.parse("2026-11-29T15:00:00Z");
export const KICK = NOW + 2 * 3_600_000;

/** A finding on game G1 about player 00-QB. */
export function finding(
  key: string,
  importance: Stored["importance"],
  type: Stored["type"] = "injury_status",
): Stored {
  return {
    key,
    version: 1,
    status: "active",
    claim: "ESPN lists Carson Beck as out.",
    type,
    entities: { gameIds: ["G1"], teamKeys: ["nfl:ARI"], playerIds: ["00-QB"] },
    publishedMs: NOW - 900_000,
    retrievedMs: NOW - 600_000,
    sources: [
      {
        recordId: "r",
        sourceId: "espn_site",
        url: "https://www.espn.com/x",
        outlet: "ESPN",
        tier: "established",
        publishedMs: NOW - 900_000,
        excerpt: "",
      },
    ],
    statusClass: "out",
    inMantua: { reflected: "no", detail: "" },
    priced: {
      judgement: "no_market_data",
      movePoints: null,
      venue: null,
      fromMs: null,
      toMs: null,
      threshold: 0.02,
    },
    importance,
    recordedMs: NOW - 600_000,
  };
}

/** An official report observation for player 00-QB on game G1. */
export const obs = (statusClass: string, publishedMs: number): StatusObservation => ({
  source: "official_report",
  id: `report:${String(publishedMs)}`,
  tier: "official",
  playerId: "00-QB",
  playerName: "Carson Beck",
  teamKey: "nfl:ARI",
  position: "QB",
  gameId: "G1",
  statusClass,
  rawStatus:
    statusClass === "out" ? "Out" : statusClass === "available" ? "available" : "Questionable",
  publishedMs,
});

/**
 * A contract on G1 quoted at 0.42 (spread 0.02, depth 1000 a side) for six
 * hours, then at `jumpTo` for the last five minutes.
 */
export function feed(o: {
  jumpTo: number;
  home?: boolean;
  lastSpread?: number;
  lastDepth?: number;
  recentVolume?: number;
}): ContractFeed {
  const books = [];
  for (let t = NOW - 6 * 3_600_000; t <= NOW - 600_000; t += 300_000)
    books.push({ ms: t, bid: 0.41, ask: 0.43, bidSize: 1000, askSize: 1000 });
  const sp = o.lastSpread ?? 0.02;
  const half = (o.lastDepth ?? 2000) / 2;
  books.push({
    ms: NOW - 120_000,
    bid: o.jumpTo - sp / 2,
    ask: o.jumpTo + sp / 2,
    bidSize: half,
    askSize: half,
  });
  const trades = [];
  for (let t = NOW - 6 * 3_600_000; t < NOW - 900_000; t += 900_000)
    trades.push({ ms: t, size: 100 });
  trades.push({ ms: NOW - 60_000, size: o.recentVolume ?? 100 });
  return {
    contractId: "tok-g1",
    venue: "polymarket",
    gameId: "G1",
    teamKey: "nfl:ARI",
    home: o.home ?? true,
    books,
    trades,
  };
}

/** @returns x, failing the test when it is missing */
export function must<T>(x: T | undefined | null): T {
  if (x === undefined || x === null) throw new Error("expected a value");
  return x;
}
