/**
 * Task 031 — status observations for a window: the official injury
 * report (Task 004's nflverse rows, at their filing time or the report
 * rule) and the injury feed Mantua ingests (`injuries`: a report when it
 * is recorded, a return to available when it is resolved), linked to GSIS
 * ids through Task 030's roster crosswalk. Read-only.
 */

import { and, eq, gt, lte, or } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { injuries, players } from "../../db/schema/markets.ts";
import { rowAsOf, type InjuryRow } from "../adjust/injuries.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import { gameFor, type Crosswalk } from "../research/linking.ts";
import { fromReportStatus, statusClass } from "../research/status.ts";
import type { StatusObservation } from "./detect-status.ts";

const gameOfRow = (r: InjuryRow, games: readonly CanonicalGame[]) =>
  games.find(
    (g) =>
      g.season === r.season &&
      g.week === r.week &&
      [g.homeTeamKey, g.awayTeamKey].includes(`nfl:${r.team}`),
  );

/** Official report rows that became public in (sinceMs, untilMs]. */
export function officialObservations(
  rows: readonly InjuryRow[],
  games: readonly CanonicalGame[],
  cw: Crosswalk,
  sinceMs: number,
  untilMs: number,
): StatusObservation[] {
  return rows.flatMap((r) => {
    const g = gameOfRow(r, games);
    if (!g) return [];
    const at = rowAsOf(r, g.kickoffMs);
    if (at <= sinceMs || at > untilMs) return [];
    return [
      {
        source: "official_report" as const,
        id: `report:${String(r.season)}:${String(r.week)}:${r.playerId}`,
        tier: "official" as const,
        playerId: r.playerId,
        playerName: cw.byGsis.get(r.playerId)?.name ?? r.playerId,
        teamKey: `nfl:${r.team}`,
        position: r.position,
        gameId: g.gameId,
        statusClass: fromReportStatus(r.status),
        rawStatus: r.status,
        publishedMs: at,
      },
    ];
  });
}

/** The injury feed's reports and resolutions recorded in (sinceMs, untilMs]. */
export async function feedObservations(
  db: DB,
  games: readonly CanonicalGame[],
  cw: Crosswalk,
  sinceMs: number,
  untilMs: number,
): Promise<StatusObservation[]> {
  const since = new Date(sinceMs);
  const until = new Date(untilMs);
  const rows = await db
    .select({ i: injuries, p: players })
    .from(injuries)
    .innerJoin(players, eq(players.id, injuries.playerId))
    .where(
      or(
        and(gt(injuries.reportedAt, since), lte(injuries.reportedAt, until)),
        and(gt(injuries.resolvedAt, since), lte(injuries.resolvedAt, until)),
      ),
    );
  return rows.flatMap(({ i, p }) => {
    const byId =
      p.provider === "espn" ? cw.byEspn : p.provider === "sportradar" ? cw.bySportradar : null;
    const who = byId?.get(p.providerPlayerId);
    if (!who) return [];
    const resolved = i.resolvedAt !== null && i.resolvedAt > since && i.resolvedAt <= until;
    const at = (resolved ? i.resolvedAt : i.reportedAt)?.getTime() ?? untilMs;
    const gameId = gameFor(who.team, at, games);
    const cls = resolved
      ? "available"
      : statusClass(i.status === "ir" ? "injured reserve" : i.status.replace("_", "-"));
    if (!gameId || !cls) return [];
    return [
      {
        source: "injury_feed" as const,
        id: `feed:${i.provider}:${i.id}:${resolved ? "resolved" : "reported"}`,
        tier: i.provider === "sportradar" ? ("official" as const) : ("established" as const),
        playerId: who.gsisId,
        playerName: who.name,
        teamKey: `nfl:${who.team}`,
        position: who.position,
        gameId,
        statusClass: cls,
        rawStatus: resolved ? "available" : i.status,
        publishedMs: at,
      },
    ];
  });
}
