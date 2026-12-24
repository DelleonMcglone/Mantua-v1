/**
 * Task 012 (D-164) — `get_market(game_id, as_of)` over the stored venue
 * data (`get_executable_price` is in `read-executable.ts`). Every row is the latest at or before `as_of` by our receive
 * time, so a query never sees what arrived later (no look-ahead). The
 * contract list is the contracts first seen at or before `as_of` whose
 * current mapping names the game; the mapping itself is the current review
 * state (an owner approval is not back-dated). Operator-only (D-139
 * condition 2).
 */

import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueContractMappings, venueContracts } from "../../db/schema/venue-data-contracts.ts";
import type { MappedOutcome } from "./mapping.ts";
import { contractView, type ContractView } from "./market-view.ts";
import type { MarketKind, VenueId } from "./model.ts";
import { POLYMARKET_CAPABILITIES } from "./polymarket/rest.ts";
import { KALSHI_CAPABILITIES } from "./kalshi/rest.ts";
import {
  latestHeartbeat,
  latestStats,
  latestStatuses,
  latestTops,
  latestTrades,
  n,
} from "./read-rows.ts";

export const STALE_MS: Readonly<Record<VenueId, number>> = {
  polymarket: POLYMARKET_CAPABILITIES.stalenessMs,
  kalshi: KALSHI_CAPABILITIES.stalenessMs,
};

export interface MarketAsOf {
  gameId: string;
  asOf: number;
  contracts: ContractView[];
}

/**
 * Every mapped or queued venue contract of a game, as of a time.
 * @param db the Drizzle client
 * @param gameId Task 001's canonical game id
 * @param asOf unix ms
 * @param venues only these venues' contracts; every venue when omitted
 */
export async function getMarket(
  db: DB,
  gameId: string,
  asOf: number,
  venues?: readonly VenueId[],
): Promise<MarketAsOf> {
  const at = new Date(asOf);
  const c = venueContracts;
  const m = venueContractMappings;
  const rows = await db
    .select({ c, m })
    .from(c)
    .innerJoin(m, and(eq(m.venue, c.venue), eq(m.contractId, c.contractId)))
    .where(
      and(
        eq(m.canonicalGameId, gameId),
        lte(c.firstSeenAt, at),
        isNull(c.quarantinedAt),
        venues ? inArray(c.venue, [...venues]) : undefined,
      ),
    );
  if (rows.length === 0) return { gameId, asOf, contracts: [] };
  const ids = rows.map((r) => r.c.contractId);
  const [tops, trades, statuses, stats, hb] = await Promise.all([
    latestTops(db, ids, at),
    latestTrades(db, ids, at),
    latestStatuses(db, ids, at),
    latestStats(db, ids, at),
    latestHeartbeat(db, "polymarket", at),
  ]);
  const by = <T extends { contractId: string }>(xs: T[]) =>
    new Map(xs.map((x) => [x.contractId, x]));
  const [T, R, S, X] = [by(tops), by(trades), by(statuses), by(stats)];
  const contracts = rows.map(({ c: k, m: map }) => {
    const top = T.get(k.contractId);
    const tr = R.get(k.contractId);
    const st = S.get(k.contractId);
    const sx = X.get(k.contractId);
    const venue = k.venue as VenueId;
    return contractView(
      {
        contract: {
          venue,
          contractId: k.contractId,
          marketId: k.marketId,
          eventId: k.eventId,
          marketKind: k.marketKind as MarketKind,
          outcomeLabel: k.outcomeLabel,
          line: n(k.line),
          title: k.title,
        },
        mapping: {
          status: map.status,
          canonicalGameId: map.canonicalGameId,
          outcome: map.outcome as MappedOutcome | null,
          flags: map.flags as string[],
          reasons: map.reasons as string[],
        },
        top: top
          ? {
              venueTs: top.venueTs.getTime(),
              receivedAt: top.receivedAt.getTime(),
              bestBid: n(top.bestBid),
              bestAsk: n(top.bestAsk),
              bidSize: n(top.bidSize),
              askSize: n(top.askSize),
            }
          : null,
        trade: tr
          ? {
              venueTs: tr.venueTs.getTime(),
              receivedAt: tr.receivedAt.getTime(),
              price: Number(tr.price),
              native: tr.priceNative,
              size: n(tr.size),
            }
          : null,
        status: st
          ? { status: st.status, result: st.result, observedAt: st.observedAt.getTime() }
          : null,
        stats: sx
          ? {
              observedAt: sx.observedAt.getTime(),
              volume24hUsd: n(sx.volume24hUsd),
              volumeTotalUsd: n(sx.volumeTotalUsd),
              openInterest: n(sx.openInterest),
              tradeCount: n(sx.tradeCount),
              liquidityUsd: n(sx.liquidityUsd),
            }
          : null,
        heartbeat: hb,
      },
      asOf,
      STALE_MS[venue],
    );
  });
  return { gameId, asOf, contracts };
}
