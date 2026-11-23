/**
 * Task 030 rule R-2 in Task 020 — research findings Task 020 must look
 * at: active, high-importance findings on the game, published before
 * kickoff and recorded by as_of, that Mantua's inputs do not yet hold.
 * They are listed under "what to check", which makes an otherwise
 * Actionable or Wait call Investigate. The call never reads a finding as
 * a number: findings change no probability or EV.
 */

import type { DB } from "../../db/client.ts";
import { latestFindings } from "../research/store-read.ts";
import type { Facts } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param facts the opportunity's facts at as_of
 * @returns the facts with the research findings Task 020 must check
 */
export async function withResearch(db: DB, facts: Facts): Promise<Facts> {
  const found = await latestFindings(db, [facts.gameId], facts.asOf);
  const unreflected = found
    .filter(
      (f) =>
        f.status === "active" &&
        f.importance === "high" &&
        f.inMantua.reflected === "no" &&
        f.publishedMs < facts.kickoffMs,
    )
    .map((f) => ({ key: f.key, claim: f.claim }));
  return { ...facts, research: { unreflected } };
}
