/**
 * Task 109 (D-145) — the paper portfolio's persistence: Postgres behind
 * the pure core. One active portfolio per user; fills and settlements run
 * in a transaction with the portfolio row locked, so two agent legs or a
 * user tap and a cron settlement cannot double-spend virtual cash.
 */

import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { isScheduleLeagueId, registryLeague } from "../schedule/registry.ts";
import { decideScheduleSettlement } from "../schedule/market-settle.ts";
import type { DB } from "../../db/client.ts";
import { events, leagues, marketPrices, markets, resolutions } from "../../db/schema/index.ts";
import {
  paperFills,
  paperPortfolios,
  paperPositions,
  type PaperFill,
  type PaperFillSource,
  type PaperMarketSource,
  type PaperPortfolio,
  type PaperPosition,
  type PaperPositionStatus,
} from "../../db/schema/paper.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { poolLiquidityUsdc } from "../sports/market-discover.ts";
import { quoteMarketTrade } from "../sports/market-trade-build.ts";
import {
  EMPTY_POSITION,
  applyBuy,
  applySell,
  outcomeFromScore,
  paperAnalytics,
  settlePosition,
  startingCapital,
  usdc6,
  valuePosition,
  type PaperAnalytics,
  type PaperFillView,
  type PaperPositionState,
  type PaperPositionView,
} from "./paper-core.ts";
import { matchVenues } from "../sports/prediction-markets.ts";
import { readProductionVenues, type VenueReader } from "../sports/venue-fetchers.ts";
import { VENUE_SOURCES, matchScheduleVenueGame } from "../schedule/venue-games.ts";
import { readScheduleVenues, type ScheduleVenueSet } from "../schedule/venue-prices.ts";
import { isVenueSource, sourceConflict, type PaperVenueRead } from "./paper-external.ts";
import { paperFillItem, paperSettlementItem } from "../notifications/agent-detail.ts";
import { recordInbox } from "../notifications/inbox-store.ts";
import {
  sideBps,
  type PaperEventRead,
  type PaperOutcome,
  type PaperQuote,
  type PaperQuoteDeps,
  type PoolState,
} from "./paper-quote.ts";

const num = (v: string | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);
const str6 = (n: number): string => usdc6(n).toFixed(6);

export type PaperTradeErrorCode =
  | "NO_PORTFOLIO"
  | "INSUFFICIENT_PAPER_CASH"
  | "NO_PAPER_POSITION"
  | "NOT_TRADABLE";

export class PaperTradeError extends Error {
  readonly code: PaperTradeErrorCode;
  constructor(code: PaperTradeErrorCode, message: string) {
    super(message);
    this.name = "PaperTradeError";
    this.code = code;
  }
}

// ─── Production quote deps ───────────────────────────────────────────────────

/** The canonical game, its line and its markets, by provider event id. */
export async function readPaperEvent(
  db: DB,
  providerEventId: string,
): Promise<PaperEventRead | null> {
  const row = (
    await db
      .select({ event: events, league: leagues.slug })
      .from(events)
      .innerJoin(leagues, eq(events.leagueId, leagues.id))
      // D-183: a schedule league's game is read too. It is priced from its
      // Mantua pool, or before it starts from its stored sportsbook line;
      // with neither it has no price and cannot be paper traded.
      .where(eq(events.providerEventId, providerEventId))
      .orderBy(desc(events.startsAt))
      .limit(1)
  ).at(0);
  if (!row) return null;
  const marketRows = await db
    .select({ marketId: markets.marketId, outcomeIndex: markets.outcomeIndex })
    .from(markets)
    .where(
      and(
        eq(markets.eventId, row.event.id),
        eq(markets.marketType, "moneyline"),
        eq(markets.chainId, ARC_CHAIN_ID),
      ),
    );
  const ids: { 0: string | null; 1: string | null; 2: string | null } = {
    0: null,
    1: null,
    2: null,
  };
  for (const m of marketRows) {
    if (m.outcomeIndex === 0) ids[0] = m.marketId;
    if (m.outcomeIndex === 1) ids[1] = m.marketId;
    if (m.outcomeIndex === 2) ids[2] = m.marketId;
  }
  return {
    ...scheduleSides(row.league, row.event),
    providerEventId: row.event.providerEventId,
    league: row.league,
    status: row.event.status,
    startsAt: row.event.startsAt,
    homeTeam: row.event.homeTeam,
    awayTeam: row.event.awayTeam,
    homeWinProbabilityBps: row.event.homeWinProbabilityBps,
    marketIds: ids,
    homeTeamKey: row.event.homeTeamKey,
    awayTeamKey: row.event.awayTeamKey,
  };
}

