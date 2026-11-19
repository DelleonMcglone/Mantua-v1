/**
 * Task 007 — the weekly prospective report as Markdown: one row per
 * recorded model, version and decision time, frozen versions first, each
 * test with its interval and its interim or powered status. Pure.
 */

import { ci, f, pct, table } from "../calibration/md-kit.ts";
import type { ProspectiveLine } from "./prospective.ts";

const d = (g: ProspectiveLine["pairedVsDecision"]) =>
  g ? `${f(g.logLoss.mean)} ${ci(g.logLoss.ci)}` : "—";

/** @returns the report body; every number in it is interim until its status says powered */
export function prospectiveMd(lines: readonly ProspectiveLine[], asOf: string): string {
  const sorted = [...lines].sort(
    (a, b) => Number(b.frozen) - Number(a.frozen) || a.model.localeCompare(b.model),
  );
  return [
    `# Prospective test — weekly report (${asOf})`,
    ``,
    `**Interim.** Frozen candidates forecasting real games before kickoff (docs/evaluation-plan-007.md §8). A result may be read only when its status says powered. Until then it is not evidence for or against a model.`,
    ``,
    table(
      [
        "Model",
        "Version",
        "Decision",
        "Frozen",
        "Scored",
        "With decision-time market",
        "Model − decision market, log loss [95%]",
        "Model − close, log loss [95%]",
        "Coefficient beyond market [95%]",
        "CLV slope [95%] (moved toward model)",
        "Outcome tests",
        "CLV",
      ],
      sorted.map((l) => [
        l.model,
        l.version,
        l.decision === "report" ? "kickoff − 24 h" : "kickoff − 1 h",
        l.frozen ? "yes" : "no (new record)",
        String(l.scored),
        String(l.withDecisionMarket),
        d(l.pairedVsDecision),
        d(l.pairedVsClose),
        l.encompassing ? `${f(l.encompassing.modelCoef, 3)} ${ci(l.encompassing.ci, 3)}` : "—",
        l.clv ? `${f(l.clv.slope, 3)} ${ci(l.clv.ci, 3)} (${pct(l.clv.towardShare)})` : "—",
        l.status.outcome,
        l.status.clv,
      ]),
    ),
    ``,
    `Excluded from scoring, per line: pending, ties, rescheduled (kickoff moved by more than 15 minutes) and recorded after kickoff are counted in run.json.`,
    ``,
  ].join("\n");
}
