/**
 * Task 028 — the rest of the source snapshot: Task 020's call and its
 * reasons, Tasks 015 and 019's risks as plain statements, and Task 027's
 * pre-trade checks for the order the preview would place (without the
 * preview requirement itself, which the preview is there to satisfy).
 * Fields are picked and worded; nothing is calculated.
 */

import type { DB } from "../../db/client.ts";
import { preTradeChecks } from "../paper-trading/checks.ts";
import { preTradeContext } from "../paper-trading/context-read.ts";
import { micro } from "../pnl/dec.ts";
import type { riskStatusAt } from "../risk/status-read.ts";
import type { Assessment, Facts } from "../trade-quality/types.ts";
import type { SourceSnapshot } from "./sources.ts";
import type { PreviewInput } from "./types.ts";

/** @param a Task 020's assessment */
export const callPart = (a: Assessment): SourceSnapshot["call"] => ({
  call: a.call,
  reasons: a.reasons,
  toCheck: a.toCheck,
  invalidatedIf: a.actionable?.invalidatedIf ?? [],
  wait: a.wait ? `${a.wait.trigger} (${new Date(a.wait.at).toISOString()})` : null,
  summary: a.summary,
});

/** @param f the facts Task 020 assessed */
export const risksPart = (f: Facts): SourceSnapshot["risks"] => ({
  robustness: f.robustness.label,
  why: f.robustness.why,
  flips: f.robustness.flips.map((x) => `${x.scenario} (${x.kind})`),
  pending: f.pending.map(
    (p) =>
      `${p.what} at ${new Date(p.at).toISOString()}${p.wouldFlip ? ", would flip the decision" : ""}`,
  ),
  waitNote: f.robustness.waitNote,
});

/**
 * Task 027's checks for the paper order the preview would place.
 * @param db the Drizzle client
 * @param i the proposed trade
 * @param size the chosen size
 * @param limitPrice the limit price (null for a market order)
 * @param venue the contract's venue
 * @param now unix ms
 * @param risk Task 026's risk status at that moment, which the preview has read; null when that read failed
 */
export async function preTradeFor(
  db: DB,
  i: PreviewInput,
  size: number,
  limitPrice: number | null,
  venue: string,
  now: number,
  risk: Pick<Awaited<ReturnType<typeof riskStatusAt>>, "responses"> | null,
): Promise<SourceSnapshot["preTrade"]> {
  const order = {
    accountId: i.accountId,
    contractId: i.contractId,
    side: "buy" as const,
    kind: i.kind,
    quantity: micro(size),
    limitPrice: limitPrice === null ? null : micro(limitPrice),
    tif: i.kind === "market" ? ("IOC" as const) : ("GTC" as const),
    expiresAt: null,
    links: null,
    previewId: null,
  };
  const ctx = await preTradeContext(db, venue, order, now, "live_paper", now, risk);
  const r = preTradeChecks(order, { ...ctx, preview: { required: false, reasons: [] } });
  return { reasons: r.reasons, warnings: r.warnings };
}
