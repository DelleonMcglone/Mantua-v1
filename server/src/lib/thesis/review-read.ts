/**
 * Task 021 — settling and reviewing theses from stored data. When a
 * thesis's contract has settled (Task 013), the thesis moves to `settled`
 * and its review is written and stored as the `reviewed` event.
 *
 *  - The entry price is the fill price of the last version; the closing
 *    price is the venue's mid one minute before kickoff, read by the same
 *    assessment path.
 *  - Factor checks: no post-game data on a factor's assumption is stored
 *    yet (whether a player played, for example), so each factor is
 *    recorded as unverifiable, with that reason.
 *
 * Reviews are data: nothing here changes a model or a rule.
 */

import { and, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { thesisEvents } from "../../db/schema/theses.ts";
import { assessDetailed, type AssessOpts } from "../trade-quality/assess-read.ts";
import { settlements } from "../trade-quality/track-read.ts";
import { aggregate } from "./aggregate.ts";
import { latestThesis, moveTo, stateOf } from "./record.ts";
import { reviewThesis, type Review } from "./review.ts";

const NO_FACTOR_DATA = "no post-game data on this factor is stored";
const value = (rows: { field: string; value: unknown }[], field: string): unknown =>
  rows.find((r) => r.field === field)?.value ?? null;

/**
 * @param db the Drizzle client
 * @param now unix ms
 * @returns the reviews written by this run
 */
export async function settleAndReview(
  db: DB,
  now: number,
  opts: AssessOpts = {},
): Promise<Review[]> {
  const out: Review[] = [];
  for (const s of await settlements(db)) {
    for (const side of ["yes", "no"] as const) {
      const state = await stateOf(db, s.contractId, side);
      const last = await latestThesis(db, s.contractId, side);
      if (!state || !last || state.state === "settled" || state.state === "reviewed") continue;
      const e = thesisEvents;
      const events = await db
        .select()
        .from(e)
        .where(and(eq(e.contractId, s.contractId), eq(e.side, side)));
      const paidYes = Number(s.payout);
      const paid = side === "yes" ? paidYes : Math.round((1 - paidYes) * 10_000) / 10_000;
      await moveTo(db, s.contractId, side, "settled", now, { paid });
      const close = await assessDetailed(db, s.contractId, side, s.kickoff.getTime() - 60_000, {
        ...opts,
        versionsAsOf: now,
      });
      const t = last.thesis;
      const entry = value(t.sections.headline, "facts.price.average");
      const type = value(t.sections.why_differs, "detail.explanation.category");
      const traded = events.find((x) => x.state === "active")?.detail as
        | { contracts?: number; price?: number }
        | undefined;
      const stopped = events.filter((x) => x.state === "invalidated").at(-1)?.detail as
        | { reasons?: string[] }
        | undefined;
      const review = reviewThesis({
        contractId: s.contractId,
        side,
        disagreement: typeof type === "string" ? type : null,
        paid,
        entryPrice: typeof entry === "number" ? entry : null,
        closingPrice: close?.facts.gap.marketMid ?? null,
        traded:
          traded?.contracts !== undefined && traded.price !== undefined
            ? { contracts: traded.contracts, price: traded.price }
            : null,
        factors: t.sections.why_differs
          .filter((r) => /\.factors\.\d+\.diff$/.test(r.field))
          .map((r) => ({
            factor: r.label.replace(/, model − market \(log-odds\)$/, ""),
            check: "unverifiable" as const,
            note: NO_FACTOR_DATA,
          })),
        invalidated: stopped ? (stopped.reasons ?? []) : null,
        risksOccurred: [],
      });
      await moveTo(db, s.contractId, side, "reviewed", now, review);
      out.push(review);
    }
  }
  return out;
}

/** Every stored review, and their aggregate. */
export async function storedReviews(db: DB) {
  const rows = await db.select().from(thesisEvents).where(eq(thesisEvents.state, "reviewed"));
  const reviews = rows.map((r) => r.detail as Review);
  return { reviews, aggregate: aggregate(reviews) };
}
