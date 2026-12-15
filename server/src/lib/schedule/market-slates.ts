/**
 * D-183 — the slates the chats' market reads search: the NFL's, and every
 * other league's games that have a market. A named league reads only its
 * own; none reads them all. A schedule league whose read fails is left
 * out, as Discover leaves it out. Shared by the Sports Agent (agent-chat.ts)
 * and the home page's chat (research-chat.ts).
 */
import { db } from "../../db/client.ts";
import { scheduleMarketSlates } from "../../routes/sports-slate.ts";
import { withLiveOdds } from "../sports/live-odds.ts";
import type { PublicSlate } from "../sports/public-slate.ts";
import { readCanonicalPublicSlate } from "../sports/store.ts";
import { isScheduleLeagueId, SCHEDULE_LEAGUES } from "./registry.ts";

/** Every league a market read can name: the NFL first. */
export const MARKET_READ_LEAGUES: string[] = ["nfl", ...SCHEDULE_LEAGUES.map((l) => l.leagueId)];

export async function marketSlates(league: unknown): Promise<PublicSlate[]> {
  const nfl = league === undefined || league === "nfl";
  const [nflSlates, schedule] = await Promise.all([
    nfl
      ? readCanonicalPublicSlate(db, "nfl")
          .then(withLiveOdds)
          .then((s) => [s])
      : Promise.resolve([]),
    league === undefined
      ? scheduleMarketSlates("all")
      : isScheduleLeagueId(league)
        ? scheduleMarketSlates([league])
        : Promise.resolve({ slates: [], failed: [] }),
  ]);
  return [...nflSlates, ...schedule.slates];
}
