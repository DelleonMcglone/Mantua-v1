/**
 * Task 031 — routing: what each event triggers, by documented rules
 * (version 1). Only these action kinds exist, and none places, cancels or
 * prepares an order or changes a model input:
 *
 *  R-1 invalidate_preview: every open (unconfirmed, unexpired) Task 028
 *      preview on an affected game, whatever the event.
 *  R-2 reassess_call: every open Task 020 call on an affected game, for
 *      events of medium or high severity.
 *  R-3 fire_wait: every open Wait among them; the wait is re-assessed now
 *      instead of at its trigger time.
 *  R-4 check_thesis: every draft or active Task 021 thesis on an affected
 *      game, for medium or high severity: its monitoring checklist is
 *      checked and, if the call became Pass, the thesis is invalidated.
 *  R-5 position_alert: one per affected game with an open position (Task
 *      022), with its exposure (Task 024), for medium or high severity.
 *  R-6 timing_flag: price and unexplained moves update the game's Task 009
 *      information-timing flag (moved, and whether news explains it).
 * Pure.
 */

import type { OpenCall } from "../research/rules.ts";
import type { MonitoredEvent, RouteAction } from "./types.ts";

export const ROUTING_RULES_VERSION = 1;

export interface RouteContext {
  calls: readonly OpenCall[];
  previews: readonly { id: string; gameId: string; contractId: string }[];
  theses: readonly { contractId: string; side: "yes" | "no"; gameId: string; state: string }[];
  positionGames: ReadonlySet<string>;
}

/**
 * @param e a classified event (new, or a new version)
 * @param c the open calls, previews, theses and positions
 * @returns every action, in rule order
 */
export function route(e: MonitoredEvent, c: RouteContext): RouteAction[] {
  const games = new Set(e.entities.gameIds);
  const on = <T extends { gameId: string }>(xs: readonly T[]) =>
    xs.filter((x) => games.has(x.gameId));
  const act = (
    kind: RouteAction["kind"],
    gameId: string,
    target: string,
    side: RouteAction["side"],
    detail: string,
  ): RouteAction => ({
    kind,
    eventId: e.id,
    gameId,
    target,
    side,
    detail,
  });
  const out: RouteAction[] = on(c.previews).map((p) =>
    act("invalidate_preview", p.gameId, p.id, null, `an event on this game: ${e.summary}`),
  );
  const material = e.severity !== "low";
  if (material) {
    for (const k of on(c.calls))
      out.push(act("reassess_call", k.gameId, k.contractId, k.side, `was ${k.call}`));
    for (const k of on(c.calls).filter((x) => x.call === "Wait"))
      out.push(
        act(
          "fire_wait",
          k.gameId,
          k.contractId,
          k.side,
          "re-evaluated now instead of at its trigger",
        ),
      );
    for (const t of on(c.theses).filter((x) => x.state === "draft" || x.state === "active"))
      out.push(act("check_thesis", t.gameId, t.contractId, t.side, `thesis ${t.state}`));
    for (const g of [...games].filter((x) => c.positionGames.has(x)))
      out.push(act("position_alert", g, g, null, "open position on this game"));
  }
  const price =
    e.type === "unexplained_move" ||
    (e.type === "market_move" && e.signals.some((x) => x.measure === "price"));
  if (price)
    for (const g of games)
      out.push(
        act(
          "timing_flag",
          g,
          g,
          null,
          e.type === "unexplained_move" ? "moved with no matching news or status" : "moved",
        ),
      );
  return out;
}
