import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { TtlCache } from "../lib/ttl-cache.ts";
import {
  readPlatformStatus,
  type PlatformStatus,
  type PlatformStatusDeps,
} from "../lib/platform-status.ts";
import { activeBreakerState } from "../lib/sports/active-provider.ts";
import { readLeagueFeedInputs } from "../lib/sports/store.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { readMarketLeagues } from "../lib/schedule/slate-prices.ts";
import { sharedCache } from "../lib/shared-cache.ts";
import { killSwitchEngaged } from "../middleware/kill-switch.ts";
import { rpcHealthSnapshot } from "../lib/rpc-client.ts";

/** How long one snapshot serves every caller on this instance. Feed
 *  freshness moves at ingest cadence (minutes), the kill switch propagates
 *  in 15 s (its own cache), so 5 s costs nothing in accuracy and keeps the
 *  status read to one DB aggregate per instance per window under a
 *  game-time fan-out of clients. */
export const STATUS_CACHE_MS = 5_000;

/** How long the list of leagues with markets serves the status. */
const MARKET_LEAGUES_CACHE_MS = 60_000;

/**
 * The leagues whose feed the status watches: the NFL, and (D-183) every
 * other league once it has a Mantua market. A league with no market cannot
 * halt a buy, and a league in the canonical tables that is no longer
 * covered must not degrade the status — its feed is stale by design.
 */
async function watchedLeagues(): Promise<ReadonlySet<string>> {
  let others: string[] = [];
  try {
    others = await sharedCache.getOrCompute(
      "platform-status:market-leagues",
      MARKET_LEAGUES_CACHE_MS,
      () => readMarketLeagues(db, ARC_CHAIN_ID),
    );
  } catch {
    // The NFL is still watched; the status never fails on this read.
  }
  return new Set(["nfl", ...others]);
}

export function defaultPlatformStatusDeps(): PlatformStatusDeps {
  return {
    readFeeds: async () => {
      const [feeds, watched] = await Promise.all([readLeagueFeedInputs(db), watchedLeagues()]);
      return feeds.filter((f) => watched.has(f.league));
    },
    readKillSwitch: killSwitchEngaged,
    readBreakers: activeBreakerState,
    readRpcHealth: () => {
      const h = rpcHealthSnapshot();
      return { healthy: h.healthy, detail: h.detail };
    },
    now: () => Date.now(),
  };
}

/**
 * The shared, cached status reader — the route below and the live stream
 * both call this, so one instance computes one snapshot per window however
 * many clients ask.
 */
export function createPlatformStatusReader(
  deps: PlatformStatusDeps = defaultPlatformStatusDeps(),
  cacheMs: number = STATUS_CACHE_MS,
): () => Promise<PlatformStatus> {
  const cache = new TtlCache<PlatformStatus>();
  return () => cache.get("status", () => readPlatformStatus(deps), cacheMs);
}

/**
 * GET /api/status — Phase 7 / R-005. Public, unauthenticated, cheap: the
 * platform's degradation state for the client banner and for operators.
 * Always 200 — a degraded platform is a successful answer, and the client
 * treats an unreachable status endpoint as its own degradation signal.
 */
export function createPlatformStatusRouter(
  read: () => Promise<PlatformStatus> = createPlatformStatusReader(),
): Router {
  const router = Router();
  router.get("/api/status", async (_req: Request, res: Response) => {
    const status = await read();
    res.setHeader("Cache-Control", "public, max-age=5, stale-while-revalidate=15");
    res.json(status);
  });
  return router;
}

/** Production wiring: one reader shared with the live stream. */
export const platformStatusReader = createPlatformStatusReader();
export const platformStatusRouter = createPlatformStatusRouter(platformStatusReader);
