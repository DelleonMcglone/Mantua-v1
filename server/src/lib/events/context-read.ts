/**
 * Task 031 — what events are routed to, read for the games in scope: the
 * open Task 020 calls, the open Task 028 previews (unexpired, no
 * decision), the Task 021 theses and their states, and the games with an
 * open paper position with their exposure (Tasks 022 and 024). Read-only.
 */

import { and, gt, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { theses } from "../../db/schema/theses.ts";
import { tradePreviewDecisions, tradePreviews } from "../../db/schema/trade-previews.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { openCalls } from "../research/live.ts";
import { stateOf } from "../thesis/record.ts";
import type { RouteContext } from "./route.ts";

const usd = (x: number): string => `${x < 0 ? "−" : "+"}$${Math.abs(x).toFixed(2)}`;

/** Open previews on the contracts: unexpired, with no decision recorded. */
async function openPreviews(db: DB, gameOf: ReadonlyMap<string, string>, now: number) {
  const contracts = [...gameOf.keys()];
  if (contracts.length === 0) return [];
  const open = await db
    .select()
    .from(tradePreviews)
    .where(
      and(gt(tradePreviews.expiresAt, new Date(now)), inArray(tradePreviews.contractId, contracts)),
    );
  if (open.length === 0) return [];
  const decisions = await db
    .select()
    .from(tradePreviewDecisions)
    .where(
      inArray(
        tradePreviewDecisions.previewId,
        open.map((p) => p.id),
      ),
    );
  const decided = new Set(decisions.map((d) => d.previewId));
  return open
    .filter((p) => !decided.has(p.id))
    .map((p) => ({ id: p.id, contractId: p.contractId, gameId: gameOf.get(p.contractId) ?? "" }));
}

/**
 * @param db the Drizzle client
 * @param gameIds the games events touch
 * @param now unix ms
 * @returns the routing context, and each position game's exposure in words
 */
export async function routeContext(
  db: DB,
  gameIds: readonly string[],
  now: number,
): Promise<{ ctx: RouteContext; exposure: Map<string, string> }> {
  const ids = [...new Set(gameIds)];
  if (ids.length === 0)
    return {
      ctx: { calls: [], previews: [], theses: [], positionGames: new Set() },
      exposure: new Map(),
    };
  const maps = await db
    .select()
    .from(venueContractMappings)
    .where(inArray(venueContractMappings.canonicalGameId, ids));
  const gameOf = new Map(
    maps.flatMap((m) => (m.canonicalGameId ? [[m.contractId, m.canonicalGameId] as const] : [])),
  );
  const rows = await db.select().from(theses).where(inArray(theses.gameId, ids));
  const latest = new Map(rows.map((t) => [`${t.contractId}|${t.side}`, t]));
  const thesesNow = [];
  for (const t of latest.values()) {
    const st = await stateOf(db, t.contractId, t.side);
    thesesNow.push({
      contractId: t.contractId,
      side: t.side === "no" ? ("no" as const) : ("yes" as const),
      gameId: t.gameId,
      state: st?.state ?? "none",
    });
  }
  const ex = await getExposure(db, "paper", now).catch(() => null);
  const held = (ex?.exposure.byGameOutcome ?? []).filter((g) => ids.includes(g.gameId));
  return {
    ctx: {
      calls: await openCalls(db, ids),
      previews: await openPreviews(db, gameOf, now),
      theses: thesesNow,
      positionGames: new Set(held.map((g) => g.gameId)),
    },
    exposure: new Map(
      held.map((g) => [
        g.gameId,
        `paper position on ${g.gameId}: ${usd(g.pnl.home)} if home wins, ${usd(g.pnl.away)} if away wins`,
      ]),
    ),
  };
}