/** True for a league whose games have three outcomes (D-183). */
export function isThreeWayLeague(league: string | null): boolean {
  return league !== null && registryLeague(league)?.sportId === "soccer";
}

/**
 * A schedule league's game: whether it has a Draw, and its stored
 * sportsbook line per side. The line is written before the game and kept,
 * so it is a reference only while the game is still to be played; in play
 * the price is the pool's or nothing. Empty for the NFL, which keeps its
 * own line (`homeWinProbabilityBps`).
 */
export function scheduleSides(
  league: string,
  ev: { status: string; lineHomeBps: number | null; lineDrawBps: number | null },
): Pick<PaperEventRead, "threeWay" | "lineBps"> {
  if (!isScheduleLeagueId(league)) return {};
  const threeWay = isThreeWayLeague(league);
  const none = { 0: null, 1: null, 2: null };
  const home = ev.lineHomeBps;
  const draw = threeWay ? ev.lineDrawBps : 0;
  if (ev.status !== "scheduled" || home === null || draw === null) {
    return { threeWay, lineBps: none };
  }
  const away = 10_000 - home - draw;
  if (home <= 0 || away <= 0 || (threeWay && draw <= 0)) return { threeWay, lineBps: none };
  return { threeWay, lineBps: { 0: home, 1: away, 2: threeWay ? draw : null } };
}

/** Whether a side won, from the leg market's own on-chain resolution
 *  (0 = YES paid). Null when the market is not resolved on record. */
async function resolvedOutcome(
  db: DB,
  marketId: string,
): Promise<{ won: boolean } | { voided: true } | null> {
  const market = (
    await db
      .select({ state: markets.state })
      .from(markets)
      .where(eq(markets.marketId, marketId))
      .limit(1)
  ).at(0);
  if (!market) return null;
  if (market.state === "INVALID") return { voided: true };
  if (market.state !== "RESOLVED" && market.state !== "SETTLED") return null;
  const row = (
    await db
      .select({ winner: resolutions.winningOutcomeIndex })
      .from(resolutions)
      .where(eq(resolutions.marketId, marketId))
      .orderBy(desc(resolutions.createdAt))
      .limit(1)
  ).at(0);
  if (!row || row.winner === null) return null;
  return { won: row.winner === 0 };
}

/**
 * Polymarket's and Kalshi's markets for one game, from the free readers
 * the brief and the comparison page already use (one-minute cache), each
 * matched to the game by teams and kickoff. The NFL reads its own readers;
 * every other league with listed series reads phase 10's (D-183), so a
 * game with no Mantua market can be paper traded in play too. Null for a
 * league neither covers.
 */
export async function readPaperVenues(
  event: PaperEventRead,
  reader: VenueReader = readProductionVenues,
  scheduleReader: (league: string) => Promise<ScheduleVenueSet> = (l) => readScheduleVenues(l),
): Promise<PaperVenueRead | null> {
  if (event.league === null) return null;
  if (isScheduleLeagueId(event.league)) {
    if (!VENUE_SOURCES[event.league]) return null;
    const set = await scheduleReader(event.league);
    const game = { homeTeam: event.homeTeam, awayTeam: event.awayTeam, startsAt: event.startsAt };
    return {
      polymarket: set.polymarket ? matchScheduleVenueGame(game, set.polymarket) : null,
      kalshi: set.kalshi ? matchScheduleVenueGame(game, set.kalshi) : null,
      listed: { polymarket: set.polymarket !== null, kalshi: set.kalshi !== null },
      notes: set.notes,
      readAtMs: set.readAtMs ?? null,
    };
  }
  if (event.league !== "nfl") return null;
  const set = await reader(event.league);
  const m = matchVenues(
    {
      homeTeam: event.homeTeam,
      awayTeam: event.awayTeam,
      homeTeamKey: event.homeTeamKey ?? null,
      awayTeamKey: event.awayTeamKey ?? null,
      startsAt: event.startsAt,
    },
    set,
  );
  return {
    polymarket: m.polymarket,
    kalshi: m.kalshi,
    listed: { polymarket: set.polymarket !== null, kalshi: set.kalshi !== null },
    notes: set.notes,
    readAtMs: set.readAtMs ?? null,
  };
}

