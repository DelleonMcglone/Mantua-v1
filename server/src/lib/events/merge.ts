/**
 * Task 031 — one event per underlying thing. News and status signals
 * about the same player (or team), games and status within
 * `mergeWindowHours` are one event, whichever stream they came from:
 * ESPN's "out" and the official report's "Out" link to one event with
 * both sources. Market signals on the same contract and kind within
 * `marketMergeMinutes` are one event; an unexplained move replaces the
 * plain move it came from. A signal matching an event already logged
 * joins it as that event's next version. Pure.
 */

import { createHash } from "node:crypto";
import type { MonitorSettings } from "./settings.ts";
import type { MonitoredEvent, Signal } from "./types.ts";

export type Draft = Omit<MonitoredEvent, "severity" | "severityRule" | "reaction" | "summary"> & {
  key: string;
  version: number;
};

/** The merge key of a signal: what it is about, not where it came from. */
export function keyOf(sig: Signal): string {
  const games = [...sig.entities.gameIds].sort().join(",");
  if (sig.stream === "market") {
    const kind =
      sig.type === "venue_issue" ? "venue" : sig.measure === "price" ? "price" : sig.measure;
    return `market|${sig.entities.contractIds.join(",")}|${String(kind)}`;
  }
  const who = sig.entities.playerIds.length
    ? sig.entities.playerIds.join(",")
    : sig.entities.teamKeys.join(",");
  return `info|${who}|${games}|${sig.statusClass ?? sig.type}`;
}

const idOf = (key: string, firstMs: number): string =>
  `E-${createHash("sha256")
    .update(`${key}|${String(firstMs)}`)
    .digest("hex")
    .slice(0, 16)}`;
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])].sort();

/**
 * @param signals this run's signals
 * @param logged the latest version of recent logged events
 * @param s the monitor settings
 * @returns new events and new versions of logged ones
 */
export function mergeSignals(
  signals: readonly Signal[],
  logged: readonly Draft[],
  s: MonitorSettings,
): Draft[] {
  const unexplained = signals.filter((x) => x.type === "unexplained_move");
  const kept = signals.filter(
    (x) =>
      !(
        x.type === "market_move" &&
        x.measure === "price" &&
        unexplained.some((u) => u.source.id === x.source.id && u.eventMs === x.eventMs)
      ),
  );
  const open = new Map<string, Draft>();
  const out = new Map<string, Draft>();
  for (const sig of [...kept].sort((a, b) => a.eventMs - b.eventMs)) {
    const key = keyOf(sig);
    const window =
      sig.stream === "market" ? s.marketMergeMinutes * 60_000 : s.mergeWindowHours * 3_600_000;
    const prior =
      open.get(key) ??
      [...logged]
        .reverse()
        .find(
          (e) =>
            e.key === key && sig.eventMs - e.eventMs <= window && sig.eventMs >= e.eventMs - window,
        );
    if (prior && Math.abs(sig.eventMs - prior.eventMs) <= window) {
      if (prior.signals.some((x) => x.source.id === sig.source.id && x.eventMs === sig.eventMs))
        continue;
      const next: Draft = {
        ...prior,
        version: out.has(prior.id) ? prior.version : prior.version + 1,
        type: sig.type === "unexplained_move" ? sig.type : prior.type,
        entities: {
          gameIds: union(prior.entities.gameIds, sig.entities.gameIds),
          teamKeys: union(prior.entities.teamKeys, sig.entities.teamKeys),
          playerIds: union(prior.entities.playerIds, sig.entities.playerIds),
          contractIds: union(prior.entities.contractIds, sig.entities.contractIds),
        },
        publishedMs: Math.min(prior.publishedMs, sig.publishedMs),
        detectedMs: prior.detectedMs,
        signals: [...prior.signals, sig],
      };
      open.set(key, next);
      out.set(next.id, next);
      continue;
    }
    const d: Draft = {
      id: idOf(key, sig.eventMs),
      key,
      version: 1,
      type: sig.type,
      entities: { ...sig.entities },
      eventMs: sig.eventMs,
      publishedMs: sig.publishedMs,
      detectedMs: sig.detectedMs,
      signals: [sig],
    };
    open.set(key, d);
    out.set(d.id, d);
  }
  return [...out.values()];
}
