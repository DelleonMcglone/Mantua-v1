/**
 * Task 030 — how a finding may affect decisions: three documented rules,
 * versioned. A finding never changes a model input or a probability; it
 * can only raise an alert, send a Task 020 call to Investigate, or ask
 * for a Wait to be re-evaluated now.
 *
 * Importance (stored with each finding version):
 *  - high: a quarterback, or an official report of out, injured reserve
 *    or suspended;
 *  - medium: any other injury, lineup or suspension finding;
 *  - low: coaching, travel and other.
 *
 *  R-1 alert: high importance, not yet in Mantua, before kickoff and
 *      within ALERT_WINDOW_MS of it.
 *  R-2 investigate: high importance and not yet in Mantua, on a game with
 *      an open Actionable or Wait call. Task 020 reads such findings into
 *      its facts and lists them under "what to check", which makes the
 *      call Investigate ("important news not yet in Mantua's inputs").
 *  R-3 re-evaluate a wait: medium or high importance, from an official
 *      source or not yet in Mantua, on a game with an open Wait. The wait
 *      is re-assessed now instead of at its trigger time.
 */

import type { Finding } from "./types.ts";

export const RULES_VERSION = 1;
export const ALERT_WINDOW_MS = 7 * 86_400_000;

export type Importance = "high" | "medium" | "low";
export interface OpenCall {
  contractId: string;
  side: "yes" | "no";
  gameId: string;
  call: "Actionable" | "Investigate" | "Wait" | "Pass";
}
export type Action =
  | {
      rule: "R-1";
      kind: "alert";
      findingKey: string;
      gameId: string;
      title: string;
      detail: string;
    }
  | {
      rule: "R-2";
      kind: "investigate";
      findingKey: string;
      gameId: string;
      contractId: string;
      side: "yes" | "no";
    }
  | {
      rule: "R-3";
      kind: "reassess_wait";
      findingKey: string;
      gameId: string;
      contractId: string;
      side: "yes" | "no";
    };

type F = Pick<
  Finding,
  | "key"
  | "type"
  | "status"
  | "statusClass"
  | "claim"
  | "entities"
  | "sources"
  | "inMantua"
  | "publishedMs"
>;

/**
 * @param f a finding
 * @param positions the linked players' positions
 */
export function importanceOf(
  f: Pick<F, "type" | "statusClass" | "sources">,
  positions: readonly string[],
): Importance {
  if (f.type === "coaching" || f.type === "travel" || f.type === "other") return "low";
  const official = f.sources.some((s) => s.tier === "official");
  if (positions.includes("QB")) return "high";
  if (official && ["out", "injured_reserve", "suspended"].includes(f.statusClass ?? ""))
    return "high";
  return "medium";
}

/**
 * @param f the latest version of a finding
 * @param importance its importance
 * @param kickoffs kickoff time of each linked game
 * @param calls the open Task 020 calls on its games
 */
export function actionsFor(
  f: F,
  importance: Importance,
  kickoffs: ReadonlyMap<string, number>,
  calls: readonly OpenCall[],
): Action[] {
  if (f.status !== "active") return [];
  const out: Action[] = [];
  const notIn = f.inMantua.reflected === "no";
  const official = f.sources.some((s) => s.tier === "official");
  for (const gameId of f.entities.gameIds) {
    const k = kickoffs.get(gameId);
    if (k === undefined || f.publishedMs >= k) continue;
    if (importance === "high" && notIn && k - f.publishedMs <= ALERT_WINDOW_MS)
      out.push({
        rule: "R-1",
        kind: "alert",
        findingKey: f.key,
        gameId,
        title: "News not yet in Mantua's inputs",
        detail: `${f.claim} (finding ${f.key}; ${f.inMantua.detail})`,
      });
    for (const c of calls.filter((x) => x.gameId === gameId)) {
      if (importance === "high" && notIn && (c.call === "Actionable" || c.call === "Wait"))
        out.push({
          rule: "R-2",
          kind: "investigate",
          findingKey: f.key,
          gameId,
          contractId: c.contractId,
          side: c.side,
        });
      if (importance !== "low" && (official || notIn) && c.call === "Wait")
        out.push({
          rule: "R-3",
          kind: "reassess_wait",
          findingKey: f.key,
          gameId,
          contractId: c.contractId,
          side: c.side,
        });
    }
  }
  return out;
}
