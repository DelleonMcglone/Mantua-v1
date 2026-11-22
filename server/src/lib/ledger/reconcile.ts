/**
 * Task 022 — reconciliation: Mantua's derived cash and positions against
 * what the venue reports. A difference above the documented tolerance
 * (`docs/portfolio/settings.json`) is an issue, with both values, the
 * likely cause and the ledger events involved.
 *
 * Likely causes, in the order tried:
 *   position at the venue only          a position opened outside Mantua
 *   position in the ledger only, market closed   settlement timing: the
 *                                       venue has paid or removed it
 *   position quantities differ          a fill is missing or was added twice
 *   cash differs by no more than the estimated fees   fee difference
 *   cash differs, a settlement pending  settlement timing
 *   cash differs otherwise              a missing deposit, withdrawal or fee
 *
 * An issue is resolved by appending the missing or correcting events and
 * reconciling again. Derived numbers are never edited. Pure.
 */

import type { Balances } from "./balances.ts";
import type { LedgerEvent, LedgerPosition } from "./types.ts";
import type { VenueReport } from "./venue-report.ts";

export interface Issue {
  kind: "cash" | "position";
  contractId: string | null;
  derived: number;
  reported: number;
  difference: number;
  likelyCause: string;
  eventIds: number[];
}
const r6 = (x: number): number => Math.round(x * 1e6) / 1e6 + 0;

/**
 * @param balances the account's derived balances at the report's time
 * @param positions its derived positions at that time
 * @param events its events (for the events involved and the estimated fees)
 * @param report what the venue reports
 * @param tolerances the largest differences that are not issues
 */
export function reconcile(
  balances: Balances,
  positions: readonly LedgerPosition[],
  events: readonly LedgerEvent[],
  report: VenueReport,
  tolerances: { cash: number; quantity: number },
): Issue[] {
  const out: Issue[] = [];
  const idsFor = (contractId: string) =>
    events.filter((e) => e.contractId === contractId).map((e) => e.id);
  const mine = new Map(positions.filter((p) => p.quantity !== 0).map((p) => [p.contractId, p]));
  const theirs = new Map(report.positions.map((p) => [p.contractId, p.quantity]));
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const derived = mine.get(id)?.quantity ?? 0;
    const reported = theirs.get(id) ?? 0;
    if (Math.abs(derived - reported) <= tolerances.quantity) continue;
    const status = mine.get(id)?.status;
    out.push({
      kind: "position",
      contractId: id,
      derived,
      reported,
      difference: r6(derived - reported),
      likelyCause:
        derived === 0
          ? 'missing event: a position opened outside Mantua (add it as events with source "venue")'
          : reported === 0 && status === "pending settlement"
            ? "settlement timing: the venue has paid or removed the position and the settlement event is missing"
            : "missing event: a fill is missing from the ledger or was added twice",
      eventIds: idsFor(id),
    });
  }
  const diff = r6(balances.cash - report.cash);
  if (Math.abs(diff) > tolerances.cash) {
    const estimates = events.filter((e) => e.estimated && !events.some((x) => x.reverses === e.id));
    const estimated = estimates.reduce((a, e) => a + Math.abs(e.amount), 0);
    out.push({
      kind: "cash",
      contractId: null,
      derived: balances.cash,
      reported: report.cash,
      difference: diff,
      likelyCause:
        estimates.length > 0 && Math.abs(diff) <= estimated + tolerances.cash
          ? "fee difference: estimated fees have not yet been replaced by the venue's actual fees"
          : balances.pendingSettlement > 0
            ? "settlement timing: a closed market's payout is not yet in the ledger"
            : "missing event: a deposit, withdrawal or fee is not in the ledger",
      eventIds: estimates.map((e) => e.id),
    });
  }
  return out;
}
