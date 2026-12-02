/**
 * Task 025 — the weekly and season findings report as markdown: the
 * headline, the attribution summary, the benchmarks, skill against luck,
 * the best and worst groups, process issues, and the findings proposed
 * for the owner's approval. Headed with the account type, the period and
 * the lot method; paper and live are never in one table. A result below
 * the sample size needed is labeled interim. Pure.
 */

import type { attributeAt } from "./attribute-read.ts";
import { PART_NAMES } from "./identity.ts";

type Result = Awaited<ReturnType<typeof attributeAt>>;
const n = (x: number | string | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
const NAMES: Record<string, string> = {
  expectedEdge: "Expected edge",
  timing: "Timing (after a Wait)",
  luck: "Luck",
  execution: "Execution against prediction",
  fees: "Fees against prediction",
  settlement: "Settlement and voids",
  unattributed: "Unattributed (no linked call)",
};

/** @param r one account type's attribution for the period */
export function renderType(r: Result): string[] {
  const label = r.accountType.toUpperCase();
  if (!r.produced) return [`## ${label} accounts`, "", `**Not produced.** ${r.reason}`, ""];
  const s = r.skill;
  const last = (xs: { cumulative: number }[]) => n(xs.at(-1)?.cumulative ?? 0);
  const ranked = [...(r.groups["signal"] ?? []), ...(r.groups["callType"] ?? [])].sort(
    (a, b) => b.realized - a.realized,
  );
  return [
    `## ${label} accounts — ${r.period.label}`,
    "",
    `${String(r.trades)} realized trades from ${String(r.accounts)} account(s). Lot method ${r.lotMethod}; settings version ${String(r.settingsVersion)}.${s.interim ? ` **Interim:** ${n(s.sampleSize.why) === "—" ? "too few trades to tell skill from luck" : n(s.sampleSize.why)}.` : ""}`,
    "",
    "### Attribution (sums exactly to realized P&L)",
    "",
    "| Part | Amount |",
    "| --- | --- |",
    ...PART_NAMES.map((k) => `| ${NAMES[k] ?? k} | ${n(r.attribution[k])} |`),
    `| **Realized P&L** | **${n(r.attribution["realized"])}** |`,
    "",
    `Open positions at the period's end (unrealized, not attributed): ${r.open.length ? r.open.map((o) => `${o.contractId.slice(0, 12)}… ${n(o.unrealized)}${o.stale ? " (stale)" : ""}`).join(", ") : "none"}.`,
    "",
    "### Benchmarks (cumulative)",
    "",
    `Trades ${last(r.benchmarks.trades)}; market only (zero skill, costs paid) ${last(r.benchmarks.marketOnly)}; the same trades at a flat stake ${last(r.benchmarks.flatStake)}; every Actionable call at its recommended size ${last(r.benchmarks.allActionable)}.`,
    `Selection: ${n(r.selection.vsActionable)} per contract against every Actionable call, ${n(r.selection.vsPositiveEv)} against every positive-EV call. Sizing: ${n(r.sizing.vsFlat)} against a flat stake, ${n(r.sizing.vsRecommended)} against Task 018's sizes (${String(r.sizing.tradesNotAtRecommended)} trades at another size).`,
    `Calls: Actionable ${n(r.callTypes.actionable.realized)} on ${String(r.callTypes.actionable.n)}; against the call ${n(r.callTypes.againstTheCall.realized)} on ${String(r.callTypes.againstTheCall.n)}; missed Actionable calls would have made ${n(r.callTypes.missedActionable.wouldHaveMade)} on ${String(r.callTypes.missedActionable.n)}.`,
    "",
    "### Skill against luck",
    "",
    `Realized ${n(s.realizedVsExpected.realized)} against an expected ${n(s.realizedVsExpected.expected)}; luck alone could give ${n(s.realizedVsExpected.luckInterval.lo)} to ${n(s.realizedVsExpected.luckInterval.hi)}. Against zero skill (${n(s.realizedVsExpected.zeroSkillBenchmark)}): z ${n(s.realizedVsExpected.z)}, ${s.realizedVsExpected.consistentWithZeroSkill === null ? "not testable" : s.realizedVsExpected.consistentWithZeroSkill ? "consistent with zero skill" : "not consistent with zero skill"}.`,
    `CLV: mean ${n(s.clv.mean)} per contract on ${String(s.clv.n)} trades${s.clv.ci ? `, interval ${n(s.clv.ci.lo)} to ${n(s.clv.ci.hi)}, t ${n(s.clv.t)}, ${s.clv.significant ? "different from zero" : "not different from zero"}` : ""}. Unavailable for ${String(s.clvUnavailable)} (no closing price, or no linked call).`,
    `Sample size: ${String(s.sampleSize.have)} trades with CLV; ${s.sampleSize.needed === null ? "not estimable yet" : `${String(s.sampleSize.needed)} needed`}.`,
    ...s.calibration
      .filter((c) => c.n > 0)
      .map(
        (c) =>
          `- EV ${c.bucket}: realized ÷ expected ${n(c.realizedOverExpected)} on ${String(c.n)}${c.ci ? ` (interval ${n(c.ci.lo)} to ${n(c.ci.hi)})` : ""}.`,
      ),
    "",
    "### Best and worst groups",
    "",
    ...(ranked.length
      ? [
          `Best: ${ranked
            .slice(0, 3)
            .map((g) => `${g.group} ${n(g.realized)}`)
            .join(", ")}. Worst: ${ranked
            .slice(-3)
            .reverse()
            .map((g) => `${g.group} ${n(g.realized)}`)
            .join(", ")}.`,
        ]
      : ["No trades."]),
    `Process grades: ${(r.groups["grade"] ?? []).map((g) => `${g.group} ${String(g.trades)}`).join(", ") || "none"}.`,
    "",
    "### Findings proposed for the owner's approval",
    "",
    ...(r.findings.length
      ? r.findings.map((f) => `- ${f}`)
      : ["None. A finding needs a group with enough trades."]),
    "",
  ];
}

/** @param at unix ms @param results paper and live, kept apart */
export function renderAttribution(at: number, results: readonly Result[]): string {
  return [
    `# Performance attribution — ${new Date(at).toISOString()}`,
    "",
    "From Task 023's P&L and the decisions recorded by Tasks 020 and 021. Paper and live are reported separately. Every number comes from an earlier task; nothing is recalculated, and nothing is changed by a finding.",
    "",
    ...results.flatMap(renderType),
  ].join("\n");
}
