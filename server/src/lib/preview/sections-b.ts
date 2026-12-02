/**
 * Task 028 — the preview's expected value and costs sections (6 and 7 in
 * screen order). Every number is picked from the source snapshot; nothing
 * is computed here. Pure.
 */

import { pick } from "./pick.ts";
import type { SourceSnapshot } from "./sources.ts";
import type { Section } from "./types.ts";

const sec = (id: Section["id"], title: string, x: Partial<Section>): Section => ({
  id,
  title,
  numbers: [],
  notes: [],
  warnings: [],
  ...x,
});
const EV = "after fees, spread, impact, delay and other costs (Tasks 014–016)";

/** @param s the source snapshot */
export function evSection(s: SourceSnapshot): Section {
  return sec("ev", "Expected value", {
    numbers: [
      pick(s, "atSize.netEvUsd", "net_ev", "Net expected value", "usd", "Tasks 014–016", EV),
      pick(
        s,
        "atSize.netEvIntervalUsd.0",
        "net_ev_low",
        "Net EV, low end of the 95% interval",
        "usd",
        "Tasks 014–016",
        EV,
      ),
      pick(
        s,
        "atSize.netEvIntervalUsd.1",
        "net_ev_high",
        "Net EV, high end of the 95% interval",
        "usd",
        "Tasks 014–016",
        EV,
      ),
      pick(
        s,
        "atSize.quote.netEv",
        "net_ev_per_contract",
        "Net EV per contract",
        "usd_per_contract",
        "Tasks 014–016",
        EV,
      ),
      pick(
        s,
        "atSize.breakEvenProbability",
        "break_even",
        "Break-even payout probability",
        "probability",
        "Task 018",
        "the net effective price per dollar of payout",
      ),
      pick(
        s,
        "atSize.quote.pCentral",
        "estimate",
        "Mantua's payout probability",
        "probability",
        "Tasks 013–015",
      ),
      pick(
        s,
        "atSize.marginOverBreakEven",
        "margin",
        "Mantua's estimate less the break-even",
        "probability",
        "Task 018",
      ),
      pick(
        s,
        "costs.hurdlePerContract",
        "hurdle",
        "Hurdle over the fill price (fees, delay, other)",
        "usd_per_contract",
        "Task 016",
      ),
    ],
    notes: [`Label: ${s.atSize?.quote.label ?? "not evaluable"} (Task 014).`],
  });
}

/** @param s the source snapshot */
export function costsSection(s: SourceSnapshot): Section {
  return sec("costs", "Costs", {
    numbers: [
      pick(s, "costs.fees", "fees", "Fees", "usd", "Task 016"),
      pick(s, "costs.spread", "spread", "Spread", "usd", "Task 016", "inside the average fill"),
      pick(s, "costs.impact", "impact", "Impact", "usd", "Task 016", "inside the average fill"),
      pick(s, "costs.delay", "delay", "Delay cost", "usd", "Task 016"),
      pick(
        s,
        "costs.totalUsd",
        "costs_total",
        "All costs",
        "usd",
        "Task 016",
        s.costs.includes.join(", "),
      ),
    ],
    warnings: s.costs.available
      ? []
      : [`Costs not available: ${s.costs.reason ?? "unknown"} (Task 016).`],
  });
}
