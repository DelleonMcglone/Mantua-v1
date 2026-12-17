/**
 * The two passes that put schedule-league markets on chain (D-183): one
 * opens them, one settles them. Both reuse the NFL's on-chain code as it
 * is; what differs is where the games come from (the stored schedule) and
 * which rules apply (market-plan.ts, market-settle.ts).
 *
 * Opening is the owner's switch (market-switch.ts). With it off this file
 * creates nothing and still reports what it would open.
 */
import { ruleSetForSport } from "../settlement-rules/rulebook.ts";
import type { DB } from "../../db/client.ts";
import type { SupportedChainId } from "../chains.ts";
import { logger } from "../logger.ts";
import type { PlannedMarket } from "../sports/ingest.ts";
import {
  type MarketCreationSummary,
  createMarketsOnChain,
  liveResolutionSubmitter,
} from "../sports/markets-onchain.ts";
import { executePlanOnChain } from "../sports/resolution-execute.ts";
import { drizzleResolutionLog, syncConfidenceReviews } from "../sports/resolution-store.ts";
import { readFundingMeta } from "../seeder-capital/meta.ts";
import { upsertMarketRows } from "../sports/store.ts";
import type { ScheduleEvent, ScheduleFeed } from "./espn-schedule.ts";
import {
  PLAN_HORIZON_SECONDS,
  planScheduleMarkets,
  type PlanSkip,
  type SchedulePlannedMarket,
} from "./market-plan.ts";
import { SCHEDULE_PROVIDER, planScheduleResolution } from "./market-resolution.ts";
import { markPolled, readCreatedMarketIds, readOpenGames, readPlanGames } from "./market-store.ts";
import { registryLeague, type RegistryLeague } from "./registry.ts";
import { easternDay } from "./sync.ts";

// ─── Opening ───────────────────────────────────────────────────────────────

/**
 * The markets one pass may open: those not created yet, soonest games
 * first, whole games only, up to the budget. A game's markets open
 * together or not at all, so a soccer game never has two of its three.
 */
export function takeNewMarkets(
  planned: readonly SchedulePlannedMarket[],
  created: ReadonlySet<string>,
  budget: number,
): { take: SchedulePlannedMarket[]; deferred: number } {
  const byGame = new Map<string, SchedulePlannedMarket[]>();
  for (const m of planned) {
    if (created.has(m.marketId.toLowerCase())) continue;
    const list = byGame.get(m.providerEventId) ?? [];
    list.push(m);
    byGame.set(m.providerEventId, list);
  }
  const take: SchedulePlannedMarket[] = [];
  let deferred = 0;
  let full = false;
  for (const game of byGame.values()) {
    if (!full && take.length + game.length <= budget) take.push(...game);
    else {
      // Keep the order: once one game does not fit, later ones wait too.
      full = true;
      deferred += game.length;
    }
  }
  return { take, deferred };
}

export interface LeagueOpening {
  /** The owner's switch names this league. */
  open: boolean;
  /** Games that qualify for markets, and how many markets that is. */
  games: number;
  planned: number;
  skipped: Record<PlanSkip, number>;
  /** Planned markets that already exist. */
  existing: number;
  /** New markets left for a later pass by the budget. */
  deferred: number;
  /** New markets handed to the on-chain step this pass. */
  sent: number;
  /** Null when nothing was sent: the switch is off, nothing is new, or
   *  there is no signer. */
  creation: Omit<MarketCreationSummary, "details"> | null;
  rows: number;
}

export async function openLeagueMarkets(
  db: DB,
  league: RegistryLeague,
  opts: { open: boolean; chainId: SupportedChainId; nowSeconds: number; budget: number },
): Promise<LeagueOpening> {
  const games = await readPlanGames(db, league.leagueId, opts.nowSeconds, PLAN_HORIZON_SECONDS);
  const plan = planScheduleMarkets(games, league, opts.nowSeconds, { chainId: opts.chainId });
  const created = await readCreatedMarketIds(
    db,
    plan.planned.map((m) => m.marketId),
  );
  const { take, deferred } = takeNewMarkets(plan.planned, created, opts.open ? opts.budget : 0);
  const out: LeagueOpening = {
    open: opts.open,
    games: plan.games,
    planned: plan.planned.length,
    skipped: plan.skipped,
    existing: plan.planned.length - take.length - deferred,
    deferred,
    sent: 0,
    creation: null,
    rows: 0,
  };
  if (!opts.open || take.length === 0) return out;
  // The on-chain code types `league` for the two original leagues and
  // never reads it; the id is carried as it is.
  const meta = await readFundingMeta(
    db,
    take.map((m) => m.providerEventId),
  );
  const summary = await createMarketsOnChain(
    take as unknown as PlannedMarket[],
    opts.chainId,
    undefined,
    { meta },
  );
  if (!summary) return out; // no signer
  const { details, ...rest } = summary;
  out.sent = take.length;
  out.creation = rest;
  out.rows = await upsertMarketRows(
    db,
    SCHEDULE_PROVIDER,
    details,
    opts.chainId,
    ruleSetForSport(league.sportId),
  );
  return out;
}

