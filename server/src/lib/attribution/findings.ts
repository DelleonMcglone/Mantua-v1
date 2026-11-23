/**
 * Task 025 — findings, proposed for the owner's approval. Each rests on
 * a group with at least the settings' minimum number of trades:
 *
 *   negative CLV   the group's CLV interval lies wholly below zero
 *   process        a quarter or more of the group's graded trades are D
 *   execution      the group's fills cost more than predicted on average
 *
 * Nothing here changes a model, a rule, a setting or an approval. Pure.
 */

import type { aggregate, Grouping } from "./aggregate.ts";
import { clvSignificance } from "./skill.ts";

type Group = ReturnType<typeof aggregate>[number];
export const APPROVAL = "Proposed for the owner's approval; nothing is changed automatically.";

/**
 * @param groups each grouping's aggregates
 * @param minTrades the fewest trades a group needs before a finding is made about it
 */
export function findings(
  groups: ReadonlyMap<Grouping, readonly Group[]>,
  minTrades: number,
): string[] {
  const out: string[] = [];
  for (const [by, rows] of groups) {
    for (const g of rows) {
      if (g.trades < minTrades || g.group === "none" || g.group === "unattributed") continue;
      const s = clvSignificance(g.clvValues);
      if (s.ci && s.ci.hi < 0)
        out.push(
          `Trades with ${by} "${g.group}" have negative closing line value (mean ${String(s.mean)}, interval ${String(s.ci.lo)} to ${String(s.ci.hi)} over ${String(s.n)} trades): consider requiring Investigate for them. ${APPROVAL}`,
        );
      const graded = g.trades - (g.grades["ungraded"] ?? 0);
      if (graded > 0 && (g.grades["D"] ?? 0) / graded >= 0.25)
        out.push(
          `${String(g.grades["D"] ?? 0)} of ${String(graded)} graded trades with ${by} "${g.group}" have a D process grade: review how they were taken. ${APPROVAL}`,
        );
      const exec = (g.attribution["execution"] ?? 0) + (g.attribution["fees"] ?? 0);
      if (by === "venue" && exec < 0)
        out.push(
          `Fills on ${g.group} cost ${String(-Math.round(exec * 100) / 100)} more than predicted over ${String(g.trades)} trades: review the cost model for this venue. ${APPROVAL}`,
        );
    }
  }
  return out;
}
