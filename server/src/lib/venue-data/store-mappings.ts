/**
 * Task 012 (D-164) — Postgres writes for the current mapping of each
 * contract (the owner's review queue is `status = 'review'`), and the read
 * of Task 001's schedule the mapping needs.
 */

import { and, gte, lte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import type { MatchGame } from "../odds/game-match.ts";
import type { MappingResult } from "./mapping.ts";
import type { VenueId } from "./model.ts";

/** Upsert the current mapping of each contract. */
export async function saveMappings(
  db: DB,
  venue: VenueId,
  rs: readonly MappingResult[],
): Promise<void> {
  if (rs.length === 0) return;
  await db
    .insert(venueContractMappings)
    .values(
      rs.map((r) => ({
        venue,
        contractId: r.contractId,
        status: r.status,
        canonicalGameId: r.canonicalGameId,
        outcome: r.outcome,
        flags: r.flags,
        reasons: r.reasons,
        templateId: r.templateId,
        template: r.template,
      })),
    )
    .onConflictDoUpdate({
      target: [venueContractMappings.venue, venueContractMappings.contractId],
      set: {
        status: sql`excluded.status`,
        canonicalGameId: sql`excluded.canonical_game_id`,
        outcome: sql`excluded.outcome`,
        flags: sql`excluded.flags`,
        reasons: sql`excluded.reasons`,
        templateId: sql`excluded.template_id`,
        template: sql`excluded.template`,
        updatedAt: sql`now()`,
      },
    });
}

/** Schedule games with kickoffs in the window (Task 001's canonical_games). */
export async function scheduleGames(
  db: DB,
  window: { from: number; to: number },
): Promise<MatchGame[]> {
  const rows = await db
    .select()
    .from(canonicalGames)
    .where(
      and(
        gte(canonicalGames.kickoffAt, new Date(window.from)),
        lte(canonicalGames.kickoffAt, new Date(window.to)),
      ),
    );
  return rows.map((g) => ({
    gameId: g.gameId,
    homeTeamKey: g.homeTeamKey,
    awayTeamKey: g.awayTeamKey,
    kickoffMs: g.kickoffAt.getTime(),
  }));
}
