/**
 * Task 015 — how labels change with every source on. Each contract in the
 * week's slate is evaluated twice from the same inputs at as_of: with the
 * estimation source only (the reruns' baseline) and with all five
 * sources. Reported per contract: both labels, both interval verdicts
 * (what the EV interval alone says — what the label would be for an
 * approved signal with evidence), both 95% widths, and the driver. The
 * consensus label stays "no approved signal" whatever the interval says.
 * The report also says how many games and contracts the slate covers and
 * why each contract that could not be evaluated was not, so an empty
 * report explains itself.
 * Read-only.
 */

import type { DB } from "../../db/client.ts";
import { evaluate } from "../ev/evaluate.ts";
import { readEvInputs } from "../ev/ev-inputs-read.ts";
import { evSlate, slateScope } from "../ev/slate.ts";
import type { SourceName } from "./types.ts";

export const ONLY_ESTIMATION: ReadonlySet<SourceName> = new Set([
  "model",
  "input",
  "price",
  "contract",
]);

/** @param iv an EV interval */
export const verdict = (iv: { low: number; high: number }): string =>
  iv.low > 0 ? "above zero" : iv.high < 0 ? "below zero" : "includes zero";

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/**
 * @param db the Drizzle client
 * @param asOf unix ms
 * @param size contracts per evaluation
 */
export async function labelChanges(db: DB, asOf: number, size = 100) {
  const scope = await slateScope(db, asOf);
  const slate = await evSlate(db, asOf, size);
  const rows = [];
  const why = new Map<string, number>();
  for (const s of slate) {
    if (!s.evaluable) {
      why.set(s.reason, (why.get(s.reason) ?? 0) + 1);
      continue;
    }
    const i = await readEvInputs(db, s.contractId, "yes", size, asOf, null);
    if (!i) continue;
    const all = evaluate(i);
    const est = evaluate({ ...i, disabled: ONLY_ESTIMATION });
    if (!all.evaluable || !est.evaluable) continue;
    rows.push({
      contractId: s.contractId,
      label: all.label,
      labelEstimationOnly: est.label,
      verdict: verdict(all.ev.interval),
      verdictEstimationOnly: verdict(est.ev.interval),
      width95: r4(all.ev.interval.high - all.ev.interval.low),
      width95EstimationOnly: r4(est.ev.interval.high - est.ev.interval.low),
      driver: all.ev.interval.uncertainty.driver,
    });
  }
  const moves = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.verdictEstimationOnly} → ${r.verdict}`;
    moves.set(k, (moves.get(k) ?? 0) + 1);
  }
  const unknown = scope.contractIds.length - slate.length;
  if (unknown > 0) why.set("contract or its game unknown", unknown);
  return {
    asOf,
    games: scope.games,
    contracts: scope.contractIds.length,
    awaitingReview: scope.awaitingReview,
    notEvaluable: [...why].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n),
    evaluated: rows.length,
    labelsChanged: rows.filter((r) => r.label !== r.labelEstimationOnly).length,
    verdictMoves: [...moves].map(([move, n]) => ({ move, n })).sort((a, b) => b.n - a.n),
    rows,
  };
}
