/**
 * Task 013 — settlements in Postgres: the contracts awaiting settlement
 * (followed, game kicked off at least two hours ago, not yet recorded), the
 * official result from Task 001's `canonical_games` (final when both scores
 * are present; overtime is not recorded there, so it is null), the checked
 * settlements, and the per-venue settlement history.
 */

import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueContractMappings, venueContracts } from "../../db/schema/venue-data-contracts.ts";
import type { VenueId } from "../venue-data/model.ts";
import { settlementHistory, type GameResult } from "./settlement.ts";
import type { PendingContract, SettlementRow } from "./settlement-sync.ts";

const SETTLE_AFTER_MS = 2 * 3_600_000;

/** Followed contracts whose game kicked off at least two hours ago and that have no settlement row. */
export async function pendingSettlements(
  db: DB,
  venue: VenueId,
  now: number,
): Promise<PendingContract[]> {
  const c = venueContracts;
  const m = venueContractMappings;
  const s = contractSettlements;
  const rows = await db
    .select({
      contractId: c.contractId,
      marketId: c.marketId,
      gameId: m.canonicalGameId,
      kickoff: canonicalGames.kickoffAt,
    })
    .from(c)
    .innerJoin(m, and(eq(m.venue, c.venue), eq(m.contractId, c.contractId)))
    .innerJoin(canonicalGames, eq(canonicalGames.gameId, m.canonicalGameId))
    .leftJoin(s, and(eq(s.venue, c.venue), eq(s.contractId, c.contractId)))
    .where(
      and(
        eq(c.venue, venue),
        isNotNull(m.canonicalGameId),
        isNull(s.contractId),
        lt(canonicalGames.kickoffAt, new Date(now - SETTLE_AFTER_MS)),
      ),
    );
  return rows.map((r) => ({
    contractId: r.contractId,
    marketId: r.marketId,
    canonicalGameId: r.gameId ?? "",
    kickoffMs: r.kickoff.getTime(),
  }));
}

/** The official result of a game, as the schedule records it. */
export async function gameResult(db: DB, gameId: string): Promise<GameResult> {
  const g = (
    await db.select().from(canonicalGames).where(eq(canonicalGames.gameId, gameId)).limit(1)
  ).at(0);
  const final = g?.homeScore != null && g.awayScore != null;
  return {
    status: final ? "final" : "unknown",
    homeScore: g?.homeScore ?? null,
    awayScore: g?.awayScore ?? null,
    overtime: null,
  };
}

/** Store (or refresh) a checked settlement. */
export async function saveSettlement(
  db: DB,
  venue: VenueId,
  r: SettlementRow,
  observedAt: number,
): Promise<void> {
  const values = {
    venue,
    contractId: r.contractId,
    canonicalGameId: r.canonicalGameId,
    settledAt: new Date(r.settledAt),
    observedAt: new Date(observedAt),
    actualPayout: String(r.actualPayout),
    predictedPayout: r.predictedPayout === null ? null : String(r.predictedPayout),
    predictedReason: r.predictedReason,
    delayHours: String(r.delayHours),
    judgedForTime: r.judgedForTime,
    flags: r.flags,
    statuses: r.statuses,
    specVersion: r.specVersion,
  };
  await db
    .insert(contractSettlements)
    .values(values)
    .onConflictDoUpdate({
      target: [contractSettlements.venue, contractSettlements.contractId],
      set: { ...values, updatedAt: sql`now()` },
    });
}

/** Settlement history per venue (on-time rate where judged, mismatches, average delay). */
export async function readSettlementHistory(db: DB) {
  const rows = await db.select().from(contractSettlements);
  return settlementHistory(
    rows.map((r) => ({
      venue: r.venue as VenueId,
      contractId: r.contractId,
      delayHours: Number(r.delayHours),
      judgedForTime: r.judgedForTime,
      flags: r.flags as string[],
    })),
  );
}

/** Flagged settlements the owner has not acknowledged. */
export async function openSettlementFlags(db: DB) {
  const rows = await db
    .select()
    .from(contractSettlements)
    .where(
      and(
        isNull(contractSettlements.acknowledgedAt),
        sql`jsonb_array_length(${contractSettlements.flags}) > 0`,
      ),
    );
  return rows.map((r) => ({
    venue: r.venue,
    contractId: r.contractId,
    gameId: r.canonicalGameId,
    flags: r.flags as string[],
    settledAt: r.settledAt.getTime(),
  }));
}
