/**
 * Task 031 — severity, by documented rules (version 1), first match wins:
 *
 *  S-1 high: a quarterback's status changed (a starter change).
 *  S-2 high: news or a status change on a game with an open position.
 *  S-3 unexplained move: high at `severeUnexplained` or more, else medium.
 *  S-4 price move: high at `severeMove` or more, else medium.
 *  S-5 venue issue: medium on a game with an open position, else low.
 *  S-6 news or status: medium when the player is now unavailable (out,
 *      injured reserve, suspended, doubtful) on a game with an open Task
 *      020 call; otherwise low (logged, not alerted), so designations on
 *      games Mantua holds nothing on do not make noise.
 *  S-7 low: spread, depth and volume changes.
 *
 * The market's reaction is the home-win price change since the event
 * (Task 030's "already priced" check). Pure.
 */

import { priced, type PricePoint } from "../research/checks.ts";
import type { Draft } from "./merge.ts";
import type { MonitorSettings } from "./settings.ts";
import type { MonitoredEvent, Reaction, Severity } from "./types.ts";

export const SEVERITY_RULES_VERSION = 1;
const UNAVAILABLE = ["out", "injured_reserve", "suspended", "doubtful"];

/**
 * @param e the event
 * @param positionGames games with an open position
 * @param callGames games with an open Task 020 call
 * @param s the monitor settings
 */
export function severityOf(
  e: Draft,
  positionGames: ReadonlySet<string>,
  s: MonitorSettings,
  callGames: ReadonlySet<string> = new Set(),
): { severity: Severity; rule: string } {
  const info = e.signals.filter((x) => x.stream !== "market");
  const move = Math.max(0, ...e.signals.map((x) => Math.abs(x.magnitude ?? 0)));
  const held = e.entities.gameIds.some((g) => positionGames.has(g));
  if (info.some((x) => x.position === "QB"))
    return { severity: "high", rule: "S-1 quarterback status" };
  if (info.length > 0 && held) return { severity: "high", rule: "S-2 open position" };
  if (e.type === "unexplained_move")
    return {
      severity: move >= s.severeUnexplained ? "high" : "medium",
      rule: "S-3 unexplained move",
    };
  if (e.type === "market_move" && e.signals.some((x) => x.measure === "price"))
    return { severity: move >= s.severeMove ? "high" : "medium", rule: "S-4 price move" };
  if (e.type === "venue_issue")
    return { severity: held ? "medium" : "low", rule: "S-5 venue issue" };
  if (info.length > 0)
    return {
      severity:
        info.some((x) => UNAVAILABLE.includes(x.statusClass ?? "")) &&
        e.entities.gameIds.some((g) => callGames.has(g))
          ? "medium"
          : "low",
      rule: "S-6 news or status",
    };
  return { severity: "low", rule: "S-7 spread, depth or volume" };
}

/**
 * @param e the event
 * @param series each game's home-win mids
 * @param atMs now
 */
export function reactionOf(
  e: Draft,
  series: ReadonlyMap<string, PricePoint[]>,
  atMs: number,
): Reaction {
  const game = e.entities.gameIds.at(0);
  const p = priced(e.publishedMs, game ? (series.get(game) ?? []) : [], null, atMs);
  return { movePoints: p.movePoints, judgement: p.judgement };
}

/** @returns the event with its severity, reaction and a one-line summary */
export function classify(
  e: Draft,
  positionGames: ReadonlySet<string>,
  series: ReadonlyMap<string, PricePoint[]>,
  s: MonitorSettings,
  atMs: number,
  callGames: ReadonlySet<string> = new Set(),
): MonitoredEvent & { key: string; version: number } {
  const sev = severityOf(e, positionGames, s, callGames);
  const first = e.signals.at(0);
  const sources = new Set(e.signals.map((x) => x.source.kind)).size;
  return {
    ...e,
    severity: sev.severity,
    severityRule: sev.rule,
    reaction: reactionOf(e, series, atMs),
    summary: `${first?.detail ?? e.type}${sources > 1 ? ` (${String(sources)} sources)` : ""}`,
  };
}
