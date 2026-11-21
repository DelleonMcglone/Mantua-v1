/**
 * Task 015 — the rows of the out-of-sample checks, read at each decision
 * time with only what was stored then: the consensus at or before the
 * decision, its books' probabilities, the closing consensus and its books,
 * and the outcome. The interval is the consensus's own (estimation and
 * staleness; the other sources do not move P(home) for the consensus).
 * Read-only.
 */

import { and, inArray, isNotNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { getClosingConsensus, getConsensus } from "../odds/read.ts";
import { CHECK_SEED, LEVELS, type CheckRow, type Level } from "./checks.ts";
import { DRIFT_PER_SQRT_HOUR } from "./constants.ts";
import { bookProbsAt } from "./read.ts";
import { simulate } from "./simulate.ts";
import { consensusEstimation, consensusInput } from "./sources-named.ts";
import { percentileInterval } from "./summarize.ts";

export const DECISIONS: Readonly<Record<string, number>> = {
  "kickoff − 24 h": 24 * 3_600_000,
  "kickoff − 90 min": 90 * 60_000,
};
const DRAWS = 2000;
const LEVEL: Record<Level, number> = { "50": 0.5, "80": 0.8, "95": 0.95 };
const lg = (p: number): number => Math.log(p / (1 - p));
const sd = (xs: readonly number[]): number => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};

/**
 * @param db the Drizzle client
 * @param seasons the seasons to read
 * @returns one row per game and decision time with a consensus then
 */
export async function checkRows(db: DB, seasons: readonly number[]): Promise<CheckRow[]> {
  const games = await db
    .select()
    .from(canonicalGames)
    .where(and(inArray(canonicalGames.season, [...seasons]), isNotNull(canonicalGames.homeScore)));
  const out: CheckRow[] = [];
  for (const g of games) {
    const close = await getClosingConsensus(db, g.gameId);
    if (!close) continue;
    const pc = Number(close.homeProb);
    const closeBooks = await bookProbsAt(db, g.gameId, close.asOf, close.noVigMethod);
    const cDraws = simulate(
      {
        pHome: pc,
        tie: 0,
        sources: [consensusEstimation(closeBooks, pc, CHECK_SEED)],
        draws: DRAWS,
        seed: CHECK_SEED,
      },
      (d) => lg(d.pHome),
    );
    for (const [decision, offset] of Object.entries(DECISIONS)) {
      const at = g.kickoffAt.getTime() - offset;
      const cons = await getConsensus(db, g.gameId, new Date(at));
      if (!cons) continue;
      const p = Number(cons.homeProb);
      const books = await bookProbsAt(db, g.gameId, cons.asOf, cons.noVigMethod);
      const draws = simulate(
        {
          pHome: p,
          tie: 0,
          sources: [
            consensusEstimation(books, p, CHECK_SEED),
            consensusInput((at - cons.asOf.getTime()) / 3_600_000),
          ],
          draws: DRAWS,
          seed: CHECK_SEED,
        },
        (d) => lg(d.pHome),
      );
      const q = Object.fromEntries(
        LEVELS.map((l) => [l, percentileInterval(draws, LEVEL[l]) ?? [lg(p), lg(p)]]),
      ) as Record<Level, [number, number]>;
      const hs = g.homeScore ?? 0;
      const as = g.awayScore ?? 0;
      out.push({
        gameId: g.gameId,
        season: g.season,
        decision,
        z: lg(p),
        q,
        sdI: sd(draws),
        zClose: lg(pc),
        sdClose: sd(cDraws),
        sdMove:
          DRIFT_PER_SQRT_HOUR *
          Math.sqrt(Math.max(close.asOf.getTime() - cons.asOf.getTime(), 0) / 3_600_000),
        y: hs > as ? 1 : hs < as ? 0 : null,
      });
    }
  }
  return out;
}
