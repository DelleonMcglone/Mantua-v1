/**
 * Task 020 — the venue's liquidity over time (Task 017's `overTime` rows)
 * from the stored books of the last seven days, for the Wait rule's
 * "liquidity is usually much deeper later". Read-only; the measures are
 * Task 017's own.
 */

import type { DB } from "../../db/client.ts";
import { overTime, type LiquidityObs } from "../liquidity/over-time.ts";
import { bookProfile } from "../liquidity/profile.ts";
import { booksWithKickoff, LOOKBACK_MS } from "../liquidity/read.ts";
import { getConsensus } from "../odds/read.ts";
import type { History } from "./facts-read.ts";

/**
 * @param db the Drizzle client
 * @param venue the venue whose books to read
 * @param now unix ms
 * @returns the time-before-kickoff rows by game type
 */
export async function liquidityHistory(db: DB, venue: string, now: number): Promise<History> {
  const series = await booksWithKickoff(db, venue, now - LOOKBACK_MS, now);
  const consensus = new Map<string, number | null>();
  for (const g of new Set(series.map((s) => s.gameId)))
    consensus.set(g, Number((await getConsensus(db, g, new Date(now)))?.homeProb ?? NaN) || null);
  const obs: LiquidityObs[] = series.flatMap((s) =>
    s.books.map((b) => {
      const p = bookProfile(b.book);
      return {
        venue,
        contractId: s.contractId,
        t: b.t,
        kickoff: s.kickoff,
        spread: p.spread,
        depth2c: p.ask.bands.find((x) => x.band === 0.02)?.contracts ?? 0,
        consensus: consensus.get(s.gameId) ?? null,
      };
    }),
  );
  return overTime(obs);
}
