/**
 * Plan B3 — the simulated routing of a preview on the operator's events page
 * (`ops-activity.ts`): that it ran and how it ended, or that it was refused.
 * A reason can quote an amount, so it is not stored: the page that asked
 * shows it. A call that has to ask again, or names no preview, leaves none.
 */

import type { DB } from "../../db/client.ts";
import { recordActivity } from "../ops-activity.ts";
import type { RoutingAnswer } from "./routing.ts";
import type { RoutingStatus } from "./routing-view.ts";

const ENDED: Record<RoutingStatus, string> = {
  filled: "the simulated order was filled",
  partly_filled: "the simulated order was filled in part",
  not_filled: "the simulated order was not filled",
  not_routed: "nothing was routed",
  unfinished: "the run was interrupted and can be asked for again",
};

/** @param a the answer that was sent for this preview */
export async function recordRouting(
  db: DB,
  previewId: string,
  a: RoutingAnswer,
  nowMs: number,
): Promise<void> {
  if (a.status === "busy" || a.status === "unknown") return;
  const ran = a.status === "ran";
  await recordActivity(
    db,
    {
      about: "simulated-routing",
      key: `${previewId} ${ran ? a.run.status : "refused"}`,
      title: ran ? "Simulated routing of a preview" : "Simulated routing refused",
      happened: [
        ran
          ? `Simulation, preview ${previewId}: ${ENDED[a.run.status]}`
          : `Simulation, preview ${previewId}: the run was refused; the page said why at the time`,
      ],
      affects: [
        ran
          ? "room under the limits for later simulated runs; no venue, ledger or paper order"
          : "nothing: no order was simulated",
      ],
      mantuaDid: [
        ran ? "stored the simulated run and showed it" : "showed the reason and stored no run",
      ],
    },
    nowMs,
  );
}
