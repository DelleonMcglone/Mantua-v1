import { and, eq, gte, lte } from "drizzle-orm";
import { db } from "../../db/client.ts";
import { events, leagues } from "../../db/schema/markets.ts";
import { logger } from "../logger.ts";
import { SCHEDULE_COVERAGE } from "../schedule/registry.ts";
import { sharedCache } from "../shared-cache.ts";
import { providerFor } from "../sports/active-provider.ts";
import type { LeagueSlug } from "../sports/provider.ts";

/**
 * Task 072 — the D-105 season label per game, from the provider slate the
 * sports sync registers pools with. A combo pool is labelled a playoff pool
 * when any leg is a postseason game; absent season data means regular
 * season. The label has no fee consequence since task 076.
 */

export const SEASON_CACHE_MS = 5 * 60_000;
export const LAUNCH_LEAGUE_SLUGS: readonly LeagueSlug[] = ["nfl"];

async function postseasonIds(league: LeagueSlug): Promise<string[]> {
  return sharedCache.getOrCompute(`combo-season:${league}`, SEASON_CACHE_MS, async () => {
    try {
      const slate = await providerFor(league).getSlate(league);
      return slate.events
        .filter((e) => e.seasonType === "postseason")
        .map((e) => e.providerEventId);
    } catch (err) {
      logger.warn({ league, err }, "combos: season lookup failed — regular-season label assumed");
      return [];
    }
  });
}

/**
 * D-183 — every other league's postseason games from the stored schedule
 * (the feed's season type, written by lib/schedule/store.ts), a day back
 * to sixty days ahead: the window a combo leg can be in.
 */
async function schedulePostseasonIds(): Promise<string[]> {
  return sharedCache.getOrCompute("combo-season:schedule", SEASON_CACHE_MS, async () => {
    try {
      const now = Date.now();
      const rows = await db
        .select({ id: events.providerEventId })
        .from(events)
        .innerJoin(leagues, eq(events.leagueId, leagues.id))
        .where(
          and(
            eq(leagues.coverage, SCHEDULE_COVERAGE),
            eq(events.seasonType, "postseason"),
            gte(events.startsAt, new Date(now - 86_400_000)),
            lte(events.startsAt, new Date(now + 60 * 86_400_000)),
          ),
        );
      return rows.map((r) => r.id);
    } catch (err) {
      logger.warn({ err }, "combos: schedule season lookup failed — regular-season label assumed");
      return [];
    }
  });
}

/** A lookup over every league, built once per request. */
export async function playoffsLookup(): Promise<(providerEventId: string) => boolean> {
  const sets = await Promise.all([
    ...LAUNCH_LEAGUE_SLUGS.map((l) => postseasonIds(l)),
    schedulePostseasonIds(),
  ]);
  const post = new Set(sets.flat());
  return (id) => post.has(id);
}
