/**
 * Task 033 — where decisions start: this week's slate with each contract's
 * call (Task 020's slate assessment, unchanged), so any opportunity opens
 * its decision in one action; and the watchlist with each entry's current
 * call (020) and events on its game (031). Values are the modules' own.
 */

import type { DB } from "../../db/client.ts";
import { recentEvents } from "../events/log-read.ts";
import { assessSlate } from "../trade-quality/assess-read.ts";
import { latestCall } from "../trade-quality/record.ts";
import { windowStart } from "./timing.ts";
import { watchlistNow } from "./watchlist.ts";

/** How far back events on a watched game are counted, hours. */
const EVENT_HOURS = 168;

/**
 * @param db the Drizzle client
 * @param now unix ms
 * @returns every contract on the slate: game, contract, side and call, Actionable first
 */
export async function slateRows(db: DB, now: number) {
  const s = await assessSlate(db, now);
  return {
    note: s.note,
    rows: [...s.actionable, ...s.investigate, ...s.wait, ...s.pass].map((a) => ({
      gameId: a.gameId,
      contractId: a.contractId,
      side: a.side,
      call: a.call,
      summary: a.summary,
    })),
  };
}

/**
 * @param db the Drizzle client
 * @param now unix ms
 * @returns the watchlist, each entry with its latest recorded call on the yes side and the events on its game
 */
export async function watchlistView(db: DB, now: number) {
  const events = await recentEvents(db, windowStart(now, EVENT_HOURS));
  const out = [];
  for (const w of await watchlistNow(db)) {
    const call = w.contractId ? await latestCall(db, w.contractId, "yes") : null;
    out.push({
      ...w,
      call: call ? call.assessment.call : null,
      callSide: "yes" as const,
      events: events
        .filter((e) => e.entities.gameIds.includes(w.gameId))
        .map((e) => ({ id: e.id, type: e.type, severity: e.severity, summary: e.summary })),
    });
  }
  return out;
}
