import { Router, type Request, type Response } from "express";
import { db } from "../db/client.ts";
import { logger } from "../lib/logger.ts";
import { type PublicSlate } from "../lib/sports/public-slate.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import {
  readMarketLeagues,
  readMarketOutcomes,
  withMarketsOnly,
  withSchedulePrices,
} from "../lib/schedule/slate-prices.ts";
import { schedulePublicSlate } from "../lib/schedule/slate-read.ts";
import {
  isScheduleLeagueId,
  registryLeague,
  type RegistryLeague,
} from "../lib/schedule/registry.ts";
import {
  CHANGE_NOTE_WINDOW_MS,
  readRecentChanges,
  readScheduleSlate,
} from "../lib/schedule/store.ts";
import { readCanonicalPublicSlate } from "../lib/sports/store.ts";
import { chainOutcomeProbabilityBps, withLiveOdds } from "../lib/sports/live-odds.ts";
import { sharedCache } from "../lib/shared-cache.ts";
import type { LeagueSlug } from "../lib/sports/provider.ts";

export const sportsSlateRouter = Router();

// Task 041 (037's noted follow-through): the interactive board read now
// serves the CANONICAL tables — provider → ingest → canonical DB → UI —
// including `?dates=` browsing. ESPN/Sportradar live only inside ingestion;
// no page load reaches a provider. Freshness is explicit: `dataAsOf` is the
// last ingest time and `delayed` flips when it is stale, so old data renders
// labeled as old instead of masquerading as live (or blanking the board).
const LEAGUES: readonly LeagueSlug[] = ["nfl"];

/** Shorter than the ingest cadence by an order of magnitude; the stream's
 *  own 2 s L1 sits in front of this for connected clients. */
const SLATE_CACHE_MS = 5_000;

function isLeague(value: unknown): value is LeagueSlug {
  return typeof value === "string" && (LEAGUES as readonly string[]).includes(value);
}

/**
 * GET /api/sports/slate[?league=nfl][&dates=YYYYMMDD-YYYYMMDD] — games for
 * the board and the per-league market pages (B5-001..003).
 *
 * Public and unauthenticated by design: browsing is free, only transactions
 * need a login (B5-007). The global per-IP limiter covers abuse; the
 * canonical read is a single indexed query, and the shared CDN cache below
 * collapses board-load stampedes. Responses pass through the public-slate
 * whitelist, so provider-sourced strings are scrubbed and only whitelisted
 * fields leave (B8-008).
 */
// A week's range as YYYYMMDD-YYYYMMDD. Bounded to 31 days below so a
// crafted range can't turn one request into a season-sized query.
const DATES_RE = /^(\d{8})-(\d{8})$/;
const MAX_RANGE_DAYS = 31;

