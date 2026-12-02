/**
 * Task 026 — the policy's responses applied to Mantua's recommendations.
 * They gate sizes and calls only: nothing here exits a position, places
 * or cancels an order.
 *
 *   sizing (Task 018)  a reduced Kelly fraction (the smallest multiplier
 *                      in force), reported "limited by drawdown response";
 *                      stopped Actionable calls size nothing new
 *   calls (Task 020)   stop: an Actionable call becomes Pass; require
 *                      Investigate: an Actionable or Wait call becomes
 *                      Investigate. The reason reads "risk policy: …" and
 *                      the original call is kept beside it.
 *
 * Pure.
 */

import type { SettingsVersion } from "../sizing/settings.ts";
import { summarize } from "../trade-quality/summary.ts";
import type { Assessment, Call } from "../trade-quality/types.ts";
import type { ActiveResponse } from "./status.ts";

export type { ActiveResponse };

/** @param v the sizing settings in force @param rs the responses on @returns the settings sizing uses */
export function sizingWith(v: SettingsVersion, rs: readonly ActiveResponse[]): SettingsVersion {
  const stop = rs.find((r) => r.response === "stop_actionable");
  const cut = rs.filter((r) => r.response === "reduce_kelly");
  const m = Math.min(1, ...cut.map((r) => r.kellyMultiplier ?? 1));
  if (!stop && m === 1) return v;
  return {
    ...v,
    settings: {
      ...v.settings,
      kellyFraction: v.settings.kellyFraction * m,
      ...(m < 1
        ? {
            policyResponse: `Kelly fraction × ${String(m)}: ${cut.map((r) => r.because).join("; ")}`,
          }
        : {}),
      ...(stop ? { policyStop: `risk policy: ${stop.because}; no new positions are sized` } : {}),
    },
  };
}

/** @param a Task 020's assessment @param rs the responses on @returns the assessment the policy allows, with the original call kept */
export function callWith(a: Assessment, rs: readonly ActiveResponse[]): Assessment {
  const stop = rs.find((r) => r.response === "stop_actionable");
  const inv = rs.find((r) => r.response === "require_investigate");
  const to: Call | null =
    stop && a.call === "Actionable"
      ? "Pass"
      : inv && (a.call === "Actionable" || a.call === "Wait")
        ? "Investigate"
        : null;
  if (!to) return a;
  const why = `risk policy: ${(to === "Pass" ? stop : inv)?.because ?? ""}`;
  const base = {
    ...a,
    call: to,
    reasons: to === "Pass" ? [...a.reasons, why] : a.reasons,
    toCheck: to === "Investigate" ? [...a.toCheck, why] : a.toCheck,
    wait: null,
    actionable: null,
    policy: { originalCall: a.call, responses: rs.map((r) => r.because) },
  };
  return { ...base, summary: summarize(base) };
}
