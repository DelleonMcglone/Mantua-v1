/**
 * The daily portfolio summary (owner's spec, 2026-12-13; approved
 * 2026-12-14): one notification a day for each user who had recorded
 * activity in the last 24 hours. Counted from the activity spine and the
 * paper tables, never from other notifications, so a category a user
 * switched off is still counted.
 */
import { and, count, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { activity } from "../../db/schema/activity.ts";
import { paperFills, paperPortfolios, paperPositions } from "../../db/schema/paper.ts";
import { logger } from "../logger.ts";
import type { InboxItem, InboxStore } from "./inbox.ts";
import { drizzleInboxStore } from "./inbox-store.ts";

export interface DailyCounts {
  /** The user's own completed trades. */
  liveTrades: number;
  /** The agent's completed trades and hedges. */
  liveAgentActions: number;
  liveSettlements: number;
  /** Trades and agent actions recorded as failed. */
  failed: number;
  paperTrades: number;
  paperAgentActions: number;
  paperSettled: number;
  paperWon: number;
}

export const NO_ACTIVITY: DailyCounts = {
  liveTrades: 0,
  liveAgentActions: 0,
  liveSettlements: 0,
  failed: 0,
  paperTrades: 0,
  paperAgentActions: 0,
  paperSettled: 0,
  paperWon: 0,
};

const TRADE_KINDS = ["market_buy", "market_sell", "combo_open", "combo_close"];
const SETTLE_KINDS = ["settlement", "combo_settle"];

/**
 * @param c one activity group: how many rows of a kind, status and actor
 * @param into the user's counts, changed in place
 */
export function addActivity(
  into: DailyCounts,
  c: { kind: string; status: string; actor: string; n: number },
): void {
  const trade = TRADE_KINDS.includes(c.kind) || c.kind === "hedge";
  if (c.status === "failed") {
    if (trade) into.failed += c.n;
    return;
  }
  if (c.status !== "completed") return;
  if (SETTLE_KINDS.includes(c.kind)) into.liveSettlements += c.n;
  else if (c.kind === "hedge" || (trade && c.actor === "agent")) into.liveAgentActions += c.n;
  else if (trade) into.liveTrades += c.n;
}

const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

/**
 * @param c a user's counts for the window
 * @param day the UTC day the summary is for, YYYY-MM-DD
 * @returns the summary notification, or null when nothing happened
 */
export function dailySummaryItem(c: DailyCounts, day: string): InboxItem | null {
  const parts: string[] = [];
  const trades = c.liveTrades + c.paperTrades;
  if (trades > 0) {
    parts.push(
      `${plural(trades, "trade", "trades")} filled` +
        (c.paperTrades > 0 ? ` (${String(c.paperTrades)} paper)` : ""),
    );
  }
  const agent = c.liveAgentActions + c.paperAgentActions;
  if (agent > 0) {
    parts.push(
      `your agent acted ${plural(agent, "time", "times")}` +
        (c.paperAgentActions > 0 ? ` (${String(c.paperAgentActions)} paper)` : ""),
    );
  }
  const settled = c.liveSettlements + c.paperSettled;
  if (settled > 0) {
    parts.push(
      `${plural(settled, "position", "positions")} settled` +
        (c.paperSettled > 0 ? ` (${String(c.paperSettled)} paper, ${String(c.paperWon)} won)` : ""),
    );
  }
  if (c.failed > 0) parts.push(`${plural(c.failed, "action", "actions")} did not go through`);
  if (parts.length === 0) return null;
  return {
    tag: `daily:${day}`,
    topic: "summary",
    mode: "live",
    tone: c.failed > 0 ? "warning" : "info",
    title: "Your last 24 hours",
    body: `${parts.join(", ")}.`.replace(/^./, (ch) => ch.toUpperCase()),
    url: "/?open=profile",
  };
}

/** Every user's counts for [since, until). */
export async function readDailyCounts(
  db: DB,
  since: Date,
  until: Date,
): Promise<Map<string, DailyCounts>> {
  const out = new Map<string, DailyCounts>();
  const of = (userId: string): DailyCounts => {
    let c = out.get(userId);
    if (!c) {
      c = { ...NO_ACTIVITY };
      out.set(userId, c);
    }
    return c;
  };
  const acts = await db
    .select({
      userId: activity.userId,
      kind: activity.kind,
      status: activity.status,
      actor: activity.actor,
      n: count(),
    })
    .from(activity)
    .where(
      and(
        isNotNull(activity.userId),
        gte(activity.createdAt, since),
        lt(activity.createdAt, until),
        inArray(activity.kind, [...TRADE_KINDS, ...SETTLE_KINDS, "hedge"]),
      ),
    )
    .groupBy(activity.userId, activity.kind, activity.status, activity.actor);
  for (const a of acts) if (a.userId) addActivity(of(a.userId), a);

  const fills = await db
    .select({ userId: paperPortfolios.userId, actor: paperFills.actor, n: count() })
    .from(paperFills)
    .innerJoin(paperPortfolios, eq(paperPortfolios.id, paperFills.portfolioId))
    .where(and(gte(paperFills.createdAt, since), lt(paperFills.createdAt, until)))
    .groupBy(paperPortfolios.userId, paperFills.actor);
  for (const f of fills) {
    if (f.actor === "agent") of(f.userId).paperAgentActions += f.n;
    else of(f.userId).paperTrades += f.n;
  }

  const settled = await db
    .select({
      userId: paperPortfolios.userId,
      n: count(),
      won: sql<number>`count(*) filter (where ${paperPositions.won} is true)::int`,
    })
    .from(paperPositions)
    .innerJoin(paperPortfolios, eq(paperPortfolios.id, paperPositions.portfolioId))
    .where(and(gte(paperPositions.settledAt, since), lt(paperPositions.settledAt, until)))
    .groupBy(paperPortfolios.userId);
  for (const s of settled) {
    of(s.userId).paperSettled += s.n;
    of(s.userId).paperWon += s.won;
  }
  return out;
}

export interface DailySummaryResult {
  day: string;
  usersWithActivity: number;
  written: number;
}

/**
 * Write each active user's summary for the 24 hours ending at `now`.
 * Safe to run twice: the second run of a day writes nothing.
 */
export async function runDailySummary(
  db: DB,
  now: Date = new Date(),
  deps: {
    counts?: (since: Date, until: Date) => Promise<Map<string, DailyCounts>>;
    store?: InboxStore;
  } = {},
): Promise<DailySummaryResult> {
  const since = new Date(now.getTime() - 24 * 60 * 60_000);
  const day = now.toISOString().slice(0, 10);
  const counts = await (deps.counts ?? ((a, b) => readDailyCounts(db, a, b)))(since, now);
  const store = deps.store ?? drizzleInboxStore(db);
  let written = 0;
  for (const [userId, c] of counts) {
    const item = dailySummaryItem(c, day);
    if (!item) continue;
    try {
      if (await store.insert(userId, item)) written += 1;
    } catch (err) {
      logger.warn({ err }, "daily-summary: write failed for one user");
    }
  }
  return { day, usersWithActivity: counts.size, written };
}