function parseYmd(ymd: string): number | null {
  const t = Date.parse(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T00:00:00Z`);
  return Number.isFinite(t) ? t : null;
}

/** Validated `?dates=` range, or null when absent, or an error string. */
export function parseDates(raw: unknown): string | null | { error: string } {
  if (raw === undefined) return null;
  if (typeof raw !== "string") return { error: "dates must be YYYYMMDD-YYYYMMDD" };
  const m = DATES_RE.exec(raw);
  if (!m) return { error: "dates must be YYYYMMDD-YYYYMMDD" };
  const start = parseYmd(m[1]);
  const end = parseYmd(m[2]);
  if (start === null || end === null || end < start) return { error: "dates range is invalid" };
  if (end - start > MAX_RANGE_DAYS * 86_400_000) return { error: "dates range is too long" };
  return raw;
}

/**
 * A validated `?dates=` string → the [fromMs, toMs] window the canonical
 * read takes. The end day is inclusive (the whole UTC day), matching how
 * the ESPN scoreboard treated the range.
 */
export function datesToRangeMs(dates: string): { fromMs: number; toMs: number } | null {
  const m = DATES_RE.exec(dates);
  if (!m) return null;
  const start = parseYmd(m[1]);
  const end = parseYmd(m[2]);
  if (start === null || end === null) return null;
  return { fromMs: start, toMs: end + 86_400_000 };
}

/**
 * A schedule league's slate (lib/schedule): its stored games. A game with
 * open markets carries their live prices (D-183, slate-prices.ts); every
 * other game has no price and no probability, and the page says a market
 * is not open. Same canonical-only rule as the NFL read: no feed call
 * from here.
 */
export async function scheduleSlate(
  league: RegistryLeague,
  range: { fromMs: number; toMs: number } | undefined,
): Promise<PublicSlate | { error: string }> {
  try {
    return await sharedCache.getOrCompute(
      `slate:${league.leagueId}:${range ? `${String(range.fromMs)}-${String(range.toMs)}` : "default"}`,
      SLATE_CACHE_MS,
      async () => {
        const now = Date.now();
        const window = range ?? { fromMs: now - 86_400_000, toMs: now + 7 * 86_400_000 };
        const [read, changes] = await Promise.all([
          readScheduleSlate(db, league, window.fromMs, window.toMs),
          readRecentChanges(db, league, now - CHANGE_NOTE_WINDOW_MS),
        ]);
        const slate = schedulePublicSlate(league.leagueId, read, now, changes);
        // D-183 — a game with open markets carries their live prices. One
        // database read; no chain read unless a game in view has a market.
        const outcomes = await readMarketOutcomes(
          db,
          slate.events.map((e) => e.providerEventId),
          ARC_CHAIN_ID,
        );
        return withSchedulePrices(slate, outcomes, (id, outcome) =>
          chainOutcomeProbabilityBps(id, outcome, ARC_CHAIN_ID),
        );
      },
    );
  } catch (err) {
    logger.warn({ league: league.leagueId, err }, "sports-slate: schedule read failed");
    return { error: "Slate temporarily unavailable" };
  }
}

/**
 * D-183 — the schedule leagues' games that have markets, priced from their
 * own pools as on their league pages. Discover and the Sports Agent read
 * the same rows. `"all"` is every league with a market on the chain; a
 * league with no market adds nothing. A league whose read fails is named
 * in `failed`.
 */
export async function scheduleMarketSlates(
  wanted: "all" | readonly string[],
  range?: { fromMs: number; toMs: number },
): Promise<{ slates: PublicSlate[]; failed: string[] }> {
  const ids = wanted === "all" ? await readMarketLeagues(db, ARC_CHAIN_ID) : wanted;
  const slates: PublicSlate[] = [];
  const failed: string[] = [];
  await Promise.all(
    ids.map(async (id) => {
      const league = registryLeague(id);
      if (!league) return;
      const slate = await scheduleSlate(league, range);
      if ("error" in slate) {
        failed.push(id);
        return;
      }
      const outcomes = await readMarketOutcomes(
        db,
        slate.events.map((e) => e.providerEventId),
        ARC_CHAIN_ID,
      );
      slates.push(withMarketsOnly(slate, outcomes));
    }),
  );
  return { slates, failed };
}

sportsSlateRouter.get("/api/sports/slate", async (req: Request, res: Response) => {
  const requested = req.query.league;
  // A schedule league is served only when asked for by name: the default
  // read stays the covered leagues, exactly as before.
  const schedule = isScheduleLeagueId(requested) ? registryLeague(requested) : undefined;
  if (requested !== undefined && !isLeague(requested) && !schedule) {
    res.status(400).json({ error: "Unknown league", code: "BAD_LEAGUE" });
    return;
  }
  const leagues = requested !== undefined && isLeague(requested) ? [requested] : LEAGUES;

  const dates = parseDates(req.query.dates);
  if (dates !== null && typeof dates === "object") {
    res.status(400).json({ error: dates.error, code: "BAD_DATES" });
    return;
  }
  const range = dates === null ? undefined : (datesToRangeMs(dates) ?? undefined);

  if (schedule) {
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.json({ leagues: { [schedule.leagueId]: await scheduleSlate(schedule, range) } });
    return;
  }

  const slates: Record<string, PublicSlate | { error: string }> = {};
  await Promise.all(
    leagues.map(async (league) => {
      try {
        // Phase 7 / R-007 — one canonical read per league per window across
        // every instance (the CDN's 15 s covers one edge; this covers the fan-out).
        const slate = await sharedCache.getOrCompute(
          `slate:${league}:${range ? `${String(range.fromMs)}-${String(range.toMs)}` : "default"}`,
          SLATE_CACHE_MS,
          () => readCanonicalPublicSlate(db, league, range),
        );
        if (slate.events.length === 0 && slate.dataAsOf === undefined) {
          // Nothing was EVER ingested for this league — that is an outage
          // (or a fresh deployment), not an off-day; keep the error contract.
          slates[league] = { error: "Slate temporarily unavailable" };
          return;
        }
        slates[league] = await withLiveOdds(slate);
      } catch (err) {
        logger.warn({ league, err }, "sports-slate: canonical read failed");
        slates[league] = { error: "Slate temporarily unavailable" };
      }
    }),
  );

  // Short shared cache: live scores move fast, but a 15s CDN hit still
  // collapses a stampede of board loads into one origin request.
  res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
  res.json({ leagues: slates });
});