/** The source a position row is priced from; rows from before 0062 carry none. */
export function positionSource(
  row: Pick<PaperPosition, "referenceSource" | "marketId">,
): PaperMarketSource {
  const s = row.referenceSource;
  if (s === "mantua" || s === "polymarket" || s === "kalshi" || s === "sportsbook") return s;
  return row.marketId ? "mantua" : "sportsbook";
}

/** Latest recorded pool price and depth for a market. */
export async function readPoolState(db: DB, marketId: string): Promise<PoolState | null> {
  const row = (
    await db
      .select({ p: marketPrices.impliedProbability, liq: marketPrices.liquidityRaw })
      .from(marketPrices)
      .where(eq(marketPrices.marketId, marketId))
      .orderBy(desc(marketPrices.capturedAt))
      .limit(1)
  ).at(0);
  if (!row) return null;
  const priceBps = Math.round(Number(row.p) * 10_000);
  const depth = poolLiquidityUsdc(row.liq, priceBps);
  return { priceBps, depthUsdc: depth > 0 ? Math.round(depth * 100) / 100 : null };
}

export function productionQuoteDeps(db: DB): PaperQuoteDeps {
  return {
    event: (id) => readPaperEvent(db, id),
    pool: (marketId) => readPoolState(db, marketId),
    poolQuote: (a) => quoteMarketTrade({ ...a, chainId: ARC_CHAIN_ID }, { db }),
    venues: (event) => readPaperVenues(event),
    now: () => Date.now(),
  };
}

// ─── Portfolio lifecycle ─────────────────────────────────────────────────────

export async function getActivePortfolio(db: DB, userId: string): Promise<PaperPortfolio | null> {
  return (
    (
      await db
        .select()
        .from(paperPortfolios)
        .where(and(eq(paperPortfolios.userId, userId), eq(paperPortfolios.status, "active")))
        .limit(1)
    ).at(0) ?? null
  );
}

/**
 * Create the user's portfolio from a wallet snapshot. An existing active
 * portfolio is closed first (status `reset`), so a reset is this function.
 */
