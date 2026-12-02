/**
 * Task 026 — the weekly and season sections of a portfolio report:
 * attribution and skill against luck (Task 025), the week's calls and
 * the pre-kickoff snapshot, limit events, forward drawdown risk with its
 * stress cases and Kelly fractions, the drawdown history with what drove
 * each drawdown, the policy's changes, and the findings proposed for the
 * owner. Pure.
 */

import type { PortfolioReport } from "./report-read.ts";

const n = (x: number | string | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
const pct = (x: number): string => `${String(Math.round(x * 1000) / 10)}%`;

/** @param r the report's data */
export function renderExtras(r: PortfolioReport): string[] {
  const w = r.weekly;
  if (!w) return [];
  const a = w.attribution;
  const f = w.forward;
  return [
    "## Calls, attribution and skill",
    "",
    `Calls recorded: ${
      Object.entries(w.calls)
        .map(([c, k]) => `${c} ${String(k)}`)
        .join(", ") || "none"
    }. Pre-kickoff exposure snapshot: ${w.preKickoff ? new Date(w.preKickoff.at).toISOString() : "none recorded"}.`,
    ...(a.produced
      ? [
          `${String(a.trades)} realized trades: realized ${n(a.attribution["realized"])} = expected edge ${n(a.attribution["expectedEdge"])} + timing ${n(a.attribution["timing"])} + luck ${n(a.attribution["luck"])} + execution ${n(a.attribution["execution"])} + fees ${n(a.attribution["fees"])} + settlement ${n(a.attribution["settlement"])} + unattributed ${n(a.attribution["unattributed"])}.`,
          `CLV ${n(a.skill.clv.mean)} on ${String(a.skill.clv.n)}${a.skill.clv.ci ? ` (interval ${n(a.skill.clv.ci.lo)} to ${n(a.skill.clv.ci.hi)})` : ""}; ${a.skill.realizedVsExpected.consistentWithZeroSkill === false ? "not consistent with zero skill" : "consistent with zero skill, or not testable"}${a.skill.interim ? " — interim" : ""}.`,
          ...a.cards
            .slice()
            .sort((x, y) => y.pnl.total - x.pnl.total)
            .filter((_, k, all) => k < 2 || k >= all.length - 2)
            .map(
              (c) => `- Notable: ${c.id} ${c.outcome} ${n(c.pnl.total)}, grade ${c.process.grade}.`,
            ),
        ]
      : [`Attribution not produced: ${a.reason}.`]),
    `Limit events: ${w.limitEvents.length ? w.limitEvents.map((e) => `${e.limit} (${e.scope}) ${new Date(e.at).toISOString()}`).join("; ") : "none recorded"}.`,
    "",
    "## Forward drawdown risk",
    "",
    f.note
      ? f.note
      : `Assumptions: ${String(f.assumptions.weeks)} weeks left, ${String(f.assumptions.activity.perWeek)} Actionable trades a week (from ${String(f.assumptions.recentActionableCalls)} in the last ${String(f.assumptions.lookbackWeeks)} weeks), same-week correlation ${String(f.assumptions.sameWeekRho)}, ${String(f.assumptions.simulations)} seeded simulations.`,
    ...(f.table.length
      ? [
          "| Scenario | Kelly fraction | Expected max drawdown | " +
            (f.table
              .at(0)
              ?.byLevel.map((l) => `P(${pct(l.level)})`)
              .join(" | ") ?? "") +
            " | P(below floor) |",
          "| --- | --- | --- | " +
            (f.table
              .at(0)
              ?.byLevel.map(() => "---")
              .join(" | ") ?? "") +
            " | --- |",
          ...f.table.map(
            (x) =>
              `| ${x.stress} | ${String(x.kellyFraction)} | ${pct(x.expectedMaxDrawdown)} | ${x.byLevel.map((l) => pct(l.probability)).join(" | ")} | ${x.probabilityBelowFloor === null ? "no floor" : pct(x.probabilityBelowFloor)} |`,
          ),
        ]
      : []),
    "",
    ...(r.season
      ? [
          "## Drawdown history",
          "",
          ...(r.season.drawdowns.length
            ? r.season.drawdowns.map(
                ({ episode: e, drivers: d }) =>
                  `- ${pct(-e.depthPct)} (${n(Number(e.depthUsd) / 1e6)}) from ${new Date(e.peakAt).toISOString()}, low ${new Date(e.troughAt).toISOString()}, ${e.recoveredAt ? `recovered after ${String(e.daysToRecover)} days` : "not recovered"}. Driven by: ${d.parts.map((x) => `${x.part} ${pct(x.shareOfLoss)}`).join(", ")}.`,
              )
            : ["No drawdown over the policy's threshold."]),
          "",
          "## Risk policy changes",
          "",
          ...r.season.policy.versions.map(
            (v) =>
              `- Version ${String(v.version)} from ${new Date(v.effectiveFrom).toISOString()} (${v.setBy}): ${v.note}`,
          ),
          ...r.season.policy.refused.map(
            (x) => `- Refused: version ${String(x.version)} ${x.why}.`,
          ),
          "",
          "## Lessons proposed for the owner's approval",
          "",
          ...(a.produced && a.findings.length
            ? a.findings.map((x) => `- ${x}`)
            : ["None: a finding needs a group with enough trades."]),
          "",
        ]
      : []),
  ];
}
