/**
 * Task 031 — carrying out the routed actions, each with a recorded
 * outcome in words ("what Mantua did"). Re-assessing a call or a wait
 * reads Task 020's assessment now and records it only when the owner's
 * TRADE_CALLS_RECORDING switch is on; a thesis is invalidated only when
 * THESIS_RECORDING is on. Previews are invalidated and timing flags set
 * in the event log. No order is placed, cancelled or prepared, and no
 * model input changes. One failed action never stops the others.
 */

import type { DB } from "../../db/client.ts";
import { latestThesis, moveTo } from "../thesis/record.ts";
import { assessDetailed } from "../trade-quality/assess-read.ts";
import { recordIfChanged } from "../trade-quality/record.ts";
import { flagTiming, invalidatePreview, type Logged } from "./store.ts";
import { checkThesis } from "./thesis-check.ts";
import type { RouteAction } from "./types.ts";

export interface ApplyFlags {
  recordCalls: boolean;
  recordTheses: boolean;
}
export interface Done {
  action: RouteAction;
  version: number;
  outcome: Record<string, unknown>;
  said: string;
}

async function one(
  db: DB,
  a: RouteAction,
  e: Logged,
  exposure: ReadonlyMap<string, string>,
  f: ApplyFlags,
  now: number,
): Promise<Omit<Done, "action" | "version">> {
  const side = a.side ?? "yes";
  if (a.kind === "invalidate_preview") {
    await invalidatePreview(db, a.target, e, now);
    return { outcome: { previewId: a.target }, said: `invalidated trade preview ${a.target}` };
  }
  if (a.kind === "timing_flag") {
    await flagTiming(db, a.gameId, e, now);
    return {
      outcome: { gameId: a.gameId },
      said: `updated the information-timing flag for ${a.gameId}`,
    };
  }
  if (a.kind === "position_alert") {
    const text = exposure.get(a.gameId) ?? `open position on ${a.gameId}`;
    return { outcome: { exposure: text }, said: `flagged the ${text}` };
  }
  const d = await assessDetailed(db, a.target, side, now);
  if (!d)
    return {
      outcome: { error: "unknown contract or game" },
      said: `could not re-assess ${a.target}`,
    };
  if (a.kind === "reassess_call" || a.kind === "fire_wait") {
    const recorded = f.recordCalls ? await recordIfChanged(db, d.assessment, d.facts) : null;
    const note = f.recordCalls
      ? recorded === null
        ? " (unchanged)"
        : " (recorded)"
      : " (not recorded: TRADE_CALLS_RECORDING is off)";
    const what = a.kind === "fire_wait" ? "re-evaluated the wait on" : "re-assessed";
    return {
      outcome: { call: d.assessment.call, recorded },
      said: `${what} ${a.target}: ${a.detail.replace(/^was /, "")} → ${d.assessment.call}${note}`,
    };
  }
  const t = await latestThesis(db, a.target, side);
  if (!t) return { outcome: { error: "no thesis" }, said: `no thesis on ${a.target}` };
  const c = checkThesis(t.thesis.monitoring, d.assessment, d.facts, now);
  const met = c.items.filter((i) => i.state === "met" || i.state === "arrived").map((i) => i.watch);
  let moved = false;
  if (c.invalidated && f.recordTheses) {
    await moveTo(db, a.target, side, "invalidated", now, { eventId: e.id, why: c.why });
    moved = true;
  }
  const inv = c.invalidated
    ? moved
      ? "; invalidated it"
      : "; its invalidation condition is met (not recorded: THESIS_RECORDING is off)"
    : "";
  return {
    outcome: { check: c, moved },
    said: `checked the thesis on ${a.target}: ${met.length ? met.join("; ") : "no checklist item met"}${inv}`,
  };
}

/**
 * @param db the Drizzle client
 * @param actions the routed actions
 * @param events the events they came from, by id
 * @param exposure each position game's exposure in words
 * @param f the owner's recording switches
 * @param now unix ms
 */
export async function applyActions(
  db: DB,
  actions: readonly RouteAction[],
  events: ReadonlyMap<string, Logged>,
  exposure: ReadonlyMap<string, string>,
  f: ApplyFlags,
  now: number,
): Promise<Done[]> {
  const out: Done[] = [];
  for (const a of actions) {
    const e = events.get(a.eventId);
    if (!e) continue;
    try {
      out.push({ action: a, version: e.version, ...(await one(db, a, e, exposure, f, now)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      out.push({
        action: a,
        version: e.version,
        outcome: { error: msg },
        said: `could not ${a.kind.replace("_", " ")} ${a.target}: ${msg}`,
      });
    }
  }
  return out;
}
