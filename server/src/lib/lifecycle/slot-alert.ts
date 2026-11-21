/**
 * Task 010 — the critical alert that stays on while the NFL
 * win-probability slot serves the market consensus (kill switch, automatic
 * demotion, or no approved production model). Evaluated with the platform
 * alerts on every /api/ops/alerts and /api/ops/metrics read. Pure.
 */

import type { Alert } from "../alerts.ts";
import type { Serving } from "./slot-read.ts";

export function slotAlerts(serving: Serving, slot: string): Alert[] {
  if (typeof serving === "object") return [];
  return [
    {
      id: "production_slot_market_consensus",
      severity: "critical",
      title: `${slot} is serving the market consensus`,
      detail:
        "The kill switch is on, the production model was demoted automatically, or no production model is approved. Users see the market probability. Restoring production needs the owner's approval.",
      runbook: "docs/runbook-shadow-mode.md#kill-switch",
    },
  ];
}
