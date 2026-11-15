/**
 * Task 001 (D-152) — one provider snapshot into the feed's three layers.
 *
 * Raw rows are the provider's outcomes verbatim, one per event, book and
 * market, in the provider's own orientation. No-vig rows cover the
 * moneyline only and are in CANONICAL orientation: when the schedule says
 * the provider's away team is the home team (neutral-site swap), the sides
 * are flipped here so `home_prob` always means the schedule's home team.
 * Consensus rows exist only for matched games and only before the
 * canonical kickoff; a snapshot at or after it is stored as in-play. Pure.
 */

import type {
  NewNoVigRow,
  NewRawOddsSnapshotRow,
  NewConsensusRow,
} from "../../db/schema/odds-snapshots.ts";
import { AGGREGATE_METHODS, aggregateConsensus, type BookQuote } from "./consensus.ts";
import { twoWayNoVig, type DeVigMethod } from "./convert.ts";
import type { OddsEvent, OddsSnapshot } from "./provider.ts";
import { snapshotFlags, type QualityQuote } from "./quality.ts";

export interface MatchedGame {
  gameId: string;
  kickoffMs: number;
  homeAwaySwapped: boolean;
}

export interface DerivedRows {
  raw: NewRawOddsSnapshotRow[];
  noVig: NewNoVigRow[];
  consensus: NewConsensusRow[];
}

const dec = (n: number): string => n.toFixed(7);

/** The two moneyline prices of an event's h2h market, canonical home first. */
function moneyline(
  e: OddsEvent,
  outcomes: readonly { name: string; price: number }[],
  swapped: boolean,
): [number, number] | null {
  const providerHome = outcomes.find((o) => o.name === e.homeTeamName)?.price;
  const providerAway = outcomes.find((o) => o.name === e.awayTeamName)?.price;
  if (providerHome === undefined || providerAway === undefined) return null;
  return swapped ? [providerAway, providerHome] : [providerHome, providerAway];
}

/**
 * Derive every row a snapshot produces.
 * @param snapshot the provider's snapshot
 * @param matches provider event id → matched game, or null when unmatched
 * @param method the de-vig method to store
 */
export function deriveRows(
  snapshot: OddsSnapshot,
  matches: ReadonlyMap<string, MatchedGame | null>,
  method: DeVigMethod,
): DerivedRows {
  const asOf = new Date(snapshot.snapshotAt);
  const out: DerivedRows = { raw: [], noVig: [], consensus: [] };
  for (const e of snapshot.events) {
    const m = matches.get(e.providerEventId) ?? null;
    const kickoffMs = m?.kickoffMs ?? e.commenceMs;
    const inPlay = snapshot.snapshotAt >= kickoffMs;
    const quotes: BookQuote[] = [];
    const quality: QualityQuote[] = [];
    for (const b of e.bookmakers) {
      for (const mk of b.markets) {
        out.raw.push({
          provider: snapshot.provider,
          asOf,
          providerEventId: e.providerEventId,
          canonicalGameId: m?.gameId ?? null,
          commenceAt: new Date(e.commenceMs),
          homeTeamName: e.homeTeamName,
          awayTeamName: e.awayTeamName,
          bookmakerKey: b.key,
          bookmakerLastUpdate: b.lastUpdateMs === null ? null : new Date(b.lastUpdateMs),
          marketKey: mk.key,
          outcomes: mk.outcomes,
          inPlay,
        });
        if (mk.key !== "h2h") continue;
        const prices = moneyline(e, mk.outcomes, m?.homeAwaySwapped ?? false);
        const nv = prices ? twoWayNoVig(prices[0], prices[1], method) : null;
        if (!prices || !nv) continue;
        out.noVig.push({
          provider: snapshot.provider,
          asOf,
          providerEventId: e.providerEventId,
          canonicalGameId: m?.gameId ?? null,
          bookmakerKey: b.key,
          rawHomePrice: prices[0],
          rawAwayPrice: prices[1],
          homeImplied: dec(nv.homeImplied),
          awayImplied: dec(nv.awayImplied),
          overround: dec(nv.overround),
          noVigMethod: method,
          homeProb: dec(nv.home),
          awayProb: dec(nv.away),
          inPlay,
        });
        quotes.push({ book: b.key, homeProb: nv.home });
        quality.push({
          book: b.key,
          homeImplied: nv.homeImplied,
          awayImplied: nv.awayImplied,
          homeProb: nv.home,
          lastUpdateMs: b.lastUpdateMs,
        });
      }
    }
    if (!m || inPlay || quotes.length === 0) continue;
    const flags = snapshotFlags(quality, snapshot.snapshotAt);
    for (const aggregate of AGGREGATE_METHODS) {
      const c = aggregateConsensus(quotes, aggregate);
      if (!c) continue;
      out.consensus.push({
        canonicalGameId: m.gameId,
        asOf,
        kickoffAt: new Date(m.kickoffMs),
        provider: snapshot.provider,
        aggregateMethod: aggregate,
        noVigMethod: method,
        homeProb: dec(c.homeProb),
        awayProb: dec(c.awayProb),
        bookCount: c.bookCount,
        books: c.books,
        flags,
      });
    }
  }
  return out;
}