export async function createPortfolio(
  db: DB,
  userId: string,
  snapshot: { walletUsdc: number | null; walletAddress: string | null },
  now: Date = new Date(),
): Promise<PaperPortfolio> {
  const cap = startingCapital(snapshot.walletUsdc);
  return db.transaction(async (tx) => {
    await tx
      .update(paperPortfolios)
      .set({ status: "reset", resetAt: now, updatedAt: now })
      .where(and(eq(paperPortfolios.userId, userId), eq(paperPortfolios.status, "active")));
    const rows = await tx
      .insert(paperPortfolios)
      .values({
        userId,
        status: "active",
        startingUsdc: str6(cap.startingUsdc),
        cashUsdc: str6(cap.startingUsdc),
        snapshotSource: cap.source,
        snapshotWalletUsdc: snapshot.walletUsdc === null ? null : str6(snapshot.walletUsdc),
        snapshotWalletAddress: snapshot.walletAddress?.toLowerCase() ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const row = rows.at(0);
    if (!row) throw new Error("paper portfolio insert returned no row");
    return row;
  });
}

// ─── Trading ─────────────────────────────────────────────────────────────────

export interface PlacePaperTradeInput {
  portfolioId: string;
  quote: PaperQuote;
  actor: "user" | "agent";
  sessionId?: string | null;
  thesis?: string | null;
  agentProbabilityBps?: number | null;
}

function stateOf(row: PaperPosition | undefined): PaperPositionState {
  if (!row) return EMPTY_POSITION;
  return {
    contracts: num(row.contracts),
    costUsdc: num(row.costUsdc),
    realizedPnlUsdc: num(row.realizedPnlUsdc),
    status: row.status as PaperPositionStatus,
  };
}

/**
 * Record a fill from a tradable quote: lock the portfolio, check virtual
 * cash (buys) or the held contracts (sells), move the position's basis,
 * write the fill, move cash. The quote's numbers ARE the fill — the route
 * quotes immediately before placing, so there is no second price read.
 */
export async function placePaperTrade(
  db: DB,
  input: PlacePaperTradeInput,
  now: Date = new Date(),
): Promise<{ portfolio: PaperPortfolio; position: PaperPosition; fill: PaperFill }> {
  const { quote } = input;
  if (!quote.tradable.ok || !quote.fill || !quote.fillSource || quote.referencePriceBps === null) {
    throw new PaperTradeError(
      "NOT_TRADABLE",
      quote.tradable.ok ? "The quote carries no fill." : quote.tradable.reason,
    );
  }
  const fill = quote.fill;
  const fillSource: PaperFillSource = quote.fillSource;
  const referencePriceBps: number = quote.referencePriceBps;
  let previousExposureUsd = 0;
  const placed = await db.transaction(async (tx) => {
    const portfolio = (
      await tx
        .select()
        .from(paperPortfolios)
        .where(and(eq(paperPortfolios.id, input.portfolioId), eq(paperPortfolios.status, "active")))
        .for("update")
        .limit(1)
    ).at(0);
    if (!portfolio) throw new PaperTradeError("NO_PORTFOLIO", "No active paper portfolio.");
    const existing = (
      await tx
        .select()
        .from(paperPositions)
        .where(
          and(
            eq(paperPositions.portfolioId, portfolio.id),
            eq(paperPositions.providerEventId, quote.providerEventId),
            eq(paperPositions.outcomeIndex, quote.outcomeIndex),
          ),
        )
        .for("update")
        .limit(1)
    ).at(0);
    // A position keeps the market that opened it: a Polymarket or Kalshi
    // position is never added to or exited at another source's price.
    const held = existing && existing.status === "open" && num(existing.contracts) > 0;
    previousExposureUsd = held ? num(existing.costUsdc) : 0;
    const quoteSource: PaperMarketSource =
      quote.marketSource ?? (fillSource === "pool" ? "mantua" : "sportsbook");
    if (held) {
      const conflict = sourceConflict(positionSource(existing), quoteSource);
      if (conflict) throw new PaperTradeError("NOT_TRADABLE", conflict);
    }
    const sourceValues = held
      ? existing.referenceSource === null
        ? { referenceSource: positionSource(existing) }
        : {}
      : { referenceSource: quoteSource, externalMarketId: quote.externalMarketId ?? null };
    const cash = num(portfolio.cashUsdc);
    let next: PaperPositionState;
    let nextCash: number;
    if (quote.direction === "buy") {
      if (fill.usdc > cash + 1e-9) {
        throw new PaperTradeError(
          "INSUFFICIENT_PAPER_CASH",
          `Not enough paper cash: this buy needs $${fill.usdc.toFixed(2)}, the paper portfolio has $${cash.toFixed(2)}.`,
        );
      }
      if (existing && existing.status !== "open" && num(existing.contracts) === 0) {
        // A settled/closed row for the same side is reopened as a fresh
        // position: realised history stays on the row, basis starts over.
        next = applyBuy({ ...stateOf(existing), status: "open" }, fill);
      } else {
        next = applyBuy(stateOf(existing), fill);
      }
      nextCash = usdc6(cash - fill.usdc);
    } else {
      if (!existing || existing.status !== "open" || num(existing.contracts) <= 0) {
        throw new PaperTradeError(
          "NO_PAPER_POSITION",
          "No open paper position on that side to sell.",
        );
      }
      next = applySell(stateOf(existing), fill);
      nextCash = usdc6(cash + fill.usdc);
    }
    const positionValues = {
      contracts: str6(next.contracts),
      costUsdc: str6(next.costUsdc),
      realizedPnlUsdc: str6(next.realizedPnlUsdc),
      status: next.status,
      updatedAt: now,
    };
    let position: PaperPosition | undefined;
    if (existing) {
      position = (
        await tx
          .update(paperPositions)
          .set({
            ...positionValues,
            // A reopened row forgets its old settlement.
            ...(next.status === "open" ? { won: null, settlementUsdc: null, settledAt: null } : {}),
            ...(existing.marketId === null && quote.marketId ? { marketId: quote.marketId } : {}),
            ...(quote.direction === "buy" ? sourceValues : {}),
          })
          .where(eq(paperPositions.id, existing.id))
          .returning()
      ).at(0);
    } else {
      position = (
        await tx
          .insert(paperPositions)
          .values({
            portfolioId: portfolio.id,
            providerEventId: quote.providerEventId,
            league: quote.league,
            outcomeIndex: quote.outcomeIndex,
            outcomeLabel: quote.outcomeLabel.slice(0, 120),
            eventStartsAt: new Date(quote.eventStartsAt),
            marketId: quote.marketId,
            ...sourceValues,
            ...positionValues,
            createdAt: now,
          })
          .returning()
      ).at(0);
    }
    if (!position) throw new Error("paper position write returned no row");
    const fillRow = (
      await tx
        .insert(paperFills)
        .values({
          portfolioId: portfolio.id,
          positionId: position.id,
          direction: quote.direction,
          usdc: str6(fill.usdc),
          contracts: str6(fill.contracts),
          fillPriceBps: fill.fillPriceBps,
          referencePriceBps,
          feeUsdc: str6(fill.feeUsdc),
          fillSource,
          marketSource: quoteSource,
          externalMarketId: quote.externalMarketId ?? null,
          priceTimestamp: quote.priceTimestamp ? new Date(quote.priceTimestamp) : null,
          marketMatchConfidence: quote.matchConfidence ?? null,
          estimatedSlippageBps: quote.estimatedSlippageBps ?? null,
          executionMode: "paper",
          pricingMethod:
            quote.pricingMethod ?? (fillSource === "pool" ? "pool_quote" : "indicative"),
          depthUsdc: quote.depthUsdc === null ? null : str6(quote.depthUsdc),
          priceImpactBps: quote.priceImpactBps,
          actor: input.actor,
          sessionId: input.sessionId ?? null,
          agentProbabilityBps: input.agentProbabilityBps ?? null,
          thesis: input.thesis?.slice(0, 2000) ?? null,
          quotedAt: new Date(quote.quotedAt),
          createdAt: now,
        })
        .returning()
    ).at(0);
    if (!fillRow) throw new Error("paper fill insert returned no row");
    const updated = (
      await tx
        .update(paperPortfolios)
        .set({ cashUsdc: str6(nextCash), updatedAt: now })
        .where(eq(paperPortfolios.id, portfolio.id))
        .returning()
    ).at(0);
    if (!updated) throw new Error("paper portfolio update returned no row");
    return { portfolio: updated, position, fill: fillRow };
  });
  // The fill is recorded: tell the user under the bell (owner's spec,
  // 2026-12-13). Built from the stored rows, never from what was asked for.
  recordInbox(
    db,
    placed.portfolio.userId,
    paperFillItem({
      fillId: placed.fill.id,
      actor: input.actor,
      direction: quote.direction,
      outcomeLabel: placed.position.outcomeLabel,
      usdc: num(placed.fill.usdc),
      fillPriceBps: placed.fill.fillPriceBps,
      marketSource: placed.fill.marketSource,
      previousExposureUsd,
      currentExposureUsd: num(placed.position.costUsdc),
      thesis: placed.fill.thesis,
      fromChat: Boolean(input.sessionId),
    }),
  );
  return placed;
}

/** Sum of the agent's paper buys since UTC midnight — the daily budget's ledger. */
export async function agentPaperSpentToday(
  db: DB,
  portfolioId: string,
  now: Date = new Date(),
): Promise<number> {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const row = (
    await db
      .select({ total: sql<string>`coalesce(sum(${paperFills.usdc}), 0)` })
      .from(paperFills)
      .where(
        and(
          eq(paperFills.portfolioId, portfolioId),
          eq(paperFills.actor, "agent"),
          eq(paperFills.direction, "buy"),
          gte(paperFills.createdAt, dayStart),
        ),
      )
  ).at(0);
  return num(row?.total);
}

// ─── Settlement ──────────────────────────────────────────────────────────────

/**
 * Settle every open position whose game has gone final (or void), from the
 * canonical final score — the same ground truth the forecast ledger's
 * settle-from-finals uses. Idempotent: a settled row is not open. Called
 * by the live-sync tick and lazily on every portfolio read, so no user
 * waits on the cron.
 */
export async function settleDuePaperPositions(
  db: DB,
  scope: { portfolioId?: string } = {},
  now: Date = new Date(),
): Promise<{ settled: number; voided: number }> {
  const open = await db
    .select({ pos: paperPositions, ev: events })
    .from(paperPositions)
    .innerJoin(events, eq(events.providerEventId, paperPositions.providerEventId))
    .where(
      and(
        eq(paperPositions.status, "open"),
        inArray(events.status, ["final", "postponed", "cancelled", "canceled"]),
        ...(scope.portfolioId ? [eq(paperPositions.portfolioId, scope.portfolioId)] : []),
      ),
    );
  let settled = 0;
  let voided = 0;
  for (const { pos, ev } of open) {
    let outcome: { won: boolean } | { voided: true } | null;
    if (isScheduleLeagueId(pos.league)) {
      // D-183: a schedule league settles by its sport's rule, the one its
      // real markets use. A level soccer game pays the Draw; one that went
      // past regular time waits, and then follows the market's own
      // resolution once a person has settled it.
      const action = decideScheduleSettlement(
        {
          providerEventId: ev.providerEventId,
          status: ev.status === "canceled" ? "cancelled" : ev.status,
          homeScore: ev.homeScore,
          awayScore: ev.awayScore,
          finalDetail: ev.finalDetail,
        },
        registryLeague(pos.league)?.sportId ?? "",
        false,
      );
      outcome =
        action.kind === "void"
          ? { voided: true }
          : action.kind === "resolve"
            ? { won: action.winningOutcomeIndex === pos.outcomeIndex }
            : pos.marketId
              ? await resolvedOutcome(db, pos.marketId)
              : null;
    } else {
      outcome = outcomeFromScore(pos.outcomeIndex, {
        status: ev.status,
        homeScore: ev.homeScore,
        awayScore: ev.awayScore,
      });
    }
    if (!outcome) continue;
    const result = settlePosition(stateOf(pos), outcome);
    const settledNow = { wrote: false };
    await db.transaction(async (tx) => {
      const fresh = (
        await tx
          .select({ status: paperPositions.status })
          .from(paperPositions)
          .where(eq(paperPositions.id, pos.id))
          .for("update")
          .limit(1)
      ).at(0);
      if (!fresh || fresh.status !== "open") return;
      await tx
        .update(paperPositions)
        .set({
          contracts: "0.000000",
          costUsdc: "0.000000",
          realizedPnlUsdc: str6(result.state.realizedPnlUsdc),
          status: result.state.status,
          won: result.won,
          settlementUsdc: str6(result.settlementUsdc),
          settledAt: now,
          updatedAt: now,
        })
        .where(eq(paperPositions.id, pos.id));
      await tx
        .update(paperPortfolios)
        .set({
          cashUsdc: sql`${paperPortfolios.cashUsdc} + ${str6(result.settlementUsdc)}::numeric`,
          updatedAt: now,
        })
        .where(eq(paperPortfolios.id, pos.portfolioId));
      settledNow.wrote = true;
    });
    if (settledNow.wrote) {
      const owner = (
        await db
          .select({ userId: paperPortfolios.userId })
          .from(paperPortfolios)
          .where(eq(paperPortfolios.id, pos.portfolioId))
          .limit(1)
      ).at(0);
      if (owner) {
        recordInbox(
          db,
          owner.userId,
          paperSettlementItem({
            positionId: pos.id,
            outcomeLabel: pos.outcomeLabel,
            won: result.won,
            settlementUsd: result.settlementUsdc,
            settledAtMs: now.getTime(),
          }),
        );
      }
    }
    if (result.won === null) voided += 1;
    else settled += 1;
  }
  return { settled, voided };
}

// ─── Reading ─────────────────────────────────────────────────────────────────

export interface PaperPortfolioView {
  portfolio: {
    id: string;
    status: string;
    startingUsdc: number;
    cashUsdc: number;
    snapshotSource: string;
    snapshotWalletUsdc: number | null;
    createdAt: string;
  };
  positions: PaperPositionView[];
  fills: PaperFillView[];
  analytics: PaperAnalytics;
}

export const PAPER_FILLS_LIMIT = 100;

const sourceOfFill = (v: string): PaperFillSource =>
  v === "pool" ? "pool" : v === "venue" ? "venue" : "reference";

function marketSourceOf(f: Pick<PaperFill, "marketSource" | "fillSource">): PaperMarketSource {
  const s = f.marketSource;
  if (s === "mantua" || s === "polymarket" || s === "kalshi" || s === "sportsbook") return s;
  return f.fillSource === "pool" ? "mantua" : "sportsbook";
}

function fillView(
  f: PaperFill,
  pos: Pick<PaperPosition, "providerEventId" | "outcomeIndex" | "outcomeLabel"> | undefined,
): PaperFillView {
  return {
    id: f.id,
    positionId: f.positionId,
    providerEventId: pos?.providerEventId ?? "",
    outcomeIndex: pos?.outcomeIndex ?? 0,
    outcomeLabel: pos?.outcomeLabel ?? "",
    direction: f.direction === "sell" ? "sell" : "buy",
    usdc: num(f.usdc),
    contracts: num(f.contracts),
    fillPriceBps: f.fillPriceBps,
    referencePriceBps: f.referencePriceBps,
    feeUsdc: num(f.feeUsdc),
    fillSource: sourceOfFill(f.fillSource),
    marketSource: marketSourceOf(f),
    externalMarketId: f.externalMarketId,
    priceTimestamp: f.priceTimestamp?.toISOString() ?? null,
    matchConfidence: f.marketMatchConfidence,
    estimatedSlippageBps: f.estimatedSlippageBps,
    executionMode: "paper",
    pricingMethod:
      f.pricingMethod === "pool_quote" || f.pricingMethod === "order_book"
        ? f.pricingMethod
        : f.pricingMethod === "indicative" || f.fillSource !== "pool"
          ? "indicative"
          : "pool_quote",
    priceImpactBps: f.priceImpactBps,
    actor: f.actor === "agent" ? "agent" : "user",
    agentProbabilityBps: f.agentProbabilityBps,
    thesis: f.thesis,
    createdAt: f.createdAt.toISOString(),
  };
}

/**
 * Current price of a side. A Polymarket or Kalshi position is marked at
 * that same market's quoted price and nothing else: when it cannot be read
 * the mark is unknown, never another source's price. Otherwise the pool's
 * latest mark when a market exists, else the line.
 */
async function markFor(
  db: DB,
  pos: PaperPosition,
  venues: (event: PaperEventRead) => Promise<PaperVenueRead | null>,
): Promise<{ bps: number; source: PaperFillSource } | null> {
  const source = positionSource(pos);
  if (isVenueSource(source)) {
    try {
      const event = await readPaperEvent(db, pos.providerEventId);
      const read = event ? await venues(event) : null;
      const game = read?.[source] ?? null;
      if (!game || game.id !== pos.externalMarketId) return null;
      const bps =
        pos.outcomeIndex === 0
          ? game.homeBps
          : pos.outcomeIndex === 1
            ? game.awayBps
            : (game.drawBps ?? null);
      return bps === null ? null : { bps, source: "venue" };
    } catch {
      return null;
    }
  }
  if (pos.marketId) {
    const pool = await readPoolState(db, pos.marketId);
    if (pool) return { bps: pool.priceBps, source: "pool" };
  }
  const ev = (
    await db
      .select({
        home: events.homeWinProbabilityBps,
        status: events.status,
        lineHomeBps: events.lineHomeBps,
        lineDrawBps: events.lineDrawBps,
      })
      .from(events)
      .where(eq(events.providerEventId, pos.providerEventId))
      .orderBy(desc(events.startsAt))
      .limit(1)
  ).at(0);
  if (!ev) return null;
  const side: PaperOutcome = pos.outcomeIndex === 2 ? 2 : pos.outcomeIndex === 1 ? 1 : 0;
  const bps = sideBps(
    { homeWinProbabilityBps: ev.home, ...scheduleSides(pos.league ?? "", ev) },
    side,
  );
  return bps === null ? null : { bps, source: "reference" };
}

/** The active portfolio with marked positions, recent fills and analytics; null when none. */
export async function readPaperPortfolio(
  db: DB,
  userId: string,
  opts: {
    settle?: boolean;
    /** Polymarket and Kalshi for a game; tests inject their own. */
    venues?: (event: PaperEventRead) => Promise<PaperVenueRead | null>;
  } = {},
): Promise<PaperPortfolioView | null> {
  const venues = opts.venues ?? ((event: PaperEventRead) => readPaperVenues(event));
  let portfolio = await getActivePortfolio(db, userId);
  if (!portfolio) return null;
  if (opts.settle !== false) {
    const due = await settleDuePaperPositions(db, { portfolioId: portfolio.id });
    if (due.settled + due.voided > 0)
      portfolio = (await getActivePortfolio(db, userId)) ?? portfolio;
  }
  const rows = await db
    .select()
    .from(paperPositions)
    .where(eq(paperPositions.portfolioId, portfolio.id))
    .orderBy(desc(paperPositions.eventStartsAt));
  const positions: PaperPositionView[] = [];
  for (const r of rows) {
    const contracts = num(r.contracts);
    const cost = num(r.costUsdc);
    const mark = r.status === "open" && contracts > 0 ? await markFor(db, r, venues) : null;
    positions.push(
      valuePosition(
        {
          id: r.id,
          providerEventId: r.providerEventId,
          league: r.league,
          outcomeIndex: r.outcomeIndex,
          outcomeLabel: r.outcomeLabel,
          eventStartsAt: r.eventStartsAt.toISOString(),
          marketId: r.marketId,
          referenceSource: positionSource(r),
          externalMarketId: r.externalMarketId,
          contracts,
          costUsdc: cost,
          entryPriceBps: contracts > 0 ? Math.round((cost / contracts) * 10_000) : null,
          status: r.status as PaperPositionStatus,
          realizedPnlUsdc: num(r.realizedPnlUsdc),
          won: r.won,
          settlementUsdc: r.settlementUsdc === null ? null : num(r.settlementUsdc),
          settledAt: r.settledAt?.toISOString() ?? null,
        },
        mark,
      ),
    );
  }
  const fillRows = await db
    .select()
    .from(paperFills)
    .where(eq(paperFills.portfolioId, portfolio.id))
    .orderBy(desc(paperFills.createdAt))
    .limit(PAPER_FILLS_LIMIT);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const fills = fillRows.map((f) => fillView(f, byId.get(f.positionId)));
  // Analytics score every fill of the portfolio, not only the recent page.
  const allFillFacts = await db
    .select({
      positionId: paperFills.positionId,
      agentProbabilityBps: paperFills.agentProbabilityBps,
      direction: paperFills.direction,
      createdAt: paperFills.createdAt,
    })
    .from(paperFills)
    .where(eq(paperFills.portfolioId, portfolio.id))
    .orderBy(asc(paperFills.createdAt));
  const analytics = paperAnalytics(
    { startingUsdc: num(portfolio.startingUsdc), cashUsdc: num(portfolio.cashUsdc) },
    positions,
    allFillFacts.map((f) => ({
      positionId: f.positionId,
      agentProbabilityBps: f.agentProbabilityBps,
      direction: f.direction === "sell" ? "sell" : "buy",
      createdAt: f.createdAt.toISOString(),
    })),
  );
  return {
    portfolio: {
      id: portfolio.id,
      status: portfolio.status,
      startingUsdc: num(portfolio.startingUsdc),
      cashUsdc: num(portfolio.cashUsdc),
      snapshotSource: portfolio.snapshotSource,
      snapshotWalletUsdc:
        portfolio.snapshotWalletUsdc === null ? null : num(portfolio.snapshotWalletUsdc),
      createdAt: portfolio.createdAt.toISOString(),
    },
    positions,
    fills,
    analytics,
  };
}

/** The open paper position on one side, for the ticket's sell view. */
export async function readOpenPaperPosition(
  db: DB,
  userId: string,
  providerEventId: string,
  outcomeIndex: PaperOutcome,
): Promise<{ contracts: number; costUsdc: number; referenceSource: PaperMarketSource } | null> {
  const portfolio = await getActivePortfolio(db, userId);
  if (!portfolio) return null;
  const row = (
    await db
      .select({
        contracts: paperPositions.contracts,
        costUsdc: paperPositions.costUsdc,
        referenceSource: paperPositions.referenceSource,
        marketId: paperPositions.marketId,
      })
      .from(paperPositions)
      .where(
        and(
          eq(paperPositions.portfolioId, portfolio.id),
          eq(paperPositions.providerEventId, providerEventId),
          eq(paperPositions.outcomeIndex, outcomeIndex),
          eq(paperPositions.status, "open"),
        ),
      )
      .limit(1)
  ).at(0);
  if (!row) return null;
  if (num(row.contracts) <= 0) return null;
  return {
    contracts: num(row.contracts),
    costUsdc: num(row.costUsdc),
    referenceSource: positionSource(row),
  };
}
