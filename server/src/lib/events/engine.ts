/**
 * Task 031 — one monitor tick over a window, pure: detect signals in the
 * three streams, flag unexplained moves (against this tick's news and
 * status and those already logged), merge them into events and new
 * versions of logged ones, and classify each. The same function runs live
 * and in the replay evaluation.
 */

import type { InjuryRow } from "../adjust/injuries.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import type { PricePoint } from "../research/checks.ts";
import type { Crosswalk } from "../research/linking.ts";
import type { Stored } from "../research/store-read.ts";
import { marketSignals, type ContractFeed, type Incident } from "./detect-market.ts";
import { newsSignals } from "./detect-news.ts";
import { statusSignals, type StatusObservation } from "./detect-status.ts";
import { unexplainedSignals } from "./detect-unexplained.ts";
import { lastStatus } from "./log-read.ts";
import { mergeSignals } from "./merge.ts";
import { officialObservations } from "./status-read.ts";
import { classify } from "./severity.ts";
import type { MonitorSettings } from "./settings.ts";
import type { Logged } from "./store.ts";

export interface TickInput {
  sinceMs: number;
  untilMs: number;
  findings: readonly Stored[];
  status: readonly StatusObservation[];
  feeds: readonly ContractFeed[];
  incidents: readonly Incident[];
  /** The latest version of events logged recently. */
  logged: readonly Logged[];
  positionGames: ReadonlySet<string>;
  /** Games with an open Task 020 call (severity rule S-6). */
  callGames?: ReadonlySet<string>;
  series: ReadonlyMap<string, PricePoint[]>;
  positions: ReadonlyMap<string, string>;
}

/** @returns new events and new versions of logged ones, classified */
export function tick(i: TickInput, s: MonitorSettings): Logged[] {
  const news = newsSignals(i.findings, s, i.positions, i.untilMs);
  const status = statusSignals(i.status, lastStatus(i.logged), i.untilMs, s);
  const market = marketSignals(i.feeds, i.incidents, i.sinceMs, i.untilMs, s);
  const known = [...news, ...status, ...i.logged.flatMap((e) => e.signals)];
  const unexplained = unexplainedSignals(market, known, s);
  return mergeSignals([...news, ...status, ...market, ...unexplained], i.logged, s).map((d) =>
    classify(d, i.positionGames, i.series, s, i.untilMs, i.callGames),
  );
}

/**
 * The official report's observations for a tick (Task 004 rows).
 * @param rows the season's injury report rows
 * @param games the canonical schedule
 * @param cw the roster crosswalk
 */
export const reportFor = (
  rows: readonly InjuryRow[],
  games: readonly CanonicalGame[],
  cw: Crosswalk,
  sinceMs: number,
  untilMs: number,
) => officialObservations(rows, games, cw, sinceMs, untilMs);
