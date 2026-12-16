/**
 * Which markets a schedule league's stored games would get (D-183, phase 2).
 *
 * Pure. It turns stored games into the same `PlannedMarket` shape the NFL
 * planner produces, and `market-run.ts` hands them to the one on-chain
 * creation path, behind the owner's switch `SCHEDULE_MARKET_LEAGUES`
 * (D-183; set to all leagues since 2026-12-15).
 *
 * The owner's rules (2026-12-15), each enforced here and nowhere else:
 * - A market opens only where a sportsbook line exists for the game. A
 *   game without one is skipped; nothing defaults to an even price.
 * - The line must be recent. A line read long ago is not a price today.
 * - Soccer gets three yes/no markets a game: home wins, away wins, and the
 *   draw. Every other sport gets two.
 * - Opening prices are the line's own shares, so a game's markets open
 *   summing to one.
 *
 * Two more that follow from how a market works:
 * - A market's start is fixed at creation, so a game whose time is not
 *   announced yet is skipped until it is.
 * - Only games inside the horizon are planned. Seed liquidity is the
 *   operator's money, and a line posted weeks out is thin.
 */
import { computeMarketId } from "../market-id.ts";
import { probabilityToPrice } from "../probability.ts";
import type { PlannedMarket } from "../sports/ingest.ts";
import { awayBps } from "./line.ts";
import type { RegistryLeague } from "./registry.ts";

/** Outcome 2 is the draw. 0 is home and 1 is away, as for every market. */
export const DRAW_OUTCOME_INDEX = 2;

/** How far ahead a game may start and still be planned. */
export const PLAN_HORIZON_SECONDS = 3 * 24 * 60 * 60;
/** How old a stored line may be and still open a market. The daily sync
 *  reads every game once a day, so this is one missed day plus slack. */
export const LINE_MAX_AGE_SECONDS = 36 * 60 * 60;

/** One stored game, as the planner needs it. */
export interface PlanGame {
  providerEventId: string;
  status: string;
  startsAtSeconds: number;
  timeTbd: boolean;
  homeAbbreviation: string | null;
  awayAbbreviation: string | null;
  seasonType: string | null;
  lineHomeBps: number | null;
  lineDrawBps: number | null;
  /** When the line was last read, Unix seconds. */
  lineAtSeconds: number | null;
}

export type PlanSkip =
  | "not_scheduled"
  | "started"
  | "beyond_horizon"
  | "time_not_announced"
  | "no_line"
  | "stale_line"
  | "no_draw_price"
  | "no_team_label";

/** A planned market on a schedule league: the NFL shape, any league id. */
export type SchedulePlannedMarket = Omit<PlannedMarket, "league"> & { league: string };

export interface SchedulePlan {
  planned: SchedulePlannedMarket[];
  /** Games that got markets. */
  games: number;
  skipped: Record<PlanSkip, number>;
}

const emptySkips = (): Record<PlanSkip, number> => ({
  not_scheduled: 0,
  started: 0,
  beyond_horizon: 0,
  time_not_announced: 0,
  no_line: 0,
  stale_line: 0,
  no_draw_price: 0,
  no_team_label: 0,
});

/** Whether a league's markets carry a draw. */
export const isThreeWay = (league: Pick<RegistryLeague, "sportId">): boolean =>
  league.sportId === "soccer";

/** Why a game gets no market, or null when it gets them. */
export function skipReason(
  game: PlanGame,
  threeWay: boolean,
  nowSeconds: number,
  opts: { horizonSeconds?: number; lineMaxAgeSeconds?: number } = {},
): PlanSkip | null {
  const horizon = opts.horizonSeconds ?? PLAN_HORIZON_SECONDS;
  const maxAge = opts.lineMaxAgeSeconds ?? LINE_MAX_AGE_SECONDS;
  if (game.status !== "scheduled") return "not_scheduled";
  if (game.startsAtSeconds <= nowSeconds) return "started";
  if (game.startsAtSeconds > nowSeconds + horizon) return "beyond_horizon";
  if (game.timeTbd) return "time_not_announced";
  if (game.lineHomeBps === null) return "no_line";
  if (game.lineAtSeconds === null || nowSeconds - game.lineAtSeconds > maxAge) return "stale_line";
  if (threeWay && game.lineDrawBps === null) return "no_draw_price";
  if (!game.homeAbbreviation?.trim() || !game.awayAbbreviation?.trim()) return "no_team_label";
  return null;
}

/** The markets of one game that passed `skipReason`. */
function marketsOf(
  game: PlanGame & { lineHomeBps: number },
  league: Pick<RegistryLeague, "leagueId" | "sportId">,
  chainId: number | undefined,
): SchedulePlannedMarket[] {
  const threeWay = isThreeWay(league);
  const drawBps = threeWay ? game.lineDrawBps : null;
  const sides: { outcomeIndex: number; label: string; bps: number }[] = [
    {
      outcomeIndex: 0,
      label: `${(game.homeAbbreviation ?? "").trim()} to win`,
      bps: game.lineHomeBps,
    },
    {
      outcomeIndex: 1,
      label: `${(game.awayAbbreviation ?? "").trim()} to win`,
      bps: awayBps({ homeBps: game.lineHomeBps, drawBps }),
    },
    ...(drawBps !== null
      ? [{ outcomeIndex: DRAW_OUTCOME_INDEX, label: "Draw", bps: drawBps }]
      : []),
  ];
  return sides.map((side) => ({
    marketId: computeMarketId({
      providerEventId: game.providerEventId,
      marketType: "moneyline",
      outcomeIndex: side.outcomeIndex,
      ...(chainId !== undefined ? { chainId } : {}),
    }),
    providerEventId: game.providerEventId,
    league: league.leagueId,
    marketType: "moneyline" as const,
    outcomeIndex: side.outcomeIndex,
    label: side.label,
    kickoffTimestamp: game.startsAtSeconds,
    openingProbability: probabilityToPrice(side.bps / 10_000),
    playoffs: game.seasonType === "postseason",
  }));
}

/**
 * Plan every market for one league's stored games. Deterministic: the same
 * games and clock give the same ids, so a repeated run plans nothing new.
 */
export function planScheduleMarkets(
  games: readonly PlanGame[],
  league: Pick<RegistryLeague, "leagueId" | "sportId">,
  nowSeconds: number,
  opts: { chainId?: number; horizonSeconds?: number; lineMaxAgeSeconds?: number } = {},
): SchedulePlan {
  const plan: SchedulePlan = { planned: [], games: 0, skipped: emptySkips() };
  const threeWay = isThreeWay(league);
  for (const game of games) {
    const skip = skipReason(game, threeWay, nowSeconds, opts);
    if (skip !== null) {
      plan.skipped[skip] += 1;
      continue;
    }
    plan.planned.push(
      ...marketsOf(game as PlanGame & { lineHomeBps: number }, league, opts.chainId),
    );
    plan.games += 1;
  }
  return plan;
}
