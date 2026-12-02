/**
 * Task 006 — the live report's own section: for every (model, version,
 * decision), how many forecasts were scored and how many were left out and
 * why, so nothing is dropped silently. Pure.
 */

import type { LiveDecision, LiveGroup } from "./live.ts";
import { table } from "./md-kit.ts";

export const LIVE_LABEL: Record<LiveDecision, string> = {
  report: "kickoff − 24 h",
  inactives: "kickoff − 1 h",
};

/** @returns the Markdown section counting scored and excluded forecasts per group */
export function excludedMd(groups: readonly LiveGroup[]): string {
  return [
    `## Excluded from scoring`,
    ``,
    table(
      [
        "Model",
        "Version",
        "Decision",
        "Scored",
        "Pending",
        "Ties",
        "Rescheduled",
        "Recorded after kickoff",
      ],
      groups.map((g) => [
        g.model,
        g.modelVersion,
        LIVE_LABEL[g.decision],
        String(g.rows.length),
        String(g.excluded.pending),
        String(g.excluded.tie),
        String(g.excluded.rescheduled),
        String(g.excluded.afterKickoff),
      ]),
    ),
    ``,
  ].join("\n");
}
