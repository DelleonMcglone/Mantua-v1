/**
 * Plan B3 — the simulated routing of a preview on the operator's events page
 * (`ops-activity.ts`): that it ran and how it ended, or that it was refused.
 * A reason can quote an amount, so it is not stored: the page that asked
 * shows it. A call that has to ask again, or names no preview, leaves none.
 */

import type { DB } from "../../db/client.ts";
import { recordActivity, type Activity } from "../ops-activity.ts";
import type { RoutingAnswer } from "./routing.ts";
import type { RoutingStatus } from "./routing-view.ts";

/** How a run stands. `partly_filled` is measured against the preview's size, not the order's. */
const ENDED: Record<RoutingStatus, string> = {
  filled: "the preview's whole size was filled",
  partly_filled: "part of the preview's size was filled",
  not_filled: "nothing was filled",
  not_routed: "nothing was routed",
  unfinished: "the run was interrupted and can be asked for again",
};
const NOTHING = "nothing: no simulated fill, and no venue, ledger or paper order";
const ROOM =
  "it may count towards the limits for later simulated runs; no venue, ledger or paper order";
const AFFECTS: Record<RoutingStatus, string> = {
  filled: ROOM,
  partly_filled: ROOM,
  not_filled: NOTHING,
  not_routed: NOTHING,
  unfinished: ROOM,
};

/**
 * @param a the answer that was sent for this preview
 * @returns its line, or null when it leaves none. A refusal can also be of an
 *   earlier run that cannot be finished, so it does not say that none is stored.
 */
export function routingLine(previewId: string, a: RoutingAnswer): Activity | null {
  if (a.status === "busy" || a.status === "unknown") return null;
  const about = "simulated-routing";
  if (a.status === "refused")
    return {
      about,
      key: `${previewId} refused`,
      title: "Simulated routing refused",
      happened: [
        `Simulation, preview ${previewId}: the request was refused; the page said why at the time`,
      ],
      affects: ["nothing: the request started no new simulated run"],
      mantuaDid: ["showed the reason"],
    };
  const { status } = a.run;
  return {
    about,
    key: `${previewId} ${status}`,
    title: "Simulated routing of a preview",
    happened: [`Simulation, preview ${previewId}: ${ENDED[status]}`],
    affects: [AFFECTS[status]],
    mantuaDid: ["stored the simulated run and showed it"],
  };
}

/** Writes the line of an answer, when it has one. Never throws. */
export async function recordRouting(
  db: DB,
  previewId: string,
  a: RoutingAnswer,
  nowMs: number,
): Promise<void> {
  const line = routingLine(previewId, a);
  if (line) await recordActivity(db, line, nowMs);
}
