/**
 * Task 010 — the weekly shadow report in Markdown, from the evaluation
 * only: the slot and what it serves, every alert, the production model's
 * automatic-demotion check, and per candidate the pre-registered criteria
 * result (interim until 849 games and a full season) and, per decision
 * time, scores, paired differences with intervals, closing line value,
 * the 80+ favourite bias, disagreement with production and operational
 * health. Pure.
 */

import { ci, f, mci, pct, table } from "../calibration/md-kit.ts";
import { MIN_GAMES } from "./criteria.ts";
import type { DecisionReport } from "./shadow-eval.ts";
import type { CandidateReport, ShadowEvaluation } from "./shadow-run.ts";

const m = (x: { mean: number; lo: number; hi: number; n?: number } | null) =>
  x ? `${mci(x)}${x.n === undefined ? "" : ` (n ${String(x.n)})`}` : "—";

function decisionRows(ds: readonly DecisionReport[]): string[][] {
  return ds.map((d) => [
    d.decision,
    `${d.candidate.model}@${d.candidate.version}`,
    `${String(d.evidence.n)} / ${String(MIN_GAMES)}`,
    pct(d.evidence.coverage),
    pct(d.ops.failureRate),
    d.scorecard ? `${f(d.scorecard.logLoss.value)} ${ci(d.scorecard.logLoss.ci)}` : "—",
    d.scorecard ? `${f(d.scorecard.slope.value, 2)} ${ci(d.scorecard.slope.ci, 2)}` : "—",
    m(d.evidence.vsProduction),
    m(d.evidence.vsMarket),
    m(d.evidence.productionVsMarket),
    m(d.clv),
  ]);
}

function candidateMd(c: CandidateReport): string {
  const verdict = c.criteria.interim
    ? `**Interim** (fewer than ${String(MIN_GAMES)} games or no full season at a decision time): no recommendation is possible yet.`
    : c.criteria.recommend
      ? "**Meets every pre-registered criterion: promotion recommended.** Promotion needs the owner's approval (runbook)."
      : "**Does not meet the criteria:** no recommendation.";
  const failing = c.criteria.checks.filter((x) => !x.pass).map((x) => `${x.decision}: ${x.name}`);
  return [
    `### ${c.model}`,
    verdict,
    failing.length ? `Checks not met: ${failing.join("; ")}.` : "Every check passes.",
    ...c.criteria.notes.map((n) => `- ${n}`),
    table(
      [
        "Decision",
        "Version",
        "Scored / needed",
        "Coverage",
        "Run failures",
        "Log loss [CI]",
        "Slope [CI]",
        "− production (log loss)",
        "− market",
        "Production − market",
        "CLV toward it",
      ],
      decisionRows(c.decisions),
    ),
    table(
      [
        "Decision",
        "80+ bias candidate",
        "80+ bias production",
        "Disagreements (≥ 0.20 log-odds)",
        "Mean abs Δ",
        "Largest",
        "Runs",
        "Slow",
        "Input errors",
        "Median latency",
      ],
      c.decisions.map((d) => [
        d.decision,
        mci(d.bias.candidate),
        mci(d.bias.production),
        `${String(d.disagreement.material)} of ${String(d.disagreement.n)}`,
        f(d.disagreement.meanAbs, 3),
        d.disagreement.top
          .slice(0, 3)
          .map((t) => `${t.gameId} ${f(t.diff, 2)}`)
          .join(", ") || "—",
        String(d.ops.runs),
        String(d.ops.slowRuns),
        String(d.ops.inputErrors),
        d.ops.medianLatencyMs === null
          ? "—"
          : `${String(Math.round(d.ops.medianLatencyMs / 1000))} s`,
      ]),
    ),
  ].join("\n\n");
}

export function shadowMd(
  e: ShadowEvaluation,
  meta: { asOf: string; slot: string; serving: string; consensus: string; explained?: string },
): string {
  return [
    `# Shadow report — ${meta.slot}, ${meta.asOf}`,
    `Serving: **${meta.serving}**. Production model: ${e.production ? `${e.production.model}@${e.production.version}` : "none (market consensus)"}. Market: ${meta.consensus}. Every result is interim until ${String(MIN_GAMES)} scored games per decision time and a full season (docs/shadow-promotion-criteria.md). Live results only; never pooled with backtests.`,
    "## Alerts",
    e.alerts.length
      ? table(
          ["Severity", "Alert", "Detail"],
          e.alerts.map((a) => [a.severity, a.title, a.detail]),
        )
      : "None.",
    "## Production model: automatic demotion check (last 200 scored games)",
    e.demotion.length
      ? table(
          ["Decision", "Games", "Demote", "Why"],
          e.demotion.map((d) => [
            d.decision,
            String(d.n),
            d.demote ? "**yes**" : "no",
            d.reasons.join("; ") || (d.n < 200 ? "fewer than 200 games" : "within thresholds"),
          ]),
        )
      : "No production model: the slot serves market consensus.",
    "## Candidates",
    ...e.candidates.map(candidateMd),
    meta.explained ?? "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
