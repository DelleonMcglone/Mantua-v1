/**
 * Plan B2 — one line on the operator's events page (`/ops/events`) for each
 * portfolio change that was asked for: that it was shown, or why it was not
 * (plan section 8, Phase B acceptance). The change itself reads only and
 * leaves no trace.
 *
 * It uses the event monitor's own store of operator alerts, through the
 * writer the model usage alerts use: insert-only, shown in the app and
 * never sent to a phone. Low priority. A preview has at most one line for
 * each of the two answers, however often it is opened. No figure is stored.
 *
 * It never throws: an answer is not lost because its line could not be
 * written. That is logged.
 */

import type { DB } from "../../db/client.ts";
import { alertOnce } from "../agent-infra/usage-store.ts";
import { errorText } from "../error-text.ts";
import { logger } from "../logger.ts";
import type { PortfolioChange } from "./portfolio-change.ts";

/** Not the bare page: the monitor reads that link as its own "detection is behind" alert. */
export const CHANGE_LINK = "/ops/events?about=portfolio-change";

/**
 * @param db the Drizzle client
 * @param previewId the recorded preview the change was asked for
 * @param change the answer that was sent
 * @param nowMs unix ms
 */
export async function recordChange(
  db: DB,
  previewId: string,
  change: Pick<PortfolioChange, "status"> & { reason?: string },
  nowMs: number,
): Promise<void> {
  const shown = change.status === "available";
  try {
    const r = await alertOnce(
      db,
      `portfolio-change ${previewId} ${change.status}`,
      {
        priority: "low",
        title: shown
          ? "Portfolio change shown for a trade preview"
          : "Portfolio change not available for a trade preview",
        happened: [
          shown
            ? `preview ${previewId}: the portfolio change was worked out`
            : `preview ${previewId}: ${change.reason ?? "no reason was given"}`,
        ],
        affects: ["nothing: it reads the paper portfolio and changes no preview, order or limit"],
        mantuaDid: [shown ? "showed it beside the preview" : "showed the reason instead"],
      },
      nowMs,
      undefined,
      CHANGE_LINK,
    );
    // "busy": the same line is being written by another request
    if (r === "busy") logger.info({ previewId }, "portfolio change: its line is being written");
  } catch (e) {
    logger.error({ previewId, why: errorText(e) }, "portfolio change: its line was not written");
  }
}