// ─── Settling ──────────────────────────────────────────────────────────────

/** The most feed days one league's pass reads. A pass is one call a day
 *  with an unsettled game, newest first. */
export const SETTLE_MAX_DAYS = 7;

export interface ScheduleSettlement {
  leagues: Record<string, unknown>;
  failures: number;
}

/**
 * Settle every schedule-league game that has unsettled markets. Reads
 * nothing from the feed when there is none. Runs whatever the opening
 * switch says: a market that exists must be able to settle.
 */
export async function runScheduleSettlement(
  db: DB,
  feed: ScheduleFeed,
  chainId: SupportedChainId,
  nowMs: number,
): Promise<ScheduleSettlement> {
  const nowSeconds = Math.floor(nowMs / 1000);
  const out: ScheduleSettlement = { leagues: {}, failures: 0 };
  const open = await readOpenGames(db, chainId, nowSeconds);
  const leagueIds = [...new Set(open.map((g) => g.leagueId))];

  for (const leagueId of leagueIds) {
    const league = registryLeague(leagueId);
    if (!league) continue;
    try {
      const mine = open.filter((g) => g.leagueId === leagueId);
      const days = [...new Set(mine.map((g) => easternDay(g.startsAtSeconds * 1000)))]
        .sort()
        .reverse()
        .slice(0, SETTLE_MAX_DAYS);
      const events: ScheduleEvent[] = [];
      let delayed = false;
      // Review F-18: the slate is as old as its oldest read. Stamping it
      // with the time of planning let a cached answer pass the freshness
      // check by construction.
      let fetchedAt = Number.POSITIVE_INFINITY;
      for (const dates of days) {
        const read = await feed.read(league, { dates });
        events.push(...read.events);
        delayed = delayed || read.delayed;
        fetchedAt = Math.min(fetchedAt, read.fetchedAt);
      }
      if (!Number.isFinite(fetchedAt)) fetchedAt = 0;
      if (delayed) {
        logger.error(
          { league: leagueId },
          "resolution: schedule feed read was stale, holding all settlement this pass",
        );
      }
      const plan = planScheduleResolution({
        league,
        events,
        fetchedAt,
        delayed,
        open: mine.map((g) => g.game),
        nowSeconds,
        chainId,
      });
      if (!delayed) {
        const seen = new Set(events.map((e) => e.providerEventId));
        await markPolled(
          db,
          mine.map((g) => g.game.providerEventId).filter((id) => seen.has(id)),
          new Date(fetchedAt),
        );
      }
      const reviews = await syncConfidenceReviews(db, plan.assessments, {
        chainId,
        now: new Date(nowMs),
      });
      const planned = {
        delayed,
        games: mine.length,
        freezes: plan.freezes.length,
        resolves: plan.submissions.filter((s) => s.kind === "resolve").length,
        voids: plan.submissions.filter((s) => s.kind === "void").length,
        held: plan.held,
        reviews: { changed: reviews.changed, escalated: reviews.escalated },
      };
      const submitter = liveResolutionSubmitter(chainId);
      if (!submitter) {
        out.leagues[leagueId] = planned;
        continue;
      }
      const { summary, onChainMarkets, ruleGate } = await executePlanOnChain({
        plan,
        submitter,
        log: drizzleResolutionLog(db, chainId),
        chainId,
        provider: SCHEDULE_PROVIDER,
        nowSeconds,
        reviews,
      });
      out.failures += summary.failures.length;
      out.leagues[leagueId] = { ...planned, onChainMarkets, ruleGate, executed: summary };
    } catch (err) {
      out.failures += 1;
      logger.error({ league: leagueId, err }, "resolution: schedule league pass failed");
      out.leagues[leagueId] = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  return out;
}
