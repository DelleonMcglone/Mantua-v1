/**
 * Task 071 (MX-004) — the two rules the live-sync tick evaluates, pure.
 *
 * Game events: a kickoff is `scheduled → in_progress`, a final is anything
 * `→ final`. Only transitions count — a game first seen in progress sends
 * nothing, and a tick that re-reads the same status sends nothing.
 *
 * Position alerts: a held side is compared with the pool price now; each
 * 10¢ step away from entry, in either direction, earns one alert (the tag
 * carries the step, so the dispatcher's delivery log dedupes the rest).
 */
import type { PushEvent } from "./notifications.ts";

/** What a transition needs of a game: the NFL feed's events and a schedule
 *  league's (lib/schedule/espn-schedule.ts) both have this shape. */
export interface GameSnapshot {
  providerEventId: string;
  status: string;
  /** Unix seconds. */
  startsAt: number;
  home: { name: string };
  away: { name: string };
  homeScore?: number;
  awayScore?: number;
}

export interface StatusSnapshot {
  providerEventId: string;
  status: string;
}

export interface GameTransition {
  phase: "kickoff" | "final";
  event: GameSnapshot;
}

export function gameTransitions(
  before: readonly StatusSnapshot[],
  after: readonly GameSnapshot[],
): GameTransition[] {
  const prev = new Map(before.map((s) => [s.providerEventId, s.status]));
  const out: GameTransition[] = [];
  for (const event of after) {
    const was = prev.get(event.providerEventId);
    if (was === undefined || was === event.status) continue;
    if (was === "scheduled" && event.status === "in_progress")
      out.push({ phase: "kickoff", event });
    else if (event.status === "final" && was !== "final") out.push({ phase: "final", event });
  }
  return out;
}

/** `schedule`: a schedule league's game (D-183), whose page opens on the
 *  game's day and, for soccer, names the home side first. */
export function gameEventFor(
  t: GameTransition,
  league: string,
  schedule?: { homeFirst: boolean },
): PushEvent {
  const e = t.event;
  return {
    kind: "game_event",
    phase: t.phase,
    league,
    eventId: e.providerEventId,
    away: e.away.name,
    home: e.home.name,
    ...(typeof e.awayScore === "number" ? { awayScore: e.awayScore } : {}),
    ...(typeof e.homeScore === "number" ? { homeScore: e.homeScore } : {}),
    ...(schedule
      ? { startsAt: e.startsAt, ...(schedule.homeFirst ? { homeFirst: true } : {}) }
      : {}),
  };
}

export const POSITION_ALERT_STEP_CENTS = 10;

export interface HeldPosition {
  userId: string;
  marketId: string;
  side: "yes" | "no";
  /** The market's YES outcome index: 0 home, 1 away, 2 a soccer Draw. */
  outcomeIndex: number;
  /** Average entry as YES-side implied probability, 0–1. */
  entryPrice: number | null;
  league: string;
  providerEventId: string;
  homeTeam: string;
  awayTeam: string;
  /** A soccer game (D-183): three markets, so NO on one is not the other. */
  threeWay?: boolean;
  /** A schedule league's game start, unix seconds, for the link's day. */
  startsAt?: number;
}

/**
 * The side a held position opens on and what its alert calls it.
 *
 * A two-way game: NO on one team is YES on the other, so the alert names
 * that team and opens its side. A three-way game (D-183): NO on a market is
 * long the other two outcomes, so it is named as the market's NO ("No
 * draw", "Liverpool not to win") and opens that market's own side, as the
 * Close link does. A Draw is named with its game, since it has no team.
 */
export function heldSide(p: HeldPosition): { side: 0 | 1 | 2; name: string } | null {
  const game = `${p.homeTeam} v ${p.awayTeam}`;
  if (p.outcomeIndex === 2) {
    if (!p.threeWay) return null;
    return { side: 2, name: p.side === "yes" ? `Draw (${game})` : `No draw (${game})` };
  }
  if (p.outcomeIndex !== 0 && p.outcomeIndex !== 1) return null;
  const own: 0 | 1 = p.outcomeIndex === 0 ? 0 : 1;
  const team = own === 0 ? p.homeTeam : p.awayTeam;
  if (p.threeWay) {
    return { side: own, name: p.side === "yes" ? team : `${team} not to win` };
  }
  const side: 0 | 1 = p.side === "yes" ? own : own === 0 ? 1 : 0;
  return { side, name: side === 0 ? p.homeTeam : p.awayTeam };
}

export interface PositionAlert {
  userId: string;
  event: PushEvent;
}

/** `priceByMarket`: the latest YES-side pool price per market, 0–1. */
export function positionAlerts(
  positions: readonly HeldPosition[],
  priceByMarket: ReadonlyMap<string, number>,
  stepCents: number = POSITION_ALERT_STEP_CENTS,
): PositionAlert[] {
  const out: PositionAlert[] = [];
  for (const p of positions) {
    const yesNow = priceByMarket.get(p.marketId);
    if (p.entryPrice === null || yesNow === undefined) continue;
    const held = heldSide(p);
    if (!held) continue;
    const entry = Math.round((p.side === "yes" ? p.entryPrice : 1 - p.entryPrice) * 100);
    const now = Math.round((p.side === "yes" ? yesNow : 1 - yesNow) * 100);
    const steps = Math.trunc((now - entry) / stepCents);
    if (steps === 0) continue;
    out.push({
      userId: p.userId,
      event: {
        kind: "position_alert",
        league: p.league,
        eventId: p.providerEventId,
        marketId: p.marketId,
        side: held.side,
        team: held.name,
        entryCents: entry,
        priceCents: now,
        bucket: steps,
        ...(p.startsAt !== undefined ? { startsAt: p.startsAt } : {}),
      },
    });
  }
  return out;
}
