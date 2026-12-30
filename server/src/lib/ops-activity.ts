/**
 * One line on the operator's events page (`/ops/events`) for something an
 * operator capability did (plan section 8, Phase B acceptance), through the
 * writer the model usage alerts use: insert-only, low priority, shown in the
 * app and never sent to a phone. A key gives at most one line. The caller
 * uses fixed words and ids of Mantua's own: the lines cannot be removed, so
 * no figure, price or outside text belongs in one.
 *
 * It never throws: nothing is lost because its line could not be written.
 * That is logged.
 */

import type { DB } from "../db/client.ts";
import { errorText } from "./error-text.ts";
import { raiseOnce, type OperatorAlert } from "./events/raise-once.ts";
import { logger } from "./logger.ts";

export type Activity = Omit<OperatorAlert, "priority"> & {
  key: string;
  /** Never the bare page: the monitor reads that link as its own "detection is behind" alert. */
  about:
    | "portfolio-change"
    | "simulated-routing"
    | "venue-comparison"
    | "assistant-turn"
    | "chat-withholding";
};

/**
 * @param db the Drizzle client
 * @param a what to say, once for its key
 * @param nowMs unix ms
 */
export async function recordActivity(db: DB, a: Activity, nowMs: number): Promise<void> {
  const { key, about, ...said } = a;
  try {
    const r = await raiseOnce(
      db,
      `${about} ${key}`,
      { ...said, priority: "low" },
      `/ops/events?about=${about}`,
      nowMs,
    );
    // "busy": the same line is being written by another request
    if (r === "busy") logger.info({ about, key }, "operator activity: its line is being written");
  } catch (e) {
    logger.error({ about, key, why: errorText(e) }, "operator activity: its line was not written");
  }
}
