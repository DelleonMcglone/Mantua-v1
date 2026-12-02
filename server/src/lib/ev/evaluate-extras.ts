/**
 * Task 014 — the secondary parts of an EV: capital lockup to the
 * contract's settlement deadline (Task 013 spec) and EV per dollar per
 * day. Net EV is `net.ts`. Pure.
 */

import type { EvInputs } from "./evaluate.ts";
import type { EvAtFill } from "./formula.ts";

const DAY = 86_400_000;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/**
 * @param i the inputs
 * @param ev EV at the requested size
 */
export function lockupOf(i: EvInputs, ev: EvAtFill) {
  const late = i.spec?.spec.settlement.lateAfterHours;
  const deadline = late?.status === "known" ? i.game.kickoffMs + late.value * 3_600_000 : null;
  const days = deadline === null ? null : r4((deadline - i.asOf) / DAY);
  const lockup = {
    daysToSettlementDeadline: days,
    evPerDollarPerDay: days !== null && days > 0 ? r4(ev.perDollar / days) : null,
  };
  return { lockup };
}
