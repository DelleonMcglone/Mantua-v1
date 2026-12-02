/**
 * Task 028 — the preview from a source snapshot: the nine sections in
 * screen order, the call shown above everything when it is not
 * Actionable, why an order would be blocked (Task 027's pre-trade checks,
 * Task 024's breaches, Task 026's breaches), whether a Pass needs the
 * user's acknowledgement, and what the confirmation step restates. No
 * number is computed: each is a field of the snapshot. Pure.
 */

import { pick } from "./pick.ts";
import { callSection, priceSection, whatSection } from "./sections-a.ts";
import { moneySection, sizeSection } from "./sections-size.ts";
import { costsSection, evSection } from "./sections-b.ts";
import { portfolioSection, risksSection } from "./sections-c.ts";
import type { SourceSnapshot } from "./sources.ts";
import type { Preview, PreviewInput } from "./types.ts";

export interface Frame {
  id: string;
  createdAt: number;
  expiresAt: number;
  settingsVersion: number;
  input: PreviewInput & { size: number; limitPrice: number | null };
  refreshedFrom: string | null;
}

/** @param s the source snapshot @param f the preview's id, times, settings version and inputs */
export function assemble(s: SourceSnapshot, f: Frame): Omit<Preview, "changes"> {
  const call = s.call.call;
  const blocked = [
    ...s.preTrade.reasons,
    ...(s.exposure?.breaches ?? []).map((b) => `check_exposure: ${b}`),
    ...(s.riskStatus?.breaches ?? []).map((b) => `risk policy: ${b}`),
    ...(s.atSize ? [] : ["this size cannot be evaluated or does not fill"]),
  ];
  return {
    id: f.id,
    createdAt: f.createdAt,
    expiresAt: f.expiresAt,
    settingsVersion: f.settingsVersion,
    input: f.input,
    callNotice:
      call === "Actionable"
        ? null
        : `Mantua's call is ${call}, not Actionable: ${[...s.call.reasons, ...s.call.toCheck].join("; ") || s.call.summary}`,
    call,
    sections: [
      whatSection(s),
      callSection(s),
      priceSection(s),
      sizeSection(s),
      moneySection(s),
      evSection(s),
      costsSection(s),
      risksSection(s),
      portfolioSection(s),
    ],
    blocked: [...new Set(blocked)],
    needsPassAcknowledgement: call === "Pass",
    confirm: {
      side: "buy",
      size: f.input.size,
      limitPrice: f.input.limitPrice,
      totalCostUsd: pick(s, "atSize.totalCostUsd", "total_cost", "Total cost", "usd", "Task 018")
        .value,
      maxLossUsd: pick(s, "atSize.maxLossUsd", "max_loss", "Maximum loss", "usd", "Task 018").value,
    },
    sourceIds: s.ids,
    refreshedFrom: f.refreshedFrom,
    live: false,
  };
}
