/**
 * Task 008 — the evaluation report in Markdown: the answer, the gate, the
 * method comparison on the selection folds, the fold weights and their
 * swings, the held-out comparisons, the evidence-flag record and the
 * shadow-mode recommendation. Every number comes from the stored run.
 * Pure.
 */

import { f, mci, table } from "../calibration/md-kit.ts";
import type { ModeRun, SynthesisRun } from "./report-types.ts";
import { promotionMd, setMd } from "./report-sets-md.ts";

const topWeights = (w: Readonly<Record<string, number>>) =>
  Object.entries(w)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 4)
    .map(([m, x]) => `${m} ${f(x, 3)}`)
    .join(", ") || "—";

function gateMd(m: ModeRun): string {
  const head = m.gate.eligible.length
    ? `Eligible: ${m.gate.eligible.join(", ")}.`
    : `**No candidate is eligible** at ${m.decision}: the synthesis is the market consensus.`;
  return `${head}\n\n${table(
    ["Candidate", "Excluded because"],
    m.gate.excluded.map((e) => [e.model, e.reason]),
  )}`;
}

function methodsMd(m: ModeRun): string {
  const rows = m.choice.table.map((l) => [
    l.method,
    f(l.mean),
    l.vsWinner ? mci(l.vsWinner) : "winner",
    l.method === m.choice.chosen ? "**chosen**" : "",
  ]);
  const folds = m.folds
    .filter((x) => x.method === "shrunk stacking" || x.method === "unregularized stacking")
    .map((x) => [
      String(x.test),
      x.method,
      x.trainSeasons.join(", "),
      x.lambda ?? "—",
      topWeights(x.weights.w),
    ]);
  const swings = m.swings.flatMap((s) =>
    s.swings.map((w) => [
      s.method,
      `${String(s.from)} → ${String(s.to)}`,
      w.model,
      f(w.from, 3),
      f(w.to, 3),
      w.kind,
    ]),
  );
  return [
    `Admitted for the study (gate off, diagnostic only): ${m.studyModels.join(", ")}. The five Task 003 versions are left out: their weights were selected on 2020–2022 or 2026, so they have no out-of-sample record to fit on.`,
    table(["Method", "Log loss, 2023–2024 folds", "Paired Δ vs winner [95% CI]", ""], rows),
    `Winner by mean: ${m.choice.winner}. Chosen under the pre-registered rule: **${m.choice.chosen}**.`,
    "Fold weights (largest four by size):",
    table(["Test season", "Method", "Fitted on", "λ", "Weights"], folds),
    swings.length
      ? `Weight swings between consecutive folds (|Δ| ≥ 0.25 or a sign flip):\n\n${table(["Method", "Folds", "Model", "From", "To", "Flag"], swings)}`
      : "No weight swing of 0.25 or more and no sign flip between consecutive folds.",
  ].join("\n\n");
}

export function reportMd(run: SynthesisRun): string {
  const answer = run.modes.map((m) => {
    const p = m.promotion[0];
    const none = m.gate.eligible.length === 0;
    const diag = m.sets[0]?.vsMarket["shrunk stacking (nine admitted, gate off)"]?.logLoss ?? null;
    return [
      `- **${m.decision}**: ${none ? "no eligible model, so the synthesis is the market consensus" : `${String(m.gate.eligible.length)} eligible`}. Shadow mode: ${p.result.recommend ? "recommended" : "not recommended"} (${p.result.reasons.join("; ")}).${none ? " The rule is met only because the synthesis is the market: shadow mode would record the market under the engine's version and adds nothing yet." : ""} Production version \`${m.productionId}\`.`,
      `  Diagnostic, not evidence: with the nine walk-forward candidates admitted (gate off), shrunk stacking's log loss minus the market's on ${m.sets[0]?.label ?? "the held-out fold"} is ${mci(diag)}.`,
    ].join("\n");
  });
  return [
    `# Task 008 — synthesis engine evaluation (${run.runId})`,
    `Gate report: \`${run.gateReport}\`. Out-of-sample forecasts: Task 007's development set (walk-forward from 2016, forecasting 2021–2025). Nested walk-forward folds 2023, 2024, 2025; methods chosen on 2023–2024 only; 2025 never used for any choice. Decision-time market: ${run.decisionMarket}. Seed ${String(run.opts.seed)}, ${String(run.opts.resamples)} bootstrap resamples for intervals, ${String(run.opts.bootResamples)} weight refits per fold.`,
    "## The answer",
    answer.join("\n"),
    ...run.modes.flatMap((m) => [
      `## ${m.decision}`,
      "### Inclusion gate",
      gateMd(m),
      "### Method comparison",
      methodsMd(m),
      "### Held-out comparisons",
      ...m.sets.map(setMd),
      m.gate.eligible.length
        ? "The production synthesis carries the eligible models' weights and flags."
        : "Under the gate no model is eligible, so the production synthesis equals the market and its evidence flag is never true. The gate-off rows above show what the engine would do if the nine were admitted.",
      "### Shadow-mode rule",
      promotionMd(m),
    ]),
  ].join("\n\n");
}
