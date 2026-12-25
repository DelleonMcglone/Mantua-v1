/**
 * Plan B2 — one line on the operator's events page (`/ops/events`) for each
 * portfolio change that was asked for: that it was shown, or why it was not
 * (plan section 8, Phase B acceptance). The change itself reads only and
 * leaves no trace.
 *
 * It uses the event monitor's own store of operator alerts, through the
 * writer the model usage alerts use: insert-only, shown in the app and
 * never sent to a phone. Low priority. A preview has at most one line for
 * each of the two answers, however often it is opened. No figure is stored: a
 * reason can quote an amount, so the line names its kind in fixed words. The
 * section gives the reason itself until the preview expires or is decided.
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

/** Kinds of reason, in fixed words. The reason's own text is never stored. */
const KINDS: readonly (readonly [RegExp, string])[] = [
  [/^this preview was already decided/, "it was already decided"],
  [/^this preview has expired/, "it had expired"],
  [/^the analysis took too long/, "the analysis took too long"],
  [/could not be read/, "stored data could not be read"],
  [/is not a paper account/, "it is not for a paper account"],
  [/not a whole number/, "its size is not a whole number of contracts"],
  [/cannot fill that size/, "the stored order book cannot fill its size"],
  [/is unavailable:/, "its contract could not be used"],
  [/risk state is unknown/, "the paper account's risk state is not known"],
  [/does not reconcile/, "the paper ledger does not reconcile"],
  [
    /have not been paid into the paper ledger/,
    "a position has closed or settled and is not paid yet",
  ],
  [/have no current price/, "a position has no current price"],
];

/** @returns why there was no change, in words that hold no figure, id or outside text */
export const kindOf = (reason: string): string =>
  KINDS.find(([p]) => p.test(reason))?.[1] ??
  "the portfolio could not be analysed; the section said why at the time";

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
            : `preview ${previewId}: ${kindOf(change.reason ?? "")}`,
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
