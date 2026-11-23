/**
 * Task 020 — the track record of the calls, out of sample (recorded calls
 * and replays on non-vault seasons; never the vault). Each settled call is
 * scored at a flat size: realized net EV per contract = what the contract
 * paid − the net effective price at the call (Task 016).
 *
 *  - Actionable against Pass: the mean realized result of each, with a
 *    seeded bootstrap CI.
 *  - Wait: for waits re-assessed at their trigger, the result of trading
 *    at the trigger less the result of trading at the original time.
 *  - Investigate: the share later re-assessed to Actionable and to Pass,
 *    and each group's mean result at the investigate's own price.
 *  - Calibration of Actionable: realized ÷ predicted net EV.
 *
 * When a call type does no better than its alternative, the report says
 * so and proposes a rules change for the owner. Rules are never changed
 * here. Pure.
 */

import { bootstrapMeanCi, bootstrapStatCi } from "../calibration/bootstrap.ts";
import type { Call } from "./types.ts";

export const TRACK_SEED = 20261122;
export interface ScoredCall {
  call: Call;
  /** Net EV per contract predicted at the call, or null when it was not evaluable. */
  predicted: number | null;
  /** Realized net EV per contract at the call's own price; null until settled or when no price existed. */
  realized: number | null;
  /** For a wait re-assessed at its trigger: the realized result at the trigger's price. */
  realizedAtTrigger?: number | null;
  /** For an investigate or wait: the call it was later re-assessed to. */
  resolvedTo?: Call | null;
  /** The standing call's id, recommended contracts and time, when the row carries them (Task 025 reads these). */
  callId?: number;
  contracts?: number;
  at?: number;
}
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const ci = (xs: number[], k: number) => {
  const c = bootstrapMeanCi(xs, { seed: TRACK_SEED + k });
  return c
    ? { n: xs.length, mean: r4(c.mean), lo: r4(c.lo), hi: r4(c.hi) }
    : { n: xs.length, mean: null, lo: null, hi: null };
};
const nums = (xs: (number | null | undefined)[]): number[] =>
  xs.filter((x): x is number => typeof x === "number");

/** @param calls the scored calls */
export function trackRecord(calls: readonly ScoredCall[]) {
  const of = (c: Call) => calls.filter((x) => x.call === c);
  const actionable = ci(nums(of("Actionable").map((x) => x.realized)), 1);
  const pass = ci(nums(of("Pass").map((x) => x.realized)), 2);
  const waited = of("Wait").filter(
    (x) => typeof x.realized === "number" && typeof x.realizedAtTrigger === "number",
  );
  const waitGain = ci(
    waited.map((x) => (x.realizedAtTrigger ?? 0) - (x.realized ?? 0)),
    3,
  );
  const inv = of("Investigate");
  const share = (to: Call) =>
    inv.length ? r4(inv.filter((x) => x.resolvedTo === to).length / inv.length) : null;
  const group = (to: Call, k: number) =>
    ci(nums(inv.filter((x) => x.resolvedTo === to).map((x) => x.realized)), k);
  const settled = of("Actionable").filter(
    (x) => typeof x.realized === "number" && typeof x.predicted === "number",
  );
  const ratio = (idx: readonly number[]) => {
    const p = idx.reduce((a, i) => a + (settled[i]?.predicted ?? 0), 0);
    return Math.abs(p) < 1e-12
      ? null
      : idx.reduce((a, i) => a + (settled[i]?.realized ?? 0), 0) / p;
  };
  const whole = ratio(settled.map((_, i) => i));
  const ratioCi =
    settled.length >= 2 ? bootstrapStatCi(settled.length, ratio, { seed: TRACK_SEED }) : null;
  const proposals: string[] = [];
  if (
    actionable.n >= 30 &&
    pass.n >= 30 &&
    actionable.lo !== null &&
    pass.hi !== null &&
    actionable.lo <= pass.hi
  )
    proposals.push(
      "Actionable calls did no better than Pass calls (their intervals overlap): the rules that let a call be Actionable need review. Proposed for the owner's approval; nothing is changed automatically.",
    );
  if (waitGain.n >= 30 && waitGain.hi !== null && waitGain.hi <= 0)
    proposals.push(
      "Waiting did not improve results (the gain's interval is at or below zero): the Wait rule needs review. Proposed for the owner's approval; nothing is changed automatically.",
    );
  return {
    calls: calls.length,
    note: calls.length === 0 ? "no call recorded or replayed yet" : null,
    actionable,
    pass,
    waitGain,
    investigate: {
      n: inv.length,
      resolvedToActionable: share("Actionable"),
      resolvedToPass: share("Pass"),
    },
    investigateResults: { thenActionable: group("Actionable", 4), thenPass: group("Pass", 5) },
    calibration: {
      n: settled.length,
      realizedOverPredicted: whole === null ? null : r4(whole),
      ci: ratioCi ? { lo: r4(ratioCi.lo), hi: r4(ratioCi.hi) } : null,
    },
    proposals,
  };
}
