/**
 * Task 020 — the venue's liquidity over time (Task 017's `overTime` rows)
 * from the stored books of the last seven days, for the Wait rule's
 * "liquidity is usually much deeper later". Read-only; the measures are
 * Task 017's own.
 */

import type { DB } from "../../db/client.ts";
import { overTime } from "../liquidity/over-time.ts";
import { liquidityObs, LOOKBACK_MS } from "../liquidity/read.ts";
import type { History } from "./facts-read.ts";

/**
 * @param db the Drizzle client
 * @param venue the venue whose books to read
 * @param now unix ms
 * @returns the time-before-kickoff rows by game type
 */
export async function liquidityHistory(db: DB, venue: string, now: number): Promise<History> {
  return overTime(await liquidityObs(db, venue, now - LOOKBACK_MS, now));
}
