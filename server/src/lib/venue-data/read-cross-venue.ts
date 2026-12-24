/**
 * Task 012 (D-164) — the cross-venue view of one game at `as_of`, read
 * from the store: the game's venue contracts (`getMarket`), the depth
 * within 2¢ of mid from each winner contract's last stored book, the
 * Task 001 consensus (`getConsensus`, pre-kickoff only), each winner
 * contract's spec in force (Task 013: completeness, payout probability,
 * equivalence), and the Task 008
 * synthesis from an injected loader. The stored synthesis sits in a
 * Task 010 shadow store, which only evaluation and monitoring code may
 * read (D-162), so the loader is supplied by the operator script
 * (`venue-data-cross-venue.ts`); without one the synthesis is null and the
 * view says why. Everything at or before `as_of`. Operator-only.
 */

import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { getConsensus } from "../odds/read.ts";
import { specViews } from "../contract-spec/cross-venue-specs.ts";
import { getSpec } from "../contract-spec/store.ts";
import { makeBook } from "./book.ts";
import { crossVenue, depthWithin } from "./cross-venue.ts";
import type { BookLevel, VenueId } from "./model.ts";
import { getMarket } from "./read.ts";
import { latestBook } from "./read-rows.ts";
import { level } from "./units.ts";

/** The synthesis at or before `as_of`, or null. */
export type SynthesisLoader = (
  gameId: string,
  asOf: number,
) => Promise<{ pHome: number; recordedAt: number; decision: string; version: string } | null>;

/** Without a loader there is no synthesis, and the view says why. */
export const NO_SYNTHESIS_NOTE =
  "synthesis not read here: it lives in a Task 010 shadow store; run npm run venue-data:cross-venue";

/** Depth band: 2¢ either side of mid. */
export const DEPTH_BAND = 0.02;

const levels = (rows: unknown): BookLevel[] =>
  (rows as [string, string][])
    .map(([p, s]) => level(p, s))
    .filter((l): l is BookLevel => l !== null);

/**
 * The cross-venue view.
 * @param db the Drizzle client
 * @param gameId Task 001's canonical game id
 * @param asOf unix ms
 * @param loadSynthesis the synthesis loader (scripts only); omitted, the synthesis is null
 * @param venues only these venues' contracts are read; every venue when omitted
 * @returns the view, or null when the game is not on the schedule
 */
export async function getCrossVenue(
  db: DB,
  gameId: string,
  asOf: number,
  loadSynthesis?: SynthesisLoader,
  venues?: readonly VenueId[],
) {
  const g = (
    await db.select().from(canonicalGames).where(eq(canonicalGames.gameId, gameId)).limit(1)
  ).at(0);
  if (!g) return null;
  const at = new Date(asOf);
  const market = await getMarket(db, gameId, asOf, venues);
  const depth: Record<string, number> = {};
  for (const c of market.contracts) {
    const o = c.mapping.outcome;
    if (c.contract.marketKind !== "moneyline" || o?.kind !== "winner" || c.top?.mid == null)
      continue;
    const b = await latestBook(db, c.contract.contractId, at);
    if (b)
      depth[o.teamKey] = depthWithin(
        makeBook(levels(b.bids), levels(b.asks)),
        c.top.mid,
        DEPTH_BAND,
      );
  }
  const cons = await getConsensus(db, gameId, at);
  const synth = loadSynthesis ? await loadSynthesis(gameId, asOf) : null;
  const winners = market.contracts.filter((c) => c.contract.marketKind === "moneyline");
  const specRows = (
    await Promise.all(winners.map((c) => getSpec(db, c.contract.contractId, asOf)))
  ).filter((r) => r !== null);
  const specs = specViews(
    specRows,
    cons ? Number(cons.homeProb) : null,
    g.seasonType === "POST" ? "POST" : "REG",
  );
  return crossVenue({
    game: {
      gameId,
      homeTeamKey: g.homeTeamKey,
      awayTeamKey: g.awayTeamKey,
      kickoffMs: g.kickoffAt.getTime(),
    },
    asOf,
    contracts: market.contracts,
    depth,
    consensus: cons
      ? { pHome: Number(cons.homeProb), asOf: cons.asOf.getTime(), books: cons.bookCount }
      : null,
    synthesis: synth,
    synthesisNote: loadSynthesis ? null : NO_SYNTHESIS_NOTE,
    specs,
  });
}
