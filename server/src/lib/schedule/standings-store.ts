/** The standings pass's database side, and the read the routes serve. */
import { eq, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { leagueStandings } from "../../db/schema/index.ts";
import type { LeagueStandings, StandingsStore } from "./standings.ts";

export function makeStandingsStore(db: DB): StandingsStore {
  return {
    async save(standings) {
      const row = {
        season: standings.season.slice(0, 96),
        groups: standings.groups,
        fetchedAt: new Date(standings.fetchedAt),
      };
      await db
        .insert(leagueStandings)
        .values({ leagueSlug: standings.leagueId, ...row })
        .onConflictDoUpdate({
          target: leagueStandings.leagueSlug,
          set: { ...row, updatedAt: sql`now()` },
        });
    },
  };
}

/** A league's stored standings; null when none has been stored. */
export async function readStandings(db: DB, leagueId: string): Promise<LeagueStandings | null> {
  const rows = await db
    .select()
    .from(leagueStandings)
    .where(eq(leagueStandings.leagueSlug, leagueId))
    .limit(1);
  const row = rows.at(0);
  if (!row) return null;
  return {
    leagueId: row.leagueSlug,
    season: row.season,
    groups: row.groups,
    fetchedAt: row.fetchedAt.getTime(),
  };
}
