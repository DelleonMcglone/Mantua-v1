/**
 * Task 030 — conflicting findings: two active findings on the same player
 * and game whose statuses cannot both hold (expected to play against
 * ruled out). Both are always shown with their sources and times. The
 * rules prefer an official source and newer information:
 *
 *  - official and newer than the other: resolved for the official one;
 *  - same tier, published at least an hour apart: resolved for the newer;
 *  - otherwise (newer but lower tier, or the same tier within the hour):
 *    unresolved, and labelled so. A conflict is never settled quietly.
 */

import { contradicts, type StatusClass } from "./status.ts";
import type { Finding, Tier } from "./types.ts";

export const SAME_TIME_MS = 3_600_000;

export interface Conflict {
  /** Keys of the two findings, ordered so the pair has one id. */
  keys: [string, string];
  versions: [number, number];
  playerId: string;
  gameId: string;
  status: "resolved" | "unresolved";
  /** The key of the finding the rules prefer, when resolved. */
  preferred: string | null;
  why: string;
}

type Side = Pick<
  Finding,
  "key" | "version" | "statusClass" | "publishedMs" | "status" | "entities" | "sources"
>;

const tierOf = (f: Side): Tier =>
  f.sources.some((s) => s.tier === "official")
    ? "official"
    : f.sources.some((s) => s.tier === "established")
      ? "established"
      : "other";

/** Which of two contradicting findings the rules prefer, and why. */
export function judge(a: Side, b: Side): Pick<Conflict, "status" | "preferred" | "why"> {
  const [older, newer] = a.publishedMs <= b.publishedMs ? [a, b] : [b, a];
  const to = tierOf(older);
  const tn = tierOf(newer);
  const gap = newer.publishedMs - older.publishedMs;
  if (tn === "official" && to !== "official")
    return {
      status: "resolved",
      preferred: newer.key,
      why: "the official source is also the newer one",
    };
  if (tn === to && gap >= SAME_TIME_MS)
    return {
      status: "resolved",
      preferred: newer.key,
      why: `same reliability tier (${tn}); the newer report is preferred`,
    };
  if (tn === to)
    return {
      status: "unresolved",
      preferred: null,
      why: `same tier (${tn}), published within an hour of each other`,
    };
  return {
    status: "unresolved",
    preferred: null,
    why: `the official report is older and the newer report is from a ${tn} source; the rules prefer both`,
  };
}

/**
 * @param findings the latest version of every finding in scope
 * @returns every contradicting pair, with the rules' judgement
 */
export function detectConflicts(findings: readonly Side[]): Conflict[] {
  const active = findings.filter((f) => f.status === "active" && f.statusClass !== null);
  const out: Conflict[] = [];
  for (const [i, a] of active.entries())
    for (const b of active.slice(i + 1)) {
      if (!contradicts(a.statusClass as StatusClass, b.statusClass as StatusClass)) continue;
      const player = a.entities.playerIds.find((p) => b.entities.playerIds.includes(p));
      const game = a.entities.gameIds.find((g) => b.entities.gameIds.includes(g));
      if (!player || !game) continue;
      const [x, y] = a.key < b.key ? [a, b] : [b, a];
      out.push({
        keys: [x.key, y.key],
        versions: [x.version, y.version],
        playerId: player,
        gameId: game,
        ...judge(a, b),
      });
    }
  return out;
}
