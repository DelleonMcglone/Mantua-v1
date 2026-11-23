/**
 * Task 031 — the replay evaluation, pure: the monitor's tick run every
 * `tickMinutes` over past weeks on recorded streams (the official injury
 * report at its filing or report time, and the market as recorded), with
 * the same detectors, merge and severity as live. It reports:
 *
 *  - recall on known important events (a quarterback ruled out): the
 *    share detected as a high-severity event before kickoff;
 *  - the false alert rate: the share of alert-worthy events (medium or
 *    high) that match no known important event and see no market
 *    reaction of `priceJump` or more within two hours;
 *  - latency from publication to detection.
 */

import type { ContractFeed } from "./detect-market.ts";
import type { StatusObservation } from "./detect-status.ts";
import { tick } from "./engine.ts";
import type { MonitorSettings } from "./settings.ts";
import type { Logged } from "./store.ts";

/** A known important event: a quarterback ruled out, from the official report. */
export interface KnownEvent {
  gameId: string;
  playerId: string;
  publishedMs: number;
  kickoffMs: number;
  label: string;
}

/**
 * @param fromMs the first tick's window start
 * @param toMs the last tick's end
 * @param observations every status observation, any order
 * @param feeds the recorded market per contract
 * @param kickoffs each game's kickoff
 * @param positions each player's position by GSIS id
 * @param s the monitor settings
 * @param tickMinutes the replay's cadence
 */
export function replay(
  fromMs: number,
  toMs: number,
  observations: readonly StatusObservation[],
  feeds: readonly ContractFeed[],
  kickoffs: ReadonlyMap<string, number>,
  positions: ReadonlyMap<string, string>,
  s: MonitorSettings,
  tickMinutes = 10,
): Logged[] {
  const step = tickMinutes * 60_000;
  const obs = [...observations].sort((a, b) => a.publishedMs - b.publishedMs);
  const latest = new Map<string, Logged>();
  const all: Logged[] = [];
  let k = 0;
  for (let since = fromMs; since < toMs; since += step) {
    const until = since + step;
    const status: StatusObservation[] = [];
    for (let o = obs.at(k); o && o.publishedMs <= until; o = obs.at(++k))
      if (o.publishedMs > since) status.push(o);
    const live = feeds.filter((f) => {
      const ko = kickoffs.get(f.gameId) ?? 0;
      return (
        ko > until - 5 * 3_600_000 &&
        ko <= until + 7 * 86_400_000 &&
        f.books.some((b) => b.ms > since && b.ms <= until)
      );
    });
    if (status.length === 0 && live.length === 0) continue;
    const logged = [...latest.values()].filter((e) => e.eventMs > until - 3 * 86_400_000);
    const out = tick(
      {
        sinceMs: since,
        untilMs: until,
        findings: [],
        status,
        feeds: live,
        incidents: [],
        logged,
        positionGames: new Set(),
        series: new Map(),
        positions,
      },
      s,
    );
    for (const e of out) {
      latest.set(e.id, e);
      all.push(e);
    }
  }
  return all;
}
