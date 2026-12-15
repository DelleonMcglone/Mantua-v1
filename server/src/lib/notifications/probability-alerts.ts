/**
 * Market probability changes (owner's spec, 2026-12-13; asked for
 * 2026-12-14): when the sportsbook line on a game a user holds, live or
 * paper, has moved five points or more over the last 24 hours, say so
 * once that day. Read from the recorded line history
 * (market_observations), so it reports a move that was observed.
 *
 * This is separate from the position alert (lib/push/live-alerts.ts),
 * which compares a live position's pool price with its entry.
 */
import { and, asc, eq, gt, gte, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, marketObservations } from "../../db/schema/index.ts";
import { paperPortfolios, paperPositions } from "../../db/schema/paper.ts";
import { heldPositions } from "../push/live-alerts-db.ts";
import { logger } from "../logger.ts";
import type { InboxItem, InboxStore } from "./inbox.ts";
import { drizzleInboxStore } from "./inbox-store.ts";

/** The smallest 24-hour move worth a notification, in basis points. */
export const PROBABILITY_STEP_BPS = 500;

export interface Holding {
  userId: string;
  providerEventId: string;
  league: string;
  /** The side held: 0 home, 1 away. */
  side: 0 | 1;
  team: string;
  mode: "live" | "paper";
}

/** The home side's line at the start and end of the window, bps. */
export interface LineMove {
  fromBps: number;
  toBps: number;
}

/**
 * @param h a held side
 * @param move the home line over the last 24 hours
 * @param day the UTC day, YYYY-MM-DD
 * @returns the notification, or null when the move is under five points
 */
export function probabilityItem(h: Holding, move: LineMove, day: string): InboxItem | null {
  const from = h.side === 0 ? move.fromBps : 10_000 - move.fromBps;
  const to = h.side === 0 ? move.toBps : 10_000 - move.toBps;
  if (Math.abs(to - from) < PROBABILITY_STEP_BPS) return null;
  const up = to > from;
  const points = Math.round(Math.abs(to - from) / 100);
  const pct = (bps: number): string => `${String(Math.round(bps / 100))}%`;
  return {
    tag: `prob:${h.providerEventId}:${String(h.side)}:${day}:${up ? "up" : "down"}`,
    topic: "market",
    mode: h.mode,
    tone: up ? "info" : "warning",
    title: `${h.team} win probability ${up ? "rose" : "fell"} ${String(points)} points`,
    body:
      `The sportsbook line on ${h.team} moved from ${pct(from)} to ${pct(to)} in the last ` +
      `24 hours. You hold a ${h.mode === "paper" ? "paper " : ""}position on this side.`,
    url: `/?open=market&league=${encodeURIComponent(h.league)}&event=${encodeURIComponent(
      h.providerEventId,
    )}&side=${String(h.side)}`,
  };
}

/**
 * @param holdings every held side
 * @returns one per user, game and side; a live holding wins over a paper one
 */
export function distinctHoldings(holdings: readonly Holding[]): Holding[] {
  const out = new Map<string, Holding>();
  for (const h of holdings) {
    const key = `${h.userId}|${h.providerEventId}|${String(h.side)}`;
    const had = out.get(key);
    if (!had || (had.mode === "paper" && h.mode === "live")) out.set(key, h);
  }
  return [...out.values()];
}

async function readHoldings(db: DB): Promise<Holding[]> {
  // A Draw position (D-183) has no team to name; no alert for it yet.
  const twoSided = (p: { outcomeIndex: number }) => p.outcomeIndex === 0 || p.outcomeIndex === 1;
  const live = (await heldPositions(db)).filter(twoSided).map((p): Holding => {
    const yesSide: 0 | 1 = p.outcomeIndex === 1 ? 1 : 0;
    const side: 0 | 1 = p.side === "yes" ? yesSide : yesSide === 0 ? 1 : 0;
    return {
      userId: p.userId,
      providerEventId: p.providerEventId,
      league: p.league,
      side,
      team: side === 0 ? p.homeTeam : p.awayTeam,
      mode: "live",
    };
  });
  const paper = await db
    .select({
      userId: paperPortfolios.userId,
      providerEventId: paperPositions.providerEventId,
      league: paperPositions.league,
      outcomeIndex: paperPositions.outcomeIndex,
      homeTeam: events.homeTeam,
      awayTeam: events.awayTeam,
    })
    .from(paperPositions)
    .innerJoin(paperPortfolios, eq(paperPortfolios.id, paperPositions.portfolioId))
    .innerJoin(events, eq(events.providerEventId, paperPositions.providerEventId))
    .where(and(eq(paperPositions.status, "open"), eq(paperPortfolios.status, "active")));
  return [
    ...live,
    ...paper.map((p): Holding => {
      const side: 0 | 1 = p.outcomeIndex === 1 ? 1 : 0;
      return {
        userId: p.userId,
        providerEventId: p.providerEventId,
        league: p.league ?? "nfl",
        side,
        team: side === 0 ? p.homeTeam : p.awayTeam,
        mode: "paper",
      };
    }),
  ];
}

/** The first and last recorded home line in the window, per game not yet kicked off. */
async function readLineMoves(
  db: DB,
  providerEventIds: readonly string[],
  since: Date,
  now: Date,
): Promise<Map<string, LineMove>> {
  const out = new Map<string, LineMove>();
  if (providerEventIds.length === 0) return out;
  const rows = await db
    .select({
      providerEventId: marketObservations.providerEventId,
      bps: marketObservations.homeImpliedBps,
    })
    .from(marketObservations)
    .where(
      and(
        inArray(marketObservations.providerEventId, [...providerEventIds]),
        gte(marketObservations.observedAt, since),
        gt(marketObservations.kickoffAt, now),
      ),
    )
    .orderBy(asc(marketObservations.observedAt));
  for (const r of rows) {
    const had = out.get(r.providerEventId);
    out.set(r.providerEventId, { fromBps: had?.fromBps ?? r.bps, toBps: r.bps });
  }
  return out;
}

export interface ProbabilityAlertDeps {
  holdings?: () => Promise<Holding[]>;
  moves?: (ids: readonly string[], since: Date, now: Date) => Promise<Map<string, LineMove>>;
  store?: InboxStore;
}

/**
 * One pass: every held game whose line moved five points in 24 hours.
 * @returns how many notifications were new
 */
export async function runProbabilityAlerts(
  db: DB,
  now: Date = new Date(),
  deps: ProbabilityAlertDeps = {},
): Promise<number> {
  const holdings = distinctHoldings(await (deps.holdings ?? (() => readHoldings(db)))());
  if (holdings.length === 0) return 0;
  const since = new Date(now.getTime() - 24 * 60 * 60_000);
  const ids = [...new Set(holdings.map((h) => h.providerEventId))];
  const moves = await (deps.moves ?? ((a, b, c) => readLineMoves(db, a, b, c)))(ids, since, now);
  const store = deps.store ?? drizzleInboxStore(db);
  const day = now.toISOString().slice(0, 10);
  let written = 0;
  for (const h of holdings) {
    const move = moves.get(h.providerEventId);
    const item = move ? probabilityItem(h, move, day) : null;
    if (!item) continue;
    try {
      if (await store.insert(h.userId, item)) written += 1;
    } catch (err) {
      logger.warn({ err }, "notifications: probability alert not recorded");
    }
  }
  return written;
}
