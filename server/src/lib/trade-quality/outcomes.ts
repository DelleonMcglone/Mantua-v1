/**
 * Task 020 — what a Wait and an Actionable call carry. A wait has a
 * trigger (scheduled information that would flip the decision, or the
 * time-before-kickoff window in which liquidity is usually much deeper),
 * its time, and what would follow. An actionable call has the recommended
 * size, its net EV and the conditions under which it stops being
 * actionable. Every number is read from the facts; none is computed.
 */

import type { Thresholds } from "./rules.ts";
import type { Assessment, Facts } from "./types.ts";

const HOUR = 3_600_000;
/** When a time-before-kickoff window (Task 017) opens, as hours before kickoff. */
const WINDOW_OPENS: Readonly<Record<string, number>> = {
  "final hour": 1,
  "1–6 h": 6,
  "6–24 h": 24,
  "1–3 days": 72,
};
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/** The first scheduled information, still ahead and before kickoff, that would flip the decision. */
export const flippingInfo = (f: Facts): Facts["pending"][number] | undefined =>
  f.pending
    .filter((p) => p.wouldFlip && p.at > f.asOf && p.at < f.kickoffMs)
    .sort((a, b) => a.at - b.at)
    .at(0);

/**
 * @param f the facts at as_of
 * @param t the thresholds of the rules version in force
 * @returns the wait, or null when neither wait reason applies
 */
export function waitOf(f: Facts, t: Thresholds): Assessment["wait"] {
  const info = flippingInfo(f);
  if (info)
    return {
      trigger: info.what,
      at: info.at,
      actionableIf:
        "the awaited information leaves net EV positive after costs and the checklist clear",
      passIf: "it turns net EV not positive, or kickoff comes first",
    };
  const l = f.liquidity;
  const opens = l.bestWindow ? f.kickoffMs - (WINDOW_OPENS[l.bestWindow] ?? 0) * HOUR : null;
  const deeperLater =
    opens !== null &&
    opens > f.asOf &&
    l.depthNow !== null &&
    l.depthUsuallyLater !== null &&
    l.depthUsuallyLater >= t.betterLiquidityLaterRatio * l.depthNow;
  return deeperLater
    ? {
        trigger: `liquidity is usually deeper in the ${l.bestWindow ?? ""} window`,
        at: opens,
        actionableIf: "net EV is still positive after costs at the deeper book",
        passIf: "the price has moved so that net EV is not positive, or kickoff comes first",
      }
    : null;
}

/** @param f the facts of an opportunity whose every item passed */
export function actionableOf(f: Facts): NonNullable<Assessment["actionable"]> {
  const stop =
    f.price.average !== null && f.robustness.breakEvenPriceMoveCents !== null
      ? r4(f.price.average + f.robustness.breakEvenPriceMoveCents / 100)
      : null;
  return {
    contracts: f.size.contracts,
    dollars: f.size.dollars,
    netEvPerContract: f.ev.netEvPerContract ?? 0,
    netEvInterval: f.ev.interval ?? [0, 0],
    robustness: f.robustness.label,
    invalidatedIf: [
      ...(stop === null ? [] : [`the average fill price rises above ${String(stop)}`]),
      "the EV label is no longer positive after costs",
      "the market halts or its data goes stale",
      "the contract's rules change",
    ],
  };
}
