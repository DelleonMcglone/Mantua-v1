/**
 * Task 031 — scoring a replay:
 *
 *  - recall on known important events (a quarterback ruled out): the
 *    share detected as a high-severity event before kickoff;
 *  - the false alert rate: the share of alert-worthy events (medium or
 *    high, news or status) that match no known important event and see
 *    no market reaction of `priceJump` or more within two hours;
 *  - latency from publication to detection.
 * Pure.
 */

import { marketSignals, type ContractFeed } from "./detect-market.ts";
import type { KnownEvent } from "./replay.ts";
import type { MonitorSettings } from "./settings.ts";
import type { Logged } from "./store.ts";

/** @returns recall, false alert rate and latency of a replay */
export function scoreReplay(
  versions: readonly Logged[],
  known: readonly KnownEvent[],
  feeds: readonly ContractFeed[],
  s: MonitorSettings,
) {
  const first = new Map<string, Logged>();
  for (const v of versions) if (!first.has(v.id)) first.set(v.id, v);
  const hit = known.map((kn) => {
    const e = versions.find(
      (v) =>
        v.severity === "high" &&
        v.entities.playerIds.includes(kn.playerId) &&
        v.entities.gameIds.includes(kn.gameId) &&
        v.detectedMs < kn.kickoffMs,
    );
    return { ...kn, detectedMs: e?.detectedMs ?? null };
  });
  const worthy = [...first.values()].filter((e) => e.severity !== "low");
  const reacted = (e: Logged) => {
    const g = e.entities.gameIds.at(0);
    const window = feeds.filter((f) => f.gameId === g);
    return marketSignals(window, [], e.eventMs, e.eventMs + 2 * 3_600_000, {
      ...s,
      priceWindowMinutes: 120,
    }).some((m) => m.measure === "price");
  };
  const matches = (e: Logged) =>
    known.some(
      (kn) => e.entities.playerIds.includes(kn.playerId) && e.entities.gameIds.includes(kn.gameId),
    );
  const falseAlerts = worthy.filter(
    (e) => e.type !== "market_move" && e.type !== "unexplained_move" && !matches(e) && !reacted(e),
  );
  const lat = [...first.values()]
    .map((e) => (e.detectedMs - e.publishedMs) / 60_000)
    .sort((a, b) => a - b);
  const q = (p: number) =>
    lat.length ? (lat[Math.min(lat.length - 1, Math.ceil(p * lat.length) - 1)] ?? null) : null;
  return {
    known: known.length,
    detected: hit.filter((h) => h.detectedMs !== null).length,
    recall: known.length ? hit.filter((h) => h.detectedMs !== null).length / known.length : null,
    missed: hit.filter((h) => h.detectedMs === null).map((h) => h.label),
    alertWorthy: worthy.length,
    falseAlerts: falseAlerts.length,
    falseAlertRate: worthy.length ? falseAlerts.length / worthy.length : null,
    latencyMinutes: { p50: q(0.5), p95: q(0.95), max: lat.at(-1) ?? null },
    events: {
      total: first.size,
      byType: Object.fromEntries(
        [...new Set([...first.values()].map((e) => e.type))].map((t) => [
          t,
          [...first.values()].filter((e) => e.type === t).length,
        ]),
      ),
    },
  };
}
