/**
 * Task 104 — the resolved games the coverage report counts against: this
 * season's final NFL regular-season games from the canonical events
 * table, the same selection the shadow recorder's finals use. Read-only.
 */

import { and, eq, gte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events } from "../../db/schema/markets.ts";
import type { ResolvedGame } from "./coverage.ts";
import { SEASON_START_2026 } from "./team-strength/shadow-elo.ts";

export async function readResolvedGames(db: DB): Promise<ResolvedGame[]> {
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      startsAt: events.startsAt,
      seasonType: events.seasonType,
    })
    .from(events)
    .where(
      and(
        eq(events.status, "final"),
        gte(events.startsAt, new Date(SEASON_START_2026)),
        sql`${events.homeTeamKey} like 'nfl:%'`,
      ),
    );
  return rows
    .filter((r) => r.seasonType !== "preseason")
    .map((r) => ({ providerEventId: r.providerEventId, startsAt: r.startsAt }));
}
