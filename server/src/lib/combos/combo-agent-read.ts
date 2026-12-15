import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues } from "../../db/schema/index.ts";
import { logger } from "../logger.ts";
import { sharedCache } from "../shared-cache.ts";
import { providerFor } from "../sports/active-provider.ts";
import type { LeagueSlug } from "../sports/provider.ts";
import type { EdgeCandidate } from "./combo-agent.ts";
import { latestPricesBps, legCandidatesFrom, readOpenLegRows } from "./combo-read.ts";
import { LAUNCH_LEAGUE_SLUGS, playoffsLookup } from "./combo-season.ts";
import { SCHEDULE_COVERAGE } from "../schedule/registry.ts";

/**
 * Task 072 / CB-006 — the agent's candidate legs: every open market with
 * an upcoming or in-play game, its recorded pool price, and the
 * provider's own win probability as the consensus the edge is measured
 * against. The provider line is the same number the slate seeds pools
 * with; no model estimate enters here.
 */

export const PROPOSAL_HORIZON_SECONDS = 7 * 24 * 3600;
const CONSENSUS_CACHE_MS = 5 * 60_000;

/** Home win probability (bps) per provider event id, from the provider slate. */
async function consensusFor(league: LeagueSlug): Promise<Map<string, number>> {
  const entries = await sharedCache.getOrCompute(
    `combo-consensus:${league}`,
    CONSENSUS_CACHE_MS,
    async (): Promise<[string, number][]> => {
      try {
        const slate = await providerFor(league).getSlate(league);
        return slate.events
          .filter((e) => typeof e.homeWinProbabilityBps === "number")
          .map((e) => [e.providerEventId, e.homeWinProbabilityBps as number]);
      } catch (err) {
        logger.warn({ league, err }, "combos: consensus slate unavailable");
        return [];
      }
    },
  );
  return new Map(entries);
}

/** A schedule league's stored sportsbook line (D-183), bps. */
export interface StoredLine {
  homeBps: number;
  drawBps: number | null;
}

/**
 * The consensus a leg's edge is measured against. The NFL's is the
 * provider slate's home probability. Every other league's is the stored
 * sportsbook line, the one its markets opened from (D-183), with a
 * soccer game's Draw its own number and the away side the rest. A Draw
 * on an NFL game, or a game with no line, has none.
 */
export function consensusBpsFor(
  outcomeIndex: 0 | 1 | 2,
  nflHomeBps: number | undefined,
  line: StoredLine | undefined,
): number | null {
  if (nflHomeBps !== undefined) {
    if (outcomeIndex === 2) return null;
    return outcomeIndex === 0 ? nflHomeBps : 10_000 - nflHomeBps;
  }
  if (!line) return null;
  if (outcomeIndex === 0) return line.homeBps;
  if (outcomeIndex === 2) return line.drawBps;
  return 10_000 - line.homeBps - (line.drawBps ?? 0);
}

/** Stored lines of schedule games still to be played: the line is the
 *  pregame one, so a game in play has no consensus here. */
async function storedLines(
  db: DB,
  providerEventIds: readonly string[],
): Promise<Map<string, StoredLine>> {
  const out = new Map<string, StoredLine>();
  if (providerEventIds.length === 0) return out;
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      homeBps: events.lineHomeBps,
      drawBps: events.lineDrawBps,
    })
    .from(events)
    .innerJoin(leagues, eq(leagues.id, events.leagueId))
    .where(
      and(
        eq(leagues.coverage, SCHEDULE_COVERAGE),
        eq(events.status, "scheduled"),
        isNotNull(events.lineHomeBps),
        inArray(events.providerEventId, [...providerEventIds]),
      ),
    );
  for (const r of rows) {
    if (r.homeBps !== null) out.set(r.providerEventId, { homeBps: r.homeBps, drawBps: r.drawBps });
  }
  return out;
}

export async function readEdgeCandidates(db: DB, nowSeconds: number): Promise<EdgeCandidate[]> {
  const rows = await readOpenLegRows(db, nowSeconds, PROPOSAL_HORIZON_SECONDS);
  const launch = new Set<string>(LAUNCH_LEAGUE_SLUGS);
  const [prices, playoffsOf, lines, ...consensus] = await Promise.all([
    latestPricesBps(
      db,
      rows.map((r) => r.marketId),
    ),
    playoffsLookup(),
    storedLines(db, [
      ...new Set(rows.filter((r) => !launch.has(r.league)).map((r) => r.providerEventId)),
    ]),
    ...LAUNCH_LEAGUE_SLUGS.map((l) => consensusFor(l)),
  ]);
  const homeBps = new Map<string, number>();
  for (const m of consensus) for (const [id, bps] of m) homeBps.set(id, bps);
  return legCandidatesFrom(rows, prices, playoffsOf).map((leg) => ({
    ...leg,
    consensusBps: launch.has(leg.league ?? "")
      ? consensusBpsFor(leg.outcomeIndex, homeBps.get(leg.providerEventId), undefined)
      : consensusBpsFor(leg.outcomeIndex, undefined, lines.get(leg.providerEventId)),
  }));
}
